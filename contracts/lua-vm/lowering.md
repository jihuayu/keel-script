# Lua lowering and bytecode verification

## Frontend and VM interface

1. Parse a text chunk in a temporary arena. Preserve parentheses around calls
   and varargs, byte strings, numeral kinds, source spans, and declaration
   attributes until semantic lowering.
2. Resolve block bindings and label visibility before register allocation.
   Initializers see the outer binding of a newly declared local. Lower
   `local function f` by initializing the binding before making its closure.
   Unresolved names use a table access through the lexically resolved `_ENV`.
   Each entry closure receives its own Realm's initial `_ENV` cell. `_G` is an
   ordinary field. Lower chained indexing and `v:m(args)` with one evaluation of
   the receiver. Evaluate assignment inputs, including indexed lvalues, before
   performing the stores. Keep `and` and `or` short-circuiting and value-producing.
3. Allocate scalar registers and describe each lexical slot's lifetime.
   Capture by reference using a parent-local register or a parent upvalue.
   Closures sharing a binding share its cell. Open cells identify a logical
   frame and slot. Close them before the slot is released or reused, including
   on loop iteration exit, jump, return, tail replacement and error. A closed
   cell owns its value and survives independently of the frame. For `<const>`
   and `<close>`, enforce read-only bindings through all capture levels.
4. Emit a Lua-profile `ScriptModule` with source locations, bounded operand
   tables, function metadata, control flow and safepoint information. Verify
   after emission and whenever loading a cached module from an untrusted
   representation. Authenticate the profile and encoding revisions with the
   verified bytes. Freezing or sharing requires verification of the exact
   immutable content used for execution. Source lowering and runtime dispatch
   both use the same Lua semantic profile.

| Lowered operation | Shared VM mapping |
| --- | --- |
| Literals, copies, branches | `OP_LOAD_CONST`, `OP_MOVE`, branch and loop machinery. The Lua profile has a distinct nil mapping and Lua truthiness. |
| Locals, captures, closures | Frame registers, `UpvalDesc`, `OP_CLOSURE`, `OP_GET_UPVAL`, `OP_SET_UPVAL`, `OP_CLOSE_UPVALS`. |
| Globals, tables and operators | Lua `_ENV`, table allocation and Lua semantics dispatch for element access, operators and metamethod calls. Shared fast paths require guards for the Lua value representation, key and metatable behavior. |
| Call, tail call, return, vararg | Extend shared frame and call machinery with fixed/open result counts, vararg storage and tail frame replacement. |
| Protected call and cleanup | Shared unwind machinery with Lua-tagged guest errors, protected continuations, `<close>` cleanup and Lua error values. |
| Yield and resume | Shared suspension hooks with whole-coroutine stack ownership and Lua result counts. |

The mnemonic records in [the executable verifier](bytecode.mjs) stand for
logical shared VM instructions and metadata. The v0.5.0 contract does not
allocate numeric opcodes or claim that the current single-result call and
suspended-frame interfaces already implement these extensions.

## Result and argument convention

A scalar window is a checked `(base, count)` in the frame. An open result is a
VM-owned, separately bounded segment with a logical base and explicit count.
A nil inside a window or segment occupies a slot. Zero results differ from
one nil. A fixed receiver takes the first N values and nil-pads short results.
A discard receiver takes zero. An open receiver retains exactly the returned
count. Bounds and budgets are checked before allocation or copying. The open
pack is rooted until its immediate consumer takes ownership. No guest can
fabricate a pack, change its count, or interpret unused slots as results.

Only an unparenthesized call or `...` in final list position expands. The
contexts are the RHS of assignment or declaration, arguments, return values,
generic-for initializers, and the final positional table-constructor field.
A fixed assignment or generic-for consumes up to its remaining width
(four slots for generic-for). Other final expanding sites can append an open
suffix to a fixed prefix. Earlier expressions and parenthesized calls or
varargs yield one, with nil on an empty result. A call statement discards the
results. A non-vararg function ignores extras, a vararg function saves the
extras with their count, and missing named parameters become nil. Returning
from the end of a function produces zero results.

Yield and resume use the same windows in both directions. Protected calls
prepend a boolean to a success or failure tuple and preserve trailing nils.
A Lua guest error can carry any Lua value, including nil. `pcall` catches the
nearest eligible guest error as `false, object`. On success it returns
`true, ...`. `xpcall` supplies a message handler, invoked before the failed
stack unwinds for ordinary guest errors. The resulting error or the
error-in-handler result is propagated under the Lua 5.4.8 rules. Message
handlers and error-time close routines are non-yieldable.

Run pending `<close>` actions in reverse declaration order on scope exit,
using nil as the normal exit reason and the current error object on unwind.
False and nil close values require no call. If a close action raises, its
error becomes the reason for remaining actions and the propagated error.
Generic-for's fourth initial value follows the same close protocol. During
cleanup, root pending values, error objects and continuations until the next
owner takes them. Fatal quota exhaustion and VM integrity faults bypass
guest error handlers and guest cleanup, terminate the Realm's execution,
and release VM-owned resources structurally.

An unparenthesized sole `return f(...)` uses a proper tail call only outside
any active to-be-closed scope. Evaluate and root the callee and arguments,
close outgoing upvalues, and replace the frame while preserving its inherited
receiver and outer protected continuation. Do not retain the old frame as
a stack or GC root. Charge the replacement without adding call depth.

## Verification boundary

Reject malformed or unsupported encoding before execution. Validate opcode
and operands, source metadata bounds, table indices, constant tags and sizes,
prototype ownership, register widths, and closure capture descriptors. Reject
host pointers, live Realm references and authority objects in constants.
Validate all reachable and unreachable instruction encodings. The fixture
format requires every instruction reachable and permits no fallthrough out
of a function. Branches target instruction boundaries in the same prototype.
A branch may leave a scope through verified cleanup but never jump into a
local's lifetime. Guard against read before definite initialization, writes
to read-only slots, captures outside the active scope, and writes through
read-only upvalues. Validate closure bindings at each closure site.

Validate stack effects at every CFG merge, with a bounded worklist. In the
fixture format, live lexical scopes derive from PC intervals, register
initialization is intersected at merges, and a register reused by an incoming
local requires a write on the edge even if the outgoing local was initialized.
An open pack must be consumed exactly once in the next instruction. Branches
may not enter an open-pack consumer. Builds may encode richer register and
liveness metadata if they enforce the same safety rules. Protect return sites
and guest unwind continuations from ordinary branch targets. Only trusted call
machinery creates protected continuations. No instruction can change a Realm
budget, enter a host operation by address, or select fabricated root metadata.
Runtime checks still apply to dynamic counts, realms, capability grants,
yieldability, depth, allocation and fuel. Verification failure produces no
executable module or partial frozen publication.
