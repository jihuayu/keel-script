# Hot-Reloadable Rule Engine Host

This example embeds `x.script.ts` as a tenant policy engine behind an HTTP
middleware interface. Tenant TypeScript plugins receive a request and return a
structured `PolicyDecision`; the host owns routing, capabilities, lifecycle,
and failure containment.

The fixture is self-verifying: `main()` runs every scenario and asserts that
the process ends with zero live-byte and zero live-handle deltas.

## Run

```bash
kovar run examples/rule_engine_host/main.kova
kovar run --sanitize=mem examples/rule_engine_host/main.kova
```

Set `KOVAR_BIN=/path/to/kovar` when using the repository test runner or a
non-default toolchain. Worker-fiber output order can vary; the assertions use
the complete set of results rather than line order.

## Embedding Shape

The host converts an HTTP request into a JSON value, then evaluates the active
tenant module in this order:

```text
request fixture
  -> per-request TsRuntime + SandboxLimits
  -> capability callbacks (hostLog, hostRateCount, hostFeatureFlag)
  -> active FrozenIsland[ScriptModule]
  -> PolicyDecision
  -> HTTP middleware response
```

`PolicyDecision` contains `allow`, `status`, `action`, `reason`, `score`, and
`headers_to_add`. Plugins use TypeScript 7.0 interfaces plus `Set` intersection,
`RegExp.escape`, and `Math.sumPrecise`.

Plugin sources are embedded as strings so the example has no build step.
Compilation uses `compile_frozen_ts`, producing shareable
`FrozenIsland[ScriptModule]` values rather than mutable global state.

## Capability Boundary

Each evaluation creates a fresh runtime and registers only the host callbacks
the policy contract requires:

- `hostLog` writes a host-owned diagnostic.
- `hostRateCount` reads the tenant rate counter through a generational
  `ExternalHandle`.
- `hostFeatureFlag` reads an allowlisted tenant feature flag.

Plugin code has no ambient filesystem or network API. The tenant handle is a
capability, not a pointer into host memory: the realm resolves it, and stale
handles or handles with the wrong generation are rejected. The fixture also
asserts that released handle slots are not reusable by stale values.

## Hot-Reload Lifecycle

1. **Compile v1.** `compile_frozen_ts` builds the initial policy island.
2. **Serve concurrently.** A `TaskMgr.isolated(3, 8)` and `TaskScope` dispatch
   four requests across worker fibers. A `WaitGroup` starts them together, and
   a mutex collects results.
3. **Stage v2 while v1 is live.** The new scoring and path-allowlist policy is
   compiled without invalidating v1. A request still observes v1 while staging;
   after the swap, requests observe v2 and the old island is released.
4. **Reject v3.** A malformed TypeScript policy returns a structured
   `SyntaxError` with its virtual filename, line, and column. v2 remains active
   and continues serving.
5. **Contain v4.** A valid but runaway policy compiles successfully, then
   exhausts its per-request fuel. `std.err.isolate` converts the failure into a
   safe HTTP `503` with `retry-after: 1`; the host releases the faulty island
   and continues serving v2.

The swap itself is a host-owned island swap. Compilation is completed before
the old island is released, and no worker retains a handle across requests.

## Sandbox Guarantees

Every request gets independent `SandboxLimits` and an arena budget:

- `fuel` bounds bytecode execution, including loops and promise chains.
- `max_call_depth` bounds host and script recursion.
- `max_objects` bounds heap growth.
- `arena_budget_bytes` bounds transient ABI and string allocation.

`TaskMgr.isolated` gives worker admission and cancellation boundaries.
`std.err.isolate` catches runtime traps, so a plugin failure is converted into
the middleware fallback instead of aborting the host. Request evaluation is
entered through `kovar_systemstack_call` because the VM interpreter requires
more native stack than a coroutine worker fiber provides; the host call remains
per-request and returns normally after isolation.

## Expected Checks

The run prints v1 and v2 policy responses, the v3 diagnostic, the v4 fallback,
and a final v2 recovery. It ends with:

```text
live_bytes_delta == 0
live_handles_delta == 0
rule_engine_host PASS
```

This covers hot reload, concurrent dispatch, capability calls, stale-handle
rejection, syntax rejection, runaway-plugin containment, rollback, and leak
accounting in one executable fixture.
