import { SourceMapFormatError } from "./errors.ts";
import { SpanTable, type SpanMapping } from "./span-table.ts";
import { TextIndex } from "./text.ts";
import type {
  OffsetPosition,
  PositionBias,
} from "./types.ts";

export interface SpanTablePositionMapperOptions {
  readonly generatedText: string | TextIndex;
  readonly originalText: string | TextIndex;
  /** Default bias for repeated ranges/anchors. Defaults to "last". */
  readonly bias?: PositionBias;
}

export interface SpanPositionQueryOptions {
  readonly bias?: PositionBias;
}

export interface SpanMappedPosition {
  readonly generated: OffsetPosition;
  readonly original: OffsetPosition;
  readonly span: SpanMapping;
  readonly spanIndex: number;
}

/**
 * Maps JavaScript positions to original TypeScript positions through a span
 * table. This preserves exact intra-span offsets even when type syntax was
 * erased immediately before or after the queried token.
 *
 * Offsets and columns count UTF-16 code units. Lines are zero-based, and CRLF
 * is one line terminator.
 */
export class SpanTablePositionMapper {
  readonly table: SpanTable;
  readonly generatedTextIndex: TextIndex;
  readonly originalTextIndex: TextIndex;
  readonly defaultBias: PositionBias;

  constructor(
    table: SpanTable | readonly SpanMapping[],
    options: SpanTablePositionMapperOptions,
  ) {
    this.generatedTextIndex =
      options.generatedText instanceof TextIndex
        ? options.generatedText
        : new TextIndex(options.generatedText);
    this.originalTextIndex =
      options.originalText instanceof TextIndex
        ? options.originalText
        : new TextIndex(options.originalText);
    this.table =
      table instanceof SpanTable
        ? table
        : new SpanTable(table, {
            generatedLength: this.generatedTextIndex.text.length,
            originalLength: this.originalTextIndex.text.length,
          });
    this.defaultBias = options.bias ?? "last";

    if (this.table.generatedLength > this.generatedTextIndex.text.length) {
      throw new SourceMapFormatError(
        "span table extends beyond generatedText",
      );
    }
    if (this.table.originalLength > this.originalTextIndex.text.length) {
      throw new SourceMapFormatError(
        "span table extends beyond originalText",
      );
    }
  }

  /** Maps an absolute generated UTF-16 offset. */
  mapGeneratedOffset(
    generatedOffset: number,
    options: SpanPositionQueryOptions = {},
  ): SpanMappedPosition | null {
    if (
      !Number.isSafeInteger(generatedOffset) ||
      generatedOffset < 0 ||
      generatedOffset > this.generatedTextIndex.text.length
    ) {
      return null;
    }

    const generated = this.generatedTextIndex.positionAt(generatedOffset);
    const lookup = this.table.lookup(generated.offset, {
      bias: options.bias ?? this.defaultBias,
      includeEnd: generatedOffset === this.generatedTextIndex.text.length,
    });
    if (lookup === null) {
      return null;
    }
    const original = this.originalTextIndex.positionAt(
      lookup.originalOffset,
    );
    return {
      generated,
      original: { ...original, offset: lookup.originalOffset },
      span: lookup.span,
      spanIndex: lookup.spanIndex,
    };
  }

  /** Maps a zero-based generated line/column. */
  mapGeneratedPosition(
    generatedLine: number,
    generatedColumn: number,
    options: SpanPositionQueryOptions = {},
  ): SpanMappedPosition | null {
    if (
      !Number.isSafeInteger(generatedLine) ||
      !Number.isSafeInteger(generatedColumn) ||
      generatedLine < 0 ||
      generatedColumn < 0 ||
      generatedLine >= this.generatedTextIndex.lineCount ||
      generatedColumn > this.generatedTextIndex.lineLength(generatedLine)
    ) {
      return null;
    }
    return this.mapGeneratedOffset(
      this.generatedTextIndex.offsetAt(generatedLine, generatedColumn),
      options,
    );
  }

  /** Alias emphasizing that the result contains original coordinates. */
  originalPositionFor(
    generatedLine: number,
    generatedColumn: number,
    options: SpanPositionQueryOptions = {},
  ): SpanMappedPosition | null {
    return this.mapGeneratedPosition(
      generatedLine,
      generatedColumn,
      options,
    );
  }
}

/** Constructs a mapper from original erasure ranges. */
export function spanTableMapperFromErasures(
  originalText: string | TextIndex,
  generatedText: string | TextIndex,
  erasures: Parameters<typeof SpanTable.fromErasures>[1],
  options: Omit<
    SpanTablePositionMapperOptions,
    "generatedText" | "originalText"
  > = {},
): SpanTablePositionMapper {
  const original =
    originalText instanceof TextIndex ? originalText : new TextIndex(originalText);
  const generated =
    generatedText instanceof TextIndex ? generatedText : new TextIndex(generatedText);
  return new SpanTablePositionMapper(
    SpanTable.fromErasures(original.text.length, erasures),
    {
      generatedText: generated,
      originalText: original,
      ...options,
    },
  );
}

