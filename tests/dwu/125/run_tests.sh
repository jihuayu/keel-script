#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
root="$(cd "$here/../../.." && pwd -P)"

resolve_executable() {
  local candidate="$1"
  local resolved=""
  if [[ "$candidate" == */* ]]; then
    resolved="$candidate"
  else
    resolved="$(command -v -- "$candidate" 2>/dev/null || true)"
  fi
  if [[ -z "$resolved" ]]; then
    return 1
  fi
  if [[ "$resolved" != /* ]]; then
    resolved="$(cd "$(dirname -- "$resolved")" && pwd -P)/$(basename -- "$resolved")"
  fi
  if [[ ! -x "$resolved" ]]; then
    return 1
  fi
  printf '%s\n' "$resolved"
}

find_tool() {
  local candidate=""
  for candidate in \
    "${KEELC:-}" \
    "${KEEL_BIN:-}" \
    keelc \
    /Users/jihuayu/code/keel/build/keelc; do
    if [[ -z "$candidate" ]]; then
      continue
    fi
    if resolve_executable "$candidate"; then
      return 0
    fi
  done
  return 1
}

if ! tool="$(find_tool)"; then
  echo "error: no Keel compiler found (set KEELC)" >&2
  exit 1
fi

work="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-125.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT

mkdir -p "$work/src/vm" "$work/src/builtins" "$work/tests"
cp -R "$root/src/vm/shared_memory" "$work/src/vm/"
cp -R "$root/src/builtins/atomics" "$work/src/builtins/"
cp "$here"/*.keel "$work/tests/"

cat > "$work/keel.mod" <<'EOF'
{
    name: "dwu_atomics",
    version: "0.1.0",
    keel: "0.2.0",
    paths: ["src", "tests", "keel.mod"],
    capabilities: [],
}
EOF

cd "$work"

suites=(
  validation_test.keel
  operations_test.keel
  wait_test.keel
  wait_async_test.keel
)

echo "==> Checking Atomics formatting"
"$tool" fmt --check src/builtins/atomics tests

echo "==> Checking DWU-125 Atomics suites"
for suite in "${suites[@]}"; do
  "$tool" check "tests/$suite"
done

total_passed=0

run_suite() {
  local label="$1"
  shift
  local output
  if ! output="$("$@" 2>&1)"; then
    printf '%s\n' "$output" >&2
    return 1
  fi
  printf '%s\n' "$output"

  local passed
  local skipped
  passed="$(printf '%s\n' "$output" | grep -c '^\[PASS\]' || true)"
  skipped="$(printf '%s\n' "$output" | grep -c '\[SKIP\]' || true)"
  if [[ "$passed" -eq 0 || "$skipped" -ne 0 ]]; then
    printf 'error: %s reported %s passed and %s skipped\n' \
      "$label" "$passed" "$skipped" >&2
    return 1
  fi
  total_passed=$((total_passed + passed))
}

phase_passed=0
for suite in "${suites[@]}"; do
  before="$total_passed"
  echo "==> Running $suite"
  run_suite "$suite" "$tool" test "tests/$suite"
  phase_passed=$((phase_passed + total_passed - before))
done
echo "==> Regular run: $phase_passed passed, 0 skipped"

regular_passed="$phase_passed"
phase_passed=0
for suite in "${suites[@]}"; do
  before="$total_passed"
  echo "==> Running $suite (--sanitize=mem)"
  run_suite "$suite sanitized" "$tool" test --sanitize=mem "tests/$suite"
  phase_passed=$((phase_passed + total_passed - before))
done
echo "==> Sanitized run: $phase_passed passed, 0 skipped"

echo "==> Checking whitespace"
(
  cd "$root"
  git diff --check -- src/builtins/atomics tests/dwu/125
)

if [[ "$regular_passed" -ne "$phase_passed" ]]; then
  echo "error: regular and sanitized test counts differ" >&2
  exit 1
fi

echo "DWU 125 passed: $regular_passed tests regular, $phase_passed sanitized, 0 skipped"
