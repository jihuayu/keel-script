# Fail-closed bytecode verifier

`bytecode.verifier.verifier` validates bytecode before execution or frozen
island publication. It has two entry surfaces:

- `verify_bytes`, `verify_bytes_with_limits`, and
  `verify_bytes_with_source[_and_limits]` preflight and decode KBC1 before
  running semantic checks.
- `verify_script_module`, `verify_runtime_module`, and their `_with_limits`
  variants validate the verifier-local `ScriptModule` mirror of the runtime
  tables, including atoms, imports, exports, upvalues, closure parents, and
  inline-cache slots. The mirror keeps the verifier independent of runtime
  ownership and can be populated by an adapter before publication.
- `verify_bytecode` validates an already-decoded KBC1 module.

All entry points return `Result[VerifyReport, VerifyError]`. `VerifyError`
carries a stable snake-case `code()`, a message, and the function/instruction
or byte offset where available. Verification never mutates the caller's module.

## Policy

`VerifierLimits.canonical()` applies the hard KBC1 limits. Callers can lower
any field for a stricter deployment profile. Zero-sized function or register
limits are rejected as `invalid_limits`; valid but too-small count limits
produce `limit_exceeded`.

The verifier checks:

- KBC1 magic, exact 1.0 version, flags, directory geometry, total file size,
  section count, truncation, padding, and trailing bytes;
- declared constant/function/instruction/local/register/upvalue/handler counts;
- every opcode and all register, constant, atom, function, upvalue, handler,
  and inline-cache references;
- jump and handler targets, loop backedges, and reachable fallthrough;
- try/dispose depth underflow, unwind targets, and join-point depth agreement;
- register ranges, declared stack depth, closure captures, closure DAG cycles,
  import/export tables, and entry-point roots.

KBC1 v1 does not carry atom, upvalue, or inline-cache tables. Bytecode that
requires those tables is rejected as `missing_reference_table` when verifying
KBC1 directly. The runtime module entry point validates them when present.

For runtime modules, async disposal and async iterator cleanup require an
async entry function with no incoming closure references. Module initializers
run synchronously. A closure can also run synchronously as a superclass even
when it is marked async, and the superclass can come from another module.

The KBC1 header has no whole-file checksum field. Its source section carries a
canonical SHA-256 source identity; `verify_bytes_with_source` verifies that
identity against the supplied source bytes.
