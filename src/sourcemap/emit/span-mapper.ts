import {
  SpanTable,
  TextIndex,
  type ErasureRange,
  type PositionBias,
  type SpanMapping,
} from "../positions/index.ts";
import { SourceMapError } from "../positions/index.ts";
import type {
  ComposeEmissionOptions,
  EmissionText,
} from "./types.ts";

export interface SpanCandidate {
  readonly spanIndex: number;
  readonly originalOffset: number;
}

export interface ResolvedSpanInputs {
  readonly generatedText: TextIndex;
  readonly originalText: TextIndex | null;
  readonly spans: SpanTable | null;
  readonly sourceIndex: number;
  readonly bias: PositionBias;
}

export function asTextIndex(text: string | TextIndex): TextIndex {
  return text instanceof TextIndex ? text : new TextIndex(text);
}

export function resolveGeneratedText(
  options: ComposeEmissionOptions,
): TextIndex {
  const generated = options.generatedText ?? options.generated;
  if (generated === undefined) {
    throw new SourceMapError("generatedText is required");
  }
  return asTextIndex(generated);
}

export function resolveOriginalText(
  options: ComposeEmissionOptions,
): TextIndex | null {
  const original = options.originalText ?? options.original;
  return original === undefined ? null : asTextIndex(original);
}

function buildSpanTable(
  options: ComposeEmissionOptions,
  generated: TextIndex,
  original: TextIndex | null,
): SpanTable | null {
  if (options.spans !== undefined && options.erasures !== undefined) {
    throw new SourceMapError(
      "provide either spans or erasures, not both",
    );
  }

  if (options.spans !== undefined) {
    const table =
      options.spans instanceof SpanTable
        ? options.spans
        : new SpanTable(options.spans, {
            generatedLength: generated.text.length,
            ...(original === null ? {} : { originalLength: original.text.length }),
          });
    if (table.generatedLength > generated.text.length) {
      throw new SourceMapError("span table extends beyond generatedText");
    }
    if (
      original !== null &&
      table.originalLength > original.text.length
    ) {
      throw new SourceMapError("span table extends beyond originalText");
    }
    return table;
  }

  if (options.erasures !== undefined) {
    if (original === null) {
      throw new SourceMapError(
        "originalText is required when composing erasures",
      );
    }
    const table = SpanTable.fromErasures(
      original.text.length,
      options.erasures as readonly ErasureRange[],
    );
    if (table.generatedLength !== generated.text.length) {
      throw new SourceMapError(
        "erasure-derived span length does not match generatedText",
      );
    }
    return table;
  }

  return null;
}

export function resolveSpanInputs(
  options: ComposeEmissionOptions,
): ResolvedSpanInputs {
  const generatedText = resolveGeneratedText(options);
  const originalText = resolveOriginalText(options);
  const spans = buildSpanTable(options, generatedText, originalText);
  const sourceIndex = options.sourceIndex ?? 0;
  if (!Number.isSafeInteger(sourceIndex) || sourceIndex < 0) {
    throw new RangeError("sourceIndex must be a non-negative integer");
  }
  const bias = options.bias ?? "last";
  if (bias !== "first" && bias !== "last") {
    throw new TypeError('bias must be "first" or "last"');
  }
  return { generatedText, originalText, spans, sourceIndex, bias };
}

/**
 * Returns every span candidate at a generated UTF-16 offset.
 *
 * Exact duplicate ranges and repeated zero-width anchors are retained in
 * table order. A copied span endpoint is included only at table EOF.
 */
export function spanCandidatesAt(
  table: SpanTable,
  generatedOffset: number,
  includeEnd: boolean,
): readonly SpanCandidate[] {
  if (
    !Number.isSafeInteger(generatedOffset) ||
    generatedOffset < 0 ||
    generatedOffset > table.generatedLength
  ) {
    return [];
  }

  const candidates: SpanCandidate[] = [];
  for (let index = 0; index < table.spans.length; index += 1) {
    const span = table.spans[index];
    if (
      generatedOffset >= span.generatedStart &&
      generatedOffset < span.generatedEnd
    ) {
      candidates.push({
        spanIndex: index,
        originalOffset:
          span.originalStart + (generatedOffset - span.generatedStart),
      });
      continue;
    }
    if (
      generatedOffset === span.generatedStart &&
      span.generatedStart === span.generatedEnd
    ) {
      candidates.push({
        spanIndex: index,
        originalOffset: span.originalStart,
      });
      continue;
    }
    if (
      includeEnd &&
      generatedOffset === table.generatedLength &&
      generatedOffset === span.generatedEnd &&
      span.generatedStart < span.generatedEnd
    ) {
      candidates.push({
        spanIndex: index,
        originalOffset: span.originalEnd,
      });
    }
  }
  return candidates;
}

/** Generated offsets worth emitting in sparse mode. */
export function sparseOffsets(
  generated: TextIndex,
  table: SpanTable | null,
  extraOffsets: readonly number[] = [],
): readonly number[] {
  const offsets = new Set<number>([0, generated.text.length]);
  for (const line of generated.lines) {
    offsets.add(line.start);
  }
  if (table !== null) {
    for (const span of table.spans) {
      offsets.add(span.generatedStart);
      offsets.add(span.generatedEnd);
    }
  }
  for (const offset of extraOffsets) {
    offsets.add(offset);
  }
  return [...offsets]
    .filter((offset) => offset >= 0 && offset <= generated.text.length)
    .sort((left, right) => left - right);
}

export function generatedPositions(
  generated: TextIndex,
  dense: boolean,
  table: SpanTable | null,
  extraOffsets: readonly number[] = [],
): readonly { readonly line: number; readonly column: number; readonly offset: number }[] {
  const positions: { line: number; column: number; offset: number }[] = [];
  if (!dense) {
    for (const offset of sparseOffsets(generated, table, extraOffsets)) {
      const position = generated.positionAt(offset);
      positions.push({
        line: position.line,
        column: position.column,
        offset: position.offset,
      });
    }
    return positions;
  }

  for (let line = 0; line < generated.lines.length; line += 1) {
    const record = generated.lines[line];
    const length = record.end - record.start;
    for (let column = 0; column <= length; column += 1) {
      positions.push({
        line,
        column,
        offset: record.start + column,
      });
    }
  }
  return positions;
}

export function textAt(
  text: EmissionText | undefined,
  label: string,
): TextIndex {
  if (text === undefined) {
    throw new SourceMapError(`${label} is required`);
  }
  return asTextIndex(text);
}
