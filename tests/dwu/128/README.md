# DWU-128: TypeScript location emission and parity

This acceptance suite covers:

- canonical Source Map v3 JSON and Base64 VLQ emission;
- composition through type-erasure spans and input source maps;
- erased interfaces, aliases, generics, assertions, parameter properties,
  multiline annotations, CRLF, CJK, accented Latin, and astral characters;
- malformed and out-of-bounds span/source-map rejection;
- direct and `FrozenIsland` runtime parity for thrown locations and stacks;
- exact compile-diagnostic parity between direct compilation and artifact
  generation;
- multi-file stack frames.

Run:

```bash
KEEL_BIN=/path/to/keelc bash tests/dwu/128/run_tests.sh
```

The runner composes an isolated Keel project, checks the location suite, and
runs it in both normal and `--sanitize=mem` modes. Each location scenario
executes the same source directly and through a KPB1 `FrozenIsland`.
