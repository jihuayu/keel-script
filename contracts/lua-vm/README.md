# Lua on the Kovar VM v0.5.0

This is the v0.5.0 architecture and verification contract for a future Lua
frontend of the shared register VM. The checkout's substrate supplies
[`ScriptModule`, `CompiledFunc` and `Instr`](../../x/script/opcode.keel),
[`LangSemantics`](../../x/script/host.keel), the
[Realm heap](../../x/script/heap.keel), and
[module freezing](../../x/script/script.keel). The contract specifies the
Lua-profile extensions to those mechanisms. The fixtures serve as a reference
oracle and executable contract checks for this profile.

## Language and value model

The source target is **PUC-Rio Lua 5.4.8**, with the default 64-bit integer and
double-precision configuration and C locale behavior. The language profile
covers Lua 5.4 text chunks, including lexical `_ENV`, `goto`, `<const>`,
`<close>`, and generic-for close values. The embedder provides source text and
the initial Realm-local environment. PUC-Rio binary chunks, LuaJIT FFI, the Lua C
API, guest-created userdata, and native loaders are outside this profile.
`_VERSION` has the Lua value `"Lua 5.4"`; the contract metadata records the
patch version. Use the pinned release for behavioral edge cases, and the
[Lua 5.4 reference manual](https://www.lua.org/manual/5.4/manual.html) for
language and library definitions.
[Official release and checksum](https://www.lua.org/ftp/).

| Domain | Required behavior |
| --- | --- |
| Nil and truth | Only nil and false are falsey. Zero, empty bytes, and NaN are truthy. Missing arguments, missing keys, and result padding use the same Lua nil. |
| Integers and floats | Signed two's-complement i64 integers wrap on overflowing integer arithmetic. Mixed arithmetic promotes to binary64 where Lua specifies it. `/` and `^` produce floats, `//` floors, and `%` follows floor division. Integer zero divisors in `//` or `%` raise an error. Minimum integer divided by -1 wraps. Bitwise operators require exact integer conversion and shifts zero-fill, reverse direction for negative counts, and produce zero for magnitudes of 64 or more. |
| Coercion and comparisons | Preserve 5.4.8 numeric-string arithmetic and concatenation coercions. Equality and ordering use the Lua rules for their operand types. Int/float comparisons preserve large-integer precision and NaN is unequal to every number. Float-to-integer conversion requires a representable integral value. |
| Byte strings and UTF-8 | Strings carry arbitrary bytes, including zeros and malformed UTF-8. Length and string-library indices count bytes with a 1-based origin. Lua patterns, formatting and byte classes follow 5.4.8 under the C locale. `utf8` is opt-in. Its strict decoders reject surrogate, out-of-range, malformed and overlong sequences. Lax decoders accept well-formed extended sequences up to 0x7fffffff. `utf8.char` supports the extended range and `utf8.offset` follows 5.4.8's byte-offset contract for valid input. |
| Tables | Tables have identity and heterogeneous keys. Nil assignment removes an entry. Nil and NaN keys are invalid for insertion. An exactly integral float key within i64 canonicalizes to that integer, including signed zero. Sequence-oriented operations use 1-based integer indices. `#` without a metamethod and `rawlen` return a border, with no specific border promised for holes. `next` and default `pairs` have unspecified ordering. |
| Metatables | Use Lua 5.4.8 event lookup and operand order, including `__index`, `__newindex`, `__call`, arithmetic, comparisons, concatenation, length, `__pairs`, `__tostring` and `__close`. Lookup of the event itself is raw. Honor `__metatable` protection and the raw APIs. Bound delegation and charge every dispatch step. All tables are strong in this profile. `__mode` and `__gc` fields can store ordinary data and have no collector effect. Explicit `__close` behavior remains available. |

## Standard libraries and authority

[`profile.json`](profile.json) is the exact installation allowlist. `base`
names are installed directly in the chunk's environment. Each other allowed
library has its own Realm-local table. String method lookup exposes only the
same allowed string members. The trusted embedder may install separately
registered capability operations. `io`, `os`, `debug` and `package` are
never installed by this profile, even when a host operation is granted.
A capability authorizes only its named operation, with checks at each use.

The default environment also excludes dynamic loaders (`load`, `loadfile`,
`dofile`, `require`, `string.dump`), ambient output (`print`, `warn`), guest
collector control (`collectgarbage`), and implicit entropy
(`math.random`, `math.randomseed`). There is no preload registry, environment
fallback, process state, file or network binding. Host authorization never
derives from guest-supplied strings, metatables, or _ENV changes.
Implementation-defined number formatting and native packing follow the
chosen 5.4.8 reference build. Use explicit sizes and byte order for portable
packed data.

## Running the gate

Use Node.js with its built-in test runner and an unmodified PUC-Rio Lua 5.4.8
interpreter. Use the official source archive and checksum in the profile when
building the oracle. The tests fail if the configured Lua version differs or
the interpreter is unavailable.

```sh
LUA54=/path/to/lua-5.4.8/src/lua node --test contracts/lua-vm/*.test.mjs
```

The reference harness passes checked-in Lua source to a text-only loader with
the profile's visible libraries. It runs trusted repository fixtures and uses
stock Lua for semantics shared with the profile. The JavaScript validators
exercise VM-specific rules independently of a Lua runtime implementation.
