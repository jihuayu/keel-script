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

cd "$root"
echo "==> Running DWU-128 source-map emitter tests"
node --test tests/dwu/128/*.test.ts

echo "==> Checking DWU-128 location-test formatting"
"$tool" fmt --check "$here"/*.kova

work="$(mktemp -d "${TMPDIR:-/tmp}/dwu-128.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT

mkdir -p "$work/src/bytecode/verifier" "$work/src/bytecode/wire_format" \
  "$work/src/bytecode/precompile" "$work/tests"

copy_tree() {
  local source_root="$1"
  local target_root="$2"
  local source=""
  local relative=""
  local destination=""
  while IFS= read -r source; do
    relative="${source#"$source_root"/}"
    destination="$work/$target_root/${relative%.kova}.keel"
    mkdir -p "$(dirname -- "$destination")"
    cp "$source" "$destination"
  done < <(find "$source_root" -type f -name '*.kova' | sort)
}

copy_tree "$root/src/bytecode/verifier" "src/bytecode/verifier"
copy_tree "$root/src/bytecode/wire_format" "src/bytecode/wire_format"
copy_tree "$root/src/bytecode/precompile" "src/bytecode/precompile"
mkdir -p "$work/x/script/ts"
export PYTHONDONTWRITEBYTECODE=1
python3 "$root/tests/dwu/127/prepare_runtime.py" "$root" "$work"

for source in "$here"/*.kova; do
  cp "$source" "$work/tests/$(basename "${source%.kova}").keel"
done

cat > "$work/keel.mod" <<'EOF'
{
    name: "dwu_location",
    version: "0.1.0",
    keel: "0.2.0",
    paths: ["src", "x", "tests", "keel.mod"],
    capabilities: [],
}
EOF

cat > "$work/kovar.mod" <<'EOF'
{
    name: "dwu_location",
    version: "0.1.0",
    kovar: "0.2.0",
    paths: ["src", "x", "tests", "kovar.mod"],
    capabilities: [],
}
EOF

cd "$work"
"$tool" fmt src/bytecode/precompile/*.keel >/dev/null

echo "==> Checking DWU-128 location suite"
"$tool" check tests/location_test.keel

echo "==> Running DWU-128 location suite"
"$tool" run tests/location_test.keel

echo "==> Running DWU-128 location suite (--sanitize=mem)"
"$tool" run --sanitize=mem tests/location_test.keel
