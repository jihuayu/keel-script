# DWU 125: Atomics and waitAsync builtins

Run from the repository root:

```sh
bash tests/dwu/125/run_tests.sh
```

Set `KEELC` to select a compiler; the runner otherwise finds `keelc` on
`PATH` or uses the local development build. It copies
`src/vm/shared_memory` and `src/builtins/atomics` into an isolated Keel
project, checks formatting and compilation, runs every suite regularly and
under `--sanitize=mem`, and verifies that neither run skips a test.

Coverage:

- Atomics namespace property metadata and method arities;
- integer-view validation, non-shared and detached rejection, out-of-bounds
  tracking views, waitable-shape checks, and `ToIndex` coercion;
- validation ordering where receiver and index errors precede value and
  timeout coercion;
- `isLockFree(1/2/4/8)` plus fractional, undefined, and BigInt arguments;
- load/store, exchange, compareExchange, add, sub, and, or, and xor over
  shared and unshared integer TypedArrays, including narrow wraparound and
  `store` returning the pre-narrowing coerced value;
- four real agents performing fetch-add, fetch-sub, bitwise, exchange, and
  CAS loops against one SharedArrayBuffer with exact final totals;
- blocking wait statuses, zero-timeout behavior, waiter cleanup, missed
  notify, FIFO notification order, exact notify counts, and omitted-count
  wake-all behavior;
- waitAsync synchronous not-equal and zero-timeout paths, notify and timeout
  settlement, exactly one microtask completion, concurrent notify/timeout
  races, and real-agent notification;
- pending-promise abandonment, canceled consumer tasks, backing-reference
  release, and zero skipped tests under normal and sanitized execution.
