# TypeScript Erasure Position Mapping

Dependency-free TypeScript position primitives for mapping generated
JavaScript back to original TypeScript after type erasure. The implementation
supports plain Source Map v3 payloads, exact span tables, and a combined mapper
that prefers spans and falls back to source maps.

## Coordinate Contract

- Lines are **zero-based** everywhere in this module. Source Map v3 uses the
  same convention. Use `TextIndex.toDisplay()` or
  `TextIndex.fromDisplay()` at editor/CLI boundaries where lines and columns
  are one-based.
- Columns are **zero-based UTF-16 code-unit columns**, matching JavaScript
  string indexing and Source Map v3 generated/original columns.
- Offsets are absolute **UTF-16 code-unit offsets** into the relevant string.
  They are not Unicode scalar offsets or UTF-8 byte offsets.
- Astral characters occupy two UTF-16 code units and one Unicode scalar.
  `TextIndex.utf8ByteOffsetAt()` and `utf16OffsetAtByte()` convert explicitly
  between UTF-16 and UTF-8 offsets. Conversion rejects an offset that splits a
  surrogate pair or a UTF-8 scalar.
- LF, CRLF, and lone CR are recognized as line terminators. CRLF is one line
  break, not a blank line. Queries inside a CRLF pair normalize to the
  preceding line's content end so CR never becomes a phantom content column.

Example: in `const smile = "😀";` the closing quote has UTF-16 column `17`, while
the same position is UTF-8 byte offset `19`; the emoji contributes two UTF-16
units but four UTF-8 bytes.

## Source Map v3

`decodeMappings()` and `encodeMappings()` implement Base64 VLQ segment
encoding without a third-party source-map library. Their round trip preserves
generated lines, generated columns, original coordinates, source/name indexes,
unmapped one-field segments, and repeated generated columns.

`SourceMapPositionMapper` follows standard consumer semantics:

- Select the segment on the queried generated line with the greatest generated
  column less than or equal to the query.
- A one-field segment is an explicit unmapped barrier.
- Repeated columns select the last segment by default; pass
  `{ bias: "first" }` to select the first.
- Columns after the last segment reuse that segment. Columns before the first
  segment and lines without segments return `null`.
- The returned original line/column is the selected segment's position, not a
  query delta. Use a span table when exact intra-token shifts are required.

`sourcesContent` supplies original offsets automatically. Pass `sourceTexts`
to override embedded content.

```ts
import {
  SourceMapPositionMapper,
  TextIndex,
} from "./src/sourcemap/positions/index.ts";

const mapper = new SourceMapPositionMapper(sourceMapJson, {
  generatedText: generatedJs,
});
const original = mapper.originalPositionFor(0, 12);
const display = original === null ? null : TextIndex.toDisplay(original);
```

## Span Tables

`SpanTable` maps half-open generated ranges to half-open original ranges.
Non-empty ranges must have equal UTF-16 lengths. Zero-width generated ranges
are anchors for collapsed erasures and may cover a non-empty original range.
Exact duplicate ranges and repeated anchors are allowed; `bias` selects the
first or last candidate.

`SpanTable.fromErasures(originalLength, ranges)` builds a table from sorted,
non-overlapping original erasure ranges. It preserves copied ranges and emits
an anchor for every erased range, which makes multiple erased annotations and
fully erased interfaces explicit.

`SpanTablePositionMapper` accepts generated and original text and returns exact
generated/original line, UTF-16 column, and offset positions:

```ts
import {
  SpanTable,
  SpanTablePositionMapper,
} from "./src/sourcemap/positions/index.ts";

const table = SpanTable.fromErasures(originalTs.length, [
  { start: 11, end: 19 },
]);
const mapper = new SpanTablePositionMapper(table, {
  generatedText: generatedJs,
  originalText: originalTs,
});
const original = mapper.mapGeneratedPosition(0, 12);
```

At a collapse point containing both an erased anchor and the next copied
range, `bias: "last"` selects the following copy by default; `bias: "first"`
selects the erased anchor when it sorts first.

## Combined Mapper

`TypeErasurePositionMapper` accepts either or both mapping sources. It prefers
the exact span table by default and falls back to Source Map v3 when a span is
absent. Set `prefer: "source-map"` to reverse that order. Returned positions
include the generated/original coordinates, the original UTF-16 offset,
source index/name, and the path used.

Invalid and out-of-range generated positions return `null`. Low-level
`TextIndex` methods throw `RangeError` for invalid bounds; mapper APIs convert
those conditions to `null`.

## Tests

Run the focused acceptance suite from the repository root:

```bash
node --test tests/dwu/019/*.test.ts
```

The fixtures cover CRLF and LF erasures, astral Unicode, erased annotations
and interfaces, repeated segments, empty mappings, first/last bias, span
fallback, exact offsets, VLQ round trips, and out-of-range queries.
