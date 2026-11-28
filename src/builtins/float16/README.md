# IEEE-754 binary16 builtins

`builtins.float16` implements the ES2025 `Float16Array`, `Math.f16round`, and
`DataView.prototype.getFloat16` / `setFloat16` semantics over a small shared
`ArrayBuffer` model.

## Conversion core

`binary16` performs round-to-nearest-even conversion with integer bit
operations. It covers normal and subnormal values, signed zero, ties to even,
underflow to signed zero, and the binary16 overflow boundary at `65520`.

- `f64_to_f16_bits` and `f64_bits_to_f16_bits` produce canonical quiet NaNs
  while preserving the NaN sign.
- `f64_to_f16_bits_exact` and `f64_bits_to_f16_bits_exact` retain the NaN
  payload and quiet/signaling distinction in the binary16 bit domain.
- `f16_bits_to_f64` and `f16_bits_to_f64_bits` decode every finite binary16
  value exactly; NaN sign, payload, and quietness are preserved by the
  bit-domain decoder.
- `Math.f16round` converts through binary16 exactly once, avoiding the
  double-rounding behavior of binary32 as an intermediate format.

The canonical constants are exported, including `0x0000`, `0x8000`, `0x0001`,
`0x03ff`, `0x0400`, `0x3c00`, `0x7bff`, `0x7c00`, and `0x7e00`.

## Buffers and views

`ArrayBuffer` owns a growable `Vec[u8]` plus shared state for resizability and
detachment. Copies of the struct alias the same backing vectors, so
`Float16Array` and `DataView` objects created from the same buffer observe each
other's writes and detachment state. An `ArrayBuffer` value is the explicit
owner: views created with `from_buffer`, `from_buffer_auto`, or `DataView`
borrow it, and destroying a borrowed `Float16Array` does not release the shared
storage.

```keel
import builtins.float16.{ArrayBuffer, DataView, Float16Array, Float16Error, Math}

fn demo() -> Result[void, Float16Error] {
    let buffer = try ArrayBuffer.new(8)
    defer buffer.destroy()

    let values = try Float16Array.from_buffer(buffer, 0, 2)
    values.set_element(0, 1.0006)

    let bytes = try DataView.new(buffer)
    let encoded = try bytes.get_f16_bits(0, true)
    let decoded = Math.f16round(1.0006)
    return Ok(void)
}
```

`Float16Array` validates negative lengths, detached buffers, two-byte
alignment, and view bounds. `from_buffer_auto` tracks resizable buffers;
out-of-bounds element reads return `None` and writes return `false`.

`DataView.get_float16(offset)` and `set_float16(offset, value)` are big-endian.
Use `get_float16_order` / `set_float16_order` for an explicit byte order, or
the `_le` / `_be` convenience forms. `get_f16_bits` and `set_f16_bits` expose
raw binary16 bit patterns for exact conformance checks.

## Metadata

`descriptors` exports the constructor and prototype names, lengths, and
`PropertyDescriptor` attributes. `Float16Array.BYTES_PER_ELEMENT` and
`Float16Array.prototype.BYTES_PER_ELEMENT` are non-writable, non-enumerable,
and non-configurable. `Symbol.toStringTag` metadata is configurable, and
`Math.f16round` plus the DataView methods use standard writable,
non-enumerable, configurable method descriptors.

## Verification

```sh
bash tests/dwu/060/run_tests.sh
```

The runner checks formatting and compilation, runs both suites normally and
under `--sanitize=mem`, checks patch whitespace, and verifies that the run does
not mutate the scoped worktree.
