import assert from "node:assert/strict";
import { test } from "node:test";

import {
  TextIndex,
  lineStarts,
  utf16OffsetToUtf8ByteOffset,
  utf8ByteOffsetToUtf16Offset,
} from "../../../src/sourcemap/positions/index.ts";

test("TextIndex treats LF and CRLF as one line terminator", () => {
  const lf = new TextIndex("one\ntwo\n");
  const crlf = new TextIndex("one\r\ntwo\r\n");

  assert.deepEqual(lineStarts("one\ntwo\n"), [0, 4, 8]);
  assert.deepEqual(lineStarts("one\r\ntwo\r\n"), [0, 5, 10]);
  assert.equal(lf.lineCount, 3);
  assert.equal(crlf.lineCount, 3);
  assert.deepEqual(lf.positionAt(4), { line: 1, column: 0, offset: 4 });
  assert.deepEqual(crlf.positionAt(5), { line: 1, column: 0, offset: 5 });
  assert.deepEqual(lf.positionAt(7), { line: 1, column: 3, offset: 7 });
  assert.deepEqual(crlf.positionAt(8), { line: 1, column: 3, offset: 8 });
});

test("TextIndex normalizes offsets inside CRLF to content end", () => {
  const index = new TextIndex("a\r\nb");
  assert.deepEqual(index.positionAt(0), { line: 0, column: 0, offset: 0 });
  assert.deepEqual(index.positionAt(1), { line: 0, column: 1, offset: 1 });
  assert.deepEqual(index.positionAt(2), { line: 0, column: 1, offset: 1 });
  assert.deepEqual(index.positionAt(3), { line: 1, column: 0, offset: 3 });
  assert.deepEqual(index.positionAt(4), { line: 1, column: 1, offset: 4 });
  assert.equal(index.offsetAt(0, 1), 1);
  assert.equal(index.offsetAt(1, 0), 3);
});

test("TextIndex handles empty text, empty lines, and lone CR", () => {
  const empty = new TextIndex("");
  assert.equal(empty.lineCount, 1);
  assert.deepEqual(empty.positionAt(0), { line: 0, column: 0, offset: 0 });

  const blankLines = new TextIndex("\n\r\n\n");
  assert.equal(blankLines.lineCount, 4);
  assert.deepEqual(
    blankLines.lines.map((line) => [line.start, line.end, line.terminatorLength]),
    [
      [0, 0, 1],
      [1, 1, 2],
      [3, 3, 1],
      [4, 4, 0],
    ],
  );

  const loneCr = new TextIndex("a\rb");
  assert.deepEqual(loneCr.lines.map((line) => line.start), [0, 2]);
  assert.deepEqual(loneCr.positionAt(2), { line: 1, column: 0, offset: 2 });
});

test("TextIndex validates line and column bounds", () => {
  const index = new TextIndex("ab\r\nc");
  assert.equal(index.lineLength(0), 2);
  assert.equal(index.lineLength(1), 1);
  assert.throws(() => index.positionAt(-1), RangeError);
  assert.throws(() => index.positionAt(6), RangeError);
  assert.throws(() => index.offsetAt(2, 0), RangeError);
  assert.throws(() => index.offsetAt(0, 3), RangeError);
  assert.throws(() => index.offsetAt(0, 1.5), RangeError);
});

test("UTF-16 and UTF-8 offsets differ for astral characters", () => {
  const text = "A😀B";
  assert.equal(text.length, 4);
  assert.equal(utf16OffsetToUtf8ByteOffset(text, 0), 0);
  assert.equal(utf16OffsetToUtf8ByteOffset(text, 1), 1);
  assert.equal(utf16OffsetToUtf8ByteOffset(text, 3), 5);
  assert.equal(utf16OffsetToUtf8ByteOffset(text, 4), 6);
  assert.equal(utf8ByteOffsetToUtf16Offset(text, 0), 0);
  assert.equal(utf8ByteOffsetToUtf16Offset(text, 1), 1);
  assert.equal(utf8ByteOffsetToUtf16Offset(text, 5), 3);
  assert.equal(utf8ByteOffsetToUtf16Offset(text, 6), 4);
  assert.throws(() => utf16OffsetToUtf8ByteOffset(text, 2), RangeError);
  assert.throws(() => utf8ByteOffsetToUtf16Offset(text, 3), RangeError);
});

test("TextIndex handles astral columns in both line-ending styles", () => {
  const lf = new TextIndex("😀x\n😀y");
  const crlf = new TextIndex("😀x\r\n😀y");
  assert.deepEqual(lf.positionAt(3), { line: 0, column: 3, offset: 3 });
  assert.deepEqual(crlf.positionAt(4), { line: 0, column: 3, offset: 3 });
  assert.deepEqual(lf.positionAt(4), { line: 1, column: 0, offset: 4 });
  assert.deepEqual(crlf.positionAt(5), { line: 1, column: 0, offset: 5 });
  assert.equal(lf.offsetAt(1, 2), 6);
  assert.equal(crlf.offsetAt(1, 2), 7);
});

test("display coordinates are explicitly one-based", () => {
  assert.deepEqual(
    TextIndex.toDisplay({ line: 2, column: 7 }),
    { line: 3, column: 8 },
  );
  assert.deepEqual(
    TextIndex.fromDisplay({ line: 3, column: 8 }),
    { line: 2, column: 7 },
  );
  assert.throws(() => TextIndex.fromDisplay({ line: 0, column: 1 }), RangeError);
  assert.throws(() => TextIndex.fromDisplay({ line: 1, column: 0 }), RangeError);
});
