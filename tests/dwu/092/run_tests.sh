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

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-092.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

cd "$root"
before="$(git status --porcelain --untracked-files=all -- src/builtins/text_codec tests/dwu/092)"

echo "==> Checking formatting"
"$compiler" fmt --check \
    src/builtins/text_codec \
    tests/dwu/092/text_codec_test.keel

echo "==> Running text codec tests"
"$compiler" test tests/dwu/092/text_codec_test.keel

echo "==> Running text codec tests (--sanitize=mem)"
"$compiler" test --sanitize=mem tests/dwu/092/text_codec_test.keel

echo "==> Checking patch whitespace"
git diff --check

after="$(git status --porcelain --untracked-files=all -- src/builtins/text_codec tests/dwu/092)"
if [[ "$before" != "$after" ]]; then
    printf 'error: DWU 092 verification changed the scoped worktree\n' >&2
    diff <(printf '%s\n' "$before") <(printf '%s\n' "$after") >&2 || true
    exit 1
fi

echo "DWU 092 PASS"
