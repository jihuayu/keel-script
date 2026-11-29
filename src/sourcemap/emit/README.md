# Source Map Emission

`src/sourcemap/emit` composes exact generated-to-original mappings and writes a
canonical Source Map v3 payload.

```ts
import { emitSourceMap } from "./src/sourcemap/emit/index.ts";

const generated = "const value = 1;";
const original = "const value: number = 1;";
const map = emitSourceMap({
  generatedText: generated,
  originalText: original,
  erasures: [{ start: 11, end: 19 }],
  sourceName: "input.ts",
  file: "output.js",
});
```

`emitSourceMap` accepts either an options object or positional
`(generatedText, originalText, spans, options)` arguments. The returned object
has the normal Source Map v3 fields, `toJSON()`, and a `toString()` that returns
compact JSON, so both `map.mappings` and `JSON.parse(map)` work.

## Composition

Positions are composed in transformation order:

1. `spans` maps `generatedText` to `originalText`.
2. `sourceMap` (or `inputSourceMap`) maps `originalText` to its final origin.

If no span table is supplied, `sourceMap` directly maps `generatedText`. The
output preserves input sources, names, `sourceRoot`, and `sourcesContent`.
Repeated columns retain every span candidate, including collapsed erasure
anchors; consumers can therefore choose first/last bias without losing the
unmapped boundary.

Dense emission is the default: every generated UTF-16 column receives a
segment, making offset lookups exact inside copied spans. Set
`dense: false` to emit only line starts, span boundaries, and EOF. Set
`includeUnmapped: false` to omit one-field barrier segments for positions that
cannot be composed.

All spans and source-map payloads are validated through
`src/sourcemap/positions` before serialization. Out-of-range spans, partial
maps, invalid source/name indexes, and malformed VLQ data fail deterministically
instead of producing a partially valid map.
