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
const MAX_VLQ_GROUPS = 12;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MAX_UNSIGNED_BIGINT = MAX_SAFE_BIGINT * 2n + 1n;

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

  let unsigned = 0n;
  let scale = 1n;
  let index = startIndex;
  let groups = 0;
  let digit: number;
  let continuation: boolean;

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
    groups += 1;
    if (groups > MAX_VLQ_GROUPS) {
      throw new SourceMapFormatError(
        `VLQ value at index ${startIndex} is too large`,
      );
    }

    unsigned += BigInt(digit & VLQ_VALUE_MASK) * scale;
    if (unsigned > MAX_UNSIGNED_BIGINT) {
      throw new SourceMapFormatError(
        `VLQ value at index ${startIndex} exceeds JavaScript's safe integer range`,
      );
    }
    continuation = (digit & VLQ_CONTINUATION_BIT) !== 0;
    if (continuation) {
      scale *= BigInt(VLQ_RADIX);
    }
  } while (continuation);

  const magnitude = unsigned / 2n;
  if (magnitude > MAX_SAFE_BIGINT) {
    throw new SourceMapFormatError(
      `VLQ value at index ${startIndex} exceeds JavaScript's safe integer range`,
    );
  }
  const signed = unsigned % 2n === 1n ? -magnitude : magnitude;
  return { value: Number(signed), nextIndex: index };
}

/**
 * Encodes a signed integer using the Source Map v3 Base64 VLQ alphabet.
 */
export function encodeVlq(value: number): string {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError("VLQ values must be safe integers");
  }

  let unsigned = value < 0 ? BigInt(-value) * 2n + 1n : BigInt(value) * 2n;
  let output = "";
  do {
    let digit = Number(unsigned % BigInt(VLQ_RADIX));
    unsigned /= BigInt(VLQ_RADIX);
    if (unsigned > 0n) {
      digit |= VLQ_CONTINUATION_BIT;
    }
    output += BASE64[digit];
  } while (unsigned > 0n);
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
