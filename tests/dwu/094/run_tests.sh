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

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-094.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

project="$scratch/project"
mkdir -p "$project/src/builtins" "$project/tests"
cp -R "$root/src/builtins/date" "$project/src/builtins/date"
cp "$here/date_test.keel" "$project/tests/date_test.keel"

cat > "$project/keel.mod" <<'EOF'
{
    name: "dwu_date",
    version: "0.1.0",
    keel: "0.2.0",
    paths: ["src", "tests", "keel.mod"],
    capabilities: [],
}
EOF

cd "$root"
before="$(git status --porcelain --untracked-files=all -- src/builtins/date tests/dwu/094)"

echo "==> Checking formatting"
"$compiler" fmt --check \
    src/builtins/date/*.keel \
    tests/dwu/094/date_test.keel

cd "$project"
echo "==> Checking Date module"
"$compiler" check tests/date_test.keel

echo "==> Running Date acceptance tests"
"$compiler" run tests/date_test.keel

echo "==> Running Date acceptance tests (--sanitize=mem)"
"$compiler" run --sanitize=mem tests/date_test.keel

cd "$root"
after="$(git status --porcelain --untracked-files=all -- src/builtins/date tests/dwu/094)"
if [[ "$before" != "$after" ]]; then
    printf 'error: DWU 094 verification changed the scoped worktree\n' >&2
    diff <(printf '%s\n' "$before") <(printf '%s\n' "$after") >&2 || true
    exit 1
fi

echo "DWU 094 PASS"
