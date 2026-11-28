# DWU 175 Go/No-Go for v0.5.0

## Pre-fixed release gate

The v0.5.0 backlog calls for a strict gate after DWU 174. This evaluation fixes the numerical thresholds below before running the model. The baseline for release is the **interpreter with DWU 174 superinstructions**, and the candidate is that same build plus JIT. Both must come from the same revision and use the same language plugin, compiler, optimizer, workload inputs, and sandbox limits. Every row is mandatory and bounds are inclusive. Missing evidence leaves the gate unverified. A modeled pass has no release effect.

| Gate ID | Required evidence and bound |
| --- | --- |
| `startup` | Cold sandbox eval and TS strip/compile/eval each have **≤ 5%** regression at both median and P95. Lazy compilation P95 is **≤ 100 µs** per hot function and **≤ 1,000 µs** of aggregate compile and publication time up to the first hot result per run. Include failed publication and fallback costs. |
| `throughput` | Compared with DWU 174, median throughput on `arith_loop` is **≥ 1.50×**. The equal-weight geometric mean across `arith_loop`, `shape_ic_props`, and `json_transform` is **≥ 1.25×**, with every workload **≥ 0.95×**. Speedup is baseline median latency divided by candidate median latency for equal work. |
| `size` | Stripped native executable growth is **≤ 131,072 bytes (128 KiB)** and **≤ 10%**. Peak cache charge including code, unused space in committed pages, metadata, and temporary publication buffers is **≤ 4,194,304 bytes (4 MiB)** per process and **≤ 524,288 bytes (512 KiB)** per realm. Enforce both caps under churn and concurrent compilation. |
| `wx` | **5/5** platform matrix rows pass. On native tiers require an execution/publication test, effective W^X audit, and successful fallback under forced allocation or protection failure. On fallback tiers require interpreter acceptance with **0** guest JIT executable bytes. |
| `gc_deopt` | Combined safepoint and bailout bookkeeping is **≤ 10%** of candidate wall time at P95 on each scored workload. Require **0** observable mismatches, **0** live-byte drift, **0** live-handle drift, and **0** cache bytes left after retiring the test cache. Exercise active roots and weak collections plus exits for IC misses, slow language semantics, unwind and suspension. |
| `sandbox` | Fuel accounting takes **≤ 10%** of candidate wall time at P95 on each scored workload, with **0** mismatches in fuel, depth, object/arena limits, fault recovery, and host authority. Exercise denied or stale capabilities and cross-realm frozen-module sharing. |

| Platform matrix ID | Required path | Evidence in DWU 175 |
| --- | --- | --- |
| `linuxX64Native` | Linux x86-64 with RW-to-RX page publication and no simultaneously writable/executable mapping | Unverified |
| `macosArm64Native` | macOS arm64 with authorized `MAP_JIT`, Apple write protection, and instruction-cache synchronization | Unverified |
| `linuxExecDeniedFallback` | Linux with executable mapping or publication denied by policy, interpreter only | Unverified |
| `macosHardenedFallback` | macOS hardened without JIT permission, interpreter only | Unverified |
| `browserWasmFallback` | keel-ui browser/WASM worker under the deployed CSP, interpreter only | Unverified |

Measure the numeric rows independently on both native rows. Use at least five alternating baseline/candidate process pairs on each machine and at least 100 samples per side per workload per pair. Report each pair and apply the bounds to the least favorable pair for each metric. Collect both completed-result timings and separate native compile, publish, and bookkeeping times. Throughput runs use warmed candidate code with the same scope and cache lifetime as the baseline; also report total time through first result. Compute bookkeeping percentages per run and use nearest-rank P95. Count distinct time ranges once and keep collector work and interpreter work after an exit in overall latency. Check both engines under the same forced-GC and error schedule, with normal, memory-sanitized, and platform-specific protection runs. For correctness rows record case coverage and maximum absolute drift against each run's pre-test audit snapshot, including teardown after failed compilation and eviction. Cache retirement also requires separate mapping/accounting evidence because executable mappings can bypass the runtime audit counters.

The checker consumes summaries from this protocol. Keep machine and build identities, raw timings, case logs and audit records alongside any future summary so a reviewer can verify its inputs.

## Checker input

Run `node research/baseline-jit/eval_model.mjs --evidence PATH` with a JSON object whose `kind` is `matched-dwu-174-native-measurements`. Supply a `targets` map keyed by the two native platform IDs and a `platforms` map keyed by all five IDs. The checker evaluates the supplied summaries. Their provenance and measurement method require review against the raw evidence.

| Field on each native `targets` entry | Summary to supply |
| --- | --- |
| `startup` | `sandbox_cold_eval` and `ts_type_strip_eval` objects with `median` and `p95` relative regressions. Compute each as `(candidate - baseline) / baseline` so a 105 µs candidate against a 100 µs baseline evaluates to `0.05` in JavaScript. Also provide `functionCompileUs` and `firstHotCompileUs` as P95 microseconds. |
| `throughputPairs` | Array of process-pair results. Each entry supplies `minSamplesPerSide` across the required timings and a `speedups` map with `arith_loop`, `shape_ic_props`, and `json_transform`. The checker evaluates all three scores and the geometric mean for every pair. |
| `size` | `binaryGrowthBytes`, `binaryGrowthFraction` (delta divided by baseline stripped bytes), `processCacheBytes`, `realmCacheBytes`, and boolean `capsEnforcedUnderChurnAndConcurrency`. |
| `gcDeopt` | `p95Fraction` map keyed by the three throughput workloads, plus `mismatches`, `maxAbsLiveBytesDrift`, `maxAbsLiveHandlesDrift`, and `retiredCacheBytes` (bytes still charged after retirement). Coverage flags are `activeAndWeakRoots`, `icMiss`, `slowSemantics`, `unwind`, and `suspension`. |
| `sandbox` | `fuelP95Fraction` map keyed by the three throughput workloads, plus a `mismatches` object with `fuel`, `depth`, `objectsAndArena`, `faultRecovery`, and `authority` counts. Coverage flags are `quotaBoundaryCases`, `deniedAndStaleCapabilities`, and `frozenSharing`. |

Each native `platforms` entry supplies boolean `nativeExecution`, `wxAudit`, and `forcedDeniedFallback`. Each fallback entry supplies boolean `interpreterAccepted` and integer `guestExecutableBytes`. Coverage and verification flags are true when the corresponding tests passed and the raw evidence is available. Express all fractions as decimals (for example, 10% is `0.10`).

## Risk matrix

| Risk | Likelihood | Impact | Evidence needed to clear it |
| --- | --- | --- | --- |
| DWU 174 removes enough dispatch that allocation and IC work dominate the remaining cost | High | High | Matched profiles and paired results for arithmetic, monomorphic properties and JSON |
| Code publication denied or W^X broken during racing publication/eviction | Medium | Critical | Native and denied-policy platform tests, permissions audit and cache retirement tests |
| Missing register/upvalue root or duplicate side effect after bailout | High | Critical | Forced collection across calls, IC misses and re-entry, weak-map reachability, and unwind/suspension differentials |
| Native path changes fuel/depth cutoffs or bypasses capability checks | Medium | Critical | Boundary cases with exact stop point, remaining fuel, denial, and successful work following a fault |
| Cold tenant churn consumes compile time or mapped pages | High | High | P95 first-hot-result costs, admission/eviction stress and byte counters including metadata |

## Decision for v0.5.0

**NO-GO for production baseline JIT.** DWU 174 is absent from the evaluated revision, so there is no measured residual speedup. There is also no native candidate with W^X, GC/deopt, or sandbox parity evidence. Retain the interpreter as the production path and qualify DWU 174 through its own gate. Reopen the JIT decision only with a matched candidate and evidence for every row above. See [benchmark report](BENCHMARK_REPORT.md) and [design](DESIGN.md).
