import {
  decodeSourceMap,
  encodeMappings,
  SourceMapFormatError,
  SourceMapPositionMapper,
  SpanTable,
  TextIndex,
  type MappingSegment,
  type OriginalPosition,
  type PositionBias,
  type SourceMapV3,
} from "../positions/index.ts";
import {
  generatedPositions,
  resolveGeneratedText,
  resolveOriginalText,
  resolveSpanInputs,
  spanCandidatesAt,
} from "./span-mapper.ts";
import type {
  ComposeEmissionOptions,
  ComposedEmission,
  EmitSourceMapOptions,
  EmittedSourceMap,
} from "./types.ts";

interface SourceMapMetadata {
  readonly sources: readonly (string | null)[];
  readonly sourcesContent?: readonly (string | null)[];
  readonly names: readonly string[];
  readonly sourceRoot?: string;
}

interface NormalizedComposeOptions extends ComposeEmissionOptions {
  readonly generatedText: string | TextIndex;
  readonly originalText?: string | TextIndex;
  readonly sourceMap?: string | unknown;
}

type SpanOrErasureInput =
  | SpanTable
  | readonly import("../positions/index.ts").SpanMapping[]
  | readonly import("../positions/index.ts").ErasureRange[];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTextIndex(value: unknown): value is TextIndex {
  return value instanceof TextIndex;
}

function isPositionalOptions(value: unknown): value is EmitSourceMapOptions {
  if (!isPlainRecord(value)) {
    return false;
  }
  return (
    "generatedText" in value ||
    "generated" in value ||
    "originalText" in value ||
    "original" in value ||
    "spans" in value ||
    "erasures" in value ||
    "sourceMap" in value ||
    "inputSourceMap" in value ||
    "mappings" in value
  );
}

function isErasureArray(
  value: SpanOrErasureInput | EmitSourceMapOptions,
): value is readonly import("../positions/index.ts").ErasureRange[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        isPlainRecord(entry) && "start" in entry && "end" in entry,
    )
  );
}

function isPlainSourceMap(
  value: unknown,
): value is SourceMapV3 {
  return (
    isPlainRecord(value) &&
    value.version === 3 &&
    Array.isArray(value.sources) &&
    typeof value.mappings === "string"
  );
}

function normalizeArguments(
  generatedOrOptions: EmitSourceMapOptions | string | TextIndex,
  originalText?: string | TextIndex | EmitSourceMapOptions,
  spansOrOptions?: SpanOrErasureInput | EmitSourceMapOptions,
  maybeOptions?: EmitSourceMapOptions | SourceMapV3,
): NormalizedComposeOptions {
  let options: EmitSourceMapOptions;
  if (isPositionalOptions(generatedOrOptions)) {
    options = generatedOrOptions;
  } else if (isPlainRecord(originalText) && !isTextIndex(originalText)) {
    options = {
      ...(originalText as EmitSourceMapOptions),
      generatedText: generatedOrOptions,
    };
  } else {
    const generatedText = generatedOrOptions;
    const original = originalText as string | TextIndex | undefined;
    if (
      isPlainRecord(spansOrOptions) &&
      !(spansOrOptions instanceof SpanTable)
    ) {
      options = {
        ...(spansOrOptions as EmitSourceMapOptions),
        generatedText,
        ...(original === undefined ? {} : { originalText: original }),
      };
    } else {
      const spanInput =
        spansOrOptions === undefined
          ? {}
          : isErasureArray(spansOrOptions)
            ? { erasures: spansOrOptions }
            : { spans: spansOrOptions };
      const extraOptions = isPlainSourceMap(maybeOptions)
        ? { sourceMap: maybeOptions }
        : (maybeOptions ?? {});
      options = {
        ...extraOptions,
        generatedText,
        ...(original === undefined ? {} : { originalText: original }),
        ...spanInput,
      };
    }
  }

  const generated = options.generatedText ?? options.generated;
  if (generated === undefined) {
    throw new SourceMapFormatError("generatedText is required");
  }
  const original = options.originalText ?? options.original;
  const sourceMap = options.sourceMap ?? options.inputSourceMap;
  return {
    ...options,
    generatedText: generated,
    ...(original === undefined ? {} : { originalText: original }),
    ...(sourceMap === undefined ? {} : { sourceMap }),
  };
}

function directPosition(
  original: TextIndex,
  offset: number,
  sourceIndex: number,
  sourceName: string | null,
): {
  readonly segment: MappingSegment;
  readonly name: string | null;
} | null {
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > original.text.length
  ) {
    return null;
  }
  const position = original.positionAt(offset);
  return {
    segment: {
      generatedLine: 0,
      generatedColumn: 0,
      sourceIndex,
      originalLine: position.line,
      originalColumn: position.column,
    },
    name: sourceName,
  };
}

function nameIndex(
  names: string[],
  name: string | null | undefined,
): number | undefined {
  if (name === null || name === undefined) {
    return undefined;
  }
  let index = names.indexOf(name);
  if (index < 0) {
    index = names.length;
    names.push(name);
  }
  return index;
}

function ensureSourcesLength(
  sources: (string | null)[],
  sourcesContent: (string | null)[] | undefined,
  index: number,
): void {
  while (sources.length <= index) {
    sources.push(null);
    sourcesContent?.push(null);
  }
}

function mapOriginal(
  inputMapper: SourceMapPositionMapper | null,
  originalText: TextIndex | null,
  originalOffset: number,
  sourceIndex: number,
  sourceName: string | null,
  bias: PositionBias,
): OriginalPosition | null {
  if (inputMapper !== null) {
    return inputMapper.originalPositionForOffset(originalOffset, { bias })
      ?.original ?? null;
  }
  if (originalText === null) {
    return null;
  }
  const direct = directPosition(
    originalText,
    originalOffset,
    sourceIndex,
    sourceName,
  );
  if (direct === null) {
    return null;
  }
  return {
    line: direct.segment.originalLine!,
    column: direct.segment.originalColumn!,
    offset: originalOffset,
    sourceIndex,
    source: sourceName,
    name: null,
  };
}

function metadataFromInput(
  input: SourceMapV3,
  options: EmitSourceMapOptions,
): SourceMapMetadata {
  const sources = [...input.sources];
  const sourcesContent =
    input.sourcesContent === undefined ? undefined : [...input.sourcesContent];
  const names = [...input.names, ...(options.names ?? [])];
  const sourceRoot = options.sourceRoot ?? input.sourceRoot;
  return {
    sources,
    ...(sourcesContent === undefined ? {} : { sourcesContent }),
    names,
    ...(sourceRoot === undefined ? {} : { sourceRoot }),
  };
}

function metadataWithoutInput(
  options: EmitSourceMapOptions,
  originalText: TextIndex,
  sourceIndex: number,
): SourceMapMetadata {
  const sources: (string | null)[] = [];
  const sourcesContent: (string | null)[] = [];
  ensureSourcesLength(sources, sourcesContent, sourceIndex);
  sources[sourceIndex] = options.sourceName ?? options.sourceFile ?? "input.ts";
  sourcesContent[sourceIndex] = originalText.text;
  const names = [...(options.names ?? [])];
  return {
    sources,
    sourcesContent,
    names,
    ...(options.sourceRoot === undefined
      ? {}
      : { sourceRoot: options.sourceRoot }),
  };
}

function explicitMappings(
  options: ComposeEmissionOptions,
  generated: TextIndex,
  metadata: SourceMapMetadata,
): ComposedEmission {
  const mappings = [...(options.mappings ?? [])];
  const encoded = encodeMappings(mappings);
  const decoded = decodeSourceMap({
    version: 3,
    sources: metadata.sources,
    ...(metadata.sourcesContent === undefined
      ? {}
      : { sourcesContent: metadata.sourcesContent }),
    names: metadata.names,
    mappings: encoded,
  });
  const sourceIndex = options.sourceIndex ?? 0;
  for (const segment of decoded.segments) {
    if (
      segment.generatedLine >= generated.lineCount ||
      segment.generatedColumn > generated.lineLength(segment.generatedLine)
    ) {
      throw new SourceMapFormatError(
        `mapping at generated ${segment.generatedLine}:${segment.generatedColumn} is outside generatedText`,
      );
    }
  }
  return {
    mappings: decoded.segments,
    sources: metadata.sources,
    ...(metadata.sourcesContent === undefined
      ? {}
      : { sourcesContent: metadata.sourcesContent }),
    names: metadata.names,
    sourceIndex,
    ...(metadata.sourceRoot === undefined
      ? {}
      : { sourceRoot: metadata.sourceRoot }),
  };
}

function validateSegmentsWithinText(
  segments: readonly MappingSegment[],
  text: TextIndex,
  label: string,
): void {
  for (const segment of segments) {
    if (
      segment.generatedLine >= text.lineCount ||
      segment.generatedColumn > text.lineLength(segment.generatedLine)
    ) {
      throw new SourceMapFormatError(
        `${label} segment at generated ${segment.generatedLine}:${segment.generatedColumn} is outside the addressed text`,
      );
    }
  }
}

function projectedInputMapOffsets(
  segments: readonly MappingSegment[],
  inputText: TextIndex,
  spans: SpanTable | null,
): readonly number[] {
  const offsets: number[] = [];
  for (const segment of segments) {
    const originalOffset = inputText.offsetAt(
      segment.generatedLine,
      segment.generatedColumn,
    );
    if (spans === null) {
      offsets.push(originalOffset);
      continue;
    }
    for (const span of spans.spans) {
      if (span.generatedStart === span.generatedEnd) {
        continue;
      }
      if (
        originalOffset >= span.originalStart &&
        originalOffset < span.originalEnd
      ) {
        offsets.push(
          span.generatedStart + (originalOffset - span.originalStart),
        );
      }
    }
  }
  return offsets;
}

/**
 * Composes final generated positions through a type-erasure span table and an
 * optional input Source Map v3.
 *
 * The span table maps `generatedText` to `originalText`. When an input map is
 * present, `originalText` is also its generated text, and the input map maps
 * that text to the final origin. Returned segments are in final generated
 * coordinates and always reference the final source/name tables.
 */
export function composeEmission(
  options: ComposeEmissionOptions,
): ComposedEmission {
  const generated = resolveGeneratedText(options);
  const original = resolveOriginalText(options);
  const resolved = resolveSpanInputs(options);
  const sourceIndex = resolved.sourceIndex;
  const bias = resolved.bias;
  const inputSourceMap = options.sourceMap ?? options.inputSourceMap;

  let inputMapper: SourceMapPositionMapper | null = null;
  let inputSegments: readonly MappingSegment[] | null = null;
  let inputText: TextIndex | null = null;
  let metadata: SourceMapMetadata;
  if (inputSourceMap !== undefined) {
    const decoded = decodeSourceMap(inputSourceMap);
    const { segments, ...plain } = decoded;
    const generatedTextForInput =
      resolved.spans === null ? generated : original;
    if (generatedTextForInput === null) {
      throw new SourceMapFormatError(
        "originalText is required when an input source map and spans are both supplied",
      );
    }
    validateSegmentsWithinText(
      segments,
      generatedTextForInput,
      "input source map",
    );
    inputSegments = segments;
    inputText = generatedTextForInput;
    inputMapper = new SourceMapPositionMapper(decoded, {
      generatedText: generatedTextForInput,
    });
    metadata = metadataFromInput(plain, options);
  } else {
    if (original === null) {
      throw new SourceMapFormatError(
        "originalText is required without an input source map",
      );
    }
    metadata = metadataWithoutInput(
      options as EmitSourceMapOptions,
      original,
      sourceIndex,
    );
  }

  if (options.mappings !== undefined) {
    return explicitMappings(options, generated, metadata);
  }

  const sources = [...metadata.sources];
  const sourcesContent =
    metadata.sourcesContent === undefined
      ? undefined
      : [...metadata.sourcesContent];
  const names = [...metadata.names];
  const segments: MappingSegment[] = [];
  const includeUnmapped = options.includeUnmapped ?? true;
  const dense = options.dense ?? true;
  const spans = resolved.spans;
  const sparseInputOffsets =
    dense || inputSegments === null || inputText === null
      ? []
      : projectedInputMapOffsets(inputSegments, inputText, spans);
  const positions = generatedPositions(
    generated,
    dense,
    spans,
    sparseInputOffsets,
  );
  const directSourceName =
    sources[sourceIndex] ??
    options.sourceName ??
    options.sourceFile ??
    "input.ts";

  for (const position of positions) {
    const candidates =
      spans === null
        ? [{ spanIndex: 0, originalOffset: position.offset }]
        : spanCandidatesAt(
            spans,
            position.offset,
            position.offset === 0 && generated.text.length === 0
              ? true
              : position.offset === generated.text.length,
          );
    let emitted = false;
    for (const candidate of candidates) {
      const mapped = mapOriginal(
        inputMapper,
        original,
        candidate.originalOffset,
        sourceIndex,
        directSourceName,
        bias,
      );
      if (mapped === null) {
        if (includeUnmapped) {
          segments.push({
            generatedLine: position.line,
            generatedColumn: position.column,
          });
          emitted = true;
        }
        continue;
      }
      ensureSourcesLength(sources, sourcesContent, mapped.sourceIndex);
      if (mapped.source !== null || mapped.sourceIndex < sources.length) {
        sources[mapped.sourceIndex] = mapped.source;
      }
      const mappedNameIndex = nameIndex(names, mapped.name);
      segments.push({
        generatedLine: position.line,
        generatedColumn: position.column,
        sourceIndex: mapped.sourceIndex,
        originalLine: mapped.line,
        originalColumn: mapped.column,
        ...(mappedNameIndex === undefined ? {} : { nameIndex: mappedNameIndex }),
      });
      emitted = true;
    }

    if (!emitted && includeUnmapped) {
      segments.push({
        generatedLine: position.line,
        generatedColumn: position.column,
      });
    }
  }

  const encoded = encodeMappings(segments);
  const validated = decodeSourceMap({
    version: 3,
    sources,
    ...(sourcesContent === undefined ? {} : { sourcesContent }),
    names,
    mappings: encoded,
  });
  return {
    mappings: validated.segments,
    sources,
    ...(sourcesContent === undefined ? {} : { sourcesContent }),
    names,
    sourceIndex,
    ...(metadata.sourceRoot === undefined
      ? {}
      : { sourceRoot: metadata.sourceRoot }),
  };
}

/** Returns composed final segments in generated coordinates. */
export function composeEmissionMappings(
  options: ComposeEmissionOptions,
): readonly MappingSegment[];
export function composeEmissionMappings(
  generatedText: string | TextIndex,
  originalText?: string | TextIndex,
  spansOrErasures?: SpanOrErasureInput | ComposeEmissionOptions,
  options?: ComposeEmissionOptions | SourceMapV3,
): readonly MappingSegment[];
export function composeEmissionMappings(
  generatedOrOptions:
    | ComposeEmissionOptions
    | EmitSourceMapOptions
    | string
    | TextIndex,
  originalText?: string | TextIndex | EmitSourceMapOptions,
  spansOrOptions?: SpanOrErasureInput | EmitSourceMapOptions,
  maybeOptions?: ComposeEmissionOptions | SourceMapV3,
): readonly MappingSegment[] {
  return composeEmission(
    normalizeArguments(
      generatedOrOptions as EmitSourceMapOptions,
      originalText,
      spansOrOptions,
      maybeOptions,
    ),
  ).mappings;
}

function createEmittedSourceMap(
  sourceMap: SourceMapV3,
): EmittedSourceMap {
  const plain: SourceMapV3 = {
    version: 3,
    ...(sourceMap.file === undefined ? {} : { file: sourceMap.file }),
    ...(sourceMap.sourceRoot === undefined
      ? {}
      : { sourceRoot: sourceMap.sourceRoot }),
    sources: sourceMap.sources,
    ...(sourceMap.sourcesContent === undefined
      ? {}
      : { sourcesContent: sourceMap.sourcesContent }),
    names: sourceMap.names,
    mappings: sourceMap.mappings,
  };
  const emitted = plain as EmittedSourceMap;
  Object.defineProperty(emitted, "toJSON", {
    value: () => plain,
    enumerable: false,
    configurable: false,
    writable: false,
  });
  Object.defineProperty(emitted, "toString", {
    value: () => JSON.stringify(plain),
    enumerable: false,
    configurable: false,
    writable: false,
  });
  return emitted;
}

/** Emits a complete Source Map v3 payload with canonical VLQ mappings. */
export function emitSourceMap(
  options: EmitSourceMapOptions,
): EmittedSourceMap;
export function emitSourceMap(
  generatedText: string | TextIndex,
  originalText?: string | TextIndex,
  spansOrErasures?: SpanOrErasureInput | EmitSourceMapOptions,
  options?: EmitSourceMapOptions | SourceMapV3,
): EmittedSourceMap;
export function emitSourceMap(
  generatedOrOptions:
    | EmitSourceMapOptions
    | string
    | TextIndex,
  originalText?: string | TextIndex | EmitSourceMapOptions,
  spansOrOptions?: SpanOrErasureInput | EmitSourceMapOptions,
  maybeOptions?: EmitSourceMapOptions | SourceMapV3,
): EmittedSourceMap {
  const options = normalizeArguments(
    generatedOrOptions,
    originalText,
    spansOrOptions,
    maybeOptions,
  ) as EmitSourceMapOptions;
  const composed = composeEmission(options);
  const file = options.file ?? options.generatedFile;
  return createEmittedSourceMap({
    version: 3,
    ...(file === undefined ? {} : { file }),
    ...(composed.sourceRoot === undefined
      ? {}
      : { sourceRoot: composed.sourceRoot }),
    sources: composed.sources,
    ...(composed.sourcesContent === undefined
      ? {}
      : { sourcesContent: composed.sourcesContent }),
    names: composed.names,
    mappings: encodeMappings(composed.mappings),
  });
}

/** Serializes an emitted map or map options as compact canonical JSON. */
export function emitSourceMapJson(
  sourceMapOrOptions: EmittedSourceMap | SourceMapV3 | EmitSourceMapOptions,
): string {
  if (
    isPlainRecord(sourceMapOrOptions) &&
    "version" in sourceMapOrOptions &&
    sourceMapOrOptions.version === 3
  ) {
    return JSON.stringify(sourceMapOrOptions);
  }
  return JSON.stringify(emitSourceMap(sourceMapOrOptions as EmitSourceMapOptions));
}

/** Alias with an explicit capitalization for JSON-oriented callers. */
export const emitSourceMapJSON = emitSourceMapJson;

/** Alias matching the v3 format name. */
export const emitSourceMapV3 = emitSourceMap;
