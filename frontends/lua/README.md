# Lua 5.4.8 frontend

This directory contains a zero-dependency Node.js ESM frontend for PUC-Rio Lua
5.4.8 text chunks. It implements the lexical, syntactic and lexical-scope
contracts used by `contracts/lua-vm/lowering.md`.

```js
import { analyze, parse, resolve, tokenize } from './frontends/lua/index.mjs';

const tokens = tokenize('return 0x1.8p1');
const ast = parse('local x <const> = 1; return x');
const checked = resolve(ast);
const same = analyze('local x <const> = 1; return x');
```

`parse` and `resolve` also accept source text directly. `compile` is an alias
for `resolve`; no bytecode is emitted by this package.

## Tokens

Tokens have `type`, `kind`, `value`, `raw`, `span`, `loc`, `line`, `column`,
`endLine`, `endColumn`, `startOffset` and `endOffset`. The significant token
types are `name`, `keyword`, `integer`, `float`, `string`, `symbol` and `eof`.
Comments are skipped by `tokenize`; `tokenizeWithComments` returns them.

Integer tokens use `bigint` values and carry the Lua i64 result, including
two's-complement hexadecimal wraparound. Decimal integers outside i64 become
float tokens, matching Lua's numeral conversion. Float tokens use binary64
`number` values. Both forms retain their exact `raw` spelling.

Lua strings are byte strings. `StringLiteral` and string tokens expose `bytes`
as a `Uint8Array`, `hex` as lowercase hexadecimal and `value` as a binary
JavaScript string whose code units are exactly the Lua bytes. `text` is the
UTF-8 display decoding when the bytes are valid UTF-8. Long strings normalize
CR, LF and CRLF/LFCR sequences to `\n`; escapes have their Lua 5.4.8 byte
semantics, including six-byte extended `\u{...}` sequences.

Source offsets are UTF-16 code-unit offsets into the JavaScript source string.
Lines and columns are 1-based; columns are code units on the current line.

## AST

Every AST node has `type`, `kind`, `span` and `loc`. `span` positions contain
`offset`, `line` and `column`. Parentheses are retained as
`ParenthesizedExpression`, so lowering can distinguish `f()` from `(f())`.

Statements include local declarations, local-function declarations, function
assignments, assignments, calls, `do`, `while`, `repeat`, `if`, numeric and
generic `for`, `break`, `goto`, labels and `return`. Expressions include
literals, names, members, calls, varargs, unary/binary/logical operators,
function expressions and table constructors. `walk` visits child AST nodes.

Local names retain `attribute` (`const` or `close`) and unresolved source
identity until resolution.

## Resolution

`resolve` augments the same AST with bindings and scope records. Name nodes
carry `binding`, `resolution`, and `isLocal`/`isUpvalue`/`isGlobal`. A global
name has a null binding and a resolved `_ENV` access in
`resolution.environment`.

Each `FunctionExpression` and the root `Chunk` expose:

- `analysis`: function metadata, parent link, parameters and block tree
- `upvalues`: ordered capture descriptors with `name`, `kind` (`local`,
  `upvalue` or `environment`), `index`, parent `slot`, `binding` and
  `readonly`
- `locals`: every lexical binding declared in the function
- `scope`: the function's root block

Bindings are shared by reference across nested closures. A binding records
`kind`, `readonly`, `captured`, `captureCount`, its declaration, owning block
and owning function. `<const>` and `<close>` bindings, including their
captured upvalue descriptors, are read-only. Each entry chunk has an
environment upvalue at index 0. A lexical `local _ENV` shadows that environment
and is captured normally by nested functions.

Blocks expose `entryActiveCount`, `endActiveCount`, `locals`, `labels`,
`closeVariables` (reverse declaration order) and child blocks. Labels and gotos
are retained in `Chunk.analysis.labels` and `Chunk.analysis.gotos`. Resolution
enforces active-label uniqueness, label visibility, and the no-jump-into-local
rule, including Lua's final-label adjustment and its repeat-condition
exception.

## Result contexts

Every expression receives `valueContext`, `resultMode`, `multiValue` and
`adjustedToOne`. `valueContext.mode` is `single`, `multi` or `discard`; its
`site`, `index`, `last`, `allowed`, `expandable`, `consumer`, `limit` and
`remaining` fields describe the receiver. Only an unparenthesized call or
vararg in final position receives `multi` in assignment/declaration, return,
call-argument, generic-for and final positional table-field contexts.
Parentheses force a single result. Fixed-width receivers additionally expose
their remaining width, while call statements use `discard`.

## Errors

Lexer, parser and resolver failures throw `LuaLexError`, `LuaParseError` or
`LuaResolveError`. All derive from `LuaSyntaxError` and expose `phase`, `code`,
`filename`, `line`, `column`, `span`, `sourceLine` and `detail`.

## Tests

```sh
node --test tests/v2/159/*.test.mjs
```

The corpus checks are deterministic when no oracle is installed. If `LUA54`
points to a Lua 5.4.8 executable, or `lua`/`lua5.4` on `PATH` reports version
5.4.8, the same corpus is cross-checked for accept/reject parity without
changing the test count or skipping tests.
