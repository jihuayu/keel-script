import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const GATES = Object.freeze({
  startup: Object.freeze({ maxRegression: 0.05, maxFunctionCompileP95Us: 100, maxFirstHotCompileP95Us: 1000 }),
  throughput: Object.freeze({ minArithSpeedup: 1.50, minGeomeanSpeedup: 1.25, minWorkloadSpeedup: 0.95 }),
  size: Object.freeze({
    maxBinaryGrowthBytes: 131_072,
    maxBinaryGrowthFraction: 0.10,
    maxProcessCacheBytes: 4_194_304,
    maxRealmCacheBytes: 524_288,
  }),
  wx: Object.freeze({ requiredPlatformRows: 5, maxFallbackExecutableBytes: 0 }),
  gc_deopt: Object.freeze({ maxP95Fraction: 0.10, maxMismatches: 0, maxAuditDrift: 0, maxRetiredCacheBytes: 0 }),
  sandbox: Object.freeze({ maxFuelP95Fraction: 0.10, maxMismatches: 0 }),
});

export const NATIVE_TARGETS = Object.freeze(["linuxX64Native", "macosArm64Native"]);
export const FALLBACK_TARGETS = Object.freeze([
  "linuxExecDeniedFallback", "macosHardenedFallback", "browserWasmFallback",
]);
export const WORKLOADS = Object.freeze(["arith_loop", "shape_ic_props", "json_transform"]);
export const PROTOCOL = Object.freeze({ minPairs: 5, minSamplesPerSide: 100 });
export const EVIDENCE_KIND = "matched-dwu-174-native-measurements";

const COUNT = { integer: true };
const FRACTION = { max: 1 };
const RELATIVE_CHANGE = { min: -1 };

// One native run at 97190393. See BENCHMARK_REPORT.md for the commands and provenance.
const BASELINE = {
  revision: "971903932da6b02416cfb2dfcb5ee6186162a194",
  platform: "macOS arm64, Apple M2 Max",
  executableBytes: 2_787_136,
  strippedExecutableBytes: 2_745_464,
  // Samples, median µs, nearest-rank P95 µs.
  timings: {
    sandbox_cold_eval: [50, 133, 170],
    arith_loop: [20, 4444, 4487],
    shape_ic_props: [20, 3216, 3280],
    json_transform: [10, 3605, 3877],
    redos_linear: [3, 22, 75],
    ts_type_strip_eval: [10, 69, 73],
  },
};

const SCENARIO = {
  coldDispatchUs: 2,
  compile: { instructionsPerFunction: 240, functionsToFirstHotResult: 8, fixedUs: 12, perInstructionUs: 0.28, publishUs: 8 },
  binary: { emittersBytes: 48 * 1024, stubsBytes: 32 * 1024, supportBytes: 32 * 1024 },
  cache: {
    pageBytes: 16 * 1024,
    codeBytesPerInstruction: 20,
    mapBytesPerInstruction: 10,
    metadataBytesPerFunction: 128,
    processFunctions: 320,
    realmFunctions: 32,
    processPublishBuffers: 8,
    realmPublishBuffers: 1,
  },
  inheritedFuelCheckNs: 12,
  jitFuelCheckNs: 13,
  bailoutNs: 180,
  workloads: {
    arith_loop: { dispatchShare: 0.65, fusedShare: 0.40, removedResidualShare: 0.80, fuelChecks: 20_003, polls: 20_002, pollNs: 2, exits: 1 },
    shape_ic_props: { dispatchShare: 0.48, fusedShare: 0.40, removedResidualShare: 0.25, fuelChecks: 10_001, polls: 10_000, pollNs: 2, exits: 3 },
    json_transform: { dispatchShare: 0.18, fusedShare: 0.35, removedResidualShare: 0.35, fuelChecks: 1536, polls: 1600, pollNs: 20, exits: 80 },
  },
};

function number(value, label, min = 0, max = Infinity, integer = false) {
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isSafeInteger(value))) {
    throw new RangeError(`Invalid ${label}: ${value}`);
  }
  return value;
}

function geomean(values) {
  return Math.exp(values.reduce((sum, value) => sum + Math.log(value), 0) / values.length);
}

export function projectWorkload(interpreterUs, workload, costs) {
  if (number(interpreterUs, "interpreter latency") === 0) {
    throw new RangeError("Interpreter latency must be positive");
  }
  const dispatchShare = number(workload.dispatchShare, "dispatch share", 0, 1);
  const fusedShare = number(workload.fusedShare, "fused dispatch share", 0, 1);
  const removedShare = number(workload.removedResidualShare, "removed residual share", 0, 1);
  const fuelChecks = number(workload.fuelChecks, "fuel checks", 0, Infinity, true);
  const polls = number(workload.polls, "safepoint polls", 0, Infinity, true);
  const exits = number(workload.exits, "bailouts", 0, Infinity, true);

  const dispatchUs = interpreterUs * dispatchShare;
  const residualDispatchUs = dispatchUs * (1 - fusedShare);
  const superinstructionsUs = interpreterUs - dispatchUs * fusedShare;
  const inheritedFuelUs = fuelChecks * number(costs.inheritedFuelCheckNs, "inherited fuel ns") / 1000;
  const jitFuelUs = fuelChecks * number(costs.jitFuelCheckNs, "candidate fuel ns") / 1000;
  const safepointUs = polls * number(workload.pollNs, "poll ns") / 1000;
  const bailoutUs = exits * number(costs.bailoutNs, "bailout ns") / 1000;
  if (inheritedFuelUs > interpreterUs - dispatchUs) {
    throw new RangeError("Inherited fuel exceeds non-dispatch time");
  }
  const jitUs = superinstructionsUs - residualDispatchUs * removedShare - inheritedFuelUs
    + jitFuelUs + safepointUs + bailoutUs;
  if (number(jitUs, "projected JIT latency") === 0) {
    throw new RangeError("Projected JIT latency must be positive");
  }

  return {
    interpreterUs, superinstructionsUs, residualDispatchUs, jitUs,
    speedup: superinstructionsUs / jitUs,
    fuel: { inheritedUs: inheritedFuelUs, jitUs: jitFuelUs, fraction: jitFuelUs / jitUs },
    gcDeopt: { safepointUs, bailoutUs, fraction: (safepointUs + bailoutUs) / jitUs },
  };
}

function compileCosts() {
  const { instructionsPerFunction, functionsToFirstHotResult, fixedUs, perInstructionUs, publishUs } = SCENARIO.compile;
  const perFunctionUs = fixedUs + instructionsPerFunction * perInstructionUs + publishUs;
  return { perFunctionUs, toFirstHotResultUs: functionsToFirstHotResult * perFunctionUs };
}

function cacheCharge(functions, buffers) {
  const { pageBytes, codeBytesPerInstruction, mapBytesPerInstruction, metadataBytesPerFunction } = SCENARIO.cache;
  const instructions = functions * SCENARIO.compile.instructionsPerFunction;
  const committedCodeBytes = Math.ceil(instructions * codeBytesPerInstruction / pageBytes) * pageBytes;
  const metadataBytes = instructions * mapBytesPerInstruction + functions * metadataBytesPerFunction;
  const publicationBytes = buffers * pageBytes;
  return { committedCodeBytes, metadataBytes, publicationBytes, totalBytes: committedCodeBytes + metadataBytes + publicationBytes };
}

function throughputResult(speedups) {
  return { speedups, geomeanSpeedup: geomean(WORKLOADS.map((name) => speedups[name])) };
}

function checks() {
  const failed = [];
  const missing = [];

  function check(label, actual, operator, limit, range = {}) {
    if (actual === undefined || actual === null) {
      missing.push(label);
      return;
    }
    if (typeof limit === "number") {
      number(actual, label, range.min ?? 0, range.max ?? Infinity, range.integer ?? false);
    } else if (typeof actual !== "boolean") {
      throw new TypeError(`Invalid ${label}: expected boolean`);
    }
    const ok = operator === "<=" ? actual <= limit : operator === ">=" ? actual >= limit : actual === limit;
    if (!ok) failed.push({ label, actual, operator, limit });
  }

  return {
    check,
    result: () => ({ status: failed.length ? "fail" : missing.length ? "unverified" : "pass", failed, missing }),
  };
}

function checkThroughput(check, label, speedups) {
  const gate = GATES.throughput;
  for (const workload of WORKLOADS) {
    const value = speedups?.[workload];
    if (value != null && number(value, `${label} ${workload} speedup`) === 0) {
      throw new RangeError(`Invalid zero speedup for ${label} ${workload}`);
    }
    check(`${label} ${workload}`, value, ">=", gate.minWorkloadSpeedup);
  }
  check(`${label} arith target`, speedups?.arith_loop, ">=", gate.minArithSpeedup);
  const complete = WORKLOADS.every((name) => speedups?.[name] != null);
  check(`${label} geometric mean`, complete ? throughputResult(speedups).geomeanSpeedup : null, ">=", gate.minGeomeanSpeedup);
}

function checkSize(check, label, size) {
  const gate = GATES.size;
  check(`${label} binary delta bytes`, size?.binaryGrowthBytes, "<=", gate.maxBinaryGrowthBytes, { integer: true, min: -Infinity });
  check(`${label} binary delta fraction`, size?.binaryGrowthFraction, "<=", gate.maxBinaryGrowthFraction, RELATIVE_CHANGE);
  check(`${label} process cache bytes`, size?.processCacheBytes, "<=", gate.maxProcessCacheBytes, COUNT);
  check(`${label} realm cache bytes`, size?.realmCacheBytes, "<=", gate.maxRealmCacheBytes, COUNT);
}

function checkStartup(check, label, startup) {
  for (const workload of ["sandbox_cold_eval", "ts_type_strip_eval"]) {
    for (const statistic of ["median", "p95"]) {
      check(`${label} ${workload} ${statistic} regression`, startup?.[workload]?.[statistic], "<=", GATES.startup.maxRegression, RELATIVE_CHANGE);
    }
  }
  check(`${label} hot function compile P95 budget (µs)`, startup?.functionCompileUs, "<=", GATES.startup.maxFunctionCompileP95Us);
  check(`${label} first hot result compile P95 budget (µs)`, startup?.firstHotCompileUs, "<=", GATES.startup.maxFirstHotCompileP95Us);
}

function checkOverhead(check, label, fractionByWorkload, maxFraction) {
  for (const workload of WORKLOADS) {
    check(`${label} ${workload} overhead fraction`, fractionByWorkload?.[workload], "<=", maxFraction, FRACTION);
  }
}

function checkCoverage(check, label, evidence, fields) {
  for (const field of fields) check(`${label} ${field}`, evidence?.[field], "===", true);
}

export function checkRelease(evidence = null) {
  const ids = Object.keys(GATES);
  if (evidence !== null && evidence?.kind !== EVIDENCE_KIND) {
    throw new TypeError(`Release evidence kind must be ${EVIDENCE_KIND}`);
  }
  if (!evidence) {
    const rows = Object.fromEntries(ids.map((id) => [id, {
      status: "unverified", failed: [], missing: ["Matched DWU 174 and JIT measurements"],
    }]));
    return { decision: "NO-GO", rows };
  }

  const groups = Object.fromEntries(ids.map((id) => [id, checks()]));
  for (const target of NATIVE_TARGETS) {
    const measured = evidence.targets?.[target];
    const throughput = groups.throughput.check;
    const gc = groups.gc_deopt.check;
    const sandbox = groups.sandbox.check;

    checkStartup(groups.startup.check, target, measured?.startup);

    const pairs = measured?.throughputPairs;
    if (pairs != null && !Array.isArray(pairs)) throw new TypeError(`Invalid throughput pairs for ${target}`);
    throughput(`${target} process pairs`, pairs?.length, ">=", PROTOCOL.minPairs);
    for (const [index, pair] of (pairs ?? []).entries()) {
      const label = `${target} pair ${index + 1}`;
      throughput(`${label} minimum samples per side`, pair?.minSamplesPerSide, ">=", PROTOCOL.minSamplesPerSide, COUNT);
      checkThroughput(throughput, label, pair?.speedups);
    }

    checkSize(groups.size.check, target, measured?.size);
    checkCoverage(groups.size.check, target, measured?.size, ["capsEnforcedUnderChurnAndConcurrency"]);
    checkOverhead(gc, `${target} GC/deopt P95`, measured?.gcDeopt?.p95Fraction, GATES.gc_deopt.maxP95Fraction);
    checkOverhead(sandbox, `${target} fuel P95`, measured?.sandbox?.fuelP95Fraction, GATES.sandbox.maxFuelP95Fraction);
    const gcGate = GATES.gc_deopt;
    const gcResult = measured?.gcDeopt;
    gc(`${target} observable mismatches`, gcResult?.mismatches, "===", gcGate.maxMismatches, COUNT);
    gc(`${target} live byte drift`, gcResult?.maxAbsLiveBytesDrift, "===", gcGate.maxAuditDrift, COUNT);
    gc(`${target} live handle drift`, gcResult?.maxAbsLiveHandlesDrift, "===", gcGate.maxAuditDrift, COUNT);
    gc(`${target} bytes after cache retirement`, gcResult?.retiredCacheBytes, "===", gcGate.maxRetiredCacheBytes, COUNT);
    checkCoverage(gc, target, gcResult, ["activeAndWeakRoots", "icMiss", "slowSemantics", "unwind", "suspension"]);

    for (const field of ["fuel", "depth", "objectsAndArena", "faultRecovery", "authority"]) {
      sandbox(`${target} ${field} mismatches`, measured?.sandbox?.mismatches?.[field], "===", GATES.sandbox.maxMismatches, COUNT);
    }
    checkCoverage(sandbox, target, measured?.sandbox, ["quotaBoundaryCases", "deniedAndStaleCapabilities", "frozenSharing"]);

    checkCoverage(groups.wx.check, target, evidence.platforms?.[target], ["nativeExecution", "wxAudit", "forcedDeniedFallback"]);
  }

  const requiredRows = NATIVE_TARGETS.length + FALLBACK_TARGETS.length;
  groups.wx.check("defined platform rows", requiredRows, "===", GATES.wx.requiredPlatformRows);
  for (const target of FALLBACK_TARGETS) {
    const result = evidence.platforms?.[target];
    checkCoverage(groups.wx.check, target, result, ["interpreterAccepted"]);
    groups.wx.check(`${target} guest executable bytes`, result?.guestExecutableBytes, "===", GATES.wx.maxFallbackExecutableBytes, COUNT);
  }
  const rows = Object.fromEntries(ids.map((id) => [id, groups[id].result()]));
  const decision = Object.values(rows).every(({ status }) => status === "pass") ? "GO" : "NO-GO";
  return { decision, rows };
}

export function evaluate(evidence = null) {
  const { timings, strippedExecutableBytes } = BASELINE;
  const compile = compileCosts();
  const workloads = Object.fromEntries(WORKLOADS.map((name) => {
    const result = projectWorkload(timings[name][1], SCENARIO.workloads[name], SCENARIO);
    const savingsUs = result.superinstructionsUs - result.jitUs;
    const invocationsToAmortizeOneCompile = savingsUs > 0 ? Math.ceil(compile.perFunctionUs / savingsUs) : null;
    return [name, { ...result, invocationsToAmortizeOneCompile }];
  }));
  const speedups = Object.fromEntries(WORKLOADS.map((name) => [name, workloads[name].speedup]));
  const startup = Object.fromEntries(["sandbox_cold_eval", "ts_type_strip_eval"].map((name) => {
    const [, medianUs, p95Us] = timings[name];
    return [name, { median: SCENARIO.coldDispatchUs / medianUs, p95: SCENARIO.coldDispatchUs / p95Us }];
  }));
  const binaryGrowthBytes = Object.values(SCENARIO.binary).reduce((sum, bytes) => sum + bytes, 0);
  const { processFunctions, realmFunctions, processPublishBuffers, realmPublishBuffers } = SCENARIO.cache;
  const processCache = cacheCharge(processFunctions, processPublishBuffers);
  const realmCache = cacheCharge(realmFunctions, realmPublishBuffers);
  const binaryGrowthFractionAgainstInterpreter = binaryGrowthBytes / strippedExecutableBytes;
  const estimates = Object.fromEntries(["startup", "throughput", "size", "gcDeoptOverhead", "fuelOverhead"].map((id) => [id, checks()]));
  checkStartup(estimates.startup.check, "modeled", {
    ...startup, functionCompileUs: compile.perFunctionUs, firstHotCompileUs: compile.toFirstHotResultUs,
  });
  checkThroughput(estimates.throughput.check, "modeled", speedups);
  checkSize(estimates.size.check, "modeled", {
    binaryGrowthBytes, binaryGrowthFraction: binaryGrowthFractionAgainstInterpreter,
    processCacheBytes: processCache.totalBytes, realmCacheBytes: realmCache.totalBytes,
  });
  const fractions = (key) => Object.fromEntries(WORKLOADS.map((name) => [name, workloads[name][key].fraction]));
  checkOverhead(estimates.gcDeoptOverhead.check, "modeled", fractions("gcDeopt"), GATES.gc_deopt.maxP95Fraction);
  checkOverhead(estimates.fuelOverhead.check, "modeled", fractions("fuel"), GATES.sandbox.maxFuelP95Fraction);

  return {
    schemaVersion: 1,
    gates: GATES,
    protocol: PROTOCOL,
    measuredInterpreter: structuredClone(BASELINE),
    modeled: {
      kind: "analytical-projection",
      assumptions: structuredClone(SCENARIO),
      startup,
      compile,
      throughput: { ...throughputResult(speedups), workloads },
      footprint: { binaryGrowthBytes, binaryGrowthFractionAgainstInterpreter, processCache, realmCache },
      budgetChecks: Object.fromEntries(Object.entries(estimates).map(([id, tracker]) => [id, tracker.result()])),
    },
    release: checkRelease(evidence),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 0 && (args.length !== 2 || args[0] !== "--evidence")) {
    throw new Error("Usage: node eval_model.mjs [--evidence path.json]");
  }
  const evidence = args.length ? JSON.parse(readFileSync(args[1], "utf8")) : null;
  process.stdout.write(JSON.stringify(evaluate(evidence), null, 2) + "\n");
}
