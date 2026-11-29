import assert from "node:assert/strict";
import { test } from "node:test";

import {
  composeEmissionMappings,
  emitSourceMap,
  emitSourceMapJson,
  type EmittedSourceMap,
  type EmitSourceMapOptions,
} from "../../../src/sourcemap/emit/index.ts";
import {
  decodeMappings,
  decodeSourceMap,
  encodeMappings,
  SourceMapError,
  SourceMapFormatError,
  SourceMapPositionMapper,
  SpanTable,
  spanTableMapperFromErasures,
  TextIndex,
  type ErasureRange,
  type MappingSegment,
} from "../../../src/sourcemap/positions/index.ts";

function applyErasures(
  original: string,
  erasures: readonly ErasureRange[],
): string {
  let output = "";
  let cursor = 0;
  for (const range of [...erasures].sort(
    (left, right) => left.start - right.start,
  )) {
    output += original.slice(cursor, range.start);
    cursor = range.end;
  }
  return output + original.slice(cursor);
}

function exactErasures(
  original: string,
  fragments: readonly string[],
): ErasureRange[] {
  let cursor = 0;
  return fragments.map((fragment) => {
    const start = original.indexOf(fragment, cursor);
    assert.notEqual(start, -1, `missing erasure fragment ${fragment}`);
    cursor = start + fragment.length;
    return { start, end: start + fragment.length };
  });
}

function mappedPosition(
  map: EmittedSourceMap,
  generated: string,
  generatedOffset: number,
): { line: number; column: number; offset: number } {
  const mapper = new SourceMapPositionMapper(map, {
    generatedText: generated,
  });
  const mapped = mapper.originalPositionForOffset(generatedOffset);
  assert.ok(mapped, `no mapping for generated offset ${generatedOffset}`);
  assert.notEqual(mapped.original.offset, null);
  return {
    line: mapped.original.line,
    column: mapped.original.column,
    offset: mapped.original.offset!,
  };
}

test("emits canonical v3 JSON and exact erased annotation positions", () => {
  const original = "const value: number = 1;";
  const erasures = exactErasures(original, [": number"]);
  const generated = applyErasures(original, erasures);
  const options: EmitSourceMapOptions = {
    generatedText: generated,
    originalText: original,
    erasures,
    file: "output.js",
    sourceName: "input.ts",
  };
  const map = emitSourceMap(options);

  assert.equal(map.version, 3);
  assert.equal(map.file, "output.js");
  assert.deepEqual(map.sources, ["input.ts"]);
  assert.deepEqual(map.sourcesContent, [original]);
  assert.deepEqual(map.names, []);
  assert.equal(
    encodeMappings(decodeMappings(map.mappings)),
    map.mappings,
  );
  assert.deepEqual(JSON.parse(map), {
    version: 3,
    file: "output.js",
    sources: ["input.ts"],
    sourcesContent: [original],
    names: [],
    mappings: map.mappings,
  });
  assert.equal(
    emitSourceMapJson(options),
    JSON.stringify(JSON.parse(map)),
  );

  const generatedEquals = generated.indexOf("=");
  const originalEquals = original.indexOf("=");
  assert.deepEqual(mappedPosition(map, generated, generatedEquals), {
    line: 0,
    column: originalEquals,
    offset: originalEquals,
  });

  const mapMapper = new SourceMapPositionMapper(map, {
    generatedText: generated,
  });
  const collapse = erasures[0].start;
  assert.equal(
    mapMapper.originalPositionForOffset(collapse, { bias: "first" })?.original
      .offset,
    original.indexOf(":"),
  );
  assert.equal(
    mapMapper.originalPositionForOffset(collapse)?.original.offset,
    erasures[0].end,
  );

  const composed = composeEmissionMappings(
    generated,
    original,
    erasures,
    options,
  );
  assert.equal(encodeMappings(composed), map.mappings);
});

test("maps interfaces, type aliases, generics, assertions, and parameter properties", () => {
  const original = [
    "interface Box<T> { value: T; }",
    "type Pair<U> = { left: U; right: U };",
    "class Holder {",
    "  constructor(public value: number) {}",
    "  read(): number { return this.value; }",
    "}",
    "const box = { value: 41 } as Box<number>;",
    "const pair: Pair<number> = { left: box.value, right: 1 };",
    "new Holder(pair.left + pair.right).read;",
    "",
  ].join("\n");
  const erasures = exactErasures(original, [
    "interface Box<T> { value: T; }\n",
    "type Pair<U> = { left: U; right: U };\n",
    "public ",
    ": number",
    ": number",
    " as Box<number>",
    ": Pair<number>",
  ]);
  const generated = applyErasures(original, erasures);
  const map = emitSourceMap({
    generatedText: generated,
    originalText: original,
    erasures,
    sourceName: "types.ts",
  });
  const mapper = new SourceMapPositionMapper(map, {
    generatedText: generated,
  });

  assert.match(generated, /class Holder/);
  assert.match(generated, /constructor\(value\)/);
  assert.match(generated, /read\(\)/);
  assert.match(generated, /const box = \{ value: 41 \};/);
  assert.match(generated, /const pair = \{ left: box\.value, right: 1 \};/);

  for (const fragment of [
    "class Holder",
    "constructor(",
    "read()",
    "const box",
    "const pair",
    "new Holder",
  ]) {
    const generatedOffset = generated.lastIndexOf(fragment);
    const originalOffset = original.lastIndexOf(fragment);
    assert.notEqual(generatedOffset, -1, fragment);
    assert.notEqual(originalOffset, -1, fragment);
    const expected = new TextIndex(original).positionAt(originalOffset);
    assert.deepEqual(
      mapper.originalPositionForOffset(generatedOffset)?.original,
      {
        line: expected.line,
        column: expected.column,
        offset: originalOffset,
        sourceIndex: 0,
        source: "types.ts",
        name: null,
      },
      fragment,
    );
  }
});

test("positional APIs accept TextIndex as the original text argument", () => {
  const original = "const value: number = 1;";
  const erasures = exactErasures(original, [": number"]);
  const generated = applyErasures(original, erasures);
  const options: EmitSourceMapOptions = {
    generatedText: generated,
    originalText: original,
    erasures,
    sourceName: "input.ts",
  };
  const fromOptions = emitSourceMap(options);
  const positional = emitSourceMap(
    new TextIndex(generated),
    new TextIndex(original),
    erasures,
    options,
  );
  assert.equal(positional.mappings, fromOptions.mappings);
  assert.deepEqual(positional.sources, fromOptions.sources);

  const composed = composeEmissionMappings(
    new TextIndex(generated),
    new TextIndex(original),
    erasures,
    options,
  );
  assert.equal(encodeMappings(composed), fromOptions.mappings);
});

test("maps multiline annotations and erased enum blocks", () => {
  const original = [
    "enum Direction { Up, Down }",
    "const value:",
    "  number = 1;",
    "interface Box<T> { value: T }",
    "const box = value as unknown as Box<number>;",
    "",
  ].join("\n");
  const erasures = exactErasures(original, [
    "enum Direction { Up, Down }",
    ":\n  number",
    "interface Box<T> { value: T }",
    " as unknown",
    " as Box<number>",
  ]);
  const generated = applyErasures(original, erasures);
  assert.equal(
    generated,
    "\nconst value = 1;\n\nconst box = value;\n",
  );
  const map = emitSourceMap({
    generatedText: generated,
    originalText: original,
    erasures,
    sourceName: "multiline.ts",
  });
  const mapper = new SourceMapPositionMapper(map, {
    generatedText: generated,
  });

  const valueOffset = generated.indexOf("const value");
  const originalValueOffset = original.indexOf("const value");
  const expectedValue = new TextIndex(original).positionAt(originalValueOffset);
  assert.deepEqual(mapper.originalPositionForOffset(valueOffset)?.original, {
    line: expectedValue.line,
    column: expectedValue.column,
    offset: originalValueOffset,
    sourceIndex: 0,
    source: "multiline.ts",
    name: null,
  });

  const boxOffset = generated.lastIndexOf("const box");
  const originalBoxOffset = original.lastIndexOf("const box");
  const expectedBox = new TextIndex(original).positionAt(originalBoxOffset);
  assert.deepEqual(mapper.originalPositionForOffset(boxOffset)?.original, {
    line: expectedBox.line,
    column: expectedBox.column,
    offset: originalBoxOffset,
    sourceIndex: 0,
    source: "multiline.ts",
    name: null,
  });
});

test("preserves CJK, accented Latin, astral UTF-16, and CRLF columns", () => {
  const original =
    'const café: string = "ok";\r\n' +
    'const 名称: string = "😀皮";\r\n' +
    "interface Gone<T> { value: T }\r\n" +
    "const answer = café as string;\r\n";
  const erasures = exactErasures(original, [
    ": string",
    ": string",
    "interface Gone<T> { value: T }",
    " as string",
  ]);
  const generated = applyErasures(original, erasures);
  assert.equal(
    generated,
    'const café = "ok";\r\nconst 名称 = "😀皮";\r\n\r\nconst answer = café;\r\n',
  );

  const map = emitSourceMap({
    generatedText: generated,
    originalText: original,
    erasures,
    sourceName: "unicode.ts",
  });
  const mapped = new SourceMapPositionMapper(map, {
    generatedText: generated,
  });
  const exact = spanTableMapperFromErasures(original, generated, erasures);
  const generatedIndex = new TextIndex(generated);

  for (let line = 0; line < generatedIndex.lineCount; line += 1) {
    for (let column = 0; column <= generatedIndex.lineLength(line); column += 1) {
      const expected = exact.mapGeneratedPosition(line, column);
      assert.ok(expected, `${line}:${column} has no exact span mapping`);
      assert.deepEqual(
        mapped.originalPositionFor(line, column),
        {
          line: expected.original.line,
          column: expected.original.column,
          offset: expected.original.offset,
          sourceIndex: 0,
          source: "unicode.ts",
          name: null,
        },
        `${line}:${column}`,
      );
    }
  }

  const emoji = generated.indexOf("😀");
  const afterEmoji = generated.indexOf('";', emoji) + 1;
  const expectedAfterEmoji = new TextIndex(original).positionAt(
    original.indexOf('";', original.indexOf("😀")) + 1,
  );
  assert.deepEqual(mappedPosition(map, generated, afterEmoji), {
    line: expectedAfterEmoji.line,
    column: expectedAfterEmoji.column,
    offset: expectedAfterEmoji.offset,
  });
});

test("composes an input source map in transformation order", () => {
  const intermediate = "const value: number = 1;\n";
  const erasures = exactErasures(intermediate, [": number"]);
  const generated = applyErasures(intermediate, erasures);
  const prefix = "// final header\n";
  const finalSource = prefix + intermediate;
  const finalIndex = new TextIndex(finalSource);
  const intermediateIndex = new TextIndex(intermediate);

  const inputSegments: MappingSegment[] = [];
  const valueOffset = intermediate.indexOf("value");
  for (let line = 0; line < intermediateIndex.lineCount; line += 1) {
    for (
      let column = 0;
      column <= intermediateIndex.lineLength(line);
      column += 1
    ) {
      const offset = intermediateIndex.offsetAt(line, column);
      const original = finalIndex.positionAt(prefix.length + offset);
      inputSegments.push({
        generatedLine: line,
        generatedColumn: column,
        sourceIndex: 0,
        originalLine: original.line,
        originalColumn: original.column,
        ...(offset === valueOffset ? { nameIndex: 0 } : {}),
      });
    }
  }
  const inputMap = {
    version: 3,
    file: "intermediate.js",
    sourceRoot: "/virtual",
    sources: ["final.ts"],
    sourcesContent: [finalSource],
    names: ["value"],
    mappings: encodeMappings(inputSegments),
  };

  const map = emitSourceMap({
    generatedText: generated,
    originalText: intermediate,
    erasures,
    sourceMap: inputMap,
  });
  assert.equal(map.sourceRoot, "/virtual");
  assert.deepEqual(map.sources, ["final.ts"]);
  assert.deepEqual(map.sourcesContent, [finalSource]);
  assert.deepEqual(map.names, ["value"]);

  const mapper = new SourceMapPositionMapper(map, {
    generatedText: generated,
  });
  for (const fragment of ["const", "value", "=", "1"]) {
    const generatedOffset = generated.indexOf(fragment);
    const intermediateOffset = intermediate.indexOf(fragment);
    const expected = finalIndex.positionAt(prefix.length + intermediateOffset);
    assert.deepEqual(
      mapper.originalPositionForOffset(generatedOffset)?.original,
      {
        line: expected.line,
        column: expected.column,
        offset: prefix.length + intermediateOffset,
        sourceIndex: 0,
        source: "final.ts",
        name: fragment === "value" ? "value" : null,
      },
      fragment,
    );
  }
});

test("sparse emission keeps span boundaries and dense emission is exact", () => {
  const original = "const a: number = 1;\nconst b: string = 2;\n";
  const erasures = exactErasures(original, [": number", ": string"]);
  const generated = applyErasures(original, erasures);
  const options = {
    generatedText: generated,
    originalText: original,
    erasures,
    sourceName: "sparse.ts",
  };
  const dense = emitSourceMap(options);
  const sparse = emitSourceMap({ ...options, dense: false });
  assert.ok(
    decodeMappings(sparse.mappings).length <
      decodeMappings(dense.mappings).length,
  );
  assert.equal(
    (() => {
      const result = new SourceMapPositionMapper(sparse, {
        generatedText: generated,
      }).originalPositionFor(1, 0);
      assert.ok(result);
      return result.offset;
    })(),
    original.indexOf("const b"),
  );
});

test("dense composition keeps unmapped barriers at repeated columns", () => {
  const original = "const a: number = 1;";
  const erasures = exactErasures(original, [": number"]);
  const generated = applyErasures(original, erasures);
  const inputMap = {
    version: 3 as const,
    sources: ["final.ts"],
    sourcesContent: ["const a: number = 1;\nconst a = 1;\n"],
    names: [],
    mappings: encodeMappings([
      {
        generatedLine: 0,
        generatedColumn: 0,
        sourceIndex: 0,
        originalLine: 0,
        originalColumn: 0,
      },
      {
        generatedLine: 0,
        generatedColumn: 7,
        sourceIndex: 0,
        originalLine: 1,
        originalColumn: 0,
      },
      { generatedLine: 0, generatedColumn: 15 },
      {
        generatedLine: 0,
        generatedColumn: 16,
        sourceIndex: 0,
        originalLine: 1,
        originalColumn: 1,
      },
    ]),
  };
  const map = emitSourceMap({
    generatedText: generated,
    originalText: original,
    erasures,
    sourceMap: inputMap,
  });
  const collapse = erasures[0].start;
  const atCollapse = decodeMappings(map.mappings).filter(
    (segment) =>
      segment.generatedLine === 0 && segment.generatedColumn === collapse,
  );
  assert.equal(atCollapse.length, 2);
  assert.notEqual(atCollapse[0].sourceIndex, undefined);
  assert.equal(atCollapse[1].sourceIndex, undefined);

  const mapper = new SourceMapPositionMapper(map, {
    generatedText: generated,
  });
  assert.notEqual(
    mapper.originalPositionForOffset(collapse, { bias: "first" }),
    null,
  );
  assert.equal(mapper.originalPositionForOffset(collapse), null);
});

test("sparse composition samples input-map transitions projected through spans", () => {
  const original = "abcd";
  const generated = "abcd";
  const inputMap = {
    version: 3 as const,
    sources: ["final.ts"],
    sourcesContent: ["0123456789"],
    names: [],
    mappings: encodeMappings([
      {
        generatedLine: 0,
        generatedColumn: 0,
        sourceIndex: 0,
        originalLine: 0,
        originalColumn: 0,
      },
      {
        generatedLine: 0,
        generatedColumn: 1,
        sourceIndex: 0,
        originalLine: 0,
        originalColumn: 1,
      },
      { generatedLine: 0, generatedColumn: 2 },
      {
        generatedLine: 0,
        generatedColumn: 3,
        sourceIndex: 0,
        originalLine: 0,
        originalColumn: 9,
      },
    ]),
  };
  const map = emitSourceMap({
    generatedText: generated,
    originalText: original,
    spans: [
      {
        generatedStart: 0,
        generatedEnd: 4,
        originalStart: 0,
        originalEnd: 4,
      },
    ],
    sourceMap: inputMap,
    dense: false,
  });
  const mapper = new SourceMapPositionMapper(map, {
    generatedText: generated,
  });
  assert.equal(mapper.originalPositionForOffset(2), null);
  assert.equal(mapper.originalPositionForOffset(3)?.original.column, 9);
});

test("rejects malformed and out-of-bounds span/source-map inputs", () => {
  assert.throws(
    () =>
      emitSourceMap({
        generatedText: "abc",
        originalText: "abcdef",
        spans: [
          {
            generatedStart: 0,
            generatedEnd: 4,
            originalStart: 0,
            originalEnd: 4,
          },
        ],
      }),
    SourceMapError,
  );
  assert.throws(
    () =>
      emitSourceMap({
        generatedText: "abc",
        originalText: "abc",
        spans: [
          {
            generatedStart: 0,
            generatedEnd: 2,
            originalStart: 0,
            originalEnd: 2,
          },
          {
            generatedStart: 1,
            generatedEnd: 3,
            originalStart: 1,
            originalEnd: 3,
          },
        ],
      }),
    /overlapping/,
  );
  assert.throws(
    () =>
      emitSourceMap({
        generatedText: "a",
        originalText: "ab",
        erasures: [{ start: 1, end: 3 }],
      }),
    /beyond/,
  );
  assert.throws(
    () =>
      emitSourceMap({
        generatedText: "a",
        originalText: "abc",
        erasures: [{ start: 1, end: 2 }],
      }),
    /erasure-derived span length/,
  );
  assert.throws(
    () =>
      emitSourceMap({
        generatedText: "abcd",
        originalText: "abc",
        erasures: [{ start: 1, end: 2 }],
      }),
    /erasure-derived span length/,
  );
  assert.throws(
    () =>
      emitSourceMap({
        generatedText: "a",
        originalText: "a",
        sourceMap: {
          version: 3,
          sources: [],
          names: [],
          mappings: "AA",
        },
      }),
    SourceMapFormatError,
  );
  assert.throws(
    () =>
      emitSourceMap({
        generatedText: "a",
        originalText: "a",
        sourceMap: {
          version: 3,
          sources: ["final.ts"],
          sourcesContent: ["a"],
          names: [],
          mappings: encodeMappings([
            {
              generatedLine: 0,
              generatedColumn: 2,
              sourceIndex: 0,
              originalLine: 0,
              originalColumn: 0,
            },
          ]),
        },
      }),
    /outside the addressed text/,
  );
  assert.throws(
    () =>
      emitSourceMap({
        generatedText: "ab",
        originalText: "ab",
        spans: [
          {
            generatedStart: 0,
            generatedEnd: 2,
            originalStart: 0,
            originalEnd: 2,
          },
        ],
        sourceMap: {
          version: 3,
          sources: ["final.ts"],
          sourcesContent: ["ab"],
          names: [],
          mappings: encodeMappings([
            {
              generatedLine: 0,
              generatedColumn: 3,
              sourceIndex: 0,
              originalLine: 0,
              originalColumn: 0,
            },
          ]),
        },
      }),
    /outside the addressed text/,
  );
  assert.throws(
    () =>
      emitSourceMap({
        generatedText: "a",
        originalText: "a",
        mappings: [
          {
            generatedLine: 1,
            generatedColumn: 0,
            sourceIndex: 0,
            originalLine: 0,
            originalColumn: 0,
          },
        ],
      }),
    /outside generatedText/,
  );
  assert.throws(
    () =>
      emitSourceMap({
        generatedText: "a",
        originalText: "a",
        spans: SpanTable.fromErasures(1, []),
        erasures: [],
      }),
    /either spans or erasures/,
  );
  const gapped = emitSourceMap({
    generatedText: "abc",
    originalText: "abc",
    spans: [
      {
        generatedStart: 0,
        generatedEnd: 1,
        originalStart: 0,
        originalEnd: 1,
      },
    ],
  });
  assert.ok(decodeMappings(gapped.mappings).length > 1);
  const barrier = new SourceMapPositionMapper(gapped, {
    generatedText: "abc",
  });
  assert.equal(barrier.originalPositionForOffset(0)?.original.offset, 0);
  assert.equal(barrier.originalPositionForOffset(1), null);
  assert.equal(
    decodeMappings(
      emitSourceMap({
        generatedText: "abc",
        originalText: "abc",
        spans: [
          {
            generatedStart: 0,
            generatedEnd: 1,
            originalStart: 0,
            originalEnd: 1,
          },
        ],
        includeUnmapped: false,
      }).mappings,
    ).length,
    1,
  );
});
