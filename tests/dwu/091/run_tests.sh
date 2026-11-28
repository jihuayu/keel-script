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
if [[ "$compiler" != /* ]]; then
    compiler="$PWD/$compiler"
fi

scratch="$(mktemp -d "${TMPDIR:-/tmp}/kscript-dwu-091.XXXXXX")"
cleanup() {
    rm -rf -- "$scratch"
}
trap cleanup EXIT HUP INT TERM

export TMPDIR="$scratch/tmp"
mkdir -p "$TMPDIR"

invocation_dir="$PWD"
cd "$root"
before="$(git status --porcelain --untracked-files=all -- src/regexp/v_sets tests/dwu/091)"
test_file=tests/dwu/091/v_sets_test.keel

echo "==> Checking formatting"
"$compiler" fmt --check src/regexp/v_sets "$test_file"

echo "==> Running /v class-set tests"
if "$compiler" test "$test_file" 2>"$scratch/test.stderr"; then
    cat "$scratch/test.stderr" >&2
else
    status=$?
    if [[ $(<"$scratch/test.stderr") != *'cannot resolve imported module `std.unicode.properties`'* ]]; then
        cat "$scratch/test.stderr" >&2
        exit "$status"
    fi

    reference_std="$(
        cd "$invocation_dir"
        if [[ -n "${KEEL_UNICODE16_STDLIB:-}" &&
            -f "$KEEL_UNICODE16_STDLIB/unicode/properties/properties.keel" ]]; then
            cd "$KEEL_UNICODE16_STDLIB" && pwd -P
        elif [[ -n "${KEEL_UNICODE16_REPO:-}" &&
            -f "$KEEL_UNICODE16_REPO/std/unicode/properties/properties.keel" ]]; then
            cd "$KEEL_UNICODE16_REPO/std" && pwd -P
        elif [[ -f /tmp/keel-wt-w3-038/std/unicode/properties/properties.keel ]]; then
            printf '%s\n' /tmp/keel-wt-w3-038/std
        fi
    )"
    if [[ -z "$reference_std" ]]; then
        cat "$scratch/test.stderr" >&2
        printf 'set KEEL_UNICODE16_STDLIB or KEEL_UNICODE16_REPO\n' >&2
        exit "$status"
    fi

    echo "==> Retrying with Unicode standard library at $reference_std"
    mkdir -p "$scratch/tool/bin"
    cp "$compiler" "$scratch/tool/bin/keelc"
    ln -s "$reference_std" "$scratch/tool/std"
    compiler="$scratch/tool/bin/keelc"
    "$compiler" test "$test_file"
fi

echo "==> Running /v class-set tests (--sanitize=mem)"
"$compiler" test --sanitize=mem "$test_file"

after="$(git status --porcelain --untracked-files=all -- src/regexp/v_sets tests/dwu/091)"
if [[ "$before" != "$after" ]]; then
    printf 'error: DWU 091 verification changed the scoped worktree\n' >&2
    diff <(printf '%s\n' "$before") <(printf '%s\n' "$after") >&2 || true
    exit 1
fi

echo "DWU 091 PASS"
