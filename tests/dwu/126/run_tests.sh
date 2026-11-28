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

cd "$root"

echo "==> Checking formatting"
"$compiler" fmt --check \
    src/builtins/weak_refs \
    tests/dwu/126

echo "==> Checking weak-reference builtin suites"
"$compiler" check tests/dwu/126/weak_ref_test.keel
"$compiler" check tests/dwu/126/finalization_registry_test.keel

run_suite() {
    local label="$1"
    shift
    local output
    if ! output="$("$@" 2>&1)"; then
        printf '%s\n' "$output" >&2
        return 1
    fi
    printf '%s\n' "$output"

    local passed
    local skipped
    passed="$(printf '%s\n' "$output" | grep -c '^\[PASS\]' || true)"
    skipped="$(printf '%s\n' "$output" | grep -c '\[SKIP\]' || true)"
    if [[ "$passed" -eq 0 || "$skipped" -ne 0 ]]; then
        printf 'error: %s suite reported %s passed and %s skipped\n' \
            "$label" "$passed" "$skipped" >&2
        return 1
    fi
    printf '==> %s: %s passed, 0 skipped\n' "$label" "$passed"
}

for suite in \
    weak_ref_test.keel \
    finalization_registry_test.keel
do
    echo "==> Running $suite"
    run_suite "$suite" "$compiler" test "tests/dwu/126/$suite"
done

for suite in \
    weak_ref_test.keel \
    finalization_registry_test.keel
do
    echo "==> Running $suite (--sanitize=mem)"
    run_suite "$suite sanitized" \
        "$compiler" test --sanitize=mem "tests/dwu/126/$suite"
done

echo "==> Checking whitespace"
git diff --check -- src/builtins/weak_refs tests/dwu/126

echo "DWU 126 PASS"
