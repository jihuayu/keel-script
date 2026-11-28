import { SourceMapFormatError } from "./errors.ts";
import { decodeVlq, encodeVlq } from "./vlq.ts";

/**
 * Normalized Source Map v3 payload.
 *
 * Source Map v3 lines and columns are zero-based. Columns count UTF-16 code
 * units. Use TextIndex.toDisplay for one-based editor coordinates.
 */
export interface SourceMapV3 {
  readonly version: 3;
  readonly file?: string;
  readonly sourceRoot?: string;
  readonly sources: readonly string[];
  readonly sourcesContent?: readonly (string | null)[];
  readonly names: readonly string[];
  readonly mappings: string;
}

export interface MappingSegment {
  readonly generatedLine: number;
  readonly generatedColumn: number;
  readonly sourceIndex?: number;
  readonly originalLine?: number;
  readonly originalColumn?: number;
  readonly nameIndex?: number;
}

export interface MappedMappingSegment extends MappingSegment {
  readonly sourceIndex: number;
  readonly originalLine: number;
  readonly originalColumn: number;
}

export interface DecodedSourceMap extends SourceMapV3 {
  readonly segments: readonly MappingSegment[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireStringArray(
  value: unknown,
  field: string,
  required: boolean,
): readonly string[] {
  if (value === undefined && !required) {
    return [];
  }
  if (
    !Array.isArray(value) ||
    !value.every((entry) => typeof entry === "string")
  ) {
    throw new SourceMapFormatError(`${field} must be an array of strings`);
  }
  return value;
}

function normalizeSourceMap(input: string | unknown): SourceMapV3 {
  let raw: unknown = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input);
    } catch (error) {
      throw new SourceMapFormatError(
        `invalid source map JSON: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  if (!isRecord(raw)) {
    throw new SourceMapFormatError("source map must be a JSON object");
  }
  if (raw.version !== 3) {
    throw new SourceMapFormatError("source map version must be 3");
  }
  if (raw.sections !== undefined) {
    throw new SourceMapFormatError(
      "indexed Source Map v3 sections are not supported; flatten them first",
    );
  }
  if (typeof raw.mappings !== "string") {
    throw new SourceMapFormatError("source map mappings must be a string");
  }

  const sources = requireStringArray(raw.sources, "sources", true);
  const names = requireStringArray(raw.names, "names", false);

  let sourcesContent: readonly (string | null)[] | undefined;
  if (raw.sourcesContent !== undefined) {
    if (
      !Array.isArray(raw.sourcesContent) ||
      !raw.sourcesContent.every(
        (entry) => typeof entry === "string" || entry === null,
      )
    ) {
      throw new SourceMapFormatError(
        "sourcesContent must be an array of strings or null",
      );
    }
    if (raw.sourcesContent.length !== sources.length) {
      throw new SourceMapFormatError(
        "sourcesContent length must match sources length",
      );
    }
    sourcesContent = raw.sourcesContent as readonly (string | null)[];
  }

  if (raw.file !== undefined && typeof raw.file !== "string") {
    throw new SourceMapFormatError("file must be a string");
  }
  if (raw.sourceRoot !== undefined && typeof raw.sourceRoot !== "string") {
    throw new SourceMapFormatError("sourceRoot must be a string");
  }

  return {
    version: 3,
    ...(raw.file === undefined ? {} : { file: raw.file }),
    ...(raw.sourceRoot === undefined ? {} : { sourceRoot: raw.sourceRoot }),
    sources,
    ...(sourcesContent === undefined ? {} : { sourcesContent }),
    names,
    mappings: raw.mappings,
  };
}

export function isMappedMappingSegment(
  segment: MappingSegment,
): segment is MappedMappingSegment {
  return (
    segment.sourceIndex !== undefined &&
    segment.originalLine !== undefined &&
    segment.originalColumn !== undefined
  );
}

function decodeSegment(
  field: string,
  generatedLine: number,
  segmentIndex: number,
): readonly number[] {
  const values: number[] = [];
  let index = 0;
  while (index < field.length) {
    const decoded = decodeVlq(field, index);
    values.push(decoded.value);
    index = decoded.nextIndex;
  }
  if (values.length !== 1 && values.length !== 4 && values.length !== 5) {
    throw new SourceMapFormatError(
      `segment ${segmentIndex} on generated line ${generatedLine} has ${values.length} fields; expected 1, 4, or 5`,
    );
  }
  return values;
}

function validateDecodedSegment(
  segment: MappingSegment,
  sourceCount: number,
  nameCount: number,
): void {
  if (!isMappedMappingSegment(segment)) {
    if (
      segment.sourceIndex !== undefined ||
      segment.originalLine !== undefined ||
      segment.originalColumn !== undefined ||
      segment.nameIndex !== undefined
    ) {
      throw new SourceMapFormatError(
        `partially mapped segment at generated ${segment.generatedLine}:${segment.generatedColumn}`,
      );
    }
    return;
  }
  if (segment.sourceIndex >= sourceCount) {
    throw new SourceMapFormatError(
      `source index ${segment.sourceIndex} is outside sources at generated ${segment.generatedLine}:${segment.generatedColumn}`,
    );
  }
  if (segment.nameIndex !== undefined && segment.nameIndex >= nameCount) {
    throw new SourceMapFormatError(
      `name index ${segment.nameIndex} is outside names at generated ${segment.generatedLine}:${segment.generatedColumn}`,
    );
  }
}

/**
 * Decodes a Source Map v3 `mappings` string into zero-based segments.
 *
 * One-field segments are retained as explicit unmapped markers so a lookup
 * cannot accidentally fall through to an earlier mapped segment.
 */
export function decodeMappings(
  mappings: string,
): readonly MappingSegment[] {
  if (typeof mappings !== "string") {
    throw new TypeError("mappings must be a string");
  }
  if (mappings === "") {
    return [];
  }

  const segments: MappingSegment[] = [];
  let generatedLine = 0;
  let previousGeneratedColumn = 0;
  let sourceIndex = 0;
  let originalLine = 0;
  let originalColumn = 0;
  let nameIndex = 0;
  let lineStart = 0;

  while (lineStart <= mappings.length) {
    const semicolon = mappings.indexOf(";", lineStart);
    const lineEnd = semicolon < 0 ? mappings.length : semicolon;
    const line = mappings.slice(lineStart, lineEnd);
    previousGeneratedColumn = 0;

    if (line !== "") {
      const fields = line.split(",");
      for (let segmentIndex = 0; segmentIndex < fields.length; segmentIndex += 1) {
        const field = fields[segmentIndex];
        if (field === "") {
          throw new SourceMapFormatError(
            `empty segment ${segmentIndex} on generated line ${generatedLine}`,
          );
        }
        const values = decodeSegment(field, generatedLine, segmentIndex);
        const generatedColumn =
          previousGeneratedColumn + values[0];
        if (generatedColumn < previousGeneratedColumn) {
          throw new SourceMapFormatError(
            `generated columns must be sorted on generated line ${generatedLine}`,
          );
        }
        previousGeneratedColumn = generatedColumn;

        if (values.length === 1) {
          segments.push({ generatedLine, generatedColumn });
          continue;
        }

        sourceIndex += values[1];
        originalLine += values[2];
        originalColumn += values[3];
        if (sourceIndex < 0) {
          throw new SourceMapFormatError(
            `negative source index on generated line ${generatedLine}`,
          );
        }
        if (originalLine < 0) {
          throw new SourceMapFormatError(
            `negative original line on generated line ${generatedLine}`,
          );
        }
        if (originalColumn < 0) {
          throw new SourceMapFormatError(
            `negative original column on generated line ${generatedLine}`,
          );
        }

        const segment: MappingSegment = {
          generatedLine,
          generatedColumn,
          sourceIndex,
          originalLine,
          originalColumn,
        };
        if (values.length === 5) {
          nameIndex += values[4];
          if (nameIndex < 0) {
            throw new SourceMapFormatError(
              `negative name index on generated line ${generatedLine}`,
            );
          }
          segments.push({ ...segment, nameIndex });
        } else {
          segments.push(segment);
        }
      }
    }

    if (semicolon < 0) {
      break;
    }
    generatedLine += 1;
    lineStart = semicolon + 1;
  }

  return segments;
}

function assertSegmentForEncoding(
  segment: MappingSegment,
  index: number,
): void {
  if (
    !Number.isSafeInteger(segment.generatedLine) ||
    segment.generatedLine < 0 ||
    !Number.isSafeInteger(segment.generatedColumn) ||
    segment.generatedColumn < 0
  ) {
    throw new SourceMapFormatError(
      `segment ${index} has invalid generated coordinates`,
    );
  }

  const sourceFields = [
    segment.sourceIndex,
    segment.originalLine,
    segment.originalColumn,
  ];
  const presentFields = sourceFields.filter(
    (value) => value !== undefined,
  ).length;
  if (presentFields !== 0 && presentFields !== sourceFields.length) {
    throw new SourceMapFormatError(
      `segment ${index} has incomplete original coordinates`,
    );
  }
  if (
    segment.nameIndex !== undefined &&
    presentFields !== sourceFields.length
  ) {
    throw new SourceMapFormatError(
      `segment ${index} has a name without original coordinates`,
    );
  }
  if (
    presentFields > 0 &&
    (!isMappedMappingSegment(segment) ||
      !Number.isSafeInteger(segment.sourceIndex) ||
      segment.sourceIndex < 0 ||
      !Number.isSafeInteger(segment.originalLine) ||
      segment.originalLine < 0 ||
      !Number.isSafeInteger(segment.originalColumn) ||
      segment.originalColumn < 0)
  ) {
    throw new SourceMapFormatError(
      `segment ${index} has invalid original coordinates`,
    );
  }
  if (
    segment.nameIndex !== undefined &&
    (!Number.isSafeInteger(segment.nameIndex) || segment.nameIndex < 0)
  ) {
    throw new SourceMapFormatError(`segment ${index} has an invalid name index`);
  }
}

interface IndexedSegment {
  readonly segment: MappingSegment;
  readonly originalIndex: number;
}

/**
 * Encodes segments into a canonical Source Map v3 mappings string.
 *
 * Segments are stably sorted by generated line and column. Generated-column
 * state resets per line, while source/original/name state persists across
 * lines as required by the v3 delta encoding.
 */
export function encodeMappings(
  inputSegments: readonly MappingSegment[],
): string {
  if (inputSegments.length === 0) {
    return "";
  }

  const indexed: IndexedSegment[] = inputSegments.map((segment, index) => {
    assertSegmentForEncoding(segment, index);
    return { segment, originalIndex: index };
  });
  indexed.sort(
    (left, right) =>
      left.segment.generatedLine - right.segment.generatedLine ||
      left.segment.generatedColumn - right.segment.generatedColumn ||
      left.originalIndex - right.originalIndex,
  );

  let sourceIndex = 0;
  let originalLine = 0;
  let originalColumn = 0;
  let nameIndex = 0;
  let currentLine = 0;
  let output = "";
  let index = 0;

  while (index < indexed.length) {
    const line = indexed[index].segment.generatedLine;
    output += ";".repeat(line - currentLine);
    currentLine = line;

    let generatedColumn = 0;
    let firstOnLine = true;
    while (index < indexed.length && indexed[index].segment.generatedLine === line) {
      const segment = indexed[index].segment;
      if (!firstOnLine) {
        output += ",";
      }
      firstOnLine = false;

      output += encodeVlq(segment.generatedColumn - generatedColumn);
      generatedColumn = segment.generatedColumn;

      if (isMappedMappingSegment(segment)) {
        output += encodeVlq(segment.sourceIndex - sourceIndex);
        output += encodeVlq(segment.originalLine - originalLine);
        output += encodeVlq(segment.originalColumn - originalColumn);
        sourceIndex = segment.sourceIndex;
        originalLine = segment.originalLine;
        originalColumn = segment.originalColumn;
        if (segment.nameIndex !== undefined) {
          output += encodeVlq(segment.nameIndex - nameIndex);
          nameIndex = segment.nameIndex;
        }
      }
      index += 1;
    }
  }

  return output;
}

function normalizeAndDecode(input: string | unknown): DecodedSourceMap {
  const sourceMap = normalizeSourceMap(input);
  const segments = decodeMappings(sourceMap.mappings);
  for (const segment of segments) {
    validateDecodedSegment(segment, sourceMap.sources.length, sourceMap.names.length);
  }
  return { ...sourceMap, segments };
}

/** Parses and validates a plain (non-indexed) Source Map v3 payload. */
export function parseSourceMap(input: string | unknown): SourceMapV3 {
  const { segments: _segments, ...sourceMap } = normalizeAndDecode(input);
  return sourceMap;
}

/** Parses a Source Map v3 payload and returns its decoded segments. */
export function decodeSourceMap(
  input: string | unknown,
): DecodedSourceMap {
  return normalizeAndDecode(input);
}
