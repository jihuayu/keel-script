import assert from "node:assert/strict";
import { test } from "node:test";

import {
  decodeMappings,
  decodeSourceMap,
  encodeMappings,
  isMappedMappingSegment,
  parseSourceMap,
  SourceMapFormatError,
  type MappingSegment,
} from "../../../src/sourcemap/positions/index.ts";

test("Source Map v3 decoder handles empty mappings", () => {
  assert.deepEqual(decodeMappings(""), []);
  const map = decodeSourceMap({
    version: 3,
    sources: ["input.ts"],
    names: [],
    mappings: "",
  });
  assert.deepEqual(map.segments, []);
});

test("Source Map v3 decoder reads mapped, unmapped, and named segments", () => {
  const segments: MappingSegment[] = [
    {
      generatedLine: 0,
      generatedColumn: 0,
      sourceIndex: 0,
      originalLine: 0,
      originalColumn: 0,
    },
    {
      generatedLine: 0,
      generatedColumn: 4,
      sourceIndex: 0,
      originalLine: 0,
      originalColumn: 10,
      nameIndex: 0,
    },
    {
      generatedLine: 1,
      generatedColumn: 0,
      sourceIndex: 1,
      originalLine: 2,
      originalColumn: 3,
    },
    { generatedLine: 2, generatedColumn: 1 },
  ];
  const mappings = encodeMappings(segments);
  assert.deepEqual(decodeMappings(mappings), segments);
  assert.equal(isMappedMappingSegment(segments[0]), true);
  assert.equal(isMappedMappingSegment(segments[3]), false);
});

test("Source Map v3 encoding resets generated columns but not original state", () => {
  const mappings = encodeMappings([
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
      sourceIndex: 1,
      originalLine: 2,
      originalColumn: 4,
    },
    {
      generatedLine: 1,
      generatedColumn: 5,
      sourceIndex: 1,
      originalLine: 3,
      originalColumn: 1,
    },
  ]);

  assert.deepEqual(decodeMappings(mappings), [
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
      sourceIndex: 1,
      originalLine: 2,
      originalColumn: 4,
    },
    {
      generatedLine: 1,
      generatedColumn: 5,
      sourceIndex: 1,
      originalLine: 3,
      originalColumn: 1,
    },
  ]);
});

test("Source Map v3 decoder preserves repeated generated columns", () => {
  const mappings = "AAAA,AACA";
  const segments = decodeMappings(mappings);
  assert.deepEqual(segments, [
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
      originalColumn: 0,
    },
  ]);
  assert.deepEqual(decodeMappings(encodeMappings(segments)), segments);
});

test("Source Map v3 decoder applies descending column deltas in wire order", () => {
  const segments = decodeMappings("EAAA,DAAC");
  assert.deepEqual(
    segments.map(({ generatedColumn, originalColumn }) => [generatedColumn, originalColumn]),
    [[2, 0], [1, 1]],
  );
  assert.throws(() => decodeMappings("CAAA,FAAC"), /negative generated column/);
  assert.throws(() => decodeMappings("AAAD"), /negative original column/);
});

test("Source Map v3 decoder accepts canonical inline mappings", () => {
  assert.deepEqual(decodeMappings("AAAA"), [
    {
      generatedLine: 0,
      generatedColumn: 0,
      sourceIndex: 0,
      originalLine: 0,
      originalColumn: 0,
    },
  ]);
  assert.deepEqual(decodeMappings("AACA"), [
    {
      generatedLine: 0,
      generatedColumn: 0,
      sourceIndex: 0,
      originalLine: 1,
      originalColumn: 0,
    },
  ]);
});

test("Source Map v3 parser normalizes JSON and preserves source metadata", () => {
  const source = "const value: string = 'ok';";
  const map = parseSourceMap(
    JSON.stringify({
      version: 3,
      file: "output.js",
      sourceRoot: "/workspace",
      sources: [null, "input.ts"],
      sourcesContent: [null, source],
      names: ["value"],
      mappings: "ACAAA",
    }),
  );

  assert.deepEqual(map, {
    version: 3,
    file: "output.js",
    sourceRoot: "/workspace",
    sources: [null, "input.ts"],
    sourcesContent: [null, source],
    names: ["value"],
    mappings: "ACAAA",
  });
});

test("Source Map v3 rejects malformed fields and references", () => {
  assert.throws(() => parseSourceMap("[]"), SourceMapFormatError);
  assert.throws(() => parseSourceMap("{"), SourceMapFormatError);
  assert.throws(
    () => parseSourceMap({ version: 3, sources: [null, 1], mappings: "" }),
    /sources must be an array/,
  );
  assert.throws(
    () =>
      parseSourceMap({
        version: 2,
        sources: [],
        mappings: "",
      }),
    SourceMapFormatError,
  );
  assert.throws(
    () =>
      parseSourceMap({
        version: 3,
        sources: [],
        names: [],
        mappings: "AA",
      }),
    /2 fields/,
  );
  assert.throws(
    () =>
      parseSourceMap({
        version: 3,
        sources: [],
        names: [],
        mappings: "ACAA",
      }),
    /source index/,
  );
  assert.throws(
    () =>
      parseSourceMap({
        version: 3,
        sources: [],
        names: [],
        mappings: "AAAAAA",
      }),
    /6 fields/,
  );
  assert.throws(
    () =>
      parseSourceMap({
        version: 3,
        sources: ["a.ts"],
        names: [],
        mappings: "AAAAA",
      }),
    /name index/,
  );
  assert.throws(
    () =>
      parseSourceMap({
        version: 3,
        sources: ["a.ts"],
        names: [],
        sourcesContent: [],
        mappings: "",
      }),
    /sourcesContent length/,
  );
  assert.throws(
    () =>
      parseSourceMap({
        version: 3,
        sources: ["a.ts"],
        names: [],
        mappings: "!",
      }),
    SourceMapFormatError,
  );
  assert.throws(
    () =>
      parseSourceMap({
        version: 3,
        sources: ["a.ts"],
        names: [],
        mappings: "AAAA,,AAAA",
      }),
    /empty segment/,
  );
  assert.throws(
    () =>
      parseSourceMap({
        version: 3,
        sources: ["a.ts"],
        names: [],
        mappings: "AADA",
      }),
    /negative original line/,
  );
  assert.throws(
    () =>
      parseSourceMap({
        version: 3,
        sources: ["a.ts"],
        names: [],
        sections: [],
      } as unknown),
    /sections/,
  );
});

test("Source Map v3 round-trips a multi-line map", () => {
  const segments: MappingSegment[] = [
    {
      generatedLine: 0,
      generatedColumn: 0,
      sourceIndex: 0,
      originalLine: 0,
      originalColumn: 0,
    },
    {
      generatedLine: 0,
      generatedColumn: 2,
      sourceIndex: 0,
      originalLine: 0,
      originalColumn: 7,
    },
    { generatedLine: 1, generatedColumn: 0 },
    {
      generatedLine: 2,
      generatedColumn: 3,
      sourceIndex: 1,
      originalLine: 4,
      originalColumn: 5,
      nameIndex: 1,
    },
  ];
  const decoded = decodeMappings(encodeMappings(segments));
  assert.deepEqual(decoded, segments);
  assert.deepEqual(
    decodeMappings(encodeMappings(decoded)),
    segments,
  );
});
