# Atomics builtins

`builtins.atomics` models the ECMA-262 `Atomics` namespace on top of
`vm.shared_memory`. The model keeps JavaScript argument conversion, receiver
validation, waiter queues, and observable waitAsync settlement separate from
the host VM binding.

## Receivers

`TypedArrayView` wraps `SharedArrayBuffer`-style storage or a non-shared
ArrayBuffer model. `TypedArrayView.shared` creates a fixed integer view over a
`SharedBuffer`; `TypedArrayView.exclusive` creates a mutex-protected,
non-shared backing store. `detached` and `out_of_bounds` construct the
corresponding invalid receiver states for conformance tests.

`validate_integer(false)` applies `ValidateIntegerTypedArray` for numeric
Atomics: detached and out-of-bounds views throw `TypeError`, and only
unclamped integer views are accepted. `validate_integer(true)` additionally
requires `Int32Array` or `BigInt64Array`.

## Operations

`Atomics.is_lock_free`, `load`, `store`, `compare_exchange`, `exchange`, `add`,
`sub`, `and`, `or`, `xor`, and `pause` mirror the namespace methods using Keel
snake_case names. `AtomicsValue` provides the JavaScript primitive cases used
by argument coercion:

- index conversion is `ToIndex` and happens before operand or timeout
  conversion;
- BigInt views apply `ToBigInt` to BigInt, Boolean, and integer String
  operands. Number views reject BigInt operands;
- `store` returns an `AtomicsValue` containing the coerced Number or BigInt
  before element-width narrowing;
- loads and fetch operations return the value exposed by the typed-array
  element type.

Object and symbol coercion is represented as an immediate `TypeError` because
this builtin layer does not execute host JavaScript user code. `BigUint64`
results use the same 64-bit pattern in an `i64`.

## Waiting

`Atomics.wait` returns `WaitResult.Ok`, `NotEqual`, or `TimedOut`.
`Atomics.notify` converts an omitted count to `+Infinity`, clamps negative
counts to zero, and delegates to the shared-memory FIFO queue. Both operations
validate the waitable element kind and the index before coercing values.
`Atomics.wait` requires shared backing. `Atomics.notify` returns zero for
non-shared backing after converting the index and count.

`Atomics.wait_async` returns `WaitAsyncResult.Synchronous` for the zero-timeout
and expected-value-mismatch paths, or `WaitAsyncResult.Asynchronous` with a
`WaitAsyncPromise`. A host job observes the waiter signal or deadline even
when no task calls `poll()` or `await_result()`. Draining the queue also settles
any ready waiters whose host jobs are still awaiting execution:

- notify produces a fulfilled `Ok` value;
- an elapsed deadline produces a fulfilled `TimedOut` value;
- cancellation produces an `Abandoned` status when it wins the waiter race.

Each fulfilled promise schedules one `WaitAsyncCompletion` with an ID unique
to its queue. Destroying a pending promise attempts cancellation and wakes
suspended observers with the winning outcome. The queue retains the state
until the host job and suspended observers exit. Destroying the queue
invalidates its promise handles and releases all pending completions. New
status queries on those handles return `Abandoned`, and calling
`promise.destroy()` is safe. Observers already awaiting a result receive the
winning outcome before teardown finishes.
