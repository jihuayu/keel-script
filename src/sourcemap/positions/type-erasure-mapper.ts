import { SourceMapError } from "./errors.ts";
import { decodeSourceMap } from "./source-map.ts";
import { SourceMapPositionMapper } from "./source-map-mapper.ts";
import { SpanTable, type SpanMapping } from "./span-table.ts";
import {
  SpanTablePositionMapper,
  type SpanPositionQueryOptions,
} from "./span-table-mapper.ts";
import { TextIndex } from "./text.ts";
import type {
  OffsetPosition,
  PositionBias,
} from "./types.ts";

export type PositionMappingKind = "span-table" | "source-map";

export interface TypeErasurePositionMapperOptions {
  readonly generatedText: string | TextIndex;
  readonly originalText: string | TextIndex;
  readonly sourceMap?: string | unknown;
  readonly spans?: SpanTable | readonly SpanMapping[];
  /** Source-map/table source represented by originalText. Defaults to 0. */
  readonly sourceIndex?: number;
  /** Default repeated-mapping bias. Defaults to "last". */
  readonly bias?: PositionBias;
  /**
   * Mapping path tried first; the other path is used as a fallback. Defaults
   * to "span-table" because it preserves exact intra-span offsets.
   */
  readonly prefer?: PositionMappingKind;
  /**
   * Overrides the name for the configured source index on either path.
   * Span mappings default to the corresponding map name or "input.ts".
   */
  readonly sourceName?: string;
}

export interface TypeErasureMappedPosition {
  readonly generated: OffsetPosition;
  readonly original: OffsetPosition;
  readonly sourceIndex: number;
  /** Source name, or null for an unnamed source-map entry. */
  readonly source: string | null;
  readonly name: string | null;
  readonly via: PositionMappingKind;
  readonly spanIndex?: number;
}

function isNonNegativeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/**
 * Facade for mapping erased TypeScript output positions.
 *
 * A span table is the preferred source because it retains exact offsets inside
 * copied ranges and across collapsed erasures. A Source Map v3 payload can
 * supply coarser greatest-lower-bound mappings and acts as a fallback when a
 * span table has no mapping for the queried position.
 *
 * Lines and columns are zero-based; all columns and offsets are UTF-16 code
 * units.
 */
export class TypeErasurePositionMapper {
  readonly generatedTextIndex: TextIndex;
  readonly originalTextIndex: TextIndex;
  readonly sourceIndex: number;
  readonly source: string;
  readonly prefer: PositionMappingKind;
  readonly defaultBias: PositionBias;
  readonly spanMapper: SpanTablePositionMapper | null;
  readonly sourceMapMapper: SourceMapPositionMapper | null;
  private readonly sourceName: string | undefined;

  constructor(options: TypeErasurePositionMapperOptions) {
    if (options.sourceMap === undefined && options.spans === undefined) {
      throw new SourceMapError(
        "TypeErasurePositionMapper requires sourceMap or spans",
      );
    }

    const sourceIndex = options.sourceIndex ?? 0;
    if (!isNonNegativeInteger(sourceIndex)) {
      throw new RangeError("sourceIndex must be a non-negative integer");
    }
    this.sourceIndex = sourceIndex;
    this.sourceName = options.sourceName;
    this.generatedTextIndex =
      options.generatedText instanceof TextIndex
        ? options.generatedText
        : new TextIndex(options.generatedText);
    this.originalTextIndex =
      options.originalText instanceof TextIndex
        ? options.originalText
        : new TextIndex(options.originalText);
    const prefer = options.prefer ?? "span-table";
    if (prefer !== "span-table" && prefer !== "source-map") {
      throw new TypeError('prefer must be "span-table" or "source-map"');
    }
    this.prefer = prefer;
    this.defaultBias = options.bias ?? "last";

    let mapMapper: SourceMapPositionMapper | null = null;
    if (options.sourceMap !== undefined) {
      const decoded = decodeSourceMap(options.sourceMap);
      const sourceCount = decoded.sources.length;
      if (sourceCount > 0) {
        if (sourceIndex >= sourceCount) {
          throw new RangeError("sourceIndex is outside the source map sources");
        }
        const sourceTexts = new Array<string | undefined>(sourceCount);
        sourceTexts[sourceIndex] = this.originalTextIndex.text;
        mapMapper = new SourceMapPositionMapper(decoded, {
          generatedText: this.generatedTextIndex,
          sourceTexts,
        });
      }
    }
    this.sourceMapMapper = mapMapper;

    this.spanMapper =
      options.spans === undefined
        ? null
        : new SpanTablePositionMapper(options.spans, {
            generatedText: this.generatedTextIndex,
            originalText: this.originalTextIndex,
            bias: this.defaultBias,
          });

    this.source =
      this.sourceName ??
      mapMapper?.sourceMap.sources[sourceIndex] ??
      "input.ts";
  }

  private spanLookup(
    generatedOffset: number,
    options: SpanPositionQueryOptions,
  ): TypeErasureMappedPosition | null {
    if (this.spanMapper === null) {
      return null;
    }
    const mapped = this.spanMapper.mapGeneratedOffset(
      generatedOffset,
      options,
    );
    if (mapped === null) {
      return null;
    }
    return {
      generated: mapped.generated,
      original: mapped.original,
      sourceIndex: this.sourceIndex,
      source: this.source,
      name: null,
      via: "span-table",
      spanIndex: mapped.spanIndex,
    };
  }

  private sourceMapLookup(
    generatedOffset: number,
    options: SpanPositionQueryOptions,
  ): TypeErasureMappedPosition | null {
    if (this.sourceMapMapper === null) {
      return null;
    }
    const mapped = this.sourceMapMapper.originalPositionForOffset(
      generatedOffset,
      options,
    );
    if (mapped === null || mapped.original.offset === null) {
      return null;
    }
    return {
      generated: mapped.generated,
      original: {
        line: mapped.original.line,
        column: mapped.original.column,
        offset: mapped.original.offset,
      },
      sourceIndex: mapped.original.sourceIndex,
      source:
        (mapped.original.sourceIndex === this.sourceIndex
          ? this.sourceName
          : undefined) ?? mapped.original.source,
      name: mapped.original.name,
      via: "source-map",
    };
  }

  /** Maps an absolute generated UTF-16 offset through the preferred path. */
  mapGeneratedOffset(
    generatedOffset: number,
    options: SpanPositionQueryOptions = {},
  ): TypeErasureMappedPosition | null {
    if (
      !isNonNegativeInteger(generatedOffset) ||
      generatedOffset > this.generatedTextIndex.text.length
    ) {
      return null;
    }

    const primary =
      this.prefer === "span-table"
        ? this.spanLookup.bind(this)
        : this.sourceMapLookup.bind(this);
    const secondary =
      this.prefer === "span-table"
        ? this.sourceMapLookup.bind(this)
        : this.spanLookup.bind(this);
    const effectiveOptions = {
      bias: options.bias ?? this.defaultBias,
    };
    return primary(generatedOffset, effectiveOptions) ??
      secondary(generatedOffset, effectiveOptions);
  }

  /** Maps zero-based generated line/column coordinates. */
  mapGeneratedPosition(
    generatedLine: number,
    generatedColumn: number,
    options: SpanPositionQueryOptions = {},
  ): TypeErasureMappedPosition | null {
    if (
      !isNonNegativeInteger(generatedLine) ||
      !isNonNegativeInteger(generatedColumn) ||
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

  /** Alias emphasizing the original-position result. */
  originalPositionFor(
    generatedLine: number,
    generatedColumn: number,
    options: SpanPositionQueryOptions = {},
  ): TypeErasureMappedPosition | null {
    return this.mapGeneratedPosition(generatedLine, generatedColumn, options);
  }
}
