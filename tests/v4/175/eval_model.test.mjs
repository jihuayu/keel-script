import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkRelease, EVIDENCE_KIND, evaluate, FALLBACK_TARGETS, GATES,
  NATIVE_TARGETS, PROTOCOL, projectWorkload, WORKLOADS,
} from "../../../research/baseline-jit/eval_model.mjs";

const research = new URL("../../../research/baseline-jit/", import.meta.url);
const modelPath = fileURLToPath(new URL("eval_model.mjs", research));
const fromWorkloads = (value) => Object.fromEntries(WORKLOADS.map((name) => [name, value]));

function passingEvidence() {
  const baselineUs = 100;
  const candidateUs = 105;
  const startupRegression = (candidateUs - baselineUs) / baselineUs;
  const targets = Object.fromEntries(NATIVE_TARGETS.map((platform) => [platform, {
    startup: {
      sandbox_cold_eval: { median: startupRegression, p95: startupRegression },
      ts_type_strip_eval: { median: startupRegression, p95: startupRegression },
      functionCompileUs: 100,
      firstHotCompileUs: 1000,
    },
    throughputPairs: Array.from({ length: 5 }, () => ({
      minSamplesPerSide: 100,
      // Geometric mean is 1.25.
      speedups: { arith_loop: 1.5625, shape_ic_props: 1.25, json_transform: 1 },
    })),
    size: {
      binaryGrowthBytes: 131_072,
      binaryGrowthFraction: 0.10,
      processCacheBytes: 4_194_304,
      realmCacheBytes: 524_288,
      capsEnforcedUnderChurnAndConcurrency: true,
    },
    gcDeopt: {
      p95Fraction: fromWorkloads(0.10),
      mismatches: 0,
      maxAbsLiveBytesDrift: 0,
      maxAbsLiveHandlesDrift: 0,
      retiredCacheBytes: 0,
      activeAndWeakRoots: true,
      icMiss: true,
      slowSemantics: true,
      unwind: true,
      suspension: true,
    },
    sandbox: {
      fuelP95Fraction: fromWorkloads(0.10),
      mismatches: { fuel: 0, depth: 0, objectsAndArena: 0, faultRecovery: 0, authority: 0 },
      quotaBoundaryCases: true,
      deniedAndStaleCapabilities: true,
      frozenSharing: true,
    },
  }]));
  const platforms = Object.fromEntries([
    ...NATIVE_TARGETS.map((target) => [target, { nativeExecution: true, wxAudit: true, forcedDeniedFallback: true }]),
    ...FALLBACK_TARGETS.map((target) => [target, { interpreterAccepted: true, guestExecutableBytes: 0 }]),
  ]);
  return { kind: EVIDENCE_KIND, targets, platforms };
}

test("required artifacts describe the six dimensions and the fixed gate", () => {
  const design = readFileSync(new URL("DESIGN.md", research), "utf8");
  const report = readFileSync(new URL("BENCHMARK_REPORT.md", research), "utf8");
  const gate = readFileSync(new URL("GO_NO_GO.md", research), "utf8");
  assert.match(design, /^# DWU 175 baseline JIT design/m);
  assert.match(design, /## W\^X and platform constraints/);
  assert.match(design, /## GC safepoints, deoptimization, and suspension/);
  assert.match(design, /## Sandbox and authority parity/);
  assert.deepEqual([...report.matchAll(/^### (\d)\. (.+)$/gm)].map((match) => match[2]), [
    "Startup and compile-time latency",
    "Steady-state throughput",
    "Binary and code-cache size",
    "W^X and platform portability",
    "GC safepoints and deoptimization overhead",
    "Sandbox parity",
  ]);

  const documentedThresholds = {
    startup: ["≤ 5%", "≤ 100 µs", "≤ 1,000 µs"],
    throughput: ["≥ 1.50×", "≥ 1.25×", "≥ 0.95×"],
    size: ["≤ 131,072 bytes", "≤ 10%", "≤ 4,194,304 bytes", "≤ 524,288 bytes"],
    wx: ["5/5", "**0**"],
    gc_deopt: ["≤ 10%", "**0** observable mismatches", "**0** live-byte drift", "**0** live-handle drift", "**0** cache bytes"],
    sandbox: ["≤ 10%", "**0** mismatches"],
  };
  for (const [id, thresholds] of Object.entries(documentedThresholds)) {
    const row = gate.split("\n").find((line) => line.startsWith(`| \`${id}\` |`));
    assert.ok(row, `missing gate row ${id}`);
    for (const threshold of thresholds) assert.ok(row.includes(threshold), `${id} lacks ${threshold}`);
  }
  for (const platform of [...NATIVE_TARGETS, ...FALLBACK_TARGETS]) {
    assert.ok(gate.includes(`| \`${platform}\` |`), `missing platform ${platform}`);
  }
  assert.match(gate, /\*\*NO-GO for production baseline JIT\.\*\*/);
  assert.match(gate, new RegExp(EVIDENCE_KIND));
  assert.ok(gate.includes("`(candidate - baseline) / baseline`"));

  for (const markdown of [design, report, gate]) {
    for (const [, path] of markdown.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
      if (!path.startsWith("https://")) assert.ok(existsSync(new URL(path, research)), `broken local link ${path}`);
    }
  }
  assert.ok(statSync(new URL("run_tests.sh", import.meta.url)).mode & 0o111, "test runner is executable");
});

test("CLI emits identical JSON from different working directories", () => {
  const run = (cwd) => execFileSync(process.execPath, [modelPath], { cwd, encoding: "utf8" });
  const stdout = run(new URL("../../../", import.meta.url));
  assert.equal(stdout, run(new URL(".", import.meta.url)));
  assert.deepEqual(JSON.parse(stdout), evaluate());
  const data = JSON.parse(stdout);
  assert.equal(data.schemaVersion, 1);
  assert.equal(data.modeled.kind, "analytical-projection");
  assert.equal(data.measuredInterpreter.revision.slice(0, 8), "97190393");
  assert.deepEqual(Object.keys(data.release.rows), Object.keys(GATES));
  assert.equal(data.release.decision, "NO-GO");
  for (const row of Object.values(data.release.rows)) {
    assert.equal(row.status, "unverified");
    assert.ok(row.missing.length);
    assert.deepEqual(row.failed, []);
  }
});

test("the report agrees with the measured snapshot and the projection", () => {
  const report = readFileSync(new URL("BENCHMARK_REPORT.md", research), "utf8");
  const { measuredInterpreter, modeled } = evaluate();
  const display = new Intl.NumberFormat("en-US");
  const rows = report.split("\n").filter((line) => line.startsWith("| `"));
  for (const [name, [samples, median, p95]] of Object.entries(measuredInterpreter.timings)) {
    const [, , sampleCell, timingCell] = rows.find((line) => line.startsWith(`| \`${name}\` |`)).split("|").map((cell) => cell.trim());
    assert.equal(Number(sampleCell.split("/")[0]), samples);
    assert.equal(timingCell, `${display.format(median)} / ${display.format(p95)}`);
    if (WORKLOADS.includes(name)) {
      const row = rows.find((line) => line.startsWith(`| \`${name}\` |`) && line.includes("×"));
      assert.ok(row.endsWith(`| ${modeled.throughput.speedups[name].toFixed(3)}× |`));
    }
  }
  assert.ok(report.includes(display.format(measuredInterpreter.executableBytes)));
  assert.ok(report.includes(display.format(measuredInterpreter.strippedExecutableBytes)));
  assert.ok(report.includes(`**${modeled.throughput.geomeanSpeedup.toFixed(3)}×**`));
});

test("model accounts for dispatch, inherited fuel, native fuel and fallback time", () => {
  const workload = { dispatchShare: 0.40, fusedShare: 0.25, removedResidualShare: 0.50, fuelChecks: 10, polls: 3, pollNs: 1000, exits: 2 };
  const costs = { inheritedFuelCheckNs: 100, jitFuelCheckNs: 200, bailoutNs: 2000 };
  const result = projectWorkload(100, workload, costs);
  assert.equal(result.superinstructionsUs, 90);
  assert.equal(result.residualDispatchUs, 30);
  assert.equal(result.jitUs, 83);
  assert.equal(result.speedup, 90 / 83);
  assert.deepEqual(result.fuel, { inheritedUs: 1, jitUs: 2, fraction: 2 / 83 });
  assert.deepEqual(result.gcDeopt, { safepointUs: 3, bailoutUs: 4, fraction: 7 / 83 });
  assert.ok(projectWorkload(100, { ...workload, removedResidualShare: 0 }, costs).speedup < 1);
  assert.throws(() => projectWorkload(0, workload, costs), /latency must be positive/);
  assert.throws(() => projectWorkload(100, { ...workload, fusedShare: 1.01 }, costs), /fused dispatch share/);
  assert.throws(() => projectWorkload(100, { ...workload, polls: 0.5 }, costs), /safepoint polls/);
  assert.throws(() => projectWorkload(100, workload, { ...costs, inheritedFuelCheckNs: 7000 }), /exceeds non-dispatch time/);
});

test("compile and footprint totals include publication and rounded executable pages", () => {
  const { measuredInterpreter, modeled } = evaluate();
  assert.deepEqual(modeled.compile, { perFunctionUs: 87.2, toFirstHotResultUs: 697.6 });
  assert.equal(modeled.startup.sandbox_cold_eval.median, 2 / 133);
  assert.equal(modeled.startup.ts_type_strip_eval.p95, 2 / 73);
  assert.equal(modeled.footprint.binaryGrowthBytes, 114_688);
  assert.equal(modeled.footprint.binaryGrowthFractionAgainstInterpreter, 114_688 / measuredInterpreter.strippedExecutableBytes);
  assert.deepEqual(modeled.footprint.processCache, {
    committedCodeBytes: 1_540_096, metadataBytes: 808_960, publicationBytes: 131_072, totalBytes: 2_480_128,
  });
  assert.deepEqual(modeled.footprint.realmCache, {
    committedCodeBytes: 163_840, metadataBytes: 80_896, publicationBytes: 16_384, totalBytes: 261_120,
  });
  const statuses = Object.fromEntries(Object.entries(modeled.budgetChecks).map(([id, check]) => [id, check.status]));
  assert.deepEqual(statuses, {
    startup: "pass", throughput: "fail", size: "pass", gcDeoptOverhead: "pass", fuelOverhead: "fail",
  });
  assert.match(modeled.budgetChecks.throughput.failed[0].label, /geometric mean/);
  assert.match(modeled.budgetChecks.fuelOverhead.failed[0].label, /arith_loop/);
  assert.throws(() => checkRelease(modeled), /Release evidence kind/);
});

test("complete synthetic evidence passes at inclusive bounds", () => {
  assert.deepEqual(PROTOCOL, { minPairs: 5, minSamplesPerSide: 100 });
  const evidence = passingEvidence();
  const pairs = evidence.targets.linuxX64Native.throughputPairs;
  pairs[0].speedups = { arith_loop: 1.50, shape_ic_props: 1.75, json_transform: 0.95 };
  const result = checkRelease(evidence);
  assert.equal(result.decision, "GO");
  for (const row of Object.values(result.rows)) assert.deepEqual(row, { status: "pass", failed: [], missing: [] });
});

test("CLI evaluates a measurement summary through the same gate", (context) => {
  const testDir = fileURLToPath(new URL(".", import.meta.url));
  const scratch = mkdtempSync(join(testDir, ".jit-evidence-"));
  const path = join(scratch, "summary.json");
  context.after(() => {
    if (existsSync(path)) unlinkSync(path);
    rmdirSync(scratch);
  });
  const evidence = passingEvidence();
  writeFileSync(path, JSON.stringify(evidence));
  const report = JSON.parse(execFileSync(process.execPath, [modelPath, "--evidence", path], { encoding: "utf8" }));
  assert.deepEqual(report.release, checkRelease(evidence));
  assert.equal(report.release.decision, "GO");
});

test("each production requirement can independently reject a candidate", () => {
  const cases = [
    ["startup", "median regression", (x) => { x.startup.sandbox_cold_eval.median = 0.0501; }],
    ["startup", "p95 regression", (x) => { x.startup.ts_type_strip_eval.p95 = 0.0501; }],
    ["startup", "hot function compile", (x) => { x.startup.functionCompileUs = 100.01; }],
    ["startup", "first hot result compile", (x) => { x.startup.firstHotCompileUs = 1000.01; }],
    ["throughput", "arith target", (x) => { x.throughputPairs[0].speedups = { arith_loop: 1.49, shape_ic_props: 1.5, json_transform: 1.5 }; }],
    ["throughput", "geometric mean", (x) => { x.throughputPairs[1].speedups.json_transform = 0.99; }],
    ["throughput", "json_transform", (x) => { x.throughputPairs[2].speedups = { arith_loop: 2, shape_ic_props: 2, json_transform: 0.949 }; }],
    ["throughput", "process pairs", (x) => { x.throughputPairs.pop(); }],
    ["throughput", "minimum samples", (x) => { x.throughputPairs[4].minSamplesPerSide = 99; }],
    ["size", "binary delta bytes", (x) => { x.size.binaryGrowthBytes += 1; }],
    ["size", "binary delta fraction", (x) => { x.size.binaryGrowthFraction = 0.1001; }],
    ["size", "process cache bytes", (x) => { x.size.processCacheBytes += 1; }],
    ["size", "realm cache bytes", (x) => { x.size.realmCacheBytes += 1; }],
    ["size", "capsEnforced", (x) => { x.size.capsEnforcedUnderChurnAndConcurrency = false; }],
    ["wx", "wxAudit", (_, x) => { x.platforms.linuxX64Native.wxAudit = false; }],
    ["wx", "forcedDeniedFallback", (_, x) => { x.platforms.macosArm64Native.forcedDeniedFallback = false; }],
    ["wx", "guest executable bytes", (_, x) => { x.platforms.browserWasmFallback.guestExecutableBytes = 1; }],
    ["gc_deopt", "overhead fraction", (x) => { x.gcDeopt.p95Fraction.shape_ic_props = 0.1001; }],
    ["gc_deopt", "observable mismatches", (x) => { x.gcDeopt.mismatches = 1; }],
    ["gc_deopt", "live byte drift", (x) => { x.gcDeopt.maxAbsLiveBytesDrift = 1; }],
    ["gc_deopt", "live handle drift", (x) => { x.gcDeopt.maxAbsLiveHandlesDrift = 1; }],
    ["gc_deopt", "after cache retirement", (x) => { x.gcDeopt.retiredCacheBytes = 1; }],
    ["gc_deopt", "suspension", (x) => { x.gcDeopt.suspension = false; }],
    ["sandbox", "overhead fraction", (x) => { x.sandbox.fuelP95Fraction.arith_loop = 0.1001; }],
    ["sandbox", "frozenSharing", (x) => { x.sandbox.frozenSharing = false; }],
    ...["fuel", "depth", "objectsAndArena", "faultRecovery", "authority"].map((field) => [
      "sandbox", `${field} mismatches`, (x) => { x.sandbox.mismatches[field] = 1; },
    ]),
  ];
  for (const [id, label, mutate] of cases) {
    const evidence = passingEvidence();
    mutate(evidence.targets.macosArm64Native, evidence);
    const { decision, rows } = checkRelease(evidence);
    assert.equal(decision, "NO-GO", label);
    assert.equal(rows[id].status, "fail", label);
    assert.ok(rows[id].failed.some((failure) => failure.label.includes(label)), label);
    for (const otherId of Object.keys(rows).filter((row) => row !== id)) {
      assert.equal(rows[otherId].status, "pass", `${label} affected ${otherId}`);
    }
  }
});

test("missing or malformed measurements cannot clear the gate", () => {
  const evidence = passingEvidence();
  delete evidence.platforms.linuxExecDeniedFallback;
  delete evidence.targets.macosArm64Native.sandbox.mismatches.fuel;
  const { decision, rows } = checkRelease(evidence);
  assert.equal(decision, "NO-GO");
  assert.equal(rows.wx.status, "unverified");
  assert.equal(rows.sandbox.status, "unverified");

  const target = evidence.targets.linuxX64Native;
  target.size.processCacheBytes = -1;
  assert.throws(() => checkRelease(evidence), /Invalid linuxX64Native process cache bytes/);
  target.size.processCacheBytes = 0;
  target.throughputPairs[0].speedups.arith_loop = "1.5";
  assert.throws(() => checkRelease(evidence), /Invalid linuxX64Native pair 1 arith_loop speedup/);
});
