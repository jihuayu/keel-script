# Coroutines, roots and metering

Each Lua thread belongs to one Realm and has a logical stack of verified VM
frames. One executor owns the Realm at a time. A resume chain consists of the
current thread and its waiting resumers. A thread handle from another Realm
cannot join it.

| State | Entry | Legal subsequent transition |
| --- | --- | --- |
| `suspended` | Created with an entry closure, or yielded with a saved continuation | Resume to `running`, or close to `dead` |
| `running` | Main entry, resuming a suspended thread, or regaining control from a child | Resume a child and become `normal`, yield and become `suspended`, or finish and become `dead` |
| `normal` | A running thread resumed a child and is waiting for it | Become `running` when the child yields, returns or fails |
| `dead` | Returned, failed without a protected receiver, or explicitly closed | Remains `dead`. Close can clean up a failed stack and report its error. |

`resume` returns `true, ...` on yield/return and `false, error` on guest failure
or invalid target state. `wrap` strips the success flag and propagates errors
using the Lua 5.4.8 close and error behavior. The first resume supplies entry
arguments. Later resumes supply the values returned by the saved
`coroutine.yield`. State and resumer links change atomically with ownership of
the result segment. Only `suspended` and `dead` threads can be closed. Normal
completion or close releases the stack. An unprotected coroutine error leaves
a dead thread with its error and failed stack until explicit close or loss of
reachability. Explicit close unwinds pending close actions and reports the
stored or replacement error. When a thread becomes unreachable, disposal
releases VM state without invoking guest close routines.

Yield is legal only in a resumed Lua thread whose entire stack down to the
resume boundary has VM-owned continuations. This includes ordinary Lua
calls, yieldable Lua metamethod paths, `pcall`, and the protected body of
`xpcall`. Match 5.4.8 when a VM-owned Lua normal-exit close can yield. The
main or host entry, message handlers, error-time close routines,
`coroutine.close`, non-yieldable builtin callbacks (including `table.sort`
comparators and `string.gsub` replacements), and host or island borrows are
non-yieldable. Deny before moving values, advancing the saved PC, or changing
thread state. A normal Lua coroutine error may be caught at the nearest
protected call, and a fatal VM failure cannot be caught by guest code.

## Precise root ownership

Publish the active and normal thread chain and trace the frames it owns.
Trace a suspended or failed-dead thread's saved stack through reachable
thread objects, including scheduler roots and `wrap` closures retaining
threads. An unreachable thread and its stack may be collected. A reachable
open upvalue traces its owning frame and slot via a stable logical
thread/frame/slot identifier or a traced equivalent. A closed upvalue traces
its stored value. Capture, stack movement, suspension and resumption preserve
cell identity and aliasing. Root ownership transfers before old storage is
unregistered. A VM-owned explicit close, lexical scope exit, unwind or tail
replacement closes cells before recycling slots.

In the fixture model, repeated `setFrames` publications can identify a live
frame with the same `id` or by reusing its input frame object. Use distinct
identities for new frames, including those occupying a previous frame's index.
Use `registerBindings[slot]` to identify a lexical binding when a live frame
reuses an initialized register. Keep that identity across value updates and
change it when a new binding takes the slot. If both publications omit the
binding identity, the capture stays open while the same frame and slot remain
present.

Each published frame describes initialized register roots, its closure and
upvalue cells, varargs and open-result segments, protected handlers and error
objects, close values, pending continuations, and saved resume destinations
that hold Lua values. Scan Realm environment/library roots and valid host
pins as well. Keep in-flight call, yield, return, error and marshalling
values rooted through the ownership handoff. Frames may use conservative
slot liveness within their initialized slots if only live tags are traced.
Maintain a write barrier or equivalent synchronization if collection can
observe updates incrementally. All table keys, values and metatables are
strong edges. Collection invokes no guest finalizers.

## Safepoints and fuel

Use one monotonic fuel budget per Realm execution across the resume chain.
Charge before dispatch, including loop backedges and tail replacements, and
before variable-cost work such as allocation, copying result segments,
resumption, metamethod dispatch, string/pattern work, table traversal and
collection. Variable work uses a deterministic cost per bounded logical unit
or smaller precharged steps. Quota checks happen before side effects for the
work being charged. Resume, yield, protected calls and GC never refill fuel.
Keep depth and heap limits independent. Quota failure is fatal and releases
VM roots and pending work once, with no guest handlers or close routines.

Every allocation slow path, call, backedge, resume/yield, unwind, and host
re-entry that can collect is a safepoint. Publish each PC, initialized
register span, temporary live pack, and continuation before collection.
Require no outstanding raw frame/heap pointer, host callback borrow, or island
`with_ref`/`with_mut` borrow at collection. Scan in the Realm executor or use a
handshake with equivalent ownership. An invalid publication prevents the
collection and is a VM integrity fault. The [executable model](coroutine.mjs)
charges unit-sized modeled operations and walks a symbolic root graph.
