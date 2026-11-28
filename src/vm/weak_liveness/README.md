# VM weak liveness

`vm.weak_liveness` is a deterministic weak-reachability driver for the script
VM. It owns an explicit object table and state machine; it never schedules work
from a wall clock, a GC timer, or an allocation threshold. Tests and the VM
advance it with `collect_garbage()` and `end_job()`.

## Job-boundary invariant

`WeakRef.deref()` follows ECMA-262 `KeepDuringJob`:

1. Successful `new_weak_ref(target)` construction adds the target to
   `KeptObjects`, so the first `deref()` still succeeds if only the weak ref is
   pinned across an explicit collection.
2. A successful `deref()` returns the target and adds it to `KeptObjects`.
3. `KeptObjects` is a GC root for every collection in the current job.
4. `collect_garbage()` never clears the keep set on its own.
5. `end_job()` (or the explicit `clear_kept_objects()` /
   `clearKeptObjects()` hook) is the only operation that clears it.

Consequently a target obtained from `deref()` survives any number of explicit
collections until the next job boundary. After the boundary and a subsequent
collection, a dead target is reclaimed and the owning `WeakRef` is cleared.

## Object table and roots

```keel
import vm.weak_liveness.{CleanupRecord, WeakLiveness}

let heap = WeakLiveness.new()
defer heap.destroy()

let target = heap.new_object()
let weak_ref = heap.new_weak_ref(target)
let _ = heap.pin_root(weak_ref)

let value = heap.deref(weak_ref) orelse return 1
let _ = heap.collect_garbage() // target is still live
let _ = heap.end_job()
let _ = heap.collect_garbage() // target can now be reclaimed
```

Generational `ObjectId` values belong to their originating heap. Reusing a
slot or creating another heap keeps old handles invalid. Root pinning is
explicit and idempotent.
`add_strong_edge()` models an ordinary strong object edge, so rooted cycles
survive and unrooted cycles are reclaimed.

## Weak maps, weak sets, and ephemerons

`new_weak_map()` and `new_weak_set()` create owner objects that must be rooted
to remain live. Their entries are weak:

- a reachable `WeakMap` marks a value only when that entry's key is already
  marked;
- this rule is iterated to a fixed point, which handles chains and cycles;
- weak-set membership never marks its key and contributes no edge;
- entries whose owner or key dies are pruned before sweeping.

The fixed point also includes held objects of live finalization registries.
This allows a registry to be discovered through an ephemeron edge and its
cleanup payload to keep another ephemeron key alive in the same collection.

## FinalizationRegistry cells

Create a registry with a callback, then register targets:

```keel
let registry = heap.new_finalization_registry(
    |driver: WeakLiveness, record: CleanupRecord| -> void {
        // Consume record.held_value / record.held_object.
    },
)
let _ = heap.pin_root(registry)

let _ = heap.register(registry, target, held_value, Some(unregister_token))
let _ = heap.register_with_object(
    registry,
    target,
    held_value,
    Some(held_object),
    Some(unregister_token),
)
```

Lifecycle rules:

- `register` and `register_with_object` accept only live objects.
- `register_with_object` rejects a `held_object` that is the target itself,
  because that registration could never become collectible.
- A pending or queued cell's held object is a strong root while its registry is
  live.
- When a collection proves the target dead, the cell moves from `Pending` to
  `Queued`.
- If the registry is unreachable, all its pending and queued cells are
  canceled. A queued cell is never delivered for a dead registry.
- `unregister(token)` cancels matching pending or queued cells globally;
  `unregister_in(registry, token)` scopes the cancellation.
- `cleanup_some(registry, limit)` snapshots the queue before invoking user
  code. A negative limit processes the snapshot; zero processes nothing.
  Calling it again after delivery returns zero (`cleanupSome` is an alias).
- A cell is marked `Delivered` before its callback runs. Nested cleanup or a
  reentrant collection therefore cannot deliver it twice.
- The callback receives the driver explicitly, so it can unregister and
  re-register cells. Held objects are temporary callback roots for the duration
  of the call, including any reentrant `collect_garbage()`.
- Cells queued during a callback are deferred to a later cleanup pass.

## Collection order

Each `collect_garbage()` call performs:

1. seed pinned roots, `KeptObjects`, and temporary callback roots;
2. trace strong edges, ephemeron edges, and live-registry held objects to a
   fixed point;
3. clear dead weak references and physically remove dead weak-map/weak-set
   entries;
4. queue dead-target cleanup cells and cancel cells owned by dead registries;
5. sweep unmarked objects, clear marks, recycle slots generational-safe, and
   physically remove strong edges whose endpoints died;

Dead edge and weak-entry records are removed rather than left as tombstones, so
repeated churn with a fixed live graph does not grow collection scan work.

`GcReport` reports the reclamation, weak-ref clearing, weak-entry pruning, and
cleanup scheduling performed by that one call. Cumulative counters are exposed
on the driver for assertions and diagnostics.

Destroy the driver with `destroy()`. All backing vectors are released
explicitly; tests run under `--sanitize=mem`.

## Verification

```sh
bash tests/dwu/115/run_tests.sh
```

The runner checks formatting, type-checks the suite, and runs all cases
normally and with `--sanitize=mem`.
