#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
root="$(cd "$here/../../.." && pwd -P)"

if [[ -n "${KEELC:-}" ]]; then
    compiler="$KEELC"
elif [[ -x "$root/build/keelc" ]]; then
    compiler="$root/build/keelc"
elif [[ -x /Users/jihuayu/code/keel/build/keelc ]]; then
    compiler=/Users/jihuayu/code/keel/build/keelc
elif command -v keelc >/dev/null 2>&1; then
    compiler="$(command -v keelc)"
else
    printf 'error: keelc not found; set KEELC or build %s/build/keelc\n' "$root" >&2
    exit 1
fi

if [[ "$compiler" == */* && "$compiler" != /* ]]; then
    compiler="$PWD/$compiler"
fi
if [[ ! -x "$compiler" ]]; then
    if command -v "$compiler" >/dev/null 2>&1; then
        compiler="$(command -v "$compiler")"
    else
        printf 'error: compiler is not executable: %s\n' "$compiler" >&2
        exit 1
    fi
fi

unicode_dir=""
for candidate in \
    "${UNICODE_PROPERTIES_DIR:-}" \
    "$root/std/unicode/properties" \
    "$(dirname "$compiler")/../std/unicode/properties" \
    "/tmp/keel-wt-w3-038/std/unicode/properties"
do
    if [[ -n "$candidate" && -f "$candidate/properties.keel" && -f "$candidate/tables.keel" ]]; then
        unicode_dir="$candidate"
        break
    fi
done
if [[ -z "$unicode_dir" ]]; then
    for candidate in /tmp/keel-wt-w3-*/std/unicode/properties; do
        if [[ -f "$candidate/properties.keel" && -f "$candidate/tables.keel" ]]; then
            unicode_dir="$candidate"
            break
        fi
    done
fi
if [[ -z "$unicode_dir" ]]; then
    printf 'error: Unicode 16 properties not found; set UNICODE_PROPERTIES_DIR\n' >&2
    exit 1
fi

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-090.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

project="$scratch/project"
mkdir -p "$project/src/regexp" "$project/tests" "$project/std/unicode"
cp -R "$root/src/regexp/property_escape" "$project/src/regexp/property_escape"
cp "$here/property_escape_test.keel" "$project/tests/property_escape_test.keel"
cp -R "$unicode_dir" "$project/std/unicode/properties"

cat > "$project/keel.mod" <<'EOF'
{
    name: "dwu_property_escape",
    version: "0.1.0",
    keel: "0.2.0",
    paths: ["src", "tests", "keel.mod"],
    capabilities: [],
}
EOF

cd "$root"
echo "==> Checking formatting"
"$compiler" fmt --check \
    src/regexp/property_escape/property_escape.keel \
    src/regexp/property_escape/aliases.keel \
    src/regexp/property_escape/case_fold_data.keel \
    tests/dwu/090/property_escape_test.keel

cd "$project"
echo "==> Checking property escape module"
"$compiler" check tests/property_escape_test.keel

echo "==> Running property escape tests"
"$compiler" run tests/property_escape_test.keel

echo "==> Running property escape tests (--sanitize=mem)"
"$compiler" run --sanitize=mem tests/property_escape_test.keel

echo "==> DWU 090 passed"
