#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
KEELC="${KEELC:-keelc}"

if ! command -v "$KEELC" >/dev/null 2>&1 && [[ ! -x "$KEELC" ]]; then
  echo "error: keelc binary not found (set KEELC=/path/to/keelc or add keelc to PATH)" >&2
  exit 1
fi

cd "$ROOT_DIR"

echo "==> Running x.script & x.script.ts acceptance suite"
"$KEELC" run tests/fixtures/x_script_demo.keel

echo "==> Running x.script & x.script.ts acceptance suite (--sanitize=mem)"
"$KEELC" run --sanitize=mem tests/fixtures/x_script_demo.keel

echo "==> Running Test262 runner unit tests"
node --test scripts/test262_runner.test.mjs

echo "==> Running focused conformance and runtime leak checks (--sanitize=mem)"
"$KEELC" run --sanitize=mem tests/fixtures/x_script_conformance_test.keel
