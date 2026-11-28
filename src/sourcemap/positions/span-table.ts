import { SourceMapFormatError } from "./errors.ts";
import type { PositionBias } from "./types.ts";

/**
 * A half-open generated range mapped to a half-open original range.
 *
 * Generated and original offsets are absolute UTF-16 code-unit offsets.
 * Non-empty generated ranges must have the same UTF-16 length as their
 * original range. Empty generated ranges are anchors: they can represent a
 * collapsed erasure whose original range is non-empty.
 */
export interface SpanMapping {
  readonly generatedStart: number;
  readonly generatedEnd: number;
  readonly originalStart: number;
  readonly originalEnd: number;
  readonly label?: string;
}

export interface ErasureRange {
  readonly start: number;
  readonly end: number;
}

export interface SpanLookupOptions {
  /**
   * Selects among repeated ranges/anchors at the same generated position.
   * The default is "last".
   */
  readonly bias?: PositionBias;
  /** Whether a copied range may include its endpoint at table EOF. Defaults to true. */
  readonly includeEnd?: boolean;
}

export interface SpanLookup {
  readonly span: SpanMapping;
  /** Index in the table's normalized `spans` array. */
  readonly spanIndex: number;
  readonly generatedOffset: number;
  readonly originalOffset: number;
}

export interface SpanTableOptions {
  /** Optional known generated length; must contain every generated span. */
  readonly generatedLength?: number;
  /** Optional known original length; must contain every original span. */
  readonly originalLength?: number;
}

interface IndexedSpan {
  readonly span: SpanMapping;
  readonly index: number;
}

function isNonNegativeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function assertOffset(value: number, label: string): void {
  if (!isNonNegativeInteger(value)) {
    throw new SourceMapFormatError(`${label} must be a non-negative integer`);
  }
}

function validateSpan(span: SpanMapping, index: number): void {
  assertOffset(span.generatedStart, `span ${index} generatedStart`);
  assertOffset(span.generatedEnd, `span ${index} generatedEnd`);
  assertOffset(span.originalStart, `span ${index} originalStart`);
  assertOffset(span.originalEnd, `span ${index} originalEnd`);
  if (span.generatedEnd < span.generatedStart) {
    throw new SourceMapFormatError(
      `span ${index} has a negative generated range`,
    );
  }
  if (span.originalEnd < span.originalStart) {
    throw new SourceMapFormatError(
      `span ${index} has a negative original range`,
    );
  }
  if (span.label !== undefined && typeof span.label !== "string") {
    throw new SourceMapFormatError(`span ${index} label must be a string`);
  }

  const generatedLength = span.generatedEnd - span.generatedStart;
  const originalLength = span.originalEnd - span.originalStart;
  if (generatedLength > 0 && generatedLength !== originalLength) {
    throw new SourceMapFormatError(
      `span ${index} copies ${generatedLength} generated UTF-16 units from ${originalLength} original units`,
    );
  }
}

function compareSpans(left: IndexedSpan, right: IndexedSpan): number {
  return (
    left.span.generatedStart - right.span.generatedStart ||
    left.span.generatedEnd - right.span.generatedEnd ||
    left.index - right.index
  );
}

/**
 * Ordered generated-to-original span table for lossless copies and collapsed
 * erasures.
 *
 * Partial overlap between non-empty generated ranges is rejected. Exact
 * duplicate ranges and zero-width anchors are allowed so repeated mappings can
 * be represented and selected with first/last bias.
 */
export class SpanTable {
  readonly spans: readonly SpanMapping[];
  readonly generatedLength: number;
  readonly originalLength: number;
  private readonly indexed: readonly IndexedSpan[];

  constructor(
    spans: readonly SpanMapping[],
    options: SpanTableOptions = {},
  ) {
    if (!Array.isArray(spans)) {
      throw new TypeError("spans must be an array");
    }
    spans.forEach(validateSpan);

    const indexed = spans
      .map((span, index) => ({ span, index }))
      .sort(compareSpans);

    let maxGeneratedEnd = 0;
    let maxOriginalEnd = 0;
    let covering: IndexedSpan | null = null;
    for (const entry of indexed) {
      const span = entry.span;
      maxGeneratedEnd = Math.max(maxGeneratedEnd, span.generatedEnd);
      maxOriginalEnd = Math.max(maxOriginalEnd, span.originalEnd);

      if (span.generatedStart < span.generatedEnd) {
        if (
          covering !== null &&
          span.generatedStart < covering.span.generatedEnd
        ) {
          const exactDuplicate =
            span.generatedStart === covering.span.generatedStart &&
            span.generatedEnd === covering.span.generatedEnd;
          if (!exactDuplicate) {
            throw new SourceMapFormatError(
              `overlapping generated spans at ${span.generatedStart}:${span.generatedEnd}`,
            );
          }
        }
        if (
          covering === null ||
          span.generatedEnd > covering.span.generatedEnd
        ) {
          covering = entry;
        }
      }
    }

    const generatedLength = options.generatedLength ?? maxGeneratedEnd;
    const originalLength = options.originalLength ?? maxOriginalEnd;
    assertOffset(generatedLength, "generatedLength");
    assertOffset(originalLength, "originalLength");
    if (generatedLength < maxGeneratedEnd) {
      throw new SourceMapFormatError(
        "generatedLength is smaller than a generated span",
      );
    }
    if (originalLength < maxOriginalEnd) {
      throw new SourceMapFormatError(
        "originalLength is smaller than an original span",
      );
    }

    this.spans = indexed.map((entry) => entry.span);
    this.generatedLength = generatedLength;
    this.originalLength = originalLength;
    this.indexed = indexed;
  }

  /**
   * Builds a span table by removing sorted, non-overlapping original ranges.
   *
   * Each erasure contributes a zero-width generated anchor at its collapse
   * point. Copied ranges around erasures become ordinary spans, including the
   * line terminators between them.
   */
  static fromErasures(
    originalLength: number,
    erasures: readonly ErasureRange[],
  ): SpanTable {
    assertOffset(originalLength, "originalLength");
    if (!Array.isArray(erasures)) {
      throw new TypeError("erasures must be an array");
    }

    const ordered = erasures
      .map((range, index) => ({ range, index }))
      .sort(
        (left, right) =>
          left.range.start - right.range.start ||
          left.range.end - right.range.end ||
          left.index - right.index,
      );

    const spans: SpanMapping[] = [];
    let originalCursor = 0;
    let generatedCursor = 0;
    for (const { range } of ordered) {
      assertOffset(range.start, "erasure start");
      assertOffset(range.end, "erasure end");
      if (range.end < range.start) {
        throw new SourceMapFormatError("erasure end precedes its start");
      }
      if (range.end > originalLength) {
        throw new SourceMapFormatError(
          "erasure extends beyond the original text",
        );
      }
      if (range.start < originalCursor) {
        throw new SourceMapFormatError("erasures overlap");
      }

      if (range.start > originalCursor) {
        const length = range.start - originalCursor;
        spans.push({
          generatedStart: generatedCursor,
          generatedEnd: generatedCursor + length,
          originalStart: originalCursor,
          originalEnd: range.start,
          label: "copy",
        });
        generatedCursor += length;
      }
      if (range.end > range.start) {
        spans.push({
          generatedStart: generatedCursor,
          generatedEnd: generatedCursor,
          originalStart: range.start,
          originalEnd: range.end,
          label: "erased",
        });
      }
      originalCursor = range.end;
    }

    if (originalCursor < originalLength) {
      const length = originalLength - originalCursor;
      spans.push({
        generatedStart: generatedCursor,
        generatedEnd: generatedCursor + length,
        originalStart: originalCursor,
        originalEnd: originalLength,
        label: "copy",
      });
    }
    if (spans.length === 0) {
      spans.push({
        generatedStart: 0,
        generatedEnd: 0,
        originalStart: 0,
        originalEnd: 0,
        label: "copy",
      });
    }

    return new SpanTable(spans, {
      generatedLength: generatedCursor + (originalLength - originalCursor),
      originalLength,
    });
  }

  /**
   * Looks up a generated UTF-16 offset.
   *
   * Non-empty spans use [start, end). The table-wide generated end is also
   * accepted so callers can map an end-of-file position. Gaps and offsets
   * outside the table return null.
   */
  lookup(
    generatedOffset: number,
    options: SpanLookupOptions = {},
  ): SpanLookup | null {
    if (
      !isNonNegativeInteger(generatedOffset) ||
      generatedOffset > this.generatedLength
    ) {
      return null;
    }

    let candidates: IndexedSpan[] = [];

    let low = 0;
    let high = this.indexed.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (this.indexed[middle].span.generatedStart <= generatedOffset) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    const upper = low - 1;

    let index = upper;
    while (
      index >= 0 &&
      this.indexed[index].span.generatedStart === generatedOffset
    ) {
      candidates.push(this.indexed[index]);
      index -= 1;
    }

    if (candidates.length === 0) {
      while (index >= 0) {
        const entry = this.indexed[index];
        const span = entry.span;
        if (span.generatedStart === span.generatedEnd) {
          index -= 1;
          continue;
        }
        if (span.generatedEnd > generatedOffset) {
          let groupStart = index;
          while (
            groupStart > 0 &&
            this.indexed[groupStart - 1].span.generatedStart ===
              span.generatedStart &&
            this.indexed[groupStart - 1].span.generatedEnd === span.generatedEnd
          ) {
            groupStart -= 1;
          }
          for (let group = groupStart; group <= index; group += 1) {
            candidates.push(this.indexed[group]);
          }
        }
        break;
      }
    }

    if (
      candidates.length === 0 &&
      (options.includeEnd ?? true) &&
      generatedOffset === this.generatedLength &&
      generatedOffset > 0
    ) {
      for (const entry of this.indexed) {
        if (
          entry.span.generatedStart < entry.span.generatedEnd &&
          entry.span.generatedEnd === generatedOffset
        ) {
          candidates.push(entry);
        }
      }
    }

    if (candidates.length === 0) {
      return null;
    }
    candidates.sort(compareSpans);
    const selected =
      options.bias === "first"
        ? candidates[0]
        : candidates[candidates.length - 1];
    const span = selected.span;
    const delta = generatedOffset - span.generatedStart;
    const originalOffset =
      span.generatedStart === span.generatedEnd
        ? span.originalStart
        : span.originalStart + delta;
    return {
      span,
      spanIndex: selected.index,
      generatedOffset,
      originalOffset,
    };
  }
}
