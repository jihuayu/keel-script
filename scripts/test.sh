#!/usr/bin/env bash
set -euo pipefail

KOVAR_BIN="${KOVAR_BIN:-kovar}"
if [[ "$KOVAR_BIN" == */* && "$KOVAR_BIN" != /* ]]; then
  KOVAR_BIN="$PWD/$KOVAR_BIN"
fi

if ! command -v "$KOVAR_BIN" >/dev/null 2>&1 && [[ ! -x "$KOVAR_BIN" ]]; then
  echo "error: kovar binary not found (set KOVAR_BIN=/path/to/kovar or add kovar to PATH)" >&2
  exit 1
fi

export KOVAR_BIN
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

RUN_FILES=(
  tests/fixtures/x_script_demo.kova
  tests/fixtures/x_script_conformance_test.kova
  tests/fixtures/x_script_polyglot_host_test.kova
  tests/fixtures/x_script_security_stress.kova
  examples/rule_engine_host/main.kova
)

echo "==> Running x.script & x.script.ts acceptance suite"
for file in "${RUN_FILES[@]}"; do
  "$KOVAR_BIN" run "$file"
done

echo "==> Running x.script & x.script.ts acceptance suite (--sanitize=mem)"
for file in "${RUN_FILES[@]}"; do
  "$KOVAR_BIN" run --sanitize=mem "$file"
done

echo "==> Running Test262 runner unit tests"
node --test scripts/test262_runner.test.mjs

echo "==> Verifying onlyStrict prelude ordering"
strict_first_line="$(
  "$KOVAR_BIN" run tools/kovar_script_eval.kova -- --print-composed --strict \
    --harness tests/test262/harness/assert.js \
    --harness tests/test262/harness/sta.js \
    tests/test262/cases/core-ts7/flags/only-strict-harness-body-directive.js |
    sed -n '1p'
)"
if [[ "$strict_first_line" != '"use strict";' ]]; then
  echo "error: onlyStrict composed source must start with a strict directive" >&2
  exit 1
fi

echo "==> Running strict Test262 conformance suite"
node scripts/test262_runner.mjs --strict
