# DWU 115: VM weak liveness

Run from the repository root:

```sh
bash tests/dwu/115/run_tests.sh
```

The suite drives `src/vm/weak_liveness` entirely through explicit
`collect_garbage()` and `end_job()` calls. It contains no sleeps or timing
assumptions.

Coverage:

- same-job retention after `WeakRef.deref()` across repeated explicit GC, then
  reclamation after `end_job()` plus GC;
- same-job retention of a target from `new_weak_ref()` construction, before the
  first `deref()`;
- root pinning, strong-cycle retention, and unrooted-cycle reclamation;
- ephemeron-chain fixed-point convergence and unrooted ephemeron cycles;
- weak-set keys not being retained;
- physical reclamation of dead strong-edge and weak-entry records under churn;
- generational rejection of stale handles after slot reuse;
- rejection of a finalization target used as its own held object;
- cancellation of both pending and queued finalizers via `unregister`;
- idempotent `cleanup_some` and exactly-once delivery;
- callback reentrancy: unregister, re-register, nested collection, and a held
  object remaining rooted for the callback duration;
- dead-registry queue cancellation, weak-entry pruning, and memory-clean
  teardown under `--sanitize=mem`.
