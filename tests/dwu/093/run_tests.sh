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

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-093.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

cd "$root"
before="$(git status --porcelain --untracked-files=all -- src/builtins/url tests/dwu/093)"

echo "==> Checking formatting"
"$compiler" fmt --check \
    src/builtins/url/url_encoding.keel \
    src/builtins/url/unicode_normalization.keel \
    src/builtins/url/unicode_normalization_data.keel \
    src/builtins/url/host.keel \
    src/builtins/url/search_params.keel \
    src/builtins/url/url.keel \
    tests/dwu/093/url_test.keel

echo "==> Running WHATWG URL conformance vectors"
"$compiler" test tests/dwu/093/url_test.keel

echo "==> Running WHATWG URL conformance vectors (--sanitize=mem)"
"$compiler" test --sanitize=mem tests/dwu/093/url_test.keel

echo "==> Checking whitespace"
git diff --check

after="$(git status --porcelain --untracked-files=all -- src/builtins/url tests/dwu/093)"
if [[ "$before" != "$after" ]]; then
    printf 'error: DWU 093 verification changed the scoped worktree\n' >&2
    diff <(printf '%s\n' "$before") <(printf '%s\n' "$after") >&2 || true
    exit 1
fi

echo "DWU 093 PASS"
