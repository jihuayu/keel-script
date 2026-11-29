import type {
  ErasureRange,
  MappingSegment,
  PositionBias,
  SpanMapping,
  SpanTable,
  TextIndex,
} from "../positions/index.ts";

/** Text accepted by emission APIs. */
export type EmissionText = string | TextIndex;

/** Options shared by mapping composition and Source Map v3 emission. */
export interface ComposeEmissionOptions {
  /** Final generated text. */
  readonly generatedText?: EmissionText;
  /** Alias for `generatedText`. */
  readonly generated?: EmissionText;
  /**
   * Text addressed by `sourceMap` (or the source-map generated text when only
   * an input map is supplied), and the original text when no input map exists.
   */
  readonly originalText?: EmissionText;
  /** Alias for `originalText`. */
  readonly original?: EmissionText;
  /** Exact generated-to-original spans, or an already validated span table. */
  readonly spans?: SpanTable | readonly SpanMapping[];
  /** TypeScript erasure ranges. Requires `originalText`. */
  readonly erasures?: readonly ErasureRange[];
  /** Input Source Map v3 mapping the intermediate text to its origin. */
  readonly sourceMap?: string | unknown;
  /** Alias for `sourceMap`. */
  readonly inputSourceMap?: string | unknown;
  /** Source index addressed by `originalText`. Defaults to 0. */
  readonly sourceIndex?: number;
  /** Name used when no input map supplies one. */
  readonly sourceName?: string;
  /** Alias for `sourceName`. */
  readonly sourceFile?: string;
  /** Repeated-position selection. Defaults to "last". */
  readonly bias?: PositionBias;
  /** Emit one-field barriers for unmapped positions. Defaults to true. */
  readonly includeUnmapped?: boolean;
  /**
   * Emit a segment for every generated UTF-16 column. Defaults to true so
   * offset lookups recover exact intra-token positions.
   */
  readonly dense?: boolean;
  /** Precomputed final segments. When supplied, no other input is composed. */
  readonly mappings?: readonly MappingSegment[];
}

/** Options for a standalone Source Map v3 payload. */
export interface EmitSourceMapOptions extends ComposeEmissionOptions {
  /** Generated file name written to the map's `file` field. */
  readonly file?: string;
  /** Alias for `file`. */
  readonly generatedFile?: string;
  /** Overrides the input map's `sourceRoot`. */
  readonly sourceRoot?: string;
  /** Additional names retained in the map's name table. */
  readonly names?: readonly string[];
}

/** A Source Map v3 payload that also serializes directly to canonical JSON. */
export type EmittedSourceMap = {
  readonly version: 3;
  readonly file?: string;
  readonly sourceRoot?: string;
  readonly sources: readonly (string | null)[];
  readonly sourcesContent?: readonly (string | null)[];
  readonly names: readonly string[];
  readonly mappings: string;
  toJSON(): {
    readonly version: 3;
    readonly file?: string;
    readonly sourceRoot?: string;
    readonly sources: readonly (string | null)[];
    readonly sourcesContent?: readonly (string | null)[];
    readonly names: readonly string[];
    readonly mappings: string;
  };
  toString(): string;
};

export interface ComposedEmission {
  readonly mappings: readonly MappingSegment[];
  readonly sources: readonly (string | null)[];
  readonly sourcesContent?: readonly (string | null)[];
  readonly names: readonly string[];
  readonly sourceIndex: number;
  readonly sourceRoot?: string;
}
