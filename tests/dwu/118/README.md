# DWU-118 bytecode verifier acceptance

Run the isolated suite from the repository root:

```bash
bash tests/dwu/118/run_tests.sh
```

Set `KEEL_BIN` or `KOVAR_BIN` to select a compiler. The runner also discovers
`kovar`/`keelc` on `PATH` and the local development toolchains.

The runner copies the verifier, wire format, and tests into a temporary
project; checks formatting; compiles the suite; then runs it once normally and
once with `--sanitize=mem`.

Coverage includes:

- valid KBC1 and runtime modules, including source SHA-256 matching;
- bad magic/version/header/directory geometry, truncation at every byte,
  section misalignment, oversized pools/files, and trailing bytes;
- unknown and reserved opcodes, flags, register ranges, calls, handlers,
  constants, atoms, functions, upvalues, and inline-cache references;
- out-of-bounds/negative/forward jumps, reachable fallthrough, try/dispose
  underflow, unwind depth errors, and join-point stack mismatches;
- dangling constants, name atoms, imports, exports, entry points, local and
  parent upvalue captures, orphan functions, and closure cycles;
- every verifier limit, hard-bound validation, and byte/opcode mutation
  robustness.
