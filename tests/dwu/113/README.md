# DWU 113: unified RegExp `u`/`v` grammar gate

Run from the repository root:

```sh
bash tests/dwu/113/run_tests.sh
```

Compiler resolution is:

1. `KEELC`, when set;
2. `$ROOT/build/keelc`;
3. `/Users/jihuayu/code/keel/build/keelc`;
4. `keelc` on `PATH`.

The runner creates a private Keel project containing
`regexp.grammar_gate`, the read-only `regexp.property_escape` and
`regexp.v_sets` dependencies, and the pinned Unicode 16.0.0
`std.unicode.properties` package. Set `UNICODE_PROPERTIES_DIR` if the SDK
package is not found through the standard fallbacks.

Coverage includes:

- legacy/`u`/`v` flag selection, `uv` rejection, duplicate and unknown flags;
- Annex B versus strict early errors, groups, captures, named references,
  backreferences, and quantifiers;
- `property_escape` aliases, General_Category, Script, Script_Extensions,
  binary properties, and all seven properties of strings;
- `v_sets` nested classes, `&&`, `--`, `\q{...}`, negated-string rejection,
  and `\P{...}` string-property rejection;
- `u` complement-then-fold versus `v` fold-then-complement under `/i`;
- exact Unicode 16.0.0 SDK version/SHA-256 and FNV-1a metadata parity; and
- regular plus `--sanitize=mem` reruns of DWU 090, DWU 091, and DWU 113 with
  zero skipped tests.
