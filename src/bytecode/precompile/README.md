# Verified precompilation

`bytecode.precompile` compiles TypeScript source once, records the compiler
module in a canonical KPB1 artifact, verifies it, and publishes a deep-copied
`FrozenIsland[ScriptModule]` only after verification succeeds.

## Pipeline

1. `compile_ts_module` lowers source to a runtime `ScriptModule`.
2. Terminal fallthroughs are normalized so every reachable path returns
   `undefined` instead of observing an uninitialized register.
3. The module is mirrored into the verifier's checked model and accepted by
   `verify_script_module_with_limits`.
4. `encode_artifact` writes the complete module as KPB1.
5. Loading validates the KPB1 header and directory, decodes every section,
   verifies the decoded module again, and accounts for the island's deep copy
   from the module tables without allocating or copying. An undersized budget
   returns `PrecompileError.OutOfMemory` through normal control flow before the
   island is created.

There is no public module-to-island function. Publication always re-verifies a
decoded artifact immediately before the freeze operation.

## KPB1 layout

All integers are little-endian. The header is 32 bytes and is followed by six
12-byte directory entries. Payload sections start at byte 104, are eight-byte
aligned, contiguous, and padded with zero bytes.

| Section | Contents |
| --- | --- |
| source | module name, SHA-256 of source, source byte length |
| atoms | interned strings, symbol descriptions, global symbol bindings |
| constants | primitive runtime constants |
| functions | function metadata, code ranges, and upvalues |
| code | fixed-size instruction records |
| module | module flags, entry points, imports, exports, line map |

Strings in the atoms section use the script runtime's WTF-8 representation,
which preserves lone UTF-16 surrogate code units. Source and module metadata
use strict UTF-8.

The decoder rejects bad magic, unsupported versions, invalid geometry, section
overlap or gaps, nonzero padding, trailing data, truncation, malformed strings,
duplicate atoms, invalid references, malformed constants, invalid function
metadata, and invalid line maps before verification.

## Public APIs

- `compile_artifact` compiles, verifies, and encodes source.
- `verify_artifact` decodes and verifies artifact bytes.
- `load_frozen_artifact` decodes, verifies, and publishes an immutable island.
- `compile_frozen_source` performs the complete source-to-island pipeline.
- `compile_verified_module` and `verify_runtime_module` expose verified module
  inspection without publishing an island.

All `_with_limits` variants validate the supplied verifier policy before
decoding. Errors never return a partially published island.

## Testing

`tests/dwu/127/run_tests.sh` checks formatting and compiles the isolated suite
with `keelc`, then runs it normally and with `--sanitize=mem`.
