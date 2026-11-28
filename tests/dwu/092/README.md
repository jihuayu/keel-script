# DWU 092 Text Codecs

Run from the repository root:

```sh
bash tests/dwu/092/run_tests.sh
```

Compiler resolution is:

1. `KEELC`, when set;
2. `$ROOT/build/keelc`;
3. `/Users/jihuayu/code/keel/build/keelc`;
4. `keelc` on `PATH`.

The runner formats and compiles the `builtins.text_codec` package, runs the
normal test suite, repeats it under `--sanitize=mem`, checks patch whitespace,
and verifies that the scoped worktree is unchanged by the run.

Coverage includes:

- label trimming, ASCII case folding, all requested aliases, and rejection of
  malformed labels;
- UTF-8 scalar boundaries, NUL, maximal-subpart replacement, overlong forms,
  surrogates, out-of-range values, and `fatal: true`;
- UTF-16LE and UTF-16BE vectors, surrogate pairing, odd-byte replacement, and
  endian-specific BOM handling;
- windows-1252 specials, undefined control bytes, Latin-1 range, and UTF-8 BOM
  preservation;
- BOM stripping versus `ignore_bom`, including split BOMs and decoder reuse;
- `encodeInto` at every destination capacity, proving scalar-atomic writes and
  UTF-16 `read` accounting;
- `{ stream: true }` splits at every byte boundary for UTF-8 and UTF-16, plus
  byte-at-a-time streams and final flushes;
- `TextEncoderStream` high-surrogate buffering, pair completion, flush
  replacement, and post-flush rejection; and
- `TextDecoderStream` chunked decode, fatal flush failures, BOM options, and
  final state flushing.
