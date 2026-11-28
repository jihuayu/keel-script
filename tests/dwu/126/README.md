# DWU 126: WeakRef and FinalizationRegistry builtins

Run from the repository root:

```sh
bash tests/dwu/126/run_tests.sh
```

The suite targets the Test262-style positive and negative behavior of the
ECMA-262 weak-reference builtins. It uses only explicit `collect_garbage()`,
`end_job()`, `cleanup_some()`, and job-queue draining.

Coverage:

- WeakRef constructor rejection of undefined, null, booleans, numbers, strings,
  bigints, stale handles, and missing receivers;
- object and unregistered-symbol targets, repeated derefs, construction-time
  KeepDuringJob, multi-GC retention, post-`end_job()` reclamation, and tagged
  prototype derefs for VM WeakRef receivers;
- FinalizationRegistry callable validation, property metadata, primitive and
  stale target/token rejection, and self-held target rejection;
- object-valued held-value rooting across reentrant collection;
- unregister cancellation for both pending and already-queued cells;
- per-invocation `cleanupSome` callback overrides;
- multiple registries observing the same target independently;
- callback reentrancy that unregisters, registers, nests cleanup, allocates a
  WeakRef, and creates another registry;
- deferred destruction requested from a direct or queue-driven cleanup callback;
- deterministic `FinalizationJobQueue` delivery in enqueue order and rejection
  of foreign registries with matching object IDs;
- zero skipped tests under normal and `--sanitize=mem` execution.
