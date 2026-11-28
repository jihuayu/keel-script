# Text Codecs

`builtins.text_codec` implements WHATWG `TextEncoder`, `TextDecoder`,
`TextEncoderStream`, and `TextDecoderStream` behavior. Byte arrays use
`Vec[u8]`, matching the runtime's `Uint8Array` storage model. Returned vectors
are owned by the caller and must be destroyed.

```keel
import builtins.text_codec.{
    TextDecodeOptions, TextDecoder, TextDecoderOptions, TextEncoder,
}

let encoder = TextEncoder.new()
let bytes = encoder.encode("Aé😀")
defer bytes.destroy()

let mut decoder = TextDecoder.new()
let text = decoder.decode(bytes, TextDecodeOptions.finish())
```

## API

- `TextEncoder.encoding` is always `"utf-8"`.
- `TextEncoder.encode(input)` returns owned UTF-8 bytes and replaces unpaired
  UTF-16 surrogates with U+FFFD.
- `TextEncoder.encode_into(source, destination)` writes into the current
  elements of `destination`, never changes its length, and returns
  `TextEncodeIntoResult { read, written }`. `read` counts UTF-16 code units and
  `written` counts bytes. A scalar is written only when all of its bytes fit.
  `encode_into_slice` is the equivalent API for `[]mut u8`.
- `TextDecoder.with_label(label)` and `TextDecoder.with_options(label, options)`
  return `Result[TextDecoder, TextCodecError]`. `TextDecoder.new()` defaults to
  UTF-8. `options` is `TextDecoderOptions { fatal, ignore_bom }`, where
  `ignore_bom` is the WHATWG `ignoreBOM` option.
- `TextDecoder.decode(input, TextDecodeOptions { stream })` returns
  `Result[String, TextCodecError]`. `TextDecodeOptions.streaming()` keeps
  incomplete UTF-8 scalars, UTF-16 code units, surrogates, and BOM prefixes
  buffered; `TextDecodeOptions.finish()` flushes them and resets decoding state.
- `TextDecoder.decode_all`, `decode_with_stream`, `decode_slice`, and
  `decode_string` are convenience forms. The `decode_all(label, input)` free
  function constructs a one-shot decoder.
- `TextEncoderStream` exposes `write`/`transform` and `flush`, buffering a
  trailing high surrogate across chunks.
- `TextDecoderStream` exposes `write`/`transform` and `flush`, forwarding
  chunks with `{ stream: true }` and draining pending decoder state on flush.

Supported canonical encodings and labels:

- `utf-8`: `utf-8`, `utf8`, `unicode-1-1-utf-8`;
- `utf-16le`: `utf-16le`, `utf-16`, `ucs-2`, `unicode`, `unicodefeff`;
- `utf-16be`: `utf-16be`, `unicodefffe`; and
- `windows-1252`: `windows-1252`, `latin1`, `iso-8859-1`, plus other WHATWG
  aliases such as `cp1252`, `l1`, and `us-ascii`.

Labels are trimmed at ASCII whitespace boundaries and ASCII-case-folded.
Unsupported labels produce a `RangeError` codec error. Fatal decoding failures
produce an `EncodingError` codec error with the WHATWG-compatible `TypeError`
name. Non-fatal UTF-8 failures use U+FFFD for each maximal invalid subpart; a
truncated sequence at final flush produces one replacement character.

With `ignore_bom` false, a BOM at the start of a decoding session is stripped.
A `{ stream: true }` call starts or continues a session, so the BOM decision is
made once and preserved across its chunks. A non-streaming call finishes the
session, and a fatal decoding error also ends it; the next independent decode
starts a fresh session and can strip a BOM again. With `ignore_bom` true, BOMs
are always returned in the output. windows-1252 never performs BOM stripping.
