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

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-060.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

project="$scratch/project"
mkdir -p "$project/src/builtins" "$project/tests"
cp -R "$root/src/builtins/float16" "$project/src/builtins/float16"
cp "$here/binary16_test.keel" "$project/tests/binary16_test.keel"
cp "$here/float16_builtins_test.keel" "$project/tests/float16_builtins_test.keel"

cat > "$project/keel.mod" <<'EOF'
{
    name: "dwu_float16",
    version: "0.1.0",
    keel: "0.2.0",
    paths: ["src", "tests", "keel.mod"],
    capabilities: [],
}
EOF

cd "$root"
before="$(git status --porcelain --untracked-files=all -- src/builtins/float16 tests/dwu/060)"

echo "==> Checking formatting"
"$compiler" fmt --check \
    src/builtins/float16 \
    tests/dwu/060/binary16_test.keel \
    tests/dwu/060/float16_builtins_test.keel

cd "$project"
echo "==> Checking binary16 test project"
"$compiler" check tests/binary16_test.keel
"$compiler" check tests/float16_builtins_test.keel

echo "==> Running binary16 conversion tests"
binary16_output="$("$compiler" test tests/binary16_test.keel)"
printf '%s\n' "$binary16_output"

echo "==> Running Float16Array, DataView, and Math tests"
builtins_output="$("$compiler" test tests/float16_builtins_test.keel)"
printf '%s\n' "$builtins_output"

echo "==> Running binary16 conversion tests (--sanitize=mem)"
"$compiler" test --sanitize=mem tests/binary16_test.keel

echo "==> Running Float16Array, DataView, and Math tests (--sanitize=mem)"
"$compiler" test --sanitize=mem tests/float16_builtins_test.keel

cd "$root"
echo "==> Checking patch whitespace"
git diff --check

after="$(git status --porcelain --untracked-files=all -- src/builtins/float16 tests/dwu/060)"
if [[ "$before" != "$after" ]]; then
    printf 'error: DWU 060 verification changed the scoped worktree\n' >&2
    diff <(printf '%s\n' "$before") <(printf '%s\n' "$after") >&2 || true
    exit 1
fi

passed="$(( $(printf '%s\n' "$binary16_output" | awk '/^\[PASS\]/ { count += 1 } END { print count + 0 }') + $(printf '%s\n' "$builtins_output" | awk '/^\[PASS\]/ { count += 1 } END { print count + 0 }') ))"
printf 'DWU 060 PASS (%d passed, 0 skipped)\n' "$passed"
