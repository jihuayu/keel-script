# DWU 175 baseline JIT benchmark report

**v0.5.0 result — NO-GO.** The measured build is the current register interpreter at `97190393`. DWU 174 has no integrated result in this checkout, and DWU 175 has no runnable native JIT. All speedups against superinstructions and all candidate costs here are analytical projections. The matched measurements and runtime evidence required by the [release gate](GO_NO_GO.md) remain unverified.

## Measurement provenance

A fresh native run used Apple M2 Max (arm64), macOS 27.0.1 (26A434), and `keelc 0.2.0 (stage1 self-hosted)`. The repository's native benchmark emits median and nearest-rank P95 in integer microseconds. The checked-in comparison report contains an earlier run with the same workloads. The deterministic model uses the fresh run as a fixed snapshot. [Native benchmark](../../benchmarks/keel_script_bench.keel) [Comparison harness](../../benchmarks/bench_vs_engines.mjs) [Published benchmark results](../../docs/benchmarks.md)

Reproduce the native measurements with `keelc build -O2 benchmarks/keel_script_bench.keel -o "$scratch/keel_script_bench"` and run that executable. Set `scratch` to an existing scratch directory. For the size measurement, run `strip -x -o "$scratch/keel_script_bench_stripped" "$scratch/keel_script_bench"` and measure both files with `stat -f '%z' FILE` on macOS. Timings vary across runs. The deterministic model uses the values recorded here even when rerun on a different host.

| Workload | Samples / warmups | Fresh median / P95 (µs) | Earlier median / P95 (µs) | Primary work |
| --- | ---: | ---: | ---: | --- |
| `sandbox_cold_eval` | 50 / 3 | 133 / 170 | 144 / 153 | Fresh runtime, source compilation, eval, teardown |
| `ts_type_strip_eval` | 10 / 1 | 69 / 73 | 73 / 81 | Type stripping, bytecode compilation, eval in an existing runtime |
| `arith_loop` | 20 / 2 | 4,444 / 4,487 | 4,441 / 4,831 | Integer additions, comparisons and loop dispatch |
| `shape_ic_props` | 20 / 2 | 3,216 / 3,280 | 3,235 / 3,574 | Three property reads per iteration plus arithmetic |
| `json_transform` | 10 / 1 | 3,605 / 3,877 | 3,746 / 5,169 | Parse, filter/map callbacks, allocations, stringify |
| `redos_linear` | 3 / 0 | 22 / 75 | 24 / 98 | RegExp engine work |

### 1. Startup and compile-time latency

**Measured.** Cold sandbox timings include realm lifecycle and evaluation of `1 + 2;` after three process-local warmups. They are neither process launch timings nor isolated compiler timings. The TS row times the full named evaluation. The other rows compile frozen modules outside the timed loop, then time the existing frozen-module eval path. This path copies/registers the module, including fresh realm IC slots, as part of each sample. The benchmark provides neither frontend-only timing nor native emit/publish timing. [Native runner](../../benchmarks/keel_script_bench.keel) [TS runtime](../../x/script/ts/ts.keel) [Module registration](../../x/script/heap.keel)

**Modeled.** An assumed 2 µs of tier dispatch/eligibility setup per cold evaluation adds 1.50% at the cold median and 1.18% at P95. It adds 2.90% and 2.74% to the TS timings. At 240 bytecodes per function, 12 µs fixed work, 0.28 µs per instruction, and 8 µs publication, one compile costs 87.2 µs and eight cost 697.6 µs. These point estimates fit the numeric budgets. Native publication, failed publication, and first-result P95 still require measurement.

### 2. Steady-state throughput

**Measured.** The arithmetic source makes 20,000 inner loop iterations across two outer iterations. It has the clearest opportunity to remove dispatch and is the arithmetic gate workload. The shape workload makes 30,000 property reads on one object per sample. Even warmed property reads pay realm slot accesses and IC guard/counter costs. The JSON workload includes builtin work, callbacks and object creation, so removing dispatch affects a smaller portion of its time. These classifications follow the source and dispatch paths. No opcode profile or time attribution was measured. The published Node/Bun rows serve as engine context. The RegExp row mainly compares algorithms and is excluded from the throughput gate. [Native workload source](../../benchmarks/keel_script_bench.keel) [VM](../../x/script/vm.keel) [Published results](../../docs/benchmarks.md)

**Modeled.** Starting from each interpreter median, use assumed dispatch shares of 65%, 48% and 18%, respectively. DWU 174 fuses away an assumed 40%, 40% and 35% of dispatch time. A JIT removes an assumed 80%, 25% and 35% of the remaining dispatch time. Those last fractions incorporate assumed eligibility and coverage. Subtract the inherited cost of fuel checks, add the JIT-path check cost, and add safepoint and bailout bookkeeping. This keeps existing allocator, builtin and other semantic work in the cost base. The calculation projects latency for equal work so throughput speedup is the ratio of modeled superinstruction and modeled candidate latencies.

| Workload | Projected DWU 174 (µs) | Projected DWU 174 + JIT (µs) | Projected speedup |
| --- | ---: | ---: | ---: |
| `arith_loop` | 3,288.56 | 1,962.22 | 1.676× |
| `shape_ic_props` | 2,598.53 | 2,397.52 | 1.084× |
| `json_transform` | 3,377.89 | 3,278.20 | 1.030× |
| Equal-weight geometric mean | | | **1.232×** |

Arithmetic clears 1.50×, and the geometric mean misses 1.25×. With arithmetic and JSON held fixed, properties would need about 1.131×, equivalent to removing roughly 36% of residual dispatch under the same cost assumptions versus the 25% modeled. This projection assumes hot entry is reachable and the integer comparison is eligible. The arithmetic workload uses `BIN_LE`, which currently reaches `LangSemantics`. The property benchmark can see cold ICs even with frozen bytecode. A prototype limited to function entry and one bailout per activation might realize little of either gain. Profile a matched post-DWU-174 build and report time in candidate code, fallback and repeated warmup. The nominal savings repay one 87.2 µs compile within one fully accelerated benchmark invocation in this scenario. That estimate excludes time spent reaching the hot threshold and recompiling after module registration or eviction. [Design](DESIGN.md)

### 3. Binary and code-cache size

**Measured.** The native interpreter benchmark executable was 2,787,136 bytes, or 2,745,464 bytes after `strip -x`. This includes the linked Keel runtime and benchmark program. The interpreter has no native JIT code cache. The footprint of a build with DWU 174 remains unmeasured.

**Modeled.** The emitter, stubs and support code add an assumed 48, 32 and 32 KiB, totaling 114,688 bytes (112 KiB, or 4.18% of the measured stripped interpreter benchmark). For an illustrative 240-bytecode function, budget 20 emitted bytes and 10 stack-map/PC bytes per bytecode plus 128 bytes per-function metadata. Model packed code in 16 KiB pages and one page per concurrent publication buffer. At 320 resident functions and eight buffers process-wide, the calculated peak charge is 2,480,128 bytes. At 32 functions and one buffer per realm, it is 261,120 bytes. These totals include page rounding and modeled metadata. Sparse occupancy and simultaneous publication can increase committed memory. The gate requires measured cache caps under churn and a stripped delta against DWU 174.

### 4. W^X and platform portability

**Inspected.** The benchmark exercised the interpreter on macOS arm64. Source inspection found the interpreter and no executable tier. That run supplies no candidate publication or fallback test. The native design has Linux RW-to-RX and authorized macOS `MAP_JIT` paths. The fallback matrix covers Linux policy denial, hardened macOS without permission and the keel-ui WASM worker. The proposed paths and OS API contracts establish what must be tested. All five qualification rows remain unverified. [Platform design](DESIGN.md#wx-and-platform-constraints) [Platform matrix](GO_NO_GO.md#pre-fixed-release-gate)

### 5. GC safepoints and deoptimization overhead

**Measured and inspected.** Both `x_script_demo.keel` and `x_script_security_stress.keel` passed normally and under `--sanitize=mem` on the interpreter, each reporting zero live-byte and live-handle drift. The demo includes host callback collection and retention/release of roots. `Realm` traces active frames and pinned roots, walks an ephemeron fixpoint, and sweeps to reusable object IDs. The benchmark records overall timings. It supplies no forced-GC, per-safepoint, or bailout timings. [Collector](../../x/script/heap.keel) [Acceptance fixtures](../../tests/fixtures/x_script_demo.keel) [Full suite runner](../../scripts/test.sh)

**Modeled.** The arithmetic/shape scenarios assume 20,002/10,000 polls at 2 ns, and JSON assumes 1,600 polls at 20 ns. At 180 ns per bailout and 1/3/80 modeled exits, bookkeeping costs are 40.18/20.54/46.40 µs, or 2.05%/0.86%/1.42% of projected latency. This excludes collector work and resumed interpreter work from bookkeeping, while overall projected latency retains the baseline's existing work. Exit counts and costs are illustrative. Forced GC and stack-map materialization, especially across helper re-entry and unwind, could change both event cost and execution coverage. Zero observable mismatches and zero audit drift require a candidate differential run.

### 6. Sandbox parity

**Inspected.** The VM charges backedges and actual script frame entries/resumes, with separate fuel uses for some iterator and microtask operations. Depth is checked before entry fuel and clamped to 16. `Realm` checks the live-object limit in the allocator and supplies arena budget guards. The sandboxed TS entry uses `std.err.isolate`. Existing stress cases cover quota exhaustion/recovery and external handle generations. These are available as interpreter-side fixtures for candidate comparisons. [VM](../../x/script/vm.keel) [Realm](../../x/script/heap.keel) [Security stress fixture](../../tests/fixtures/x_script_security_stress.keel)

**Modeled.** The arithmetic/shape scenarios count one frame entry plus 20,002/10,000 loop backedges. JSON uses an illustrative 1,536 checks. At 12 ns per inherited check and 13 ns per candidate check, projected candidate fuel accounting totals 260.04/130.01/19.97 µs, or **13.25%**/5.42%/0.61% of projected latency. Arithmetic misses the 10% point budget even with a 1 ns difference per check, because the gate uses the full candidate fuel-accounting time. Runtime parity requires the same remaining fuel, observable stop point, depth/object/arena behavior, fault recovery, and authorized host operations. The model provides neither that evidence nor a measured P95.

## Reproduce the evaluation

Run `node research/baseline-jit/eval_model.mjs` for JSON with the measured interpreter snapshot, model inputs and outputs, point-estimate budget checks, and release results. Run `bash tests/v4/175/run_tests.sh` for artifact, schema, model and gate checks. The release decision is a JSON field. The default command exits successfully when it produces valid output, including a NO-GO decision. For a future measured run, supply the summary format documented in the [release gate](GO_NO_GO.md#checker-input).
