# ES2023–ES2026 Compatibility Matrix

Generated directly from executed Test262-format cases. No compatibility counts are hardcoded.

- Generated: `2026-11-28T06:27:40.255Z`
- Command: `/Users/jihuayu/.local/share/mise/installs/node/26.4.0/bin/node /private/tmp/keel-script-wt-conformance/scripts/test262_runner.mjs --strict --markdown-out docs/es2023-2026-compatibility-matrix.md`
- Evaluator: `tools/keel_script_eval.keel`
- Builder: `/tmp/keel-script-toolchain/keelc`
- Runtime: Node v26.4.0 on darwin/arm64
- Wall time: 0.18s

`GAP` means a case intentionally records a real, reproducible failure in the current runtime. Gaps are not counted as passes.

## Overall

| Cases | Pass | Fail | Expected gaps | Unexpected gap passes | Observed pass rate |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 102 | 97 | 0 | 5 | 0 | 95.1% |

## Editions

| Edition | Cases | Pass | Fail | Expected gaps | Unexpected gap passes | Observed pass rate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| ES2023 | 15 | 15 | 0 | 0 | 0 | 100.0% |
| ES2024 | 19 | 17 | 0 | 2 | 0 | 89.5% |
| ES2025 | 24 | 23 | 0 | 1 | 0 | 95.8% |
| ES2026 | 21 | 19 | 0 | 2 | 0 | 90.5% |
| Core+TS7 | 23 | 23 | 0 | 0 | 0 | 100.0% |

## Features

| Edition | Feature | Cases | Pass | Fail | Expected gaps |
| --- | --- | ---: | ---: | ---: | ---: |
| ES2023 | `Array.prototype.at` | 1 | 1 | 0 | 0 |
| ES2023 | `Array.prototype.findLast` | 2 | 2 | 0 | 0 |
| ES2023 | `Array.prototype.findLastIndex` | 1 | 1 | 0 | 0 |
| ES2023 | `Array.prototype.toReversed` | 1 | 1 | 0 | 0 |
| ES2023 | `Array.prototype.toSorted` | 2 | 2 | 0 | 0 |
| ES2023 | `Array.prototype.toSpliced` | 2 | 2 | 0 | 0 |
| ES2023 | `Array.prototype.with` | 2 | 2 | 0 | 0 |
| ES2023 | `Error.cause` | 2 | 2 | 0 | 0 |
| ES2023 | `Object.hasOwn` | 1 | 1 | 0 | 0 |
| ES2023 | `Symbol` | 1 | 1 | 0 | 0 |
| ES2023 | `WeakMap` | 1 | 1 | 0 | 0 |
| ES2024 | `ArrayBuffer.transfer` | 1 | 1 | 0 | 0 |
| ES2024 | `Map.groupBy` | 1 | 1 | 0 | 0 |
| ES2024 | `Object.groupBy` | 3 | 3 | 0 | 0 |
| ES2024 | `Promise.withResolvers` | 3 | 3 | 0 | 0 |
| ES2024 | `RegExp` | 5 | 5 | 0 | 0 |
| ES2024 | `RegExp.dotAll` | 1 | 1 | 0 | 0 |
| ES2024 | `RegExp.sticky` | 1 | 1 | 0 | 0 |
| ES2024 | `RegExp.unicode` | 2 | 2 | 0 | 0 |
| ES2024 | `RegExp.unicodeSets` | 3 | 1 | 0 | 2 |
| ES2024 | `resizable-arraybuffer` | 2 | 2 | 0 | 0 |
| ES2024 | `String.prototype.isWellFormed` | 1 | 1 | 0 | 0 |
| ES2024 | `String.prototype.toWellFormed` | 1 | 1 | 0 | 0 |
| ES2025 | `Float16Array` | 3 | 2 | 0 | 1 |
| ES2025 | `import-attributes` | 1 | 1 | 0 | 0 |
| ES2025 | `Iterator.from` | 1 | 1 | 0 | 0 |
| ES2025 | `Iterator.prototype.drop` | 1 | 1 | 0 | 0 |
| ES2025 | `Iterator.prototype.every` | 1 | 1 | 0 | 0 |
| ES2025 | `Iterator.prototype.filter` | 1 | 1 | 0 | 0 |
| ES2025 | `Iterator.prototype.find` | 1 | 1 | 0 | 0 |
| ES2025 | `Iterator.prototype.flatMap` | 1 | 1 | 0 | 0 |
| ES2025 | `Iterator.prototype.forEach` | 1 | 1 | 0 | 0 |
| ES2025 | `Iterator.prototype.map` | 2 | 2 | 0 | 0 |
| ES2025 | `Iterator.prototype.reduce` | 1 | 1 | 0 | 0 |
| ES2025 | `Iterator.prototype.some` | 1 | 1 | 0 | 0 |
| ES2025 | `Iterator.prototype.take` | 2 | 2 | 0 | 0 |
| ES2025 | `Iterator.prototype.toArray` | 1 | 1 | 0 | 0 |
| ES2025 | `json-modules` | 1 | 1 | 0 | 0 |
| ES2025 | `json-parse-with-source` | 1 | 1 | 0 | 0 |
| ES2025 | `JSON.isRawJSON` | 1 | 1 | 0 | 0 |
| ES2025 | `JSON.parse` | 1 | 1 | 0 | 0 |
| ES2025 | `JSON.rawJSON` | 1 | 1 | 0 | 0 |
| ES2025 | `Promise.try` | 2 | 2 | 0 | 0 |
| ES2025 | `RegExp.escape` | 1 | 1 | 0 | 0 |
| ES2025 | `set-methods` | 7 | 7 | 0 | 0 |
| ES2025 | `Set.prototype.difference` | 1 | 1 | 0 | 0 |
| ES2025 | `Set.prototype.intersection` | 1 | 1 | 0 | 0 |
| ES2025 | `Set.prototype.isDisjointFrom` | 1 | 1 | 0 | 0 |
| ES2025 | `Set.prototype.isSubsetOf` | 1 | 1 | 0 | 0 |
| ES2025 | `Set.prototype.isSupersetOf` | 1 | 1 | 0 | 0 |
| ES2025 | `Set.prototype.symmetricDifference` | 1 | 1 | 0 | 0 |
| ES2025 | `Set.prototype.union` | 1 | 1 | 0 | 0 |
| ES2026 | `Array.fromAsync` | 1 | 1 | 0 | 0 |
| ES2026 | `Atomics.waitAsync` | 1 | 0 | 0 | 1 |
| ES2026 | `Error.isError` | 1 | 1 | 0 | 0 |
| ES2026 | `explicit-resource-management` | 5 | 5 | 0 | 0 |
| ES2026 | `Iterator.concat` | 1 | 1 | 0 | 0 |
| ES2026 | `Iterator.prototype.map` | 1 | 1 | 0 | 0 |
| ES2026 | `Map.prototype.getOrInsert` | 1 | 1 | 0 | 0 |
| ES2026 | `Map.prototype.getOrInsertComputed` | 1 | 1 | 0 | 0 |
| ES2026 | `Math.sumPrecise` | 3 | 3 | 0 | 0 |
| ES2026 | `modules` | 1 | 1 | 0 | 0 |
| ES2026 | `relative-imports` | 1 | 1 | 0 | 0 |
| ES2026 | `SuppressedError` | 1 | 1 | 0 | 0 |
| ES2026 | `Symbol.asyncDispose` | 2 | 2 | 0 | 0 |
| ES2026 | `Symbol.dispose` | 3 | 3 | 0 | 0 |
| ES2026 | `Temporal` | 1 | 0 | 0 | 1 |
| ES2026 | `Uint8Array.fromBase64` | 2 | 2 | 0 | 0 |
| ES2026 | `Uint8Array.fromHex` | 1 | 1 | 0 | 0 |
| ES2026 | `Uint8Array.prototype.toBase64` | 2 | 2 | 0 | 0 |
| ES2026 | `Uint8Array.prototype.toHex` | 1 | 1 | 0 | 0 |
| ES2026 | `WeakMap.prototype.getOrInsert` | 1 | 1 | 0 | 0 |
| ES2026 | `WeakMap.prototype.getOrInsertComputed` | 1 | 1 | 0 | 0 |
| Core+TS7 | `async-functions` | 1 | 1 | 0 | 0 |
| Core+TS7 | `await` | 1 | 1 | 0 | 0 |
| Core+TS7 | `class` | 1 | 1 | 0 | 0 |
| Core+TS7 | `closures` | 1 | 1 | 0 | 0 |
| Core+TS7 | `const` | 2 | 2 | 0 | 0 |
| Core+TS7 | `cyclic-imports` | 1 | 1 | 0 | 0 |
| Core+TS7 | `generators` | 1 | 1 | 0 | 0 |
| Core+TS7 | `generics` | 1 | 1 | 0 | 0 |
| Core+TS7 | `import-type` | 1 | 1 | 0 | 0 |
| Core+TS7 | `interface` | 1 | 1 | 0 | 0 |
| Core+TS7 | `JSON.parse` | 1 | 1 | 0 | 0 |
| Core+TS7 | `let` | 2 | 2 | 0 | 0 |
| Core+TS7 | `live-bindings` | 1 | 1 | 0 | 0 |
| Core+TS7 | `modules` | 3 | 3 | 0 | 0 |
| Core+TS7 | `optional-chaining` | 1 | 1 | 0 | 0 |
| Core+TS7 | `overloads` | 1 | 1 | 0 | 0 |
| Core+TS7 | `private-fields` | 2 | 2 | 0 | 0 |
| Core+TS7 | `satisfies` | 1 | 1 | 0 | 0 |
| Core+TS7 | `static-blocks` | 1 | 1 | 0 | 0 |
| Core+TS7 | `super` | 1 | 1 | 0 | 0 |
| Core+TS7 | `syntax` | 2 | 2 | 0 | 0 |
| Core+TS7 | `temporal-dead-zone` | 2 | 2 | 0 | 0 |
| Core+TS7 | `test262-flags` | 4 | 4 | 0 | 0 |
| Core+TS7 | `this-parameter` | 1 | 1 | 0 | 0 |
| Core+TS7 | `top-level-await` | 1 | 1 | 0 | 0 |
| Core+TS7 | `try-finally` | 1 | 1 | 0 | 0 |
| Core+TS7 | `type-stripping` | 1 | 1 | 0 | 0 |
| Core+TS7 | `typeof` | 1 | 1 | 0 | 0 |
| Core+TS7 | `typescript` | 3 | 3 | 0 | 0 |

## Case Results

| Status | Edition | Case | Description | Features |
| --- | --- | --- | --- | --- |
| PASS | ES2023 | `es2023/array/at-negative.js` | Array.prototype.at accepts negative indices and clamps out-of-range reads | Array.prototype.at |
| PASS | ES2023 | `es2023/array/find-last-index.js` | Array.prototype.findLastIndex returns the final matching index | Array.prototype.findLastIndex |
| PASS | ES2023 | `es2023/array/find-last-no-match.js` | Array.prototype.findLast returns undefined when nothing matches | Array.prototype.findLast |
| PASS | ES2023 | `es2023/array/find-last.js` | Array.prototype.findLast visits from the end and returns the value | Array.prototype.findLast |
| PASS | ES2023 | `es2023/array/to-reversed.js` | Array.prototype.toReversed returns a reversed copy | Array.prototype.toReversed |
| PASS | ES2023 | `es2023/array/to-sorted-comparator.js` | Array.prototype.toSorted honors a custom comparator | Array.prototype.toSorted |
| PASS | ES2023 | `es2023/array/to-sorted-default.js` | Array.prototype.toSorted returns a sorted copy without mutating its receiver | Array.prototype.toSorted |
| PASS | ES2023 | `es2023/array/to-spliced-negative-start.js` | Array.prototype.toSpliced resolves a negative start index | Array.prototype.toSpliced |
| PASS | ES2023 | `es2023/array/to-spliced.js` | Array.prototype.toSpliced inserts and deletes in a copy | Array.prototype.toSpliced |
| PASS | ES2023 | `es2023/array/with-negative-index.js` | Array.prototype.with resolves negative indices in a copy | Array.prototype.with |
| PASS | ES2023 | `es2023/array/with-out-of-range.js` | Array.prototype.with rejects an out-of-range index with RangeError | Array.prototype.with |
| PASS | ES2023 | `es2023/collections/weakmap-symbol-keys.js` | WeakMap keys require objects while symbol keys remain first-class properties | WeakMap, Symbol |
| PASS | ES2023 | `es2023/error/error-cause-explicit-undefined.js` | An explicitly present undefined cause remains an own property | Error.cause |
| PASS | ES2023 | `es2023/error/error-cause.js` | Error options preserve the exact cause value | Error.cause |
| PASS | ES2023 | `es2023/object/has-own.js` | Object.hasOwn distinguishes own and inherited properties | Object.hasOwn |
| PASS | ES2024 | `es2024/arraybuffer/resizable-properties.js` | Resizable ArrayBuffer exposes resizable and maxByteLength | resizable-arraybuffer |
| PASS | ES2024 | `es2024/arraybuffer/resize-tracking-view.js` | Resizing an ArrayBuffer updates tracking TypedArray views | resizable-arraybuffer |
| PASS | ES2024 | `es2024/arraybuffer/transfer-detaches.js` | ArrayBuffer.prototype.transfer detaches the source and preserves bytes | ArrayBuffer.transfer |
| PASS | ES2024 | `es2024/map/group-by-identity.js` | Map.groupBy preserves object identity for keys | Map.groupBy |
| PASS | ES2024 | `es2024/object/group-by-basic.js` | Object.groupBy groups values under property keys | Object.groupBy |
| PASS | ES2024 | `es2024/object/group-by-callback-arguments.js` | Object.groupBy passes the value and zero-based index to its callback | Object.groupBy |
| PASS | ES2024 | `es2024/object/group-by-null-prototype.js` | Object.groupBy returns an object with a null prototype | Object.groupBy |
| PASS | ES2024 | `es2024/promise/with-resolvers-reject.js` | Promise.withResolvers reject function rejects with the exact value | Promise.withResolvers |
| PASS | ES2024 | `es2024/promise/with-resolvers-resolve.js` | Promise.withResolvers resolves its promise asynchronously | Promise.withResolvers |
| PASS | ES2024 | `es2024/promise/with-resolvers-shape.js` | Promise.withResolvers returns a promise, resolve function, and reject function | Promise.withResolvers |
| PASS | ES2024 | `es2024/regexp/dot-all.js` | The s flag makes dot match line terminators | RegExp, RegExp.dotAll |
| PASS | ES2024 | `es2024/regexp/sticky.js` | The y flag anchors matching at lastIndex | RegExp, RegExp.sticky |
| PASS | ES2024 | `es2024/regexp/unicode-case-folding.js` | Unicode-aware ignoreCase uses simple case folding | RegExp, RegExp.unicode |
| PASS | ES2024 | `es2024/regexp/unicode-dot.js` | The u flag makes dot consume a whole code point | RegExp, RegExp.unicode |
| PASS | ES2024 | `es2024/regexp/v-flag-basic.js` | The RegExp v flag enables Unicode-aware matching | RegExp, RegExp.unicodeSets |
| GAP | ES2024 | `es2024/regexp/v-set-subtraction-gap.js` | The v flag supports character class subtraction | RegExp.unicodeSets |
| GAP | ES2024 | `es2024/regexp/v-unicode-property-gap.js` | The v flag supports Unicode property escapes in set notation | RegExp.unicodeSets |
| PASS | ES2024 | `es2024/string/is-well-formed.js` | String.prototype.isWellFormed detects lone surrogate code units | String.prototype.isWellFormed |
| PASS | ES2024 | `es2024/string/to-well-formed.js` | String.prototype.toWellFormed replaces lone surrogates with U+FFFD | String.prototype.toWellFormed |
| PASS | ES2025 | `es2025/float16/rounding.js` | Float16Array rounds binary64 inputs to binary16 | Float16Array |
| PASS | ES2025 | `es2025/float16/signed-zero-and-bounds.js` | Float16Array preserves signed zero and the maximum finite value | Float16Array |
| GAP | ES2025 | `es2025/float16/static-bytes-per-element-gap.js` | Float16Array exposes BYTES_PER_ELEMENT on the constructor | Float16Array |
| PASS | ES2025 | `es2025/iterator/flat-map.js` | Iterator.prototype.flatMap flattens mapped iterables | Iterator.prototype.flatMap |
| PASS | ES2025 | `es2025/iterator/for-each.js` | Iterator.prototype.forEach visits every value in order | Iterator.prototype.forEach |
| PASS | ES2025 | `es2025/iterator/from-to-array.js` | Iterator.from wraps an iterable and toArray collects its values | Iterator.from, Iterator.prototype.toArray |
| PASS | ES2025 | `es2025/iterator/laziness.js` | Iterator helper composition is lazy until consumption | Iterator.prototype.map, Iterator.prototype.take |
| PASS | ES2025 | `es2025/iterator/map-filter.js` | Iterator.prototype.map and filter transform values in order | Iterator.prototype.map, Iterator.prototype.filter |
| PASS | ES2025 | `es2025/iterator/reduce.js` | Iterator.prototype.reduce preserves order and the seeded accumulator | Iterator.prototype.reduce |
| PASS | ES2025 | `es2025/iterator/some-every-find.js` | Iterator.prototype predicates observe values and short-circuit | Iterator.prototype.some, Iterator.prototype.every, Iterator.prototype.find |
| PASS | ES2025 | `es2025/iterator/take-drop.js` | Iterator.prototype.take and drop bound the consumed sequence | Iterator.prototype.take, Iterator.prototype.drop |
| PASS | ES2025 | `es2025/json/parse-context-source.js` | JSON.parse reviver context.source preserves numeric source text | JSON.parse, json-parse-with-source |
| PASS | ES2025 | `es2025/json/raw-json.js` | JSON.rawJSON preserves a primitive JSON token through stringify | JSON.rawJSON, JSON.isRawJSON |
| PASS | ES2025 | `es2025/modules/import-attributes.js` | JSON import attributes expose the parsed module as the default export | import-attributes, json-modules |
| PASS | ES2025 | `es2025/promise/try-async.js` | Promise.try forwards arguments and adopts an async return | Promise.try |
| PASS | ES2025 | `es2025/promise/try-sync.js` | Promise.try adopts a synchronous return value | Promise.try |
| PASS | ES2025 | `es2025/regexp/escape.js` | RegExp.escape produces a pattern that matches the literal input | RegExp.escape |
| PASS | ES2025 | `es2025/set/difference.js` | Set.prototype.difference removes members present in the other set | Set.prototype.difference, set-methods |
| PASS | ES2025 | `es2025/set/intersection.js` | Set.prototype.intersection keeps shared members | Set.prototype.intersection, set-methods |
| PASS | ES2025 | `es2025/set/is-disjoint-from.js` | Set.prototype.isDisjointFrom detects overlap | Set.prototype.isDisjointFrom, set-methods |
| PASS | ES2025 | `es2025/set/is-subset-of.js` | Set.prototype.isSubsetOf checks every receiver member | Set.prototype.isSubsetOf, set-methods |
| PASS | ES2025 | `es2025/set/is-superset-of.js` | Set.prototype.isSupersetOf checks every other-set member | Set.prototype.isSupersetOf, set-methods |
| PASS | ES2025 | `es2025/set/symmetric-difference.js` | Set.prototype.symmetricDifference keeps non-shared members | Set.prototype.symmetricDifference, set-methods |
| PASS | ES2025 | `es2025/set/union.js` | Set.prototype.union returns source order without duplicates | Set.prototype.union, set-methods |
| PASS | ES2026 | `es2026/array/from-async.js` | Array.fromAsync awaits inputs and mapper results in order | Array.fromAsync |
| GAP | ES2026 | `es2026/atomics/wait-async-gap.js` | Atomics.waitAsync is available for non-blocking shared-memory waits | Atomics.waitAsync |
| PASS | ES2026 | `es2026/error/is-error.js` | Error.isError recognizes internal Error brands | Error.isError |
| PASS | ES2026 | `es2026/iterator/concat.js` | Iterator.concat lazily concatenates iterable sources | Iterator.concat, Iterator.prototype.map |
| PASS | ES2026 | `es2026/map/get-or-insert-computed.js` | Map.prototype.getOrInsertComputed calls its callback once for a missing key | Map.prototype.getOrInsertComputed |
| PASS | ES2026 | `es2026/map/get-or-insert.js` | Map.prototype.getOrInsert stores only when the key is absent | Map.prototype.getOrInsert |
| PASS | ES2026 | `es2026/math/sum-precise-cancellation.js` | Math.sumPrecise recovers a small term from catastrophic cancellation | Math.sumPrecise |
| PASS | ES2026 | `es2026/math/sum-precise-nan-infinity.js` | Math.sumPrecise propagates NaN and handles infinities | Math.sumPrecise |
| PASS | ES2026 | `es2026/math/sum-precise-negative-zero.js` | Math.sumPrecise preserves negative zero only for all negative-zero inputs | Math.sumPrecise |
| PASS | ES2026 | `es2026/modules/nested-relative.js` | Relative imports resolve against each importing module's directory | modules, relative-imports |
| GAP | ES2026 | `es2026/temporal/temporal-now-gap.js` | Temporal is available as an ES2026 global | Temporal |
| PASS | ES2026 | `es2026/uint8/base64.js` | Uint8Array converts to and from standard padded base64 | Uint8Array.fromBase64, Uint8Array.prototype.toBase64 |
| PASS | ES2026 | `es2026/uint8/base64url.js` | Uint8Array supports base64url and omitted padding | Uint8Array.fromBase64, Uint8Array.prototype.toBase64 |
| PASS | ES2026 | `es2026/uint8/hex.js` | Uint8Array converts to and from exact hexadecimal data | Uint8Array.fromHex, Uint8Array.prototype.toHex |
| PASS | ES2026 | `es2026/using/abrupt-return.js` | using runs disposal before a return completes | explicit-resource-management, Symbol.dispose |
| PASS | ES2026 | `es2026/using/await-using-order.js` | await using waits for async disposal and falls back to Symbol.dispose | explicit-resource-management, Symbol.asyncDispose, Symbol.dispose |
| PASS | ES2026 | `es2026/using/await-using-return.js` | await using unwinds before an async function returns | explicit-resource-management, Symbol.asyncDispose |
| PASS | ES2026 | `es2026/using/lifo-and-nullish.js` | using disposes resources in LIFO order and skips nullish bindings | explicit-resource-management, Symbol.dispose |
| PASS | ES2026 | `es2026/using/suppressed-error.js` | using combines a body throw and a disposal throw in SuppressedError | explicit-resource-management, SuppressedError |
| PASS | ES2026 | `es2026/weakmap/get-or-insert-computed.js` | WeakMap.prototype.getOrInsertComputed receives the key and runs once | WeakMap.prototype.getOrInsertComputed |
| PASS | ES2026 | `es2026/weakmap/get-or-insert.js` | WeakMap.prototype.getOrInsert retains the first value for a key | WeakMap.prototype.getOrInsert |
| PASS | Core+TS7 | `core-ts7/async-await.js` | Async functions resume after awaited promises | async-functions, await |
| PASS | Core+TS7 | `core-ts7/class-extends-private.js` | Derived classes compose super, private fields, brands, and static blocks | class, super, private-fields, static-blocks |
| PASS | Core+TS7 | `core-ts7/esm/cyclic-imports.js` | Cyclic modules can call hoisted functions with TDZ-aware exports | modules, cyclic-imports |
| PASS | Core+TS7 | `core-ts7/esm/live-bindings.js` | ESM imports observe live updates to exported bindings | modules, live-bindings |
| PASS | Core+TS7 | `core-ts7/flags/no-strict.js` | noStrict tests execute without strict-mode setup | test262-flags |
| PASS | Core+TS7 | `core-ts7/flags/only-strict-harness-body-directive.js` | onlyStrict remains strict when harness files precede a body directive | test262-flags |
| PASS | Core+TS7 | `core-ts7/flags/only-strict.js` | onlyStrict tests execute with strict-mode setup | test262-flags |
| PASS | Core+TS7 | `core-ts7/flags/raw-no-harness.js` | Raw tests run without standard or requested harness files | test262-flags |
| PASS | Core+TS7 | `core-ts7/for-let-closures.js` | for-let creates a fresh binding for each loop iteration | let, closures |
| PASS | Core+TS7 | `core-ts7/generator-yield.js` | Generator functions yield values and expose a return value | generators |
| PASS | Core+TS7 | `core-ts7/negative/const-assignment.js` | Assigning to a const binding throws TypeError | const |
| PASS | Core+TS7 | `core-ts7/negative/json-parse-syntax-runtime.js` | JSON.parse reports malformed input as a runtime SyntaxError | JSON.parse, syntax |
| PASS | Core+TS7 | `core-ts7/negative/parse-syntax.js` | Invalid variable initializer syntax is rejected during compilation | syntax |
| PASS | Core+TS7 | `core-ts7/negative/private-brand.js` | Reading a private field from an unrelated receiver throws TypeError | private-fields |
| PASS | Core+TS7 | `core-ts7/negative/resolution-missing-export.js` | Missing module exports are reported during resolution | modules |
| PASS | Core+TS7 | `core-ts7/optional-chaining.js` | Optional chains short-circuit and preserve method receivers | optional-chaining |
| PASS | Core+TS7 | `core-ts7/tdz-let-const.js` | let and const bindings remain in the temporal dead zone until initialization | let, const, temporal-dead-zone |
| PASS | Core+TS7 | `core-ts7/tdz-typeof-negative.js` | typeof still throws ReferenceError for a lexical binding in its TDZ | temporal-dead-zone, typeof |
| PASS | Core+TS7 | `core-ts7/top-level-await.js` | Modules can await at top level before completing evaluation | top-level-await |
| PASS | Core+TS7 | `core-ts7/try-finally-abrupt.js` | finally preserves or replaces abrupt completions | try-finally |
| PASS | Core+TS7 | `core-ts7/ts/import-type.js` | import type declarations are erased and do not require runtime exports | typescript, import-type |
| PASS | Core+TS7 | `core-ts7/ts/overloads-and-this.js` | TypeScript overload headers and fake this parameters are erased | typescript, overloads, this-parameter |
| PASS | Core+TS7 | `core-ts7/ts/type-syntax.js` | TypeScript 7 type syntax is erased without changing runtime behavior | typescript, type-stripping, interface, generics, satisfies |

## Expected Gaps

- `es2024/regexp/v-set-subtraction-gap.js` — v-mode class subtraction syntax is rejected by x.script.ts RegExp compilation. Observed: SyntaxError: Invalid or unsupported regular expression
- `es2024/regexp/v-unicode-property-gap.js` — Unicode property escapes such as \p{ASCII} are rejected by x.script.ts RegExp compilation. Observed: SyntaxError: Invalid or unsupported regular expression
- `es2025/float16/static-bytes-per-element-gap.js` — Float16Array.BYTES_PER_ELEMENT is absent although the instance property is implemented. Observed: Error: uncaught exception
- `es2026/atomics/wait-async-gap.js` — Atomics and Atomics.waitAsync are not implemented by x.script.ts. Observed: Error: uncaught exception
- `es2026/temporal/temporal-now-gap.js` — Temporal is not implemented by x.script.ts. Observed: Error: uncaught exception

## Unexpected Failures

None observed.

## Unexpected Gap Passes

None observed.

