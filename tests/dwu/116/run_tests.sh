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

if [[ "$compiler" != /* && "$compiler" == */* ]]; then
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

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-116.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

project="$scratch/project"
mkdir -p "$project/src/builtins" "$project/tests"
cp -R "$root/src/builtins/temporal" "$project/src/builtins/temporal"
cp "$here/temporal_test.keel" "$project/tests/temporal_test.keel"
cp "$here/zoned_arithmetic_test.keel" "$project/tests/zoned_arithmetic_test.keel"

cat > "$project/keel.mod" <<'EOF'
{
    name: "dwu_temporal",
    version: "0.1.0",
    keel: "0.2.0",
    paths: ["src", "tests", "keel.mod"],
    capabilities: [],
}
EOF

cd "$root"
before="$(git status --porcelain --untracked-files=all -- src/builtins/temporal tests/dwu/116)"

echo "==> Checking formatting"
"$compiler" fmt --check \
    src/builtins/temporal/date_math.keel \
    src/builtins/temporal/timezone.keel \
    src/builtins/temporal/temporal.keel \
    tests/dwu/116/temporal_test.keel \
    tests/dwu/116/zoned_arithmetic_test.keel

cd "$project"
test_files=(tests/temporal_test.keel tests/zoned_arithmetic_test.keel)
for file in "${test_files[@]}"; do
    echo "==> Checking $file"
    "$compiler" check "$file"
done

for file in "${test_files[@]}"; do
    echo "==> Running $file"
    "$compiler" run "$file"
done

for file in "${test_files[@]}"; do
    echo "==> Running $file (--sanitize=mem)"
    "$compiler" run --sanitize=mem "$file"
done

cd "$root"
echo "==> Checking for whitespace errors"
git diff --check

after="$(git status --porcelain --untracked-files=all -- src/builtins/temporal tests/dwu/116)"
if [[ "$before" != "$after" ]]; then
    printf 'error: DWU 116 verification changed the scoped worktree\n' >&2
    diff <(printf '%s\n' "$before") <(printf '%s\n' "$after") >&2 || true
    exit 1
fi

echo "DWU 116 PASS"
