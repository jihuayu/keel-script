#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
root="$(cd "$here/../.." && pwd -P)"
tool="${KEEL_BIN:-/Users/jihuayu/code/keel/build/keelc}"
node_bin="${NODE_BIN:-node}"

if [[ ! -x "$tool" ]]; then
  echo "error: keelc is not executable: $tool" >&2
  exit 1
fi
if ! command -v "$node_bin" >/dev/null 2>&1; then
  echo "error: node is required (set NODE_BIN)" >&2
  exit 1
fi
if ! command -v python3 >/dev/null 2>&1; then
  echo "error: python3 is required to prepare the isolated legacy packages" >&2
  exit 1
fi

export KEEL_BIN="$tool"
artifact_root="${TS_VM_ARTIFACTS_DIR:-$here/failures}"
if [[ "$artifact_root" != /* ]]; then
  artifact_root="$(pwd -P)/$artifact_root"
fi
mkdir -p "$artifact_root"
artifacts="$(mktemp -d "$artifact_root/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")"

scratch="$(mktemp -d "${TMPDIR:-/tmp}/ts-vm-fuzz.XXXXXXXX")"
work="$scratch/project"
unrelated="$scratch/unrelated"
cleanup() {
  local status=$?
  trap - EXIT
  if [[ "$status" -ne 0 ]]; then
    echo "error: acceptance failed; artifacts preserved at $artifacts" >&2
    local log
    for log in "$artifacts"/*.log; do
      [[ -f "$log" ]] || continue
      echo "==> captured log: $log" >&2
      tail -n 200 "$log" >&2 || true
    done
  fi
  if [[ -d "$unrelated" ]]; then
    chmod u+rwx "$unrelated"
  fi
  rm -rf -- "$scratch"
  exit "$status"
}
trap cleanup EXIT

run_logged() {
  local log="$1"
  shift
  local status=0
  set +e
  "$@" >"$log" 2>&1
  status=$?
  set -e
  echo "==> Output: $log"
  cat "$log"
  return "$status"
}

echo "==> Checking the direct worker entrypoint"
run_logged "$artifacts/direct-check.log" "$tool" check "$here/worker.keel"

python3 "$here/prepare_project.py" "$root" "$work"
mkdir -p "$work/out"
cd "$work"

echo "==> Checking and building the isolated worker"
run_logged "$artifacts/fmt-check.log" "$tool" fmt --check tests/worker.keel
run_logged "$artifacts/worker-check.log" "$tool" check tests/worker.keel
run_logged "$artifacts/worker-build.log" "$tool" build tests/worker.keel -o out/worker

run_normal() {
  local output="$1"
  local failures="$2"
  run_logged "$output" "$node_bin" "$here/run.mjs" \
    --seed 136 \
    --iterations 12 \
    --max-bytes 16384 \
    --budget-steps 20000 \
    --budget-ms 5000 \
    --target all \
    --worker "$work/out/worker" \
    --out-dir "$failures"
}

echo "==> Running deterministic normal pass 1"
run_normal "$artifacts/normal-1.log" "$artifacts/failures-normal-1"

echo "==> Running deterministic normal pass 2"
run_normal "$artifacts/normal-2.log" "$artifacts/failures-normal-2"

if ! cmp -s "$artifacts/normal-1.log" "$artifacts/normal-2.log"; then
  echo "error: same-seed normal runs differ byte-for-byte" >&2
  diff -u "$artifacts/normal-1.log" "$artifacts/normal-2.log" >&2 || true
  exit 1
fi
if ! grep -q '^RUN_DIGEST sha256:' "$artifacts/normal-1.log"; then
  echo "error: normal run did not emit a run digest" >&2
  exit 1
fi
echo "==> Deterministic digest verified"

echo "==> Running all curated corpus cases with --sanitize=mem"
run_logged "$artifacts/sanitized.log" "$node_bin" "$here/run.mjs" \
  --seed 136 \
  --iterations 0 \
  --max-bytes 16384 \
  --budget-steps 20000 \
  --budget-ms 10000 \
  --target all \
  --worker-source "$work/tests/worker.keel" \
  --engine "$tool" \
  --sanitize=mem \
  --out-dir "$artifacts/failures-sanitized"
if grep -Eq 'AddressSanitizer|LeakSanitizer|UndefinedBehaviorSanitizer|runtime error:' "$artifacts/sanitized.log"; then
  echo "error: sanitizer reported a failure" >&2
  exit 1
fi

echo "==> Injecting a synthetic failure"
if run_logged "$artifacts/synthetic.log" "$node_bin" "$here/run.mjs" \
  --seed 136 \
  --iterations 1 \
  --max-bytes 16384 \
  --budget-steps 20000 \
  --budget-ms 5000 \
  --target parser \
  --worker "$work/out/worker" \
  --out-dir "$artifacts/synthetic" \
  --inject-failure=synthetic-stop; then
  synthetic_rc=0
else
  synthetic_rc=$?
fi
if [[ "$synthetic_rc" -ne 1 ]]; then
  echo "error: synthetic failure run exited $synthetic_rc, expected 1" >&2
  exit 1
fi

case_dir="$(find "$artifacts/synthetic" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | head -n 1 || true)"
if [[ -z "$case_dir" ]]; then
  echo "error: synthetic failure did not preserve a case directory" >&2
  exit 1
fi

"$node_bin" - "$case_dir" "$work/out/worker" <<'NODE'
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const caseDir = process.argv[2];
const workerPath = process.argv[3];
const manifestPath = path.join(caseDir, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const fail = (message) => {
  console.error(`error: ${message}`);
  process.exit(1);
};

if (manifest.schema !== "ts-vm-fuzz-case-v1") fail("unexpected case schema");
if (manifest.seed !== "136") fail("seed was not preserved");
if (manifest.target !== "parser") fail("target was not preserved");
if (manifest.syntheticFault !== "synthetic-stop") fail("synthetic fault was not preserved");
if (manifest.failure.class !== "synthetic") fail("failure class was not preserved");
if (manifest.limits.maxBytes !== 16384) fail("max-bytes limit was not preserved");
if (manifest.limits.budgetSteps !== 20000) fail("budget-steps limit was not preserved");
if (manifest.limits.budgetMs !== 5000) fail("budget-ms limit was not preserved");

const input = fs.readFileSync(path.join(caseDir, manifest.input.file));
const digest = crypto.createHash("sha256").update(input).digest("hex");
if (input.length !== manifest.input.bytes) fail("preserved input length mismatch");
if (digest !== manifest.input.sha256) fail("preserved input digest mismatch");

for (const field of [
  "compilerVersion",
  "compilerCommit",
  "targetTriple",
  "sanitizer",
]) {
  if (typeof manifest.toolchain[field] !== "string" || manifest.toolchain[field] === "") {
    fail(`toolchain identity is missing ${field}`);
  }
}
if (!/^[0-9a-f]{40}$/.test(manifest.repo.commit)) {
  fail("repository commit was not recorded");
}
if (!Array.isArray(manifest.toolchain.sanitizerFlags)) {
  fail("sanitizer flags were not recorded");
}
if (manifest.worker.mode !== "binary") fail("worker mode was not preserved");
if (manifest.worker.sanitizer !== "none") fail("worker sanitizer was not preserved");
if (!/^[0-9a-f]{64}$/.test(manifest.worker.sha256)) {
  fail("worker digest was not recorded");
}
const workerDigest = crypto.createHash("sha256").update(fs.readFileSync(workerPath)).digest("hex");
if (manifest.worker.sha256 !== workerDigest) {
  fail("worker digest does not match the preserved worker");
}
if (manifest.worker.sourceFingerprint !== null) {
  fail("binary worker recorded a source fingerprint");
}
if (!/^[0-9a-f]{64}$/.test(manifest.failure.signature)) {
  fail("failure signature was not recorded");
}
console.log(
  `verified preserved case ${path.basename(caseDir)} (${input.length} bytes, ${manifest.toolchain.compilerCommit})`,
);
NODE

echo "==> Replaying the preserved case"
run_logged "$artifacts/replay.log" "$node_bin" "$here/run.mjs" \
  --replay "$case_dir" \
  --worker "$work/out/worker" \
  --out-dir "$artifacts/replay"
if ! grep -q '^REPLAY exact=true ' "$artifacts/replay.log"; then
  echo "error: preserved case did not replay exactly" >&2
  exit 1
fi
if ! grep -q '^REPLAY worker executed=true ' "$artifacts/replay.log"; then
  echo "error: replay did not execute the worker" >&2
  exit 1
fi

echo "==> Capturing and replaying a source worker case with unreadable symlink targets"
mkdir "$unrelated"
cp "$work/tests/worker.keel" "$unrelated/unused.keel"
chmod 000 "$unrelated/unused.keel"
chmod 100 "$unrelated"
ln -s "$unrelated" "$work/unrelated"
ln -s "$unrelated/unused.keel" "$work/unused.keel"
if run_logged "$artifacts/synthetic-source.log" "$node_bin" "$here/run.mjs" \
  --seed 136 \
  --iterations 1 \
  --budget-ms 5000 \
  --target parser \
  --worker-source "$work/tests/worker.keel" \
  --out-dir "$artifacts/synthetic-source" \
  --inject-failure=synthetic-stop; then
  synthetic_rc=0
else
  synthetic_rc=$?
fi
source_cases=("$artifacts/synthetic-source/"*-synthetic)
if [[ "$synthetic_rc" -ne 1 || ! -f "${source_cases[0]}/manifest.json" ]]; then
  echo "error: source worker run did not preserve a synthetic failure (exit $synthetic_rc)" >&2
  exit 1
fi

# Renaming the link also detects traversal when running as root.
mv "$work/unrelated" "$work/renamed-unrelated"
run_logged "$artifacts/replay-source.log" "$node_bin" "$here/run.mjs" \
  --replay "${source_cases[0]}" \
  --worker-source "$work/tests/worker.keel" \
  --out-dir "$artifacts/replay-source"
if ! grep -q '^REPLAY exact=true ' "$artifacts/replay-source.log"; then
  echo "error: preserved source worker case did not replay exactly" >&2
  exit 1
fi

echo "ts_vm fuzz harness checks passed"
echo "artifacts: $artifacts"
