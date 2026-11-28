import assert from "node:assert/strict";
import { test } from "node:test";

import {
  encodeMappings,
  SourceMapError,
  SourceMapPositionMapper,
  type MappingSegment,
} from "../../../src/sourcemap/positions/index.ts";

function sourceMap(
  segments: readonly MappingSegment[],
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    version: 3,
    sources: ["input.ts"],
    names: [],
    mappings: encodeMappings(segments),
    ...overrides,
  };
}

test("SourceMapPositionMapper maps generated coordinates and offsets", () => {
  const generated = 'const value = "x";';
  const source = 'const value: string = "x";';
  const mapper = new SourceMapPositionMapper(
    sourceMap(
      [
        {
          generatedLine: 0,
          generatedColumn: 0,
          sourceIndex: 0,
          originalLine: 0,
          originalColumn: 0,
        },
        {
          generatedLine: 0,
          generatedColumn: 12,
          sourceIndex: 0,
          originalLine: 0,
          originalColumn: 20,
        },
      ],
      { sourcesContent: [source] },
    ),
    { generatedText: generated },
  );

  assert.deepEqual(mapper.originalPositionFor(0, 12), {
    line: 0,
    column: 20,
    offset: 20,
    sourceIndex: 0,
    source: "input.ts",
    name: null,
  });
  assert.deepEqual(mapper.originalPositionForOffset(12), {
    generated: { line: 0, column: 12, offset: 12 },
    original: {
      line: 0,
      column: 20,
      offset: 20,
      sourceIndex: 0,
      source: "input.ts",
      name: null,
    },
  });
  assert.deepEqual(mapper.mapGeneratedPosition(0, 0), {
    generated: { line: 0, column: 0, offset: 0 },
    original: {
      line: 0,
      column: 0,
      offset: 0,
      sourceIndex: 0,
      source: "input.ts",
      name: null,
    },
  });
});

test("SourceMapPositionMapper uses greatest-lower-bound segments", () => {
  const mapper = new SourceMapPositionMapper(
    sourceMap([
      {
        generatedLine: 0,
        generatedColumn: 5,
        sourceIndex: 0,
        originalLine: 2,
        originalColumn: 3,
      },
      {
        generatedLine: 0,
        generatedColumn: 9,
        sourceIndex: 0,
        originalLine: 2,
        originalColumn: 7,
      },
    ]),
  );

  assert.equal(mapper.originalPositionFor(0, 4), null);
  assert.equal(mapper.originalPositionFor(0, 5)?.column, 3);
  assert.equal(mapper.originalPositionFor(0, 8)?.column, 3);
  assert.equal(mapper.originalPositionFor(0, 9)?.column, 7);
  assert.equal(mapper.originalPositionFor(0, 999)?.column, 7);
});

test("SourceMapPositionMapper honors repeated segments and bias", () => {
  const mapper = new SourceMapPositionMapper(
    sourceMap([
      {
        generatedLine: 0,
        generatedColumn: 0,
        sourceIndex: 0,
        originalLine: 0,
        originalColumn: 0,
      },
      {
        generatedLine: 0,
        generatedColumn: 0,
        sourceIndex: 0,
        originalLine: 1,
        originalColumn: 2,
      },
    ]),
    { generatedText: "x" },
  );

  assert.equal(mapper.originalPositionFor(0, 0)?.line, 1);
  assert.equal(
    mapper.originalPositionFor(0, 0, { bias: "first" })?.line,
    0,
  );
  assert.equal(
    mapper.originalPositionForOffset(0, { bias: "first" })?.original.column,
    0,
  );
});

test("SourceMapPositionMapper sorts descending columns without reordering ties", () => {
  const mapper = new SourceMapPositionMapper(
    sourceMap([], { mappings: "EAAA,DAAC,CAAC" }),
  );

  assert.equal(mapper.originalPositionFor(0, 0), null);
  assert.equal(mapper.originalPositionFor(0, 1)?.column, 1);
  assert.equal(mapper.originalPositionFor(0, 2)?.column, 2);
  assert.equal(mapper.originalPositionFor(0, 2, { bias: "first" })?.column, 0);
});

test("SourceMapPositionMapper retains unmapped barriers", () => {
  const mapper = new SourceMapPositionMapper(
    sourceMap([
      {
        generatedLine: 0,
        generatedColumn: 0,
        sourceIndex: 0,
        originalLine: 0,
        originalColumn: 0,
      },
      { generatedLine: 0, generatedColumn: 5 },
      {
        generatedLine: 1,
        generatedColumn: 0,
        sourceIndex: 0,
        originalLine: 3,
        originalColumn: 1,
      },
    ]),
  );

  assert.equal(mapper.originalPositionFor(0, 4)?.line, 0);
  assert.equal(mapper.originalPositionFor(0, 5), null);
  assert.equal(mapper.originalPositionFor(0, 100), null);
  assert.equal(mapper.segmentFor(0, 5)?.sourceIndex, undefined);
  assert.equal(mapper.originalPositionFor(1, 0)?.line, 3);
});

test("SourceMapPositionMapper reports names and multiple sources", () => {
  const mapper = new SourceMapPositionMapper({
    version: 3,
    sources: ["a.ts", "b.ts"],
    names: ["renamed", "other"],
    mappings: encodeMappings([
      {
        generatedLine: 0,
        generatedColumn: 0,
        sourceIndex: 1,
        originalLine: 4,
        originalColumn: 2,
        nameIndex: 0,
      },
    ]),
  });

  assert.deepEqual(mapper.originalPositionFor(0, 0), {
    line: 4,
    column: 2,
    offset: null,
    sourceIndex: 1,
    source: "b.ts",
    name: "renamed",
  });
});

test("SourceMapPositionMapper preserves null source names and source indexes", () => {
  const mapper = new SourceMapPositionMapper({
    version: 3,
    sources: [null, "named.ts"],
    sourcesContent: ["a", "xb"],
    mappings: "AAAA,CCAC",
  });

  assert.deepEqual(mapper.originalPositionFor(0, 0), {
    line: 0,
    column: 0,
    offset: 0,
    sourceIndex: 0,
    source: null,
    name: null,
  });
  assert.deepEqual(mapper.originalPositionFor(0, 1), {
    line: 0,
    column: 1,
    offset: 1,
    sourceIndex: 1,
    source: "named.ts",
    name: null,
  });
});

test("SourceMapPositionMapper returns null for out-of-range queries", () => {
  const mapper = new SourceMapPositionMapper(
    sourceMap([
      {
        generatedLine: 0,
        generatedColumn: 0,
        sourceIndex: 0,
        originalLine: 0,
        originalColumn: 0,
      },
    ]),
    { generatedText: "x" },
  );

  assert.equal(mapper.originalPositionFor(-1, 0), null);
  assert.equal(mapper.originalPositionFor(0, -1), null);
  assert.equal(mapper.originalPositionFor(0, 0.5), null);
  assert.equal(mapper.originalPositionFor(1, 0), null);
  assert.equal(mapper.originalPositionFor(0, 2), null);
  assert.equal(mapper.originalPositionForOffset(-1), null);
  assert.equal(mapper.originalPositionForOffset(2), null);
  assert.equal(mapper.mapGeneratedPosition(1, 0), null);
  assert.equal(mapper.mapGeneratedPosition(0, 2), null);
});

test("SourceMapPositionMapper handles CRLF generated text", () => {
  const generated = "const a = 1;\r\nconst b = 2;\r\n";
  const source =
    "const a: number = 1;\r\ninterface Unused {}\r\nconst b: number = 2;\r\n";
  const mapper = new SourceMapPositionMapper(
    sourceMap(
      [
        {
          generatedLine: 0,
          generatedColumn: 0,
          sourceIndex: 0,
          originalLine: 0,
          originalColumn: 0,
        },
        {
          generatedLine: 1,
          generatedColumn: 0,
          sourceIndex: 0,
          originalLine: 2,
          originalColumn: 0,
        },
      ],
      { sourcesContent: [source] },
    ),
    { generatedText: generated },
  );

  const generatedSecondLine = generated.indexOf("const b");
  const mapped = mapper.originalPositionForOffset(generatedSecondLine);
  assert.deepEqual(mapped, {
    generated: { line: 1, column: 0, offset: generatedSecondLine },
    original: {
      line: 2,
      column: 0,
      offset: source.indexOf("const b"),
      sourceIndex: 0,
      source: "input.ts",
      name: null,
    },
  });
  assert.equal(source.indexOf("const b"), source.length - "const b: number = 2;\r\n".length);
});

test("SourceMapPositionMapper uses UTF-16 columns around astral characters", () => {
  const generated = 'const s = "😀"; const n = 1;';
  const source = 'const s: string = "😀"; const n: number = 1;';
  const generatedSecond = generated.indexOf("const n");
  const sourceSecond = source.indexOf("const n");
  const mapper = new SourceMapPositionMapper(
    sourceMap(
      [
        {
          generatedLine: 0,
          generatedColumn: 0,
          sourceIndex: 0,
          originalLine: 0,
          originalColumn: 0,
        },
        {
          generatedLine: 0,
          generatedColumn: generatedSecond,
          sourceIndex: 0,
          originalLine: 0,
          originalColumn: sourceSecond,
        },
      ],
      { sourcesContent: [source] },
    ),
    { generatedText: generated },
  );

  assert.equal(generated.length, 28);
  assert.equal(source.length, 44);
  assert.equal(generatedSecond, 16);
  assert.equal(sourceSecond, 24);
  assert.equal([...generated.slice(0, generatedSecond)].length, 15);
  assert.equal([...source.slice(0, sourceSecond)].length, 23);
  const mapped = mapper.originalPositionForOffset(generatedSecond);
  assert.equal(mapped?.generated.column, 16);
  assert.equal(mapped?.original.column, 24);
  assert.equal(mapped?.original.offset, 24);
});

test("SourceMapPositionMapper uses supplied source text and handles bad columns", () => {
  const mapper = new SourceMapPositionMapper(
    sourceMap([
      {
        generatedLine: 0,
        generatedColumn: 0,
        sourceIndex: 0,
        originalLine: 0,
        originalColumn: 99,
      },
    ]),
    { sourceTexts: ["abc"] },
  );

  assert.deepEqual(mapper.originalPositionFor(0, 0), {
    line: 0,
    column: 99,
    offset: null,
    sourceIndex: 0,
    source: "input.ts",
    name: null,
  });
});

test("SourceMapPositionMapper requires generated text for offset queries", () => {
  const mapper = new SourceMapPositionMapper(
    sourceMap([
      {
        generatedLine: 0,
        generatedColumn: 0,
        sourceIndex: 0,
        originalLine: 0,
        originalColumn: 0,
      },
    ]),
  );

  assert.throws(() => mapper.originalPositionForOffset(0), SourceMapError);
  assert.throws(() => mapper.mapGeneratedPosition(0, 0), SourceMapError);
});
