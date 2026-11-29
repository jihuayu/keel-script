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

work="$(mktemp -d "${TMPDIR:-/tmp}/ts-vm-fuzz.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT

echo "==> Checking the direct worker entrypoint"
"$tool" check "$here/worker.keel"

python3 "$here/prepare_project.py" "$root" "$work"
mkdir -p "$work/out"
cd "$work"

echo "==> Checking and building the isolated worker"
"$tool" fmt --check tests/worker.keel
"$tool" check tests/worker.keel
"$tool" build tests/worker.keel -o out/worker

run_normal() {
  local output="$1"
  local failures="$2"
  KEEL_BIN="$tool" "$node_bin" "$here/run.mjs" \
    --seed 136 \
    --iterations 12 \
    --max-bytes 16384 \
    --budget-steps 20000 \
    --budget-ms 5000 \
    --target all \
    --worker "$work/out/worker" \
    --out-dir "$failures" >"$output" 2>&1
}

echo "==> Running deterministic normal pass 1"
run_normal "$work/normal-1.log" "$work/failures-normal-1"
cat "$work/normal-1.log"

echo "==> Running deterministic normal pass 2"
run_normal "$work/normal-2.log" "$work/failures-normal-2"
cat "$work/normal-2.log"

if ! cmp -s "$work/normal-1.log" "$work/normal-2.log"; then
  echo "error: same-seed normal runs differ byte-for-byte" >&2
  diff -u "$work/normal-1.log" "$work/normal-2.log" >&2 || true
  exit 1
fi
if ! grep -q '^RUN_DIGEST sha256:' "$work/normal-1.log"; then
  echo "error: normal run did not emit a run digest" >&2
  exit 1
fi
echo "==> Deterministic digest verified"

echo "==> Running all curated corpus cases with --sanitize=mem"
KEEL_BIN="$tool" "$node_bin" "$here/run.mjs" \
  --seed 136 \
  --iterations 0 \
  --max-bytes 16384 \
  --budget-steps 20000 \
  --budget-ms 10000 \
  --target all \
  --worker-source "$work/tests/worker.keel" \
  --engine "$tool" \
  --sanitize=mem \
  --out-dir "$work/failures-sanitized" >"$work/sanitized.log" 2>&1
cat "$work/sanitized.log"
if grep -Eq 'AddressSanitizer|LeakSanitizer|UndefinedBehaviorSanitizer|runtime error:' "$work/sanitized.log"; then
  echo "error: sanitizer reported a failure" >&2
  exit 1
fi

echo "==> Injecting a synthetic failure"
set +e
KEEL_BIN="$tool" "$node_bin" "$here/run.mjs" \
  --seed 136 \
  --iterations 1 \
  --max-bytes 16384 \
  --budget-steps 20000 \
  --budget-ms 5000 \
  --target parser \
  --worker "$work/out/worker" \
  --out-dir "$work/synthetic" \
  --inject-failure=synthetic-stop >"$work/synthetic.log" 2>&1
synthetic_rc=$?
set -e
cat "$work/synthetic.log"
if [[ "$synthetic_rc" -ne 1 ]]; then
  echo "error: synthetic failure run exited $synthetic_rc, expected 1" >&2
  exit 1
fi

case_dir="$(find "$work/synthetic" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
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
KEEL_BIN="$tool" "$node_bin" "$here/run.mjs" \
  --replay "$case_dir" \
  --worker "$work/out/worker" \
  --out-dir "$work/replay" >"$work/replay.log" 2>&1
cat "$work/replay.log"
if ! grep -q '^REPLAY exact=true ' "$work/replay.log"; then
  echo "error: preserved case did not replay exactly" >&2
  exit 1
fi
if ! grep -q '^REPLAY worker executed=true ' "$work/replay.log"; then
  echo "error: replay did not execute the worker" >&2
  exit 1
fi

echo "ts_vm fuzz harness checks passed"
