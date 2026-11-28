import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SourceMapFormatError,
  SpanTable,
  SpanTablePositionMapper,
  spanTableMapperFromErasures,
  type SpanMapping,
} from "../../../src/sourcemap/positions/index.ts";

function applyErasures(
  original: string,
  erasures: ReadonlyArray<{ start: number; end: number }>,
): string {
  let output = "";
  let cursor = 0;
  for (const range of [...erasures].sort((left, right) => left.start - right.start)) {
    output += original.slice(cursor, range.start);
    cursor = range.end;
  }
  return output + original.slice(cursor);
}

test("SpanTable maps copied ranges with exact offsets", () => {
  const table = new SpanTable([
    {
      generatedStart: 0,
      generatedEnd: 5,
      originalStart: 10,
      originalEnd: 15,
    },
    {
      generatedStart: 8,
      generatedEnd: 12,
      originalStart: 30,
      originalEnd: 34,
    },
  ]);

  assert.deepEqual(table.lookup(0), {
    span: table.spans[0],
    spanIndex: 0,
    generatedOffset: 0,
    originalOffset: 10,
  });
  assert.equal(table.lookup(3)?.originalOffset, 13);
  assert.equal(table.lookup(5), null);
  assert.equal(table.lookup(8)?.originalOffset, 30);
  assert.equal(table.lookup(12)?.originalOffset, 34);
  assert.equal(table.lookup(13), null);
});

test("SpanTable resolves repeated exact ranges with bias", () => {
  const table = new SpanTable([
    {
      generatedStart: 0,
      generatedEnd: 2,
      originalStart: 0,
      originalEnd: 2,
      label: "first",
    },
    {
      generatedStart: 0,
      generatedEnd: 2,
      originalStart: 10,
      originalEnd: 12,
      label: "second",
    },
  ]);

  assert.equal(table.lookup(1)?.span.label, "second");
  assert.equal(table.lookup(1, { bias: "first" })?.span.label, "first");
  assert.equal(table.lookup(1)?.originalOffset, 11);
});

test("SpanTable reports indexes in its normalized sorted spans", () => {
  const later = { generatedStart: 2, generatedEnd: 4, originalStart: 8, originalEnd: 10 };
  const first = { generatedStart: 0, generatedEnd: 2, originalStart: 0, originalEnd: 2 };
  const last = { generatedStart: 0, generatedEnd: 2, originalStart: 4, originalEnd: 6 };
  const table = new SpanTable([later, first, last]);

  assert.deepEqual(table.spans, [first, last, later]);
  assert.equal(table.lookup(1, { bias: "first" })?.spanIndex, 0);
  assert.equal(table.lookup(1)?.spanIndex, 1);
  assert.equal(table.lookup(2)?.spanIndex, 2);
  assert.equal(table.lookup(4)?.spanIndex, 2);
});

test("SpanTable resolves repeated and nested zero-width anchors", () => {
  const table = new SpanTable([
    {
      generatedStart: 0,
      generatedEnd: 2,
      originalStart: 0,
      originalEnd: 2,
    },
    {
      generatedStart: 1,
      generatedEnd: 1,
      originalStart: 20,
      originalEnd: 30,
      label: "erase-a",
    },
    {
      generatedStart: 1,
      generatedEnd: 1,
      originalStart: 40,
      originalEnd: 50,
      label: "erase-b",
    },
  ]);

  assert.equal(table.lookup(1)?.originalOffset, 40);
  assert.equal(table.lookup(1, { bias: "first" })?.originalOffset, 20);
});

test("SpanTable prefers a following copy over a collapsed erasure anchor", () => {
  const table = SpanTable.fromErasures(13, [{ start: 0, end: 4 }]);
  assert.equal(table.lookup(0)?.span.label, "copy");
  assert.equal(table.lookup(0)?.originalOffset, 4);
  assert.equal(table.lookup(0, { bias: "first" })?.span.label, "erased");
  assert.equal(table.lookup(0, { bias: "first" })?.originalOffset, 0);
});

test("SpanTable maps end-of-file and fully erased texts", () => {
  const eof = new SpanTable([
    {
      generatedStart: 0,
      generatedEnd: 2,
      originalStart: 5,
      originalEnd: 7,
    },
  ]);
  assert.equal(eof.lookup(2)?.originalOffset, 7);

  const erased = SpanTable.fromErasures(5, [{ start: 0, end: 5 }]);
  assert.equal(erased.generatedLength, 0);
  assert.equal(erased.lookup(0)?.originalOffset, 0);
  assert.equal(erased.lookup(0)?.span.label, "erased");
});

test("SpanTable.fromErasures creates multiple anchors and copies", () => {
  const original = "a: T;b: U;c";
  const erasures = [
    { start: 1, end: 4 },
    { start: 6, end: 9 },
  ];
  const generated = applyErasures(original, erasures);
  assert.equal(generated, "a;b;c");

  const table = SpanTable.fromErasures(original.length, erasures);
  assert.deepEqual(
    table.spans.map((span) => [
      span.generatedStart,
      span.generatedEnd,
      span.originalStart,
      span.originalEnd,
      span.label,
    ]),
    [
      [0, 1, 0, 1, "copy"],
      [1, 1, 1, 4, "erased"],
      [1, 3, 4, 6, "copy"],
      [3, 3, 6, 9, "erased"],
      [3, 5, 9, 11, "copy"],
    ],
  );
  assert.equal(table.lookup(1)?.originalOffset, 4);
  assert.equal(table.lookup(2)?.originalOffset, 5);
  assert.equal(table.lookup(3)?.originalOffset, 9);
  assert.equal(table.lookup(3, { bias: "first" })?.originalOffset, 6);
});

test("SpanTable rejects malformed and overlapping ranges", () => {
  const mapping = (values: Partial<SpanMapping>): SpanMapping => ({
    generatedStart: 0,
    generatedEnd: 2,
    originalStart: 0,
    originalEnd: 2,
    ...values,
  });

  assert.throws(
    () =>
      new SpanTable([
        mapping({ generatedEnd: 3, originalEnd: 2 }),
      ]),
    SourceMapFormatError,
  );
  assert.throws(
    () => new SpanTable([mapping({ generatedStart: -1 })]),
    SourceMapFormatError,
  );
  assert.throws(
    () =>
      new SpanTable([
        mapping({}),
        mapping({ generatedStart: 1, generatedEnd: 3, originalStart: 10, originalEnd: 12 }),
      ]),
    /overlapping/,
  );
  assert.throws(
    () => SpanTable.fromErasures(3, [{ start: 1, end: 3 }, { start: 2, end: 3 }]),
    /overlap/,
  );
  assert.throws(
    () => SpanTable.fromErasures(0, [{ start: 0, end: 1 }]),
    /beyond/,
  );
});

test("SpanTablePositionMapper handles CRLF and astral offsets", () => {
  const original =
    'const smile: string = "😀";\r\ninterface Gone {}\r\nsmile;\r\n';
  const erasures = [
    { start: original.indexOf(": string"), end: original.indexOf(": string") + 8 },
    { start: original.indexOf("interface Gone {}"), end: original.indexOf("interface Gone {}") + 17 },
  ];
  const generated = applyErasures(original, erasures);
  assert.equal(
    generated,
    'const smile = "😀";\r\n\r\nsmile;\r\n',
  );

  const mapper = spanTableMapperFromErasures(original, generated, erasures);
  const generatedSmile = generated.lastIndexOf("smile");
  const mapped = mapper.mapGeneratedOffset(generatedSmile);
  assert.equal(mapped?.generated.line, 2);
  assert.equal(mapped?.generated.column, 0);
  assert.equal(mapped?.original.line, 2);
  assert.equal(mapped?.original.column, 0);
  assert.equal(mapped?.original.offset, original.lastIndexOf("smile"));

  const semicolon = generated.indexOf(";");
  const semicolonMapped = mapper.mapGeneratedOffset(semicolon);
  assert.equal(semicolonMapped?.original.offset, original.indexOf(";"));

  assert.equal(
    mapper.mapGeneratedPosition(0, 0)?.original.offset,
    0,
  );
  assert.equal(
    mapper.mapGeneratedPosition(1, 0)?.original.offset,
    original.indexOf("interface") + "interface Gone {}".length,
  );
  assert.equal(
    mapper.mapGeneratedPosition(1, 0, { bias: "first" })?.original.offset,
    original.indexOf("interface"),
  );
  assert.equal(
    mapper.mapGeneratedPosition(3, 0)?.original.offset,
    original.length,
  );
  assert.equal(mapper.mapGeneratedPosition(4, 0), null);
});

test("SpanTablePositionMapper selects repeated anchors and validates bounds", () => {
  const mapper = new SpanTablePositionMapper(
    [
      {
        generatedStart: 0,
        generatedEnd: 0,
        originalStart: 1,
        originalEnd: 2,
        label: "first",
      },
      {
        generatedStart: 0,
        generatedEnd: 0,
        originalStart: 3,
        originalEnd: 4,
        label: "last",
      },
    ],
    {
      generatedText: "",
      originalText: "abcd",
    },
  );

  assert.equal(mapper.mapGeneratedOffset(0)?.original.offset, 3);
  assert.equal(
    mapper.mapGeneratedOffset(0, { bias: "first" })?.original.offset,
    1,
  );
  assert.equal(mapper.mapGeneratedOffset(1), null);
  assert.equal(mapper.mapGeneratedPosition(0, 1), null);
  assert.throws(
    () =>
      new SpanTablePositionMapper(
        [
          {
            generatedStart: 0,
            generatedEnd: 2,
            originalStart: 0,
            originalEnd: 2,
          },
        ],
        { generatedText: "x", originalText: "xy" },
      ),
    SourceMapFormatError,
  );
});

test("SpanTablePositionMapper only includes copied endpoints at text EOF", () => {
  const spans = [
    { generatedStart: 0, generatedEnd: 2, originalStart: 1, originalEnd: 3 },
  ];
  const options = { generatedText: "xyz", originalText: "wxyz" };
  const raw = new SpanTablePositionMapper(spans, options);
  const prebuilt = new SpanTablePositionMapper(new SpanTable(spans), options);
  const atEof = new SpanTablePositionMapper(spans, { ...options, generatedText: "xy" });

  assert.equal(raw.table.generatedLength, 3);
  assert.equal(raw.table.originalLength, 4);
  for (const mapper of [raw, prebuilt]) {
    assert.equal(mapper.mapGeneratedOffset(1)?.original.offset, 2);
    assert.equal(mapper.mapGeneratedOffset(2), null);
    assert.equal(mapper.mapGeneratedOffset(3), null);
  }
  assert.equal(atEof.mapGeneratedOffset(2)?.original.offset, 3);
});

test("SpanTablePositionMapper preserves an original offset inside CRLF", () => {
  const mapper = new SpanTablePositionMapper(
    [{ generatedStart: 0, generatedEnd: 2, originalStart: 1, originalEnd: 3 }],
    { generatedText: "xy", originalText: "a\r\nb" },
  );

  assert.deepEqual(
    mapper.mapGeneratedOffset(1)?.original,
    { line: 0, column: 1, offset: 2 },
  );
});
