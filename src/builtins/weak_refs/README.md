# WeakRef and FinalizationRegistry builtins

`builtins.weak_refs` provides the ECMA-262 builtin surfaces for `WeakRef` and
`FinalizationRegistry` on top of `vm.weak_liveness`.

The VM layer owns the generational object table, weak handles, KeepDuringJob
set, finalization cells, and explicit mark-sweep collection. This package owns
the builtin value model, constructor-time validation, cleanup callbacks, and
host-facing job draining. It does not use timers, sleeps, allocator thresholds,
or background collection.

## WeakRef

```keel
import builtins.weak_refs.{WeakRef, WeakValue}
import vm.weak_liveness.{WeakLiveness}

let heap = WeakLiveness.new()
defer heap.destroy()

let target = heap.new_object()
let weak_ref = WeakRef.new(heap, WeakValue.object(target)) catch |err| {
    println(err.format())
    return
}
defer weak_ref.destroy()

let value = weak_ref.deref() // Some(WeakValue.Object(target))
let _ = weak_ref.collect_garbage()
let _ = weak_ref.deref() // still present in this job

let _ = weak_ref.end_job()
let _ = weak_ref.collect_garbage()
let gone = weak_ref.deref() // None
```

`WeakRef.new` accepts a live object or an unregistered symbol and throws
`TypeError` for every other primitive, stale handle, or missing receiver.
Object construction and every successful `deref()` delegate to the VM's
KeepDuringJob set. Consequently the target survives any number of explicit GC
runs in one job, and only becomes collectible after `end_job()` followed by
another collection. Symbols are immediates in this model and therefore always
dereference while the WeakRef host handle is rooted.

`WeakRef.deref_object(heap, weak_ref.handle())` checks the VM receiver kind
and returns `Result[Option[WeakValue], WeakRefsError]`. Use the full builtin
handle for prototype calls so the symbol tag is available. For VM operations
that take an `ObjectId`, use `weak_ref.handle().object_id()`.

The builtin holds a host root on its own weak-ref object. `destroy()` releases
that root; it does not root the target.

## FinalizationRegistry

```keel
import builtins.weak_refs.{CleanupEntry, FinalizationRegistry, WeakValue}

let registry = FinalizationRegistry.new(
    heap,
    Some(|entry: CleanupEntry| -> void {
        println(entry.held_value.kind_name())
    }),
) catch |err| {
    println(err.format())
    return
}
defer registry.destroy()

let target = heap.new_object()
let token = heap.new_object()
let _ = heap.pin_root(token)
registry.register(
    WeakValue.object(target),
    WeakValue.integer(7),
    Some(WeakValue.object(token)),
) catch |err| {
    println(err.format())
}

let _ = registry.collect_garbage() // explicit collection
let _ = registry.cleanup_some(None, -1) // explicit host drain
```

`FinalizationRegistry.new(heap, None)` models a missing/non-callable callback
and throws `TypeError`. `register` validates that the target and optional
unregister token are live objects and rejects using the target as its own
object-valued held value. Held values may otherwise be any tagged value:

- a primitive held value is carried as a `WeakValue` variant;
- an object held value is represented by `WeakValue.Object` and is rooted by
  the VM while the registry is live and the cell is pending or queued;
- `unregister` accepts an object token and cancels matching pending and queued
  cells, including cells already enqueued by a collection.

`cleanup_some(callback, limit)` snapshots the VM queue before invoking user
code. A negative limit drains the snapshot, zero performs no work, and a
positive limit bounds one pass. `None` selects the constructor callback;
`Some(callback)` applies only to that invocation. Cells queued by a callback
are deferred to a later pass unless the callback explicitly performs a nested
cleanup. Each callback receives a `CleanupEntry`, which also exposes the
registry and target for reentrant work.

Callbacks may register, unregister, collect, create WeakRefs, and create other
registries. Active cleanup uses stable cell IDs and checks cell state before
every delivery. Destruction requested inside a callback is deferred until the
outermost drain unwinds, including when cleanup starts through the VM driver.
The heap owns the registry's counters until heap teardown so detached handles
can still report their statistics after the registry object is collected.

## Deterministic job drain

`FinalizationJobQueue` is the optional host scheduler:

```keel
let queue = FinalizationJobQueue.new(heap)
defer queue.destroy()
let _ = queue.enqueue(registry)
let delivered = queue.drain_after_collection(-1)
```

The queue accepts registries from its own heap and drains them in enqueue order
through their `cleanup_some` lifecycle. `drain_after_collection` performs exactly
one explicit `collect_garbage()` and then drains the snapshot. `end_job()` is
the only operation that clears KeepDuringJob; no wall-clock GC participates in
the decision.

The package deliberately does not patch `x/**`. A host can bridge VM
`ScriptValue` objects and symbols to `WeakValue` at this boundary.

## Verification

```sh
bash tests/dwu/126/run_tests.sh
```

The runner checks formatting, type-checks both suites, runs every case normally
and with `--sanitize=mem`, requires zero skipped tests, and runs
`git diff --check` over the owned paths.
