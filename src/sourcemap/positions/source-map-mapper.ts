import { SourceMapError } from "./errors.ts";
import {
  decodeSourceMap,
  isMappedMappingSegment,
  type MappingSegment,
  type SourceMapV3,
} from "./source-map.ts";
import { TextIndex } from "./text.ts";
import type {
  OffsetPosition,
  Position,
  PositionBias,
} from "./types.ts";

export interface SourceMapPositionMapperOptions {
  /**
   * Generated JavaScript text. Required only for offset-based lookups and for
   * validating generated columns against the text.
   */
  readonly generatedText?: string | TextIndex;
  /**
   * Original source texts, indexed like `sources`. Entries here override
   * `sourcesContent` from the map. A null entry disables offsets for that
   * source while still allowing line/column lookups; an omitted/undefined
   * entry falls back to `sourcesContent`.
   */
  readonly sourceTexts?: readonly (string | null | undefined)[];
}

export interface OriginalPosition extends Position {
  /** Absolute UTF-16 code-unit offset, or null when source text is unknown. */
  readonly offset: number | null;
  readonly sourceIndex: number;
  /** Raw source-map `sources[sourceIndex]` value, or null for an unnamed source. */
  readonly source: string | null;
  /** Name at the mapping segment, when present. */
  readonly name: string | null;
}

export interface MappedGeneratedPosition {
  readonly generated: OffsetPosition;
  readonly original: OriginalPosition;
}

export interface OriginalPositionQueryOptions {
  /**
   * Repeated segments at the queried generated column otherwise select the
   * last one, matching typical Source Map consumers.
   */
  readonly bias?: PositionBias;
}

function isNonNegativeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function sourceTextAt(
  index: number,
  sourceMap: SourceMapV3,
  overrides: readonly (string | null | undefined)[] | undefined,
): string | null {
  const override = overrides?.[index];
  if (override !== undefined) {
    return override;
  }
  return sourceMap.sourcesContent?.[index] ?? null;
}

/**
 * Maps generated JavaScript positions to original TypeScript positions using a
 * plain Source Map v3 payload.
 *
 * Lookup follows standard Source Map consumer semantics: for a generated
 * position, choose the segment on that line with the greatest generated column
 * less than or equal to the query. A one-field (unmapped) segment blocks
 * earlier mappings. Columns after the final segment on a mapped line reuse the
 * final segment.
 *
 * All lines and columns are zero-based. Columns and offsets count UTF-16 code
 * units, matching JavaScript and Source Map v3. Use TextIndex.toDisplay for
 * one-based coordinates.
 */
export class SourceMapPositionMapper {
  readonly sourceMap: SourceMapV3;
  readonly segments: readonly MappingSegment[];
  readonly generatedTextIndex: TextIndex | null;

  private readonly byGeneratedLine: ReadonlyMap<
    number,
    readonly MappingSegment[]
  >;
  private readonly originalTextIndexes: readonly (TextIndex | null)[];

  constructor(
    input: string | unknown,
    options: SourceMapPositionMapperOptions = {},
  ) {
    const decoded = decodeSourceMap(input);
    const { segments: _segments, ...sourceMap } = decoded;
    this.sourceMap = sourceMap;
    this.segments = decoded.segments;
    this.generatedTextIndex =
      options.generatedText === undefined
        ? null
        : options.generatedText instanceof TextIndex
          ? options.generatedText
          : new TextIndex(options.generatedText);

    const byLine = new Map<number, MappingSegment[]>();
    for (const segment of decoded.segments) {
      const line = byLine.get(segment.generatedLine);
      if (line === undefined) {
        byLine.set(segment.generatedLine, [segment]);
      } else {
        line.push(segment);
      }
    }
    for (const line of byLine.values()) {
      // Stable sorting keeps equal-column segments in wire order for bias.
      line.sort((left, right) => left.generatedColumn - right.generatedColumn);
    }
    this.byGeneratedLine = byLine;

    this.originalTextIndexes = sourceMap.sources.map((_source, index) => {
      const text = sourceTextAt(index, sourceMap, options.sourceTexts);
      return text === null ? null : new TextIndex(text);
    });
  }

  /**
   * Finds the source-map segment selected by a generated position.
   *
   * Returns null for out-of-range coordinates, columns before the first
   * segment, lines with no segments, and selected unmapped segments.
   */
  segmentFor(
    generatedLine: number,
    generatedColumn: number,
    options: OriginalPositionQueryOptions = {},
  ): MappingSegment | null {
    if (
      !isNonNegativeInteger(generatedLine) ||
      !isNonNegativeInteger(generatedColumn)
    ) {
      return null;
    }

    const lineSegments = this.byGeneratedLine.get(generatedLine);
    if (lineSegments === undefined || lineSegments.length === 0) {
      return null;
    }

    let low = 0;
    let high = lineSegments.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (lineSegments[middle].generatedColumn <= generatedColumn) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    let index = low - 1;
    if (index < 0) {
      return null;
    }

    if (options.bias === "first") {
      while (
        index > 0 &&
        lineSegments[index - 1].generatedColumn ===
          lineSegments[index].generatedColumn
      ) {
        index -= 1;
      }
    }
    return lineSegments[index];
  }

  /**
   * Maps generated line/column coordinates to the original source position.
   *
   * `offset` is a UTF-16 code-unit offset into the original source text when
   * text is available, otherwise null. The line/column result is the mapping
   * segment's original position; it is not shifted by the query's delta within
   * a generated token. Use SpanTablePositionMapper when exact intra-span
   * deltas are required.
   */
  originalPositionFor(
    generatedLine: number,
    generatedColumn: number,
    options: OriginalPositionQueryOptions = {},
  ): OriginalPosition | null {
    if (
      this.generatedTextIndex !== null &&
      (!isNonNegativeInteger(generatedLine) ||
        !isNonNegativeInteger(generatedColumn) ||
        generatedLine >= this.generatedTextIndex.lineCount ||
        generatedColumn > this.generatedTextIndex.lineLength(generatedLine))
    ) {
      return null;
    }
    const segment = this.segmentFor(
      generatedLine,
      generatedColumn,
      options,
    );
    if (segment === null || !isMappedMappingSegment(segment)) {
      return null;
    }

    const source = this.sourceMap.sources[segment.sourceIndex] ?? null;
    const originalLine = segment.originalLine;
    const originalColumn = segment.originalColumn;
    let offset: number | null = null;
    const textIndex = this.originalTextIndexes[segment.sourceIndex];
    if (textIndex !== null) {
      try {
        offset = textIndex.offsetAt(originalLine, originalColumn);
      } catch {
        offset = null;
      }
    }

    return {
      line: originalLine,
      column: originalColumn,
      offset,
      sourceIndex: segment.sourceIndex,
      source,
      name:
        segment.nameIndex === undefined
          ? null
          : this.sourceMap.names[segment.nameIndex],
    };
  }

  /**
   * Maps a generated UTF-16 offset to original coordinates and offset.
   *
   * Requires `generatedText` in the constructor. Returns null for invalid
   * generated offsets or when no mapped segment applies.
   */
  originalPositionForOffset(
    generatedOffset: number,
    options: OriginalPositionQueryOptions = {},
  ): MappedGeneratedPosition | null {
    if (this.generatedTextIndex === null) {
      throw new SourceMapError(
        "generatedText is required for offset-based position lookup",
      );
    }
    if (
      !isNonNegativeInteger(generatedOffset) ||
      generatedOffset > this.generatedTextIndex.text.length
    ) {
      return null;
    }

    const generated = this.generatedTextIndex.positionAt(generatedOffset);
    const original = this.originalPositionFor(
      generated.line,
      generated.column,
      options,
    );
    return original === null ? null : { generated, original };
  }

  /** Maps a generated position including its generated offset. */
  mapGeneratedPosition(
    generatedLine: number,
    generatedColumn: number,
    options: OriginalPositionQueryOptions = {},
  ): MappedGeneratedPosition | null {
    if (this.generatedTextIndex === null) {
      throw new SourceMapError(
        "generatedText is required for position mapping with offsets",
      );
    }
    if (
      !isNonNegativeInteger(generatedLine) ||
      !isNonNegativeInteger(generatedColumn) ||
      generatedLine >= this.generatedTextIndex.lineCount ||
      generatedColumn > this.generatedTextIndex.lineLength(generatedLine)
    ) {
      return null;
    }
    const offset = this.generatedTextIndex.offsetAt(generatedLine, generatedColumn);
    const original = this.originalPositionFor(
      generatedLine,
      generatedColumn,
      options,
    );
    return original === null
      ? null
      : {
          generated: { line: generatedLine, column: generatedColumn, offset },
          original,
        };
  }
}

/** Alias that makes the Source Map v3 version explicit. */
export { SourceMapPositionMapper as SourceMapV3PositionMapper };
