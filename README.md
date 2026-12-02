# `keel-script`

Pure-Keel polyglot embedded scripting substrate (`x.script`), zero-build type-stripping TypeScript 7.0 / ECMAScript 2026 runtime (`x.script.ts`), and Lua 5.4 runtime (`x.script.lua`), implementing [RFC-0009](docs/rfcs/0009-x-script-polyglot-and-ts-runtime.md).

## Overview

`keel-script` provides a zero-C-engine, zero-STW-GC scripting stack built exclusively on Keel's public `std.*` libraries (`std.mem`, `std.collections`, `std.text`, `std.fmt`, `std.math`, `std.regex`, `std.err`, `std.sync`):

- **`x.script` (Polyglot VM Substrate)**
  - 16-byte `ScriptValue`, German-`String`-backed `AtomTable`, and 16-byte `ParseCheckpoint` backtracking primitive
  - Register bytecode VM with monomorphic `Shape` inline caches (IC), lexical `Upvalue` closures, and lightweight `SuspendedFrame` coroutines
  - Dual-mode `Realm` object heap with bitmap + Ephemeron mark-sweep GC (with full active VM frame rooting during host-triggered collection)
  - Cross-fiber read-only module sharing via `FrozenIsland`
  - Deterministic sandbox metering (`fuel`, `max_call_depth`, `max_objects`), `std.err.isolate` fault isolation, generational `ExternalHandle`, and `HostCallback` FFI
  - Pluggable slow-path semantics via `LangSemantics`

- **`x.script.ts` (TypeScript 7.0 + ECMAScript 2026 Runtime)**
  - Deno/Node-aligned zero-build TypeScript 7.0 type stripping (`interface`, `type`, generics `<T extends U>`, `import type`/`export type`, overload headers, `this: T` fake parameter removal, `as`/`satisfies`/postfix `!`, member visibility modifiers)
  - ES6–ES2026 syntax: block-scoped `let`/`const` with TDZ, per-iteration loop closures, destructuring/spread, full optional-chaining short-circuiting, `class extends`/`super`/`static {}`/`#private` brands, `using`/`await using` + `SuppressedError`, `try`/`finally` abrupt unwinding, generators, `async`/`await`, top-level `await`, ESM live bindings/`export *`, and `with { type: "json" }`
  - ES2023–ES2026 standard builtins: `Object.hasOwn`/`groupBy`, `Map.groupBy`, `Array.prototype` non-mutating methods + `Array.fromAsync`, `Error` `{ cause }` & `Error.isError`, `Promise.withResolvers`/`try`, resizable/transferable `ArrayBuffer`, `Float16Array`, `Uint8Array` Base64/Hex, `Iterator.from`/`concat` + lazy helpers, `Set` set-algebra methods, `Map`/`WeakMap` `getOrInsert`/`getOrInsertComputed`, Shewchuk `Math.sumPrecise`, `RegExp.escape` + linear-time tagged NFA (`i`/`m`/`s`/`u`/`v`), and `JSON.parse` `context.source` + `JSON.rawJSON`

- **`x.script.lua` (Lua 5.4 Runtime)**
  - Full Lua 5.4 lexer, parser, and bytecode compiler targeting the shared `x.script` register VM (`local` `<const>` / `<close>`, lexical `_ENV`, multiple assignment & multiple return values, varargs `...`, `for` numeric/generic loops, `repeat..until`, method calls `:`, short & long bracket strings `[=[...]=]`)
  - Lua 5.4 semantics: strict `false`/`nil`-only falsiness (`0` and `""` are truthy), dual `i64`/`f64` arithmetic with floor division `//` and modulo `%`, `..` concatenation, 1-based hybrid tables with monomorphic `Shape` IC acceleration, full metatable protocol (`__index`, `__newindex`, `__add`..`__bxor`, `__eq`, `__lt`, `__le`, `__len`, `__tostring`, `__call`, `__close`), and symmetric stackless `coroutine.*` (`create`, `resume`, `yield`, `wrap`, `status`)
  - Standard libraries: `table`, `string`, `math`, `coroutine`, `utf8`, `package`/`require`, `pcall`/`xpcall`, and `FrozenIsland[ScriptModule]` zero-lock cross-fiber sharing

## Repository Layout

- `x/script/` — Shared polyglot VM, heap/GC, Shape IC, host FFI, and `FrozenIsland` module substrate
- `x/script/ts/` — TypeScript 7.0 type-stripping frontend, bytecode compiler, tagged-NFA RegExp engine, and ES2026 semantics/builtins
- `x/script/lua/` — Lua 5.4 frontend, bytecode compiler, metatable semantics, coroutines, and standard libraries
- `tests/fixtures/x_script_demo.keel` — End-to-end acceptance suite covering all four RFC-0009 §4.3 gates (including `keel_rt_audit_live_bytes()` and `keel_rt_audit_live_handles()` zero-leak audits)
- `tests/fixtures/x_script_lua_test.keel` — End-to-end Lua 5.4 VM acceptance suite and zero-leak audits
- `docs/rfcs/0009-x-script-polyglot-and-ts-runtime.md` — Full architecture specification
- `scripts/test.sh` — Standalone test runner

## Quick Start

Requires an installed `keelc` (`>= 0.2.0`) in `PATH` (or passed via `KEELC=/path/to/keelc`):

```bash
./scripts/test.sh
```

Or run directly:

```bash
keelc run tests/fixtures/x_script_demo.keel
keelc run tests/fixtures/x_script_lua_test.keel
keelc run --sanitize=mem tests/fixtures/x_script_lua_test.keel
```
