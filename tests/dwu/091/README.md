# DWU 091 RegExp `/v` Class Sets

This suite covers the standalone `regexp.v_sets` implementation under
`src/regexp/v_sets`.

## Run

```sh
bash tests/dwu/091/run_tests.sh
```

Compiler resolution is:

1. `KEELC`, when set;
2. `$ROOT/build/keelc`;
3. `/Users/jihuayu/code/keel/build/keelc`;
4. `keelc` on `PATH`.

The implementation imports `std.unicode.properties` for Unicode 16.0.0
code-point ranges, aliases, and properties of strings. The runner tries the
compiler's normal library resolution first. If the compiler cannot resolve
the package, the runner retries with the reference tree at
`/tmp/keel-wt-w3-038`. Set `KEEL_UNICODE16_STDLIB` (a standard-library
directory) or `KEEL_UNICODE16_REPO` (a repository root) to select a different
fallback.

The runner creates a private scratch directory, uses it for the compiler
cache and temporary files, and removes it on exit. It also verifies that the
scoped worktree is unchanged by the test run.

## Coverage

- Sorted, disjoint range and sorted, deduplicated string normalization.
- Union, intersection, subtraction, and complement over
  `U+0000..U+10FFFF`.
- Nested classes, implicit union, `[^...]`, `&&`, and `--`.
- Rejection of mixed unparenthesized operators and range operands.
- `\q{...}` disjunctions, including empty and multi-code-point strings.
- `ClassSetSyntaxCharacter` and reserved-double-punctuator escaping.
- Unicode escapes, surrogate-pair escapes, control escapes, and ranges.
- Unicode 16 `General_Category`, `Script`, `Script_Extensions`, binary
  properties, and all seven properties of strings.
- Rejection of negated string classes and complemented properties of strings.
- Unicode 16 simple case folding, `/iv` canonicalization, and closure.
