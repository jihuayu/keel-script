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
    "${KEEL_BIN:-}" \
    "${KEELC_BIN:-}" \
    "${KOVAR_BIN:-}" \
    kovar \
    keelc \
    /tmp/kovar-local/bin/kovar \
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
  echo "error: no Kovar/Keel compiler found (set KEEL_BIN or KOVAR_BIN)" >&2
  exit 1
fi

for arg in "$@"; do
  case "$arg" in
    --sanitize=mem)
      ;;
    *)
      echo "error: unsupported argument: $arg" >&2
      exit 2
      ;;
  esac
done

work="$(mktemp -d "${TMPDIR:-/tmp}/dwu-118.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT

mkdir -p "$work/src/bytecode/verifier" "$work/src/bytecode/wire_format" "$work/tests"

copy_keel() {
  local source="$1"
  local target="$2"
  cp "$source" "$target"
}

for source in "$root"/src/bytecode/wire_format/*.kova; do
  copy_keel "$source" "$work/src/bytecode/wire_format/$(basename "${source%.kova}").keel"
done
for source in "$root"/src/bytecode/verifier/*.kova; do
  copy_keel "$source" "$work/src/bytecode/verifier/$(basename "${source%.kova}").keel"
done
for source in "$here"/*.kova; do
  copy_keel "$source" "$work/tests/$(basename "${source%.kova}").keel"
done

cat > "$work/keel.mod" <<'EOF'
{
    name: "dwu_verifier",
    version: "0.1.0",
    keel: "0.2.0",
    paths: ["src", "tests", "keel.mod"],
    capabilities: [],
}
EOF

cat > "$work/kovar.mod" <<'EOF'
{
    name: "dwu_verifier",
    version: "0.1.0",
    kovar: "0.2.0",
    paths: ["src", "tests", "kovar.mod"],
    capabilities: [],
}
EOF

cd "$work"
echo "==> Checking bytecode verifier formatting"
"$tool" fmt --check src/bytecode/verifier/verifier.keel
"$tool" fmt --check tests/test_support.keel
"$tool" fmt --check tests/verifier_test.keel

echo "==> Checking DWU-118 verifier suite"
"$tool" check tests/verifier_test.keel

echo "==> Running DWU-118 verifier suite"
"$tool" run tests/verifier_test.keel

echo "==> Running DWU-118 verifier suite (--sanitize=mem)"
"$tool" run --sanitize=mem tests/verifier_test.keel
