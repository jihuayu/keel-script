import type { DisplayPosition, OffsetPosition, Position } from "./types.ts";

const CARRIAGE_RETURN = 13;
const LINE_FEED = 10;

export interface TextLine {
  /** UTF-16 offset of the first content code unit. */
  readonly start: number;
  /** UTF-16 offset immediately after the last content code unit. */
  readonly end: number;
  /** Length of the line terminator: 0, 1, or 2 ("\r\n"). */
  readonly terminatorLength: number;
}

function assertIntegerInRange(
  value: number,
  min: number,
  max: number,
  label: string,
): void {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${label} must be an integer in [${min}, ${max}]`);
  }
}

function isHighSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xd800 && codeUnit <= 0xdbff;
}

function isLowSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xdc00 && codeUnit <= 0xdfff;
}

/**
 * UTF-8 byte length of the code point beginning at `index` and the number of
 * UTF-16 code units it occupies. Unpaired surrogates use the replacement
 * character's three-byte encoding.
 */
function utf8UnitAt(
  text: string,
  index: number,
): { units: number; bytes: number } {
  const codeUnit = text.charCodeAt(index);
  if (
    isHighSurrogate(codeUnit) &&
    index + 1 < text.length &&
    isLowSurrogate(text.charCodeAt(index + 1))
  ) {
    return { units: 2, bytes: 4 };
  }
  if (codeUnit < 0x80) {
    return { units: 1, bytes: 1 };
  }
  if (codeUnit < 0x800) {
    return { units: 1, bytes: 2 };
  }
  return { units: 1, bytes: 3 };
}

/**
 * Indexes a JavaScript string by zero-based line and UTF-16 code-unit column.
 *
 * LF, CRLF, and lone CR are recognized. A CRLF pair is one line terminator,
 * never a blank line. Positions inside a terminator normalize to the preceding
 * line's content end, so CR is not exposed as a phantom content column.
 */
export class TextIndex {
  readonly text: string;
  readonly lines: readonly TextLine[];
  private readonly starts: readonly number[];
  private readonly utf8PrefixBytes: readonly number[];

  constructor(text: string) {
    if (typeof text !== "string") {
      throw new TypeError("text must be a string");
    }
    this.text = text;

    const starts: number[] = [0];
    const terminators: number[] = [];
    let index = 0;
    while (index < text.length) {
      const codeUnit = text.charCodeAt(index);
      if (codeUnit === CARRIAGE_RETURN) {
        const length =
          text.charCodeAt(index + 1) === LINE_FEED ? 2 : 1;
        terminators.push(length);
        index += length;
        starts.push(index);
      } else if (codeUnit === LINE_FEED) {
        terminators.push(1);
        index += 1;
        starts.push(index);
      } else {
        index += 1;
      }
    }
    terminators.push(0);

    const lines: TextLine[] = starts.map((start, line) => ({
      start,
      end: start + (terminators[line] === 0
        ? text.length - start
        : starts[line + 1] - terminators[line] - start),
      terminatorLength: terminators[line],
    }));

    this.starts = starts;
    this.lines = lines;

    const prefixBytes = new Array<number>(text.length + 1);
    prefixBytes[0] = 0;
    let offset = 0;
    while (offset < text.length) {
      const unit = utf8UnitAt(text, offset);
      const byteStart = prefixBytes[offset];
      prefixBytes[offset + 1] = byteStart + unit.bytes;
      if (unit.units === 2) {
        prefixBytes[offset + 2] = byteStart + unit.bytes;
      }
      offset += unit.units;
    }
    this.utf8PrefixBytes = prefixBytes;
  }

  get lineCount(): number {
    return this.lines.length;
  }

  /** Returns a line record after validating its zero-based index. */
  lineAt(line: number): TextLine {
    assertIntegerInRange(line, 0, this.lineCount - 1, "line");
    return this.lines[line];
  }

  /**
   * Maps an absolute UTF-16 offset to a zero-based line/column position.
   *
   * The returned `offset` may differ from the input only when the input points
   * inside a CRLF pair: both CR and LF normalize to the content end.
   */
  positionAt(offset: number): OffsetPosition {
    assertIntegerInRange(offset, 0, this.text.length, "offset");

    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (this.starts[middle] <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }

    const line = this.lines[low];
    const normalizedOffset =
      offset > line.end && line.terminatorLength > 0 ? line.end : offset;
    return {
      line: low,
      column: normalizedOffset - line.start,
      offset: normalizedOffset,
    };
  }

  /**
   * Maps a zero-based line/column to an absolute UTF-16 offset.
   *
   * Columns may point at the content end but not into or beyond a terminator.
   * Use the following line's column 0 to address the code unit after a
   * terminator.
   */
  offsetAt(line: number, column: number): number {
    const record = this.lineAt(line);
    assertIntegerInRange(
      column,
      0,
      record.end - record.start,
      "column",
    );
    return record.start + column;
  }

  /** Maps a zero-based position to an absolute UTF-16 offset. */
  offsetFor(position: Position): number {
    return this.offsetAt(position.line, position.column);
  }

  /** UTF-16 column length of a line, excluding its terminator. */
  lineLength(line: number): number {
    const record = this.lineAt(line);
    return record.end - record.start;
  }

  /**
   * Converts a UTF-16 code-unit offset to a UTF-8 byte offset.
   *
   * An offset that splits a surrogate pair is rejected rather than silently
   * producing a byte position inside a UTF-8 scalar value.
   */
  utf8ByteOffsetAt(offset: number): number {
    assertIntegerInRange(offset, 0, this.text.length, "offset");
    if (
      offset > 0 &&
      offset < this.text.length &&
      isHighSurrogate(this.text.charCodeAt(offset - 1)) &&
      isLowSurrogate(this.text.charCodeAt(offset))
    ) {
      throw new RangeError("offset splits a UTF-16 surrogate pair");
    }
    return this.utf8PrefixBytes[offset];
  }

  /**
   * Converts a UTF-8 byte offset to a UTF-16 code-unit offset.
   *
   * Byte offsets inside a multi-byte sequence are rejected.
   */
  utf16OffsetAtByte(byteOffset: number): number {
    if (
      !Number.isSafeInteger(byteOffset) ||
      byteOffset < 0 ||
      byteOffset > this.utf8PrefixBytes[this.text.length]
    ) {
      throw new RangeError("byteOffset is outside the UTF-8 text");
    }

    let offset = 0;
    while (offset < this.text.length) {
      const unit = utf8UnitAt(this.text, offset);
      const byteStart = this.utf8PrefixBytes[offset];
      const byteEnd = this.utf8PrefixBytes[offset + unit.units];
      if (byteOffset === byteStart) {
        return offset;
      }
      if (byteOffset < byteEnd) {
        throw new RangeError("byteOffset splits a UTF-8 scalar value");
      }
      offset += unit.units;
    }
    return this.text.length;
  }

  /** Converts a zero-based position to one-based display coordinates. */
  static toDisplay(position: Position): DisplayPosition {
    assertIntegerInRange(position.line, 0, Number.MAX_SAFE_INTEGER, "line");
    assertIntegerInRange(position.column, 0, Number.MAX_SAFE_INTEGER, "column");
    return { line: position.line + 1, column: position.column + 1 };
  }

  /** Converts one-based display coordinates to a zero-based position. */
  static fromDisplay(position: DisplayPosition): Position {
    if (
      !Number.isSafeInteger(position.line) ||
      !Number.isSafeInteger(position.column) ||
      position.line < 1 ||
      position.column < 1
    ) {
      throw new RangeError("display line and column are one-based integers");
    }
    return { line: position.line - 1, column: position.column - 1 };
  }
}

/** Converts a UTF-16 offset in `text` to a UTF-8 byte offset. */
export function utf16OffsetToUtf8ByteOffset(
  text: string,
  offset: number,
): number {
  return new TextIndex(text).utf8ByteOffsetAt(offset);
}

/** Converts a UTF-8 byte offset in `text` to a UTF-16 code-unit offset. */
export function utf8ByteOffsetToUtf16Offset(
  text: string,
  byteOffset: number,
): number {
  return new TextIndex(text).utf16OffsetAtByte(byteOffset);
}

/**
 * Builds the absolute UTF-16 offset of the first code unit on each line.
 * This is a lightweight alternative to TextIndex for callers that only need
 * line starts.
 */
export function lineStarts(text: string): readonly number[] {
  const index = new TextIndex(text);
  return index.lines.map((line) => line.start);
}
