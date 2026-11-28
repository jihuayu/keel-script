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

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-117.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

project="$scratch/project"
mkdir -p "$project/src/builtins" "$project/tests"
cp -R "$root/src/builtins/structured_clone" "$project/src/builtins/structured_clone"
cp "$here/structured_clone_test.keel" "$project/tests/structured_clone_test.keel"

cat > "$project/keel.mod" <<'EOF'
{
    name: "dwu_structured_clone",
    version: "0.1.0",
    keel: "0.2.0",
    paths: ["src", "tests", "keel.mod"],
    capabilities: [],
}
EOF

cd "$root"
before="$(git status --porcelain --untracked-files=all -- src/builtins/structured_clone tests/dwu/117)"

echo "==> Checking formatting"
"$compiler" fmt --check \
    src/builtins/structured_clone/structured_clone.keel \
    tests/dwu/117/structured_clone_test.keel

cd "$project"
echo "==> Checking structured clone module"
"$compiler" check tests/structured_clone_test.keel

echo "==> Running structured clone tests"
"$compiler" test tests/structured_clone_test.keel

echo "==> Running structured clone tests (--sanitize=mem)"
"$compiler" test --sanitize=mem tests/structured_clone_test.keel

cd "$root"
after="$(git status --porcelain --untracked-files=all -- src/builtins/structured_clone tests/dwu/117)"
if [[ "$before" != "$after" ]]; then
    printf 'error: DWU 117 verification changed the scoped worktree\n' >&2
    diff <(printf '%s\n' "$before") <(printf '%s\n' "$after") >&2 || true
    exit 1
fi

echo "DWU 117 PASS"
