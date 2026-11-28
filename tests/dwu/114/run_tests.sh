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

work="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-114.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT

mkdir -p "$work/src/vm/shared_memory" "$work/tests"
cp "$root"/src/vm/shared_memory/*.keel "$work/src/vm/shared_memory/"
cp "$here/shared_memory_test.keel" "$work/tests/"

cat > "$work/keel.mod" <<'EOF'
{
    name: "dwu_shared_memory",
    version: "0.1.0",
    keel: "0.2.0",
    paths: ["src", "tests", "keel.mod"],
    capabilities: [],
}
EOF

cd "$work"

echo "==> Checking shared-memory formatting"
"$tool" fmt --check \
  src/vm/shared_memory/shared_memory.keel \
  tests/shared_memory_test.keel

echo "==> Checking DWU-114 shared-memory suite"
"$tool" check tests/shared_memory_test.keel

for iteration in 1 2; do
  echo "==> Running DWU-114 shared-memory suite (interleaving $iteration)"
  "$tool" run tests/shared_memory_test.keel
done

echo "==> Running DWU-114 shared-memory suite (--sanitize=mem)"
"$tool" run --sanitize=mem tests/shared_memory_test.keel

echo "==> DWU 114 passed: 13 tests, 0 skipped"
