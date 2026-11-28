import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  decodeMappings,
  encodeMappings,
  SourceMapPositionMapper,
  SpanTable,
  SpanTablePositionMapper,
  TextIndex,
  TypeErasurePositionMapper,
  utf16OffsetToUtf8ByteOffset,
  utf8ByteOffsetToUtf16Offset,
  type PositionBias,
  type SpanMapping,
} from "../../../src/sourcemap/positions/index.ts";

interface ExpectedOriginal {
  readonly line: number;
  readonly column: number;
  readonly offset: number;
}

interface ExpectedUnified extends ExpectedOriginal {
  readonly via: "span-table" | "source-map";
}

interface GoldenQuery {
  readonly name: string;
  readonly generated?: { readonly line: number; readonly column: number };
  readonly generatedOffset?: number;
  readonly bias?: PositionBias;
  readonly span?: ExpectedOriginal | null;
  readonly sourceMap?: ExpectedOriginal | null;
  readonly unified?: ExpectedUnified;
  readonly unifiedSourceMap?: ExpectedUnified;
}

interface GoldenFixture {
  readonly description: string;
  readonly originalText: string;
  readonly generatedText: string;
  readonly erasures?: ReadonlyArray<{ readonly start: number; readonly end: number }>;
  readonly spans?: readonly SpanMapping[];
  readonly sourceMap?: Record<string, unknown>;
  readonly sourceIndex?: number;
  readonly sourceName?: string;
  readonly queries: readonly GoldenQuery[];
  readonly utf8Checks?: ReadonlyArray<{
    readonly name: string;
    readonly text: "generated" | "original";
    readonly utf16Offset: number;
    readonly utf8ByteOffset: number;
  }>;
  readonly outOfRange?: ReadonlyArray<{
    readonly name: string;
    readonly generated?: { readonly line: number; readonly column: number };
    readonly generatedOffset?: number;
  }>;
}

function applyErasures(
  original: string,
  erasures: ReadonlyArray<{ readonly start: number; readonly end: number }>,
): string {
  let output = "";
  let cursor = 0;
  for (const range of [...erasures].sort((left, right) => left.start - right.start)) {
    output += original.slice(cursor, range.start);
    cursor = range.end;
  }
  return output + original.slice(cursor);
}

function expectedPosition(actual: ExpectedOriginal | null | undefined): ExpectedOriginal {
  assert.ok(actual, "expected a mapped position");
  return {
    line: actual.line,
    column: actual.column,
    offset: actual.offset,
  };
}

function expectedUnified(actual: ExpectedUnified | null | undefined): ExpectedUnified {
  assert.ok(actual, "expected a unified mapped position");
  return {
    via: actual.via,
    line: actual.line,
    column: actual.column,
    offset: actual.offset,
  };
}

const fixtureDirectory = new URL("./fixtures/", import.meta.url);
const fixtureFiles = readdirSync(fixtureDirectory)
  .filter((file) => file.endsWith(".json"))
  .sort();

for (const fixtureFile of fixtureFiles) {
  const fixture = JSON.parse(
    readFileSync(new URL(fixtureFile, fixtureDirectory), "utf8"),
  ) as GoldenFixture;

  test(`golden ${fixtureFile}: ${fixture.description}`, () => {
    const originalIndex = new TextIndex(fixture.originalText);
    const generatedIndex = new TextIndex(fixture.generatedText);
    if (fixture.erasures !== undefined) {
      assert.equal(
        applyErasures(fixture.originalText, fixture.erasures),
        fixture.generatedText,
        "fixture generated text must equal the original with erasures applied",
      );
    }

    const table =
      fixture.erasures !== undefined
        ? SpanTable.fromErasures(fixture.originalText.length, fixture.erasures)
        : fixture.spans !== undefined
          ? new SpanTable(fixture.spans, {
              generatedLength: fixture.generatedText.length,
              originalLength: fixture.originalText.length,
            })
          : null;
    const spanMapper =
      table === null
        ? null
        : new SpanTablePositionMapper(table, {
            generatedText: generatedIndex,
            originalText: originalIndex,
          });
    const sourceMapMapper =
      fixture.sourceMap === undefined
        ? null
        : new SourceMapPositionMapper(fixture.sourceMap, {
            generatedText: generatedIndex,
          });
    const sourceIndex = fixture.sourceIndex ?? 0;
    const unified = new TypeErasurePositionMapper({
      generatedText: generatedIndex,
      originalText: originalIndex,
      sourceIndex,
      ...(fixture.sourceMap === undefined ? {} : { sourceMap: fixture.sourceMap }),
      ...(table === null ? {} : { spans: table }),
      ...(fixture.sourceName === undefined ? {} : { sourceName: fixture.sourceName }),
    });
    const unifiedSourceMap =
      fixture.sourceMap === undefined
        ? null
        : new TypeErasurePositionMapper({
            generatedText: generatedIndex,
            originalText: originalIndex,
            sourceIndex,
            sourceMap: fixture.sourceMap,
            ...(table === null ? {} : { spans: table }),
            prefer: "source-map",
          });

    if (fixture.sourceMap !== undefined) {
      const mappings = fixture.sourceMap.mappings;
      assert.equal(typeof mappings, "string");
      assert.equal(
        encodeMappings(decodeMappings(mappings as string)),
        mappings,
        "golden mappings must round-trip",
      );
    }

    for (const check of fixture.utf8Checks ?? []) {
      const text =
        check.text === "generated"
          ? fixture.generatedText
          : fixture.originalText;
      assert.equal(
        utf16OffsetToUtf8ByteOffset(text, check.utf16Offset),
        check.utf8ByteOffset,
        check.name,
      );
      assert.equal(
        utf8ByteOffsetToUtf16Offset(text, check.utf8ByteOffset),
        check.utf16Offset,
        check.name,
      );
    }

    for (const query of fixture.queries) {
      const biasOptions = query.bias === undefined ? {} : { bias: query.bias };
      const generatedOffset =
        query.generatedOffset ??
        generatedIndex.offsetAt(query.generated!.line, query.generated!.column);

      if ("span" in query) {
        const actual =
          query.generatedOffset !== undefined
            ? spanMapper?.mapGeneratedOffset(generatedOffset, biasOptions)
            : spanMapper?.mapGeneratedPosition(
                query.generated!.line,
                query.generated!.column,
                biasOptions,
              );
        if (query.span === null) {
          assert.equal(actual ?? null, null, query.name);
        } else {
          assert.deepEqual(expectedPosition(actual?.original), query.span, query.name);
        }
      }

      if ("sourceMap" in query) {
        const actual = query.generatedOffset !== undefined
          ? sourceMapMapper?.originalPositionForOffset(
              generatedOffset,
              biasOptions,
            )?.original
          : sourceMapMapper?.originalPositionFor(
              query.generated!.line,
              query.generated!.column,
              biasOptions,
            );
        if (query.sourceMap === null) {
          assert.equal(actual ?? null, null, query.name);
        } else {
          const position =
            actual !== undefined &&
            actual !== null &&
            actual.offset !== null
              ? {
                  line: actual.line,
                  column: actual.column,
                  offset: actual.offset,
                }
              : null;
          assert.deepEqual(
            expectedPosition(position),
            query.sourceMap,
            query.name,
          );
        }
      }

      const unifiedOptions = query.bias === undefined ? {} : { bias: query.bias };
      const unifiedActual =
        query.generatedOffset !== undefined
          ? unified.mapGeneratedOffset(generatedOffset, unifiedOptions)
          : unified.mapGeneratedPosition(
              query.generated!.line,
              query.generated!.column,
              unifiedOptions,
            );
      if (query.unified !== undefined) {
        assert.deepEqual(
          expectedUnified(
            unifiedActual === null
              ? null
              : {
                  via: unifiedActual.via,
                  line: unifiedActual.original.line,
                  column: unifiedActual.original.column,
                  offset: unifiedActual.original.offset,
                },
          ),
          query.unified,
          query.name,
        );
      }

      if (query.unifiedSourceMap !== undefined) {
        assert.ok(unifiedSourceMap);
        const actual =
          query.generatedOffset !== undefined
            ? unifiedSourceMap.mapGeneratedOffset(generatedOffset, unifiedOptions)
            : unifiedSourceMap.mapGeneratedPosition(
                query.generated!.line,
                query.generated!.column,
                unifiedOptions,
              );
        assert.deepEqual(
          expectedUnified(
            actual === null
              ? null
              : {
                  via: actual.via,
                  line: actual.original.line,
                  column: actual.original.column,
                  offset: actual.original.offset,
                },
          ),
          query.unifiedSourceMap,
          query.name,
        );
      }
    }

    for (const query of fixture.outOfRange ?? []) {
      if (query.generatedOffset !== undefined) {
        assert.equal(
          spanMapper?.mapGeneratedOffset(query.generatedOffset) ?? null,
          null,
          query.name,
        );
        assert.equal(
          sourceMapMapper?.originalPositionForOffset(query.generatedOffset) ?? null,
          null,
          query.name,
        );
        assert.equal(
          unified.mapGeneratedOffset(query.generatedOffset),
          null,
          query.name,
        );
      } else {
        assert.ok(query.generated);
        assert.equal(
          spanMapper?.mapGeneratedPosition(
            query.generated.line,
            query.generated.column,
          ) ?? null,
          null,
          query.name,
        );
        assert.equal(
          sourceMapMapper?.originalPositionFor(
            query.generated.line,
            query.generated.column,
          ) ?? null,
          null,
          query.name,
        );
        assert.equal(
          unified.mapGeneratedPosition(
            query.generated.line,
            query.generated.column,
          ),
          null,
          query.name,
        );
      }
    }
  });
}
