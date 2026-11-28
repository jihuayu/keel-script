# DWU 090: RegExp property escapes

Run from the repository root:

```sh
bash tests/dwu/090/run_tests.sh
```

The runner builds a temporary Keel project containing this branch's
`src/regexp/property_escape` package and the pinned Unicode 16.0.0
`std.unicode.properties` dependency. It then verifies formatting, compiles the
suite, and runs it normally and under `--sanitize=mem`.

If the Unicode package is not at `/tmp/keel-wt-w3-038/std/unicode/properties`,
set `UNICODE_PROPERTIES_DIR` to a checkout containing `properties.keel` and
`tables.keel`.

Coverage includes:

- strict alias resolution and structured parse failures;
- General_Category, Script, Script_Extensions, and binary properties;
- non-BMP values and Unicode 16 additions such as Garay, Gurung Khema,
  Todhri, Tulu-Tigalari, and Emoji 16;
- exact complement partitioning and class union/intersection/subtraction;
- Unicode simple case-fold closure under the `i` flag; and
- `v`-mode properties of strings, including `RGI_Emoji` sequence matching.
