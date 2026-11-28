# VM shared memory

`vm.shared_memory` provides a SharedArrayBuffer-style backing store, SeqCst
atomic operations, waiter queues, and a deterministic schedule trace.

## Ownership

`SharedBlock.create(initial_byte_length, max_byte_length)` returns one owning
reference. `retain(agent)` adds a reference and `release(agent)` drops one.
The final release destroys the backing bytes, descriptor, wake-up state, and
trace exactly once.

`SharedBuffer` is a fixed view created by `block.buffer(agent)` or
`buffer.slice(begin, end)`. Views do not own a reference by themselves;
`buffer.retain(agent)` creates an owning view. Keep a retained block or view
alive for every simulated or real agent using the storage.

A root buffer created by `block.buffer` observes backing growth. A view created
by `buffer.slice` keeps its original length. `max_byte_length` is immutable.

## Atomics and publication

`load`, `store`, `compare_exchange`, `exchange`, `add`, `sub`, `and`, `or`, and
`xor` accept widths of 1, 2, 4, or 8 bytes. Offsets must be naturally aligned
both within the view and at the resulting backing address, then checked
against the view and backing length.

All atomic operations and waiter queue transitions share one cooperative lock.
This gives every operation one sequential-consistency order. The trace records
payload accesses, release stores, acquire loads, RMW operations, refcount
transitions, and waiter transitions with a deterministic sequence number.

```keel
let block = try SharedBlock.create(32, 64)
let view = block.buffer(1)

try view.write_payload(8, 0xfeed, 4)
try view.store_release(0, 1, 4)
let flag = try view.load_acquire(0, 4)
let payload = try view.read_payload(8, 4)

assert_eq(flag, 1)
assert_eq(payload, 0xfeed)
```

`proves_publication(events, flag_offset, payload_offset, width)` verifies the
trace contains `payload-write -> atomic-store -> atomic-load -> payload-read`.

## Waiting

`wait(offset, expected, timeout_ns)` blocks until notify, timeout, or
cancellation. A negative timeout waits indefinitely, zero means an immediate
deadline, and a positive value is a relative nanosecond timeout.

`wait_async` returns `AsyncWait.Pending(waiter)` without blocking. Use
`waiter.poll()`, `waiter.wait()`, or `waiter.cancel()`. Call `waiter.destroy()`
once, after all operations on the waiter and any copies have finished. Polling
or waiting for a terminal outcome, or canceling, releases the waiter's backing
reference once its in-flight operations finish. `destroy()` cancels any pending
wait and frees the waiter's completion and state.

```keel
let block = try SharedBlock.create_exact(4)
defer {
    let _ = block.release(1)
}
let view = block.buffer(1)

match try view.wait_async(0, 0, -1) {
    AsyncWait.Pending(waiter) => {
        defer waiter.destroy()
        let _ = try view.notify(0, 1)
        assert_msg(waiter.poll() == WaitOutcome.Notified, "expected notification")
    },
    _ => assert_msg(false, "expected a pending waiter"),
}
```

Notify and timeout claim the same registered waiter under the queue lock, so a
late notify cannot resurrect a timed-out entry. `notify(offset, count)` returns
the exact number of claimed waiters. Cancellation checks the deadline under the
queue lock, so it cannot overwrite an elapsed timeout. Timeout trace events use
stable waiter IDs to keep identical timed schedules hash-comparable.

