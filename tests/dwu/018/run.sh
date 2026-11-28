#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
root="$(cd "$here/../../.." && pwd -P)"
kovar="${KOVAR_BIN:-kovar}"

if [[ "$kovar" == */* && "$kovar" != /* ]]; then
  kovar="$PWD/$kovar"
fi
if ! command -v "$kovar" >/dev/null 2>&1 && [[ ! -x "$kovar" ]]; then
  echo "error: kovar binary not found (set KOVAR_BIN=/path/to/kovar)" >&2
  exit 1
fi

work="$(mktemp -d "${TMPDIR:-/tmp}/dwu-018.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT

mkdir -p "$work/src/bytecode/wire_format" "$work/tests/fixtures"
for file in codec model wire_format; do
  cp "$root/src/bytecode/wire_format/$file.kova" "$work/src/bytecode/wire_format/$file.keel"
done
cp "$here/wire_format_test.kova" "$work/tests/wire_format_test.keel"
cp "$here/test_support.kova" "$work/tests/test_support.keel"
cp "$here/fixtures/golden_basic.kbc" "$work/tests/fixtures/golden_basic.kbc"
cp "$here/fixtures/golden_basic.hex" "$work/tests/fixtures/golden_basic.hex"

cat > "$work/kovar.mod" <<'EOF'
{
    name: "dwu_wire_format",
    version: "0.1.0",
    kovar: "0.2.0",
    paths: ["src", "tests", "kovar.mod"],
    capabilities: [],
}
EOF

cd "$work"
"$kovar" check tests/wire_format_test.keel
"$kovar" run tests/wire_format_test.keel
