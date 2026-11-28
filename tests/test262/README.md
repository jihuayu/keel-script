# Curated Test262 Subset

This directory contains a Test262-format conformance corpus for `x.script.ts`.
It is intentionally small and high-signal: cases are organized by edition and
cover both implemented behavior and known gaps.

## Layout

- `harness/assert.js` and `harness/sta.js` provide the standard assertion,
  `Test262Error`, `$ERROR`, and `$DONOTEVALUATE` helpers.
- `cases/es2023`, `cases/es2024`, `cases/es2025`, and `cases/es2026` cover the
  corresponding ECMAScript editions.
- `cases/core-ts7` covers mature language behavior and TypeScript 7.0 type
  stripping.
- Files and directories beginning with `_` are fixtures and are not discovered
  as test cases.

## Expected Gaps

Known unsupported behavior is not hidden or marked as passing. Such a case is
written as a normal positive test and annotated with:

```js
// kovar-expected-gap: precise reason observed in the current runtime
```

The runner reports the case as `GAP` while preserving the real failing
diagnostic. A case marked as a gap that starts passing is reported as
`UNEXPECTED PASS` and fails `--strict`. Only evaluator execution failures are
eligible for `GAP`; missing metadata or harness files, spawn errors, timeouts,
and evaluator infrastructure exits remain `FAIL`.

## Running

```bash
KOVAR_BIN=/path/to/kovar node scripts/test262_runner.mjs --strict
KOVAR_BIN=/path/to/kovar node scripts/test262_runner.mjs \
  --markdown-out docs/es2023-2026-compatibility-matrix.md
```

To run an upstream `tc39/test262` checkout, point the runner at the repository
root or its `test/` directory:

```bash
KOVAR_BIN=/path/to/kovar node scripts/test262_runner.mjs \
  --test262-dir /path/to/test262 --filter Array.prototype.toSorted
```

The runner loads `harness/assert.js`, `harness/sta.js`, and every `includes`
entry from each case's YAML frontmatter, except for `raw` tests, which run
without harness files or preambles. `onlyStrict` tests always start with a
`"use strict";` directive before any harness file, even when the test body
already contains one, while `noStrict` tests run without one. Negative tests are
validated by exact error phase and type; parse failures must exit `2`, while
resolution and runtime failures must exit `1` and report the expected phase and
error name.
