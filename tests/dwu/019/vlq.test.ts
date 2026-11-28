import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BASE64_VLQ_ALPHABET,
  decodeVlq,
  decodeVlqSequence,
  encodeVlq,
  encodeVlqSequence,
  SourceMapFormatError,
} from "../../../src/sourcemap/positions/index.ts";

test("VLQ uses the canonical Source Map v3 alphabet", () => {
  assert.equal(
    BASE64_VLQ_ALPHABET,
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",
  );
});

test("VLQ decodes the canonical signed examples", () => {
  const examples: ReadonlyArray<readonly [string, number]> = [
    ["A", 0],
    ["B", -(2 ** 31)],
    ["C", 1],
    ["D", -1],
    ["E", 2],
    ["F", -2],
    ["gB", 16],
    ["hB", -16],
    ["gC", 32],
  ];
  for (const [encoded, value] of examples) {
    assert.deepEqual(decodeVlq(encoded), {
      value,
      nextIndex: encoded.length,
    });
  }
});

test("VLQ decodes Source Map mapping fields", () => {
  assert.deepEqual(decodeVlqSequence("AAAA"), [0, 0, 0, 0]);
  assert.deepEqual(decodeVlqSequence("AACA"), [0, 0, 1, 0]);
  assert.deepEqual(decodeVlqSequence("AAgBCC"), [0, 0, 16, 1, 1]);
});

test("VLQ encoding round-trips boundary and large values", () => {
  const values = [
    0,
    1,
    -1,
    15,
    16,
    -16,
    31,
    32,
    -32,
    511,
    512,
    -512,
    2 ** 31 - 1,
    -(2 ** 31),
    -(2 ** 31) + 1,
  ];
  for (const value of values) {
    assert.equal(decodeVlqSequence(encodeVlq(value))[0], value);
  }
  assert.deepEqual(decodeVlqSequence(encodeVlqSequence(values)), values);
  assert.equal(encodeVlq(-(2 ** 31)), "B");
  assert.equal(encodeVlq(2 ** 31 - 1), "+/////D");
});

test("VLQ bounds apply to the value including when high groups are zero", () => {
  assert.equal(decodeVlq("h" + "g".repeat(12) + "A").value, -(2 ** 31));
  assert.throws(() => decodeVlq("ggggggE"), SourceMapFormatError);
  assert.throws(() => decodeVlq("hgggggE"), SourceMapFormatError);
  assert.throws(() => encodeVlq(2 ** 31), RangeError);
  assert.throws(() => encodeVlq(-(2 ** 31) - 1), RangeError);
});

test("VLQ decode reports invalid and truncated values", () => {
  assert.throws(() => decodeVlq("!"), SourceMapFormatError);
  assert.throws(() => decodeVlq("g"), SourceMapFormatError);
  assert.throws(() => decodeVlq(""), RangeError);
  assert.throws(() => decodeVlq("A", 1), RangeError);
  assert.throws(() => encodeVlq(1.5), RangeError);
  assert.throws(() => encodeVlq(Number.MAX_SAFE_INTEGER + 1), RangeError);
});
