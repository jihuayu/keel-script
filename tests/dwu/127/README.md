# DWU-127 verified precompile acceptance

Run the suite from the repository root:

```bash
KEEL_BIN=/Users/jihuayu/code/keel/build/keelc bash tests/dwu/127/run_tests.sh
```

The runner builds an isolated Keel project, checks formatting, runs
`keelc check`, executes the suite normally, and repeats it with
`--sanitize=mem`.

## Coverage

- source-versus-precompiled parity for loops, recursion, closures, objects,
  arrays, classes, TypeScript erasure, async, generators, spread/rest,
  optional chaining, exceptions, and implicit `undefined` returns;
- bad magic/version/header/directory geometry, misalignment, overlap, gaps,
  nonzero padding, trailing bytes, and truncation at every byte boundary;
- malformed source stamps, atom and constant tables, function descriptors,
  bytecode, module tables, line maps, and policy limits;
- decoder, verifier, and compilation-failure allocation audits using the
  runtime live-byte and live-handle counters;
- mutation of artifact backing storage after publication, artifact destruction,
  repeated execution, and reuse from multiple fresh runtimes.

The suite asserts that rejected inputs return errors rather than islands and
that deterministic failure paths release all audited allocations.
