import { SourceMapFormatError } from "./errors.ts";

const BASE64 =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const BASE64_VALUES: readonly number[] = (() => {
  const values = new Array<number>(128).fill(-1);
  for (let index = 0; index < BASE64.length; index += 1) {
    values[BASE64.charCodeAt(index)] = index;
  }
  return values;
})();

const VLQ_CONTINUATION_BIT = 0x20;
const VLQ_VALUE_MASK = 0x1f;
const VLQ_RADIX = 0x20;
const MIN_SIGNED_VLQ = -(2 ** 31);
const MAX_SIGNED_VLQ = 2 ** 31 - 1;
const UNSIGNED_VLQ_LIMIT = 2 ** 32;

export interface VlqDecodeResult {
  readonly value: number;
  /** Index of the first code unit after the VLQ value. */
  readonly nextIndex: number;
}

function digitValue(codeUnit: number): number {
  return codeUnit < BASE64_VALUES.length
    ? BASE64_VALUES[codeUnit]
    : -1;
}

/**
 * Decodes one Base64 VLQ value beginning at `startIndex`.
 *
 * The caller decides where a mapping field ends; this function stops at the
 * first character without the continuation bit.
 */
export function decodeVlq(
  input: string,
  startIndex = 0,
): VlqDecodeResult {
  if (
    !Number.isSafeInteger(startIndex) ||
    startIndex < 0 ||
    startIndex >= input.length
  ) {
    throw new RangeError("startIndex must point inside the VLQ input");
  }

  let unsigned = 0;
  let scale = 1;
  let index = startIndex;
  let digit: number;

  do {
    if (index >= input.length) {
      throw new SourceMapFormatError(
        `truncated VLQ value at index ${startIndex}`,
      );
    }
    const codeUnit = input.charCodeAt(index);
    digit = digitValue(codeUnit);
    if (digit < 0) {
      throw new SourceMapFormatError(
        `invalid Base64 VLQ character ${JSON.stringify(input[index])} at index ${index}`,
      );
    }
    index += 1;
    unsigned += (digit & VLQ_VALUE_MASK) * scale;
    if (unsigned >= UNSIGNED_VLQ_LIMIT) {
      throw new SourceMapFormatError(
        `VLQ value at index ${startIndex} exceeds the signed 32-bit range`,
      );
    }
    // Higher groups may be zero. Cap their scale to keep arithmetic exact.
    scale = Math.min(scale * VLQ_RADIX, UNSIGNED_VLQ_LIMIT);
  } while ((digit & VLQ_CONTINUATION_BIT) !== 0);

  // ECMA-426 assigns the sign-only encoding to the minimum signed value.
  if (unsigned === 1) {
    return { value: MIN_SIGNED_VLQ, nextIndex: index };
  }
  const magnitude = Math.floor(unsigned / 2);
  const signed = unsigned % 2 === 1 ? -magnitude : magnitude;
  return { value: signed, nextIndex: index };
}

/**
 * Encodes a signed integer using the Source Map v3 Base64 VLQ alphabet.
 */
export function encodeVlq(value: number): string {
  if (
    !Number.isInteger(value) ||
    value < MIN_SIGNED_VLQ ||
    value > MAX_SIGNED_VLQ
  ) {
    throw new RangeError("VLQ values must be signed 32-bit integers");
  }
  if (value === MIN_SIGNED_VLQ) {
    return "B";
  }

  let unsigned = value < 0 ? -value * 2 + 1 : value * 2;
  let output = "";
  do {
    let digit = unsigned % VLQ_RADIX;
    unsigned = Math.floor(unsigned / VLQ_RADIX);
    if (unsigned > 0) {
      digit |= VLQ_CONTINUATION_BIT;
    }
    output += BASE64[digit];
  } while (unsigned > 0);
  return output;
}

/** Decodes a bare sequence of adjacent Base64 VLQ values. */
export function decodeVlqSequence(input: string): number[] {
  if (input === "") {
    return [];
  }
  const values: number[] = [];
  let index = 0;
  while (index < input.length) {
    const decoded = decodeVlq(input, index);
    values.push(decoded.value);
    index = decoded.nextIndex;
  }
  return values;
}

/** Encodes a sequence of signed integers as adjacent Base64 VLQ values. */
export function encodeVlqSequence(values: readonly number[]): string {
  let output = "";
  for (const value of values) {
    output += encodeVlq(value);
  }
  return output;
}

/** The Source Map v3 Base64 alphabet, in digit order. */
export const BASE64_VLQ_ALPHABET = BASE64;
