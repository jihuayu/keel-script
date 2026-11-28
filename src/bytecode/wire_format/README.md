# KBC1 bytecode wire format

KBC1 is the canonical, versioned binary carrier for Kovar Bytecode. Version
1.0 is defined here. Every integer is little-endian and fixed-width; readers
must not infer native structure layout.

## Header

The file starts with a 32-byte header:

| Offset | Width | Field |
| ---: | ---: | --- |
| 0 | 4 | Magic bytes `KBC1` (`4b 42 43 31`) |
| 4 | 2 | Major version (`1`) |
| 6 | 2 | Minor version (`0`) |
| 8 | 4 | Flags (must be zero) |
| 12 | 2 | Section count (`5`) |
| 14 | 2 | Directory entry size (`24`) |
| 16 | 4 | Total file size |
| 20 | 4 | Directory offset (`32`) |
| 24 | 4 | Payload offset (`152`) |
| 28 | 4 | Reserved (must be zero) |

The directory follows immediately. It contains exactly five entries in
ascending section order:

| Offset | Width | Field |
| ---: | ---: | --- |
| 0 | 2 | Section kind (`1` source, `2` limits, `3` constants, `4` functions, `5` code) |
| 2 | 2 | Flags (must be zero) |
| 4 | 4 | Section offset |
| 8 | 4 | Section payload length |
| 12 | 4 | Reserved (must be zero) |
| 16 | 8 | Reserved (must be zero) |

Section offsets are eight-byte aligned and strictly follow the previous
payload after zero padding. The final padded section end is the exact file
size; trailing bytes and non-zero padding are invalid.

## Source section

The source section records the source URI and identity:

1. `u32` URI byte length.
2. URI bytes. Version 1 requires a non-empty printable ASCII URI.
3. 32 raw SHA-256 digest bytes of the original source.
4. `u64` source byte length.

## Resource limits section

The limits payload is exactly 32 bytes:

1. `u32` maximum stack slots per function.
2. `u32` maximum locals per function.
3. `u32` maximum constants in the module.
4. `u32` maximum instructions in the module.
5. `u32` maximum recursion depth.
6. `u32` reserved, must be zero.
7. `u64` maximum runtime memory in bytes.

## Constant pool

The payload starts with a `u32` constant count, followed by tagged values:

| Tag | Value |
| ---: | --- |
| 0 | undefined |
| 1 | null |
| 2 | boolean false |
| 3 | boolean true |
| 4 | signed 64-bit integer |
| 5 | canonical IEEE-754 binary64 bits |
| 6 | `u32` UTF-8 byte length followed by the bytes |

Constant text must be well-formed UTF-8 and must not contain U+0000. KBC1
defines text through the NUL-terminated bootstrap `String` ABI, so an encoder
rejects an embedded NUL as `invalid_constant` and a decoder rejects one as
`invalid_utf8`.

All NaN payloads canonicalize to `0x7ff8000000000000`. A decoder rejects any
other NaN bit pattern. Integer and float tags remain distinct.

## Functions and code

The function payload starts with a `u32` function count. Each descriptor is:

1. `u32` UTF-8 function-name byte length and the name bytes.
2. `u16` flags.
3. `u16` reserved, must be zero.
4. `u32` parameter count.
5. `u32` local count.
6. `u32` maximum stack slots.
7. `u32` code offset relative to the code payload.
8. `u32` instruction count.

Code offsets are instruction-aligned. Functions cover the code payload in
order without gaps, overlaps, or unclaimed instructions. Every instruction
is exactly 16 bytes:

| Offset | Width | Field |
| ---: | ---: | --- |
| 0 | 1 | Opcode |
| 1 | 1 | Flags |
| 2 | 2 | Operand A |
| 4 | 2 | Operand B |
| 6 | 2 | Operand C |
| 8 | 8 | Signed immediate |

## Failure model

Decoding is transactional. A decoder returns an error and no module for bad
magic, an unsupported version, malformed or overlapping directories,
misalignment, non-zero padding, truncation, trailing data, non-canonical
values, integer overflow, or any declared/global resource limit violation.
