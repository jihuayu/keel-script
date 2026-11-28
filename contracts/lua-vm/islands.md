# Island crossings and host authority

The Realm owns all mutable Lua execution state. Internal register, object,
upvalue, atom, and coroutine identifiers are local to that Realm. Export uses
an explicit crossing operation selected by the embedder.

| Value | `FrozenIsland` | `MutIsland` |
| --- | --- | --- |
| Nil, booleans, i64, binary64, byte strings | Copy with independent storage and exact tags, integer values, float bits and bytes | Same copy rules |
| Plain data tables | Publish an immutable snapshot. Import a new Realm-owned Lua table graph. | Copy into or out of an owner-scoped snapshot |
| Verified modules | Share immutable verified code or copy it into the Realm with constant and atom numbering preserved | An unpublished, owned builder may stage bytes, which must pass verification before publication or execution |
| Functions, upvalues, coroutine objects, userdata, table metatables and Realm object identities | Deny as data | Deny as data |
| Host resources | Deny as data and code constants | Deny as data. A separate registered bridge can issue an opaque destination-bound capability handle. |
| Raw pointers, borrows, unverified resource words and token-shaped script data | Deny | Deny |

The snapshot representation includes only scalar keys and permitted values.
Reject cycles, a table with any metatable, duplicate canonical keys, nil
keys or entries with nil values, and NaN keys. Integral binary64 keys within
i64 canonicalize to i64. A table with shared subobjects preserves aliasing
within one imported graph. Rebuild tables with raw insertion and fresh
identities. No user hooks or ambient globals run during marshalling. Bound
depth, entries, byte size and work. Validate and allocate off to the side
before making a result reachable. Release partial copies on failure. A
limiter denial must leave the prior snapshot and owner intact. Temporary
roots survive until destination ownership is published.

A frozen share gives read authority to the exact immutable content it owns.
Copy bytes before releasing the last share if the Realm will retain them.
A module contains only verified code, bounded metadata and realm-independent
constants. Code identity covers profile and revision along with content.
The fixture copies schema fields and indexed elements under the module limits,
then verifies that copy before publishing it.
Re-verify untrusted cached bytes, and instantiate environment, closures,
inline caches and capability bindings per Realm. No frozen share can mutate
or execute an unverified builder.

A `MutIsland` has one owner and one exclusive borrow at a time. The owner has
to hold the live token for reads, writes, freezing and whole-island moves.
A move consumes the old token and reissues ownership. Copy inputs and
validate the output while honoring the applicable ownership and allocation
limits. Use a short bounded borrow for reading or publishing its storage.
Finish the borrow before guest callbacks, yield, collection or host
re-entry. The executor must check ownership and epoch at commit time.
A failed crossing publishes no new state. A successful freeze consumes
mutable ownership and exposes an immutable share.

## Capability bridge

The host broker issues an opaque, non-serializable token to a named
destination Realm only when a registered operation and a current grant
authorize it. Resolve under the host's resource registry and check token
provenance, Realm, resource kind, slot, generation and operation on **each**
use. Revocation, teardown or slot reuse makes stale tokens fail. Registry
generations must never revalidate a stale token, including on overflow.
Access lasts only for the authorized call. Drop borrows before returning
copied data or a separately issued handle. The broker has no ambient
fallback, no dynamic address calls and no general Lua/C userdata interface.
Replacing a Realm/kind grant invalidates handles issued under its old policy.
A Lua-visible handle cannot be serialized, cloned to another Realm,
dereferenced in bytecode, or upgraded by altering Lua data. Missing grants,
wrong Realm or kind, stale/forged tokens and denied operations fail before
host invocation. Handle tables and any related pins are Realm-owned and
released on revoke/teardown once.

The repository's generational external slots provide a storage primitive
for a future broker. Lua crossings require the additional provenance,
destination and per-operation checks above. [Existing host bridge and slots](../../x/script/heap.keel).

[The executable boundary model](island.mjs) uses decoded wire values and
private token registries. Snapshot copying reads only the wire fields and
indexed entries through their own data properties. It discards unrelated
JavaScript properties and rejects explicit `metatable` and `pointer` fields
on wire records. Its limits bound fixture traversal and stand in for the
production Realm and island budgets.
