# `kovar-script`

Pure-Kovar polyglot embedded scripting substrate (`x.script`) and zero-build type-stripping TypeScript 7.0 / ECMAScript 2026 runtime (`x.script.ts`), implementing [RFC-0009](docs/rfcs/0009-x-script-polyglot-and-ts-runtime.md).

## Overview

`kovar-script` provides a zero-C-JS-engine, zero-STW-GC scripting stack built exclusively on Kovar's public `std.*` libraries (`std.mem`, `std.collections`, `std.text`, `std.fmt`, `std.math`, `std.regex`, `std.err`, `std.sync`):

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

## Repository Layout

- `x/script/` — Shared polyglot VM, heap/GC, Shape IC, host FFI, and `FrozenIsland` module substrate
- `x/script/ts/` — TypeScript 7.0 type-stripping frontend, bytecode compiler, tagged-NFA RegExp engine, and ES2026 semantics/builtins
- `tests/fixtures/x_script_demo.kova` — End-to-end acceptance suite covering all four RFC-0009 §4.3 gates (including `kovar_rt_audit_live_bytes()` and `kovar_rt_audit_live_handles()` zero-leak audits)
- `docs/rfcs/0009-x-script-polyglot-and-ts-runtime.md` — Full architecture specification
- `scripts/test.sh` — Standalone test runner

## Quick Start

Requires an installed `kovar` (`>= 0.2.0`) in `PATH` (or passed via `KOVAR_BIN=/path/to/kovar`):

```bash
./scripts/test.sh
```

Or run directly:

```bash
kovar run tests/fixtures/x_script_demo.kova
kovar run --sanitize=mem tests/fixtures/x_script_demo.kova
```

### CI toolchain

CI uses `kovar` from `PATH` when available and otherwise downloads the `v0.3.0`
Linux x86-64 release from `jihuayu/kovar`. Before cutover, set the Actions
variable `KOVAR_INSTALL_REPO` to the repository hosting the prebuilt Kovar
release. Set `KOVAR_INSTALL_VERSION` if the release uses a different `v`-prefixed
tag. The release needs `kovar-<tag>-linux-x86_64.tar.gz` and `SHA256SUMS.txt`.
The archive contains `bin/kovar` and its companion toolchain files under the
`kovar-<tag>-linux-x86_64/` directory.

For a private release repository, set the `KOVAR_INSTALL_TOKEN` Actions secret
to a token with read access to its contents. Fork PRs require a public release
mirror because GitHub withholds repository secrets from those runs.

## Example

```kovar
import x.script.ts.{TsRuntime}

fn main() -> i64 {
    let rt = TsRuntime.create() catch |err| {
        println(err.format())
        return 1
    }
    defer rt.destroy()

    let out = rt.eval_to_string("""
        interface Item { value: number }
        const sum = (items: Item[]): number => Math.sumPrecise(items.map((x) => x.value))
        sum([{ value: 1e20 }, { value: 1 }, { value: -1e20 }])
    """) catch |err| {
        println(err.format())
        return 2
    }
    println(out) // 1
    return 0
}
```
