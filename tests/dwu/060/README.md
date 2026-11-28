# DWU 060 IEEE-754 binary16

Run from the repository root:

```sh
bash tests/dwu/060/run_tests.sh
```

Compiler resolution is:

1. `KEELC`, when set;
2. `$ROOT/build/keelc`;
3. `/Users/jihuayu/code/keel/build/keelc`;
4. `keelc` on `PATH`.

The runner builds an isolated Keel project, checks formatting and compilation,
runs the conversion and builtin suites normally and under `--sanitize=mem`,
checks `git diff --check`, and verifies that the scoped worktree is unchanged.

Coverage includes:

- every finite binary16 bit pattern round-tripping through binary64;
- signed zero, minimum and maximum subnormals, the minimum normal value, and
  normal/subnormal tie-to-even edges;
- overflow at `65504`, the `65520` tie to infinity, and larger finite values;
- canonical quiet NaN output plus payload and quietness preservation in the
  exact bit-domain conversion;
- `Float16Array.BYTES_PER_ELEMENT == 2`, constructor name/length, prototype
  metadata, and immutable `BYTES_PER_ELEMENT` descriptors;
- shared `ArrayBuffer` views, alignment and bounds failures, detached-buffer
  behavior, borrowed-view lifetime, resizable tracking views, transfer
  resizability, fallible allocation failures, and inert indexed out-of-bounds
  access;
- `DataView` big-endian defaults, explicit little-endian access, offsets,
  raw binary16 patterns, partial reads/writes, invalidated-view `TypeError`s,
  and detached/OOB errors;
- invalidated `Float16Array` byte offsets and `slice` errors; and
- `Math.f16round` values, signed zero, infinities, NaNs, and property
  descriptors.
