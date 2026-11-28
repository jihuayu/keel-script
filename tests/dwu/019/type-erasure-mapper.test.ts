import assert from "node:assert/strict";
import { test } from "node:test";

import {
  encodeMappings,
  SourceMapError,
  SpanTable,
  TypeErasurePositionMapper,
} from "../../../src/sourcemap/positions/index.ts";

function sourceMap(
  mappings: Parameters<typeof encodeMappings>[0],
  source: string,
): Record<string, unknown> {
  return {
    version: 3,
    sources: ["input.ts"],
    sourcesContent: [source],
    names: [],
    mappings: encodeMappings(mappings),
  };
}

test("TypeErasurePositionMapper prefers exact span offsets", () => {
  const original = "const value: number = 1;";
  const generated = "const value = 1;";
  const annotation = original.indexOf(": number");
  const spans = SpanTable.fromErasures(original.length, [
    { start: annotation, end: annotation + 8 },
  ]);
  const mapper = new TypeErasurePositionMapper({
    generatedText: generated,
    originalText: original,
    spans,
    sourceMap: sourceMap(
      [
        {
          generatedLine: 0,
          generatedColumn: 0,
          sourceIndex: 0,
          originalLine: 0,
          originalColumn: 0,
        },
      ],
      original,
    ),
  });

  const generatedEquals = generated.indexOf("=");
  const originalEquals = original.indexOf("=");
  assert.deepEqual(mapper.mapGeneratedOffset(generatedEquals), {
    generated: {
      line: 0,
      column: generatedEquals,
      offset: generatedEquals,
    },
    original: {
      line: 0,
      column: originalEquals,
      offset: originalEquals,
    },
    sourceIndex: 0,
    source: "input.ts",
    name: null,
    via: "span-table",
    spanIndex: mapper.spanMapper?.table.lookup(generatedEquals)?.spanIndex,
  });
});

test("TypeErasurePositionMapper prefers source maps when requested", () => {
  const original = "const value: number = 1;";
  const generated = "const value = 1;";
  const annotation = original.indexOf(": number");
  const mapper = new TypeErasurePositionMapper({
    generatedText: generated,
    originalText: original,
    spans: SpanTable.fromErasures(original.length, [
      { start: annotation, end: annotation + 8 },
    ]),
    sourceMap: sourceMap(
      [
        {
          generatedLine: 0,
          generatedColumn: 0,
          sourceIndex: 0,
          originalLine: 0,
          originalColumn: 0,
        },
      ],
      original,
    ),
    prefer: "source-map",
  });

  const mapped = mapper.mapGeneratedOffset(generated.indexOf("="));
  assert.equal(mapped?.via, "source-map");
  assert.equal(mapped?.original.offset, 0);
});

test("TypeErasurePositionMapper applies its default bias to both paths", () => {
  const mapper = new TypeErasurePositionMapper({
    generatedText: "\nconst value = 1;\n",
    originalText: "interface A {}\nconst value = 1;\n",
    sourceMap: {
      version: 3,
      sources: ["input.ts"],
      sourcesContent: ["interface A {}\nconst value = 1;\n"],
      names: [],
      mappings: ";AAAA,AACA",
    },
    prefer: "source-map",
    bias: "first",
  });

  assert.deepEqual(
    {
      line: mapper.mapGeneratedOffset(1)?.original.line,
      column: mapper.mapGeneratedOffset(1)?.original.column,
      offset: mapper.mapGeneratedOffset(1)?.original.offset,
    },
    { line: 0, column: 0, offset: 0 },
  );
});

test("TypeErasurePositionMapper falls back when spans have a gap", () => {
  const original = "abcdef";
  const generated = "abc";
  const mapper = new TypeErasurePositionMapper({
    generatedText: generated,
    originalText: original,
    spans: [
      {
        generatedStart: 0,
        generatedEnd: 3,
        originalStart: 0,
        originalEnd: 3,
      },
    ],
    sourceMap: sourceMap(
      [
        {
          generatedLine: 0,
          generatedColumn: 2,
          sourceIndex: 0,
          originalLine: 0,
          originalColumn: 4,
        },
      ],
      original,
    ),
  });

  assert.equal(mapper.mapGeneratedOffset(2)?.via, "span-table");
  assert.equal(mapper.mapGeneratedOffset(2)?.original.offset, 2);

  const gapMapper = new TypeErasurePositionMapper({
    generatedText: "abcg",
    originalText: original,
    spans: [
      {
        generatedStart: 0,
        generatedEnd: 3,
        originalStart: 0,
        originalEnd: 3,
      },
    ],
    sourceMap: sourceMap(
      [
        {
          generatedLine: 0,
          generatedColumn: 2,
          sourceIndex: 0,
          originalLine: 0,
          originalColumn: 4,
        },
      ],
      original,
    ),
  });
  assert.equal(gapMapper.mapGeneratedOffset(3)?.via, "source-map");
  assert.equal(gapMapper.mapGeneratedOffset(3)?.original.offset, 4);
});

test("TypeErasurePositionMapper supports span-only and map-only modes", () => {
  const spanOnly = new TypeErasurePositionMapper({
    generatedText: "a;b",
    originalText: "a: T;b",
    spans: SpanTable.fromErasures(6, [{ start: 1, end: 4 }]),
    sourceName: "sample.ts",
  });
  assert.deepEqual(spanOnly.mapGeneratedPosition(0, 1), {
    generated: { line: 0, column: 1, offset: 1 },
    original: { line: 0, column: 4, offset: 4 },
    sourceIndex: 0,
    source: "sample.ts",
    name: null,
    via: "span-table",
    spanIndex: spanOnly.spanMapper?.table.lookup(1)?.spanIndex,
  });

  const mapOnly = new TypeErasurePositionMapper({
    generatedText: "const x = 1;",
    originalText: "const x: number = 1;",
    sourceMap: sourceMap(
      [
        {
          generatedLine: 0,
          generatedColumn: 0,
          sourceIndex: 0,
          originalLine: 0,
          originalColumn: 0,
        },
      ],
      "const x: number = 1;",
    ),
  });
  assert.equal(
    mapOnly.mapGeneratedPosition(0, 8)?.original.offset,
    0,
  );
  assert.equal(mapOnly.mapGeneratedPosition(0, 8)?.via, "source-map");
});

test("TypeErasurePositionMapper falls back to spans for a source map with no sources", () => {
  const options = {
    generatedText: "x",
    originalText: "Tx",
    sourceMap: { version: 3, sources: [], mappings: "A" },
    prefer: "source-map" as const,
    sourceIndex: 2,
  };
  const spanFallback = new TypeErasurePositionMapper({
    ...options,
    spans: [{ generatedStart: 0, generatedEnd: 1, originalStart: 1, originalEnd: 2 }],
  });

  const mapped = spanFallback.mapGeneratedOffset(0);
  assert.equal(mapped?.via, "span-table");
  assert.equal(mapped?.sourceIndex, 2);
  assert.equal(mapped?.original.offset, 1);
  assert.equal(new TypeErasurePositionMapper(options).mapGeneratedOffset(0), null);
});

test("TypeErasurePositionMapper returns an explicit null for an unnamed mapped source", () => {
  const mapper = new TypeErasurePositionMapper({
    generatedText: "x",
    originalText: "Tx",
    sourceMap: { version: 3, sources: [null], mappings: "AAAC" },
  });

  const mapped = mapper.mapGeneratedOffset(0);
  assert.equal(mapped?.source, null);
  assert.equal(mapped?.sourceIndex, 0);
  assert.equal(mapped?.original.offset, 1);
});

test("TypeErasurePositionMapper applies sourceName only to the configured source", () => {
  const mapper = new TypeErasurePositionMapper({
    generatedText: "ax",
    originalText: "Tx",
    sourceIndex: 1,
    sourceName: "renamed.ts",
    sourceMap: {
      version: 3,
      sources: ["other.ts", "input.ts"],
      sourcesContent: ["a", null],
      mappings: "AAAA,CCAC",
    },
  });

  const other = mapper.mapGeneratedOffset(0);
  const configured = mapper.mapGeneratedOffset(1);
  assert.equal(other?.via, "source-map");
  assert.equal(other?.sourceIndex, 0);
  assert.equal(other?.source, "other.ts");
  assert.equal(configured?.via, "source-map");
  assert.equal(configured?.sourceIndex, 1);
  assert.equal(configured?.source, "renamed.ts");
});

test("TypeErasurePositionMapper validates inputs and out-of-range queries", () => {
  const original = "abc";
  const mapper = new TypeErasurePositionMapper({
    generatedText: "abc",
    originalText: original,
    spans: [],
  });

  assert.equal(mapper.mapGeneratedOffset(-1), null);
  assert.equal(mapper.mapGeneratedOffset(4), null);
  assert.equal(mapper.mapGeneratedPosition(-1, 0), null);
  assert.equal(mapper.mapGeneratedPosition(0, 4), null);
  assert.equal(mapper.mapGeneratedPosition(1, 0), null);

  assert.throws(
    () =>
      new TypeErasurePositionMapper({
        generatedText: "a",
        originalText: "a",
      }),
    SourceMapError,
  );
  assert.throws(
    () =>
      new TypeErasurePositionMapper({
        generatedText: "a",
        originalText: "a",
        spans: [],
        sourceIndex: -1,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      new TypeErasurePositionMapper({
        generatedText: "a",
        originalText: "a",
        sourceMap: {
          version: 3,
          sources: ["a.ts"],
          names: [],
          mappings: "",
        },
        sourceIndex: 1,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      new TypeErasurePositionMapper({
        generatedText: "a",
        originalText: "a",
        spans: [],
        prefer: "invalid" as "span-table",
      }),
    TypeError,
  );
});
