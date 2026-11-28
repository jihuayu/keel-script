# KBC1 golden fixture

`golden_basic.kbc` is the canonical KBC1 encoding of a two-function module.
`golden_basic.hex` is the same artifact in lowercase hexadecimal for review
and byte-level diagnostics.

- Source URI: `file:///tests/dwu/018/golden/main.kov`
- Source text: `fn main() { return 42 }\n`
- Source SHA-256: `494ee380a05346da4070e7bf4e31f0f00955235bbd4dce37657bf4847e328ae5`
- Limits: stack 16, locals 8, constants 8, instructions 16, recursion 4,
  memory 1048576 bytes
- Constants: `42`, `1.5`, `"kovar"`, `undefined`, `null`, `true`
- Functions: `main` followed by `helper`

The fixture contains seven zero padding bytes after the source section and
ends exactly at the aligned code-section end, so it exercises both canonical
zero-fill and final file-size checks.
