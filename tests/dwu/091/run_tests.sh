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

if [[ ! -x "$compiler" ]]; then
    if command -v "$compiler" >/dev/null 2>&1; then
        compiler="$(command -v "$compiler")"
    else
        printf 'error: compiler is not executable: %s\n' "$compiler" >&2
        exit 1
    fi
fi

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-091.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

reference_std=""
if [[ -n "${KEEL_UNICODE16_STDLIB:-}" &&
    -f "$KEEL_UNICODE16_STDLIB/unicode/properties/properties.keel" ]]; then
    reference_std="$KEEL_UNICODE16_STDLIB"
elif [[ -n "${KEEL_UNICODE16_REPO:-}" &&
    -f "$KEEL_UNICODE16_REPO/std/unicode/properties/properties.keel" ]]; then
    reference_std="$KEEL_UNICODE16_REPO/std"
elif [[ -f /tmp/keel-wt-w3-038/std/unicode/properties/properties.keel ]]; then
    reference_std=/tmp/keel-wt-w3-038/std
fi

if [[ ! -f "$root/std/unicode/properties/properties.keel" ]]; then
    if [[ -z "$reference_std" ]]; then
        printf 'error: std.unicode.properties is unavailable\n' >&2
        printf 'set KEEL_UNICODE16_STDLIB or KEEL_UNICODE16_REPO\n' >&2
        exit 1
    fi
    mkdir -p "$scratch/tool/bin"
    cp "$compiler" "$scratch/tool/bin/keelc"
    ln -s "$reference_std" "$scratch/tool/std"
    compiler="$scratch/tool/bin/keelc"
fi

cd "$root"
before="$(git status --porcelain --untracked-files=all -- src/regexp/v_sets tests/dwu/091)"

echo "==> Checking formatting"
"$compiler" fmt --check \
    src/regexp/v_sets \
    tests/dwu/091/v_sets_test.keel

echo "==> Running /v class-set tests"
"$compiler" test tests/dwu/091/v_sets_test.keel

echo "==> Running /v class-set tests (--sanitize=mem)"
"$compiler" test --sanitize=mem tests/dwu/091/v_sets_test.keel

after="$(git status --porcelain --untracked-files=all -- src/regexp/v_sets tests/dwu/091)"
if [[ "$before" != "$after" ]]; then
    printf 'error: DWU 091 verification changed the scoped worktree\n' >&2
    diff <(printf '%s\n' "$before") <(printf '%s\n' "$after") >&2 || true
    exit 1
fi

echo "DWU 091 PASS"
