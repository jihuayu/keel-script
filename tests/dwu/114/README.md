# DWU-114 VM shared-memory acceptance

Run from the repository root:

```sh
bash tests/dwu/114/run_tests.sh
```

Set `KEELC` to select a compiler; the runner otherwise finds `keelc` on
`PATH` or uses the local development build.

The runner copies `src/vm/shared_memory` and this suite into an isolated Keel
project, checks formatting and compilation, runs the two scheduler
interleavings, then runs once under `--sanitize=mem`.

Coverage includes:

- owner/peer reference teardown in arbitrary order, including eight real
  agents reading before they drop their references;
- 1/2/4/8-byte alignment, width validation, view bounds, backing bounds, and
  negative/overflowing offsets;
- fixed and growable backing stores, immutable `maxByteLength`, grow rejection,
  fixed pre-grow views, and zero-filled grown tails;
- load/store, CAS success and failure, exchange, add, sub, and/or/xor, narrow
  truncation and wraparound;
- four-agent fetch-add and CAS contention with exact final totals;
- blocking notify, double notify, timeout cleanup, expected-value mismatch,
  `waitAsync` poll/wait/cancel, and notify-versus-timeout linearization;
- cancellation retaining an elapsed timeout instead of overwriting it;
- concurrent polls retiring one waiter reference exactly once, including
  when it is the block's last reference;
- task cancellation waking other callers blocked on the same waiter;
- deterministic trace hashes for fixed and timed agent schedules;
- happens-before publication through payload write, release store, acquire
  load, and payload read, including trace predicate verification.

