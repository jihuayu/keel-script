#!/usr/bin/env node
// Zero-dependency comparison harness for kovar-script, Node.js, Bun, and QuickJS.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as nodeModule from "node:module";
import * as vmModule from "node:vm";

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), "..");
const NATIVE_BENCH = path.join(ROOT, "benchmarks", "kovar_script_bench.kova");
const IS_BUN = typeof Bun !== "undefined";
const IS_WORKER = process.argv.includes("--js-worker");

const WORKLOAD_ORDER = [
  "sandbox_cold_eval",
  "arith_loop",
  "shape_ic_props",
  "json_transform",
  "redos_linear",
  "ts_type_strip_eval",
];

const WORKLOAD_SPECS = {
  sandbox_cold_eval: { warmup: 3, iterations: 50, timeoutMs: 10000 },
  arith_loop: { warmup: 2, iterations: 20, timeoutMs: 10000 },
  shape_ic_props: { warmup: 2, iterations: 20, timeoutMs: 10000 },
  json_transform: { warmup: 1, iterations: 10, timeoutMs: 10000 },
  redos_linear: { warmup: 0, iterations: 3, timeoutMs: 2000 },
  ts_type_strip_eval: { warmup: 1, iterations: 10, timeoutMs: 10000 },
};

// Keep these workload bodies aligned with benchmarks/kovar_script_bench.kova.
const JS_WORKLOADS = {
  arith_loop: `(() => {
    let total = 0;
    for (let round = 0; round < 2; round++) {
      let sum = 0;
      for (let i = 1; i <= 10000; i++) sum += i;
      total = sum;
    }
    return total;
  })()`,
  shape_ic_props: `(() => {
    const record = { x: 1, y: 2, z: 4 };
    let total = 0;
    for (let i = 0; i < 10000; i++) {
      total += record.x + record.y + record.z;
    }
    return total;
  })()`,
  json_transform: `(() => {
    const input = JSON.stringify(Array.from({ length: 128 }, (_, i) => ({
      id: i, active: i % 3 !== 0, score: (i * 17) % 100
    })));
    let size = 0;
    for (let round = 0; round < 5; round++) {
      const parsed = JSON.parse(input);
      const result = parsed
        .filter((item) => item.active)
        .map((item) => ({ id: item.id, score: item.score * 2 }));
      size = JSON.stringify(result).length;
    }
    return size;
  })()`,
  redos_linear: `(() => {
    const text = 'a'.repeat(28) + '!';
    return /^(a+)+$/.test(text) ? 1 : 0;
  })()`,
};

const TS_SOURCE = `(() => {
  interface Policy { tenant: string; score: number; tags?: string[] }
  type Scored<T> = T & { finalScore: number };
  function score<T extends Policy>(policy: T): Scored<T> {
    const bonus = policy.tags?.length ?? 0;
    return { ...policy, finalScore: policy.score * 2 + bonus } as Scored<T>;
  }
  const evaluated = score({ tenant: 'acme', score: 7, tags: ['edge'] } satisfies Policy);
  return evaluated.finalScore;
})()`;

const EXPECTED = {
  sandbox_cold_eval: 3,
  arith_loop: 50005000,
  shape_ic_props: 70000,
  redos_linear: 0,
  ts_type_strip_eval: 15,
};

function roundUs(value) {
  return Math.round(value * 1000) / 1000;
}

function summarize(samples) {
  const sorted = [...samples].sort((left, right) => left - right);
  const count = sorted.length;
  const median = count === 0
    ? 0
    : count % 2 === 1
      ? sorted[Math.floor(count / 2)]
      : (sorted[count / 2 - 1] + sorted[count / 2]) / 2;
  const p95Index = count === 0 ? 0 : Math.ceil(count * 0.95) - 1;
  return {
    samples: count,
    median_us: roundUs(median),
    p95_us: roundUs(sorted[p95Index]),
  };
}

function isTimeoutError(error) {
  return error?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT" ||
    /timed out|timeout/i.test(String(error?.message ?? error));
}

function validateResult(name, value) {
  if (name === "json_transform") {
    if (typeof value !== "number" || value <= 0) {
      throw new Error(`json_transform returned ${String(value)}`);
    }
    return;
  }
  if (value !== EXPECTED[name]) {
    throw new Error(`${name} returned ${String(value)}, expected ${EXPECTED[name]}`);
  }
}

function timeoutResult(name, spec, completed) {
  return {
    name,
    status: "timeout",
    timeout_ms: spec.timeoutMs,
    completed_samples: completed,
    iterations: spec.iterations,
  };
}

function runTimedScript(name, script, context) {
  const spec = WORKLOAD_SPECS[name];
  for (let index = 0; index < spec.warmup; index++) {
    try {
      const value = script.runInContext(context, { timeout: spec.timeoutMs });
      validateResult(name, value);
    } catch (error) {
      if (isTimeoutError(error)) return timeoutResult(name, spec, 0);
      throw error;
    }
  }
  const samples = [];
  for (let index = 0; index < spec.iterations; index++) {
    const started = process.hrtime.bigint();
    try {
      const value = script.runInContext(context, { timeout: spec.timeoutMs });
      const elapsedUs = Number(process.hrtime.bigint() - started) / 1000;
      validateResult(name, value);
      samples.push(elapsedUs);
    } catch (error) {
      if (isTimeoutError(error)) return timeoutResult(name, spec, samples.length);
      throw error;
    }
  }
  return { name, status: "ok", ...summarize(samples), iterations: spec.iterations };
}

function runVmScriptWorkload(name) {
  const context = vmModule.createContext({});
  const script = new vmModule.Script(JS_WORKLOADS[name], { filename: `bench-${name}.js` });
  return runTimedScript(name, script, context);
}

function runColdEval() {
  const spec = WORKLOAD_SPECS.sandbox_cold_eval;
  const samples = [];
  for (let index = 0; index < 3; index++) {
    const context = vmModule.createContext({});
    const value = new vmModule.Script("1 + 2;").runInContext(context);
    validateResult("sandbox_cold_eval", value);
  }
  for (let index = 0; index < spec.iterations; index++) {
    const started = process.hrtime.bigint();
    const context = vmModule.createContext({});
    const value = new vmModule.Script("1 + 2;").runInContext(context, { timeout: spec.timeoutMs });
    const elapsedUs = Number(process.hrtime.bigint() - started) / 1000;
    validateResult("sandbox_cold_eval", value);
    samples.push(elapsedUs);
  }
  return { name: "sandbox_cold_eval", status: "ok", ...summarize(samples), iterations: spec.iterations };
}

let bunTranspiler = null;

function stripTypesForWorker() {
  if (typeof nodeModule.stripTypeScriptTypes === "function") {
    return nodeModule.stripTypeScriptTypes(TS_SOURCE, { mode: "strip" });
  }
  if (IS_BUN && typeof Bun !== "undefined" && typeof Bun.Transpiler === "function") {
    bunTranspiler ??= new Bun.Transpiler({ loader: "ts" });
    return bunTranspiler.transformSync(TS_SOURCE);
  }
  throw new Error("no TypeScript type-stripping API is available in this runtime");
}

function runTypeStripWorkload() {
  const name = "ts_type_strip_eval";
  const spec = WORKLOAD_SPECS[name];
  const context = vmModule.createContext({});
  const compileAndRun = () => {
    const stripped = stripTypesForWorker();
    const script = new vmModule.Script(stripped, { filename: "bench-ts-type-strip.js" });
    return script.runInContext(context, { timeout: spec.timeoutMs });
  };
  for (let index = 0; index < spec.warmup; index++) {
    validateResult(name, compileAndRun());
  }
  const samples = [];
  for (let index = 0; index < spec.iterations; index++) {
    const started = process.hrtime.bigint();
    const value = compileAndRun();
    const elapsedUs = Number(process.hrtime.bigint() - started) / 1000;
    validateResult(name, value);
    samples.push(elapsedUs);
  }
  return { name, status: "ok", ...summarize(samples), iterations: spec.iterations };
}

function safeResult(name, run) {
  try {
    return run();
  } catch (error) {
    return { name, status: "error", message: String(error?.message ?? error) };
  }
}

function runJsWorker() {
  const results = [];
  for (const name of WORKLOAD_ORDER) {
    if (name === "sandbox_cold_eval") {
      results.push(safeResult(name, runColdEval));
    } else if (name === "ts_type_strip_eval") {
      results.push(safeResult(name, runTypeStripWorkload));
    } else {
      results.push(safeResult(name, () => runVmScriptWorkload(name)));
    }
  }
  return {
    engine: IS_BUN ? "bun" : "node",
    runtime: IS_BUN
      ? { name: "bun", version: Bun.version }
      : { name: "node", version: process.version, v8: process.versions.v8 },
    benchmarks: results,
  };
}

function readCommand(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 15000 });
  if (result.error || result.status !== 0) return "";
  return (result.stdout || result.stderr || "").trim();
}

function detectCommand(name, versionArgs = ["--version"]) {
  const result = spawnSync(name, versionArgs, { encoding: "utf8", timeout: 15000 });
  if (result.error) {
    if (result.error.code === "ENOENT") return null;
    return { path: name, version: "version unavailable" };
  }
  const firstLine = (result.stdout || result.stderr || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  return {
    path: name,
    version: firstLine || "version unavailable",
  };
}

function runNativeBenchmark(kovar, tempDir, kovarVersion) {
  const binary = path.join(tempDir, "kovar_script_bench");
  const build = spawnSync(
    kovar,
    ["build", "-O2", NATIVE_BENCH, "-o", binary],
    { cwd: ROOT, encoding: "utf8", timeout: 300000, maxBuffer: 32 * 1024 * 1024 },
  );
  if (build.error || build.status !== 0) {
    throw new Error(`kovar-script benchmark build failed:\n${build.stderr || build.stdout || build.error}`);
  }
  const run = spawnSync(binary, [], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 300000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (run.error || run.status !== 0) {
    throw new Error(`kovar-script benchmark failed:\n${run.stderr || run.stdout || run.error}`);
  }
  const parsed = JSON.parse(run.stdout);
  return {
    engine: "kovar-script",
    status: "ok",
    runtime: { name: "kovar-script", version: kovarVersion || "kovar version unavailable" },
    benchmarks: parsed.benchmarks.map((result) => ({ ...result, status: "ok" })),
  };
}

function runBunWorker(bun) {
  if (!bun) return { engine: "bun", status: "not_installed", benchmarks: [] };
  const result = spawnSync(bun.path, [__filename, "--js-worker"], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 300000,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, KOVAR_BENCH_BUN: "1" },
  });
  if (result.error || result.status !== 0) {
    return {
      engine: "bun",
      status: "error",
      message: String(result.stderr || result.stdout || result.error),
      benchmarks: [],
    };
  }
  try {
    const start = result.stdout.indexOf("{");
    const parsed = JSON.parse(result.stdout.slice(start));
    return { ...parsed, status: "ok" };
  } catch (error) {
    return {
      engine: "bun",
      status: "error",
      message: `invalid worker output: ${error.message}`,
      benchmarks: [],
    };
  }
}

function quickJsHarness(strippedTs) {
  const sources = {
    ...JS_WORKLOADS,
    sandbox_cold_eval: "1 + 2;",
    ts_type_strip_eval: strippedTs,
  };
  return `const order = ${JSON.stringify(WORKLOAD_ORDER)};
const specs = ${JSON.stringify(WORKLOAD_SPECS)};
const sources = ${JSON.stringify(sources)};
const args = typeof scriptArgs === "undefined" ? [] : scriptArgs;
const name = args.length > 1 ? args[1] : args[0];
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
function fail(message) {
  print(JSON.stringify({ name: String(name), status: "error", message }));
  if (typeof std !== "undefined" && typeof std.exit === "function") std.exit(1);
  throw new Error(message);
}
if (typeof name !== "string" || !hasOwn(specs, name)) fail(\`unknown workload: \${String(name)}\`);
const spec = specs[name];
if (!spec || typeof spec !== "object" ||
    !Number.isInteger(spec.warmup) || spec.warmup < 0 ||
    !Number.isInteger(spec.iterations) || spec.iterations <= 0) {
  fail(\`invalid workload spec: \${name}\`);
}
const source = sources[name];
if (typeof source !== "string" || source.length === 0) fail(\`missing workload source: \${name}\`);
function nowUs() {
  if (typeof performance !== "undefined" && performance && typeof performance.now === "function") {
    return performance.now() * 1000;
  }
  return Date.now() * 1000;
}
function summarize(samples) {
  samples.sort((left, right) => left - right);
  const count = samples.length;
  const median = count % 2 === 1
    ? samples[(count - 1) / 2]
    : (samples[count / 2 - 1] + samples[count / 2]) / 2;
  const p95 = samples[Math.ceil(count * 0.95) - 1];
  return {
    name,
    status: "ok",
    samples: count,
    median_us: Math.round(median * 1000) / 1000,
    p95_us: Math.round(p95 * 1000) / 1000,
    iterations: spec.iterations,
    note: name === "sandbox_cold_eval"
      ? "eval in one QuickJS realm; no vm context constructor"
      : name === "ts_type_strip_eval"
        ? "pre-stripped JS equivalent; QuickJS has no TypeScript stripper"
        : undefined
  };
}
const run = () => eval(source);
for (let i = 0; i < spec.warmup; i++) run();
const samples = [];
for (let i = 0; i < spec.iterations; i++) {
  const started = nowUs();
  run();
  samples.push(nowUs() - started);
}
print(JSON.stringify(summarize(samples)));
`;
}

function runQuickJs(qjs) {
  if (!qjs) return { engine: "quickjs", status: "not_installed", benchmarks: [] };
  let strippedTs = "";
  try {
    strippedTs = typeof nodeModule.stripTypeScriptTypes === "function"
      ? nodeModule.stripTypeScriptTypes(TS_SOURCE, { mode: "strip" })
      : "";
  } catch {
    strippedTs = "";
  }
  const harnessFile = path.join(tempBenchDir, "quickjs_bench.js");
  fs.writeFileSync(harnessFile, quickJsHarness(strippedTs), "utf8");
  const benchmarks = [];
  for (const name of WORKLOAD_ORDER) {
    if (name === "ts_type_strip_eval" && strippedTs === "") {
      benchmarks.push({
        name,
        status: "not_supported",
        message: "QuickJS has no TypeScript stripper",
      });
      continue;
    }
    const timeout = name === "redos_linear" ? 15000 : 60000;
    const result = spawnSync(qjs.path, [harnessFile, name], {
      cwd: ROOT,
      encoding: "utf8",
      timeout,
      maxBuffer: 8 * 1024 * 1024,
    });
    if (result.error?.code === "ETIMEDOUT" || result.signal) {
      benchmarks.push({ name, status: "timeout", timeout_ms: timeout });
      continue;
    }
    if (result.error || result.status !== 0) {
      benchmarks.push({
        name,
        status: "error",
        message: String(result.stderr || result.stdout || result.error),
      });
      continue;
    }
    try {
      benchmarks.push(JSON.parse(result.stdout.trim().split("\n").at(-1)));
    } catch (error) {
      benchmarks.push({ name, status: "error", message: `invalid output: ${error.message}` });
    }
  }
  return {
    engine: "quickjs",
    status: "ok",
    runtime: { name: "quickjs", version: qjs.version },
    benchmarks,
  };
}

function collectEnvironment(kovarVersion, bun, qjs) {
  const cpu = os.cpus();
  return {
    generated_at: new Date().toISOString(),
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    os_version: readCommand("sw_vers", []),
    uname: readCommand("uname", ["-a"]),
    arch: os.arch(),
    cpu: cpu.length > 0 ? cpu[0].model.trim() : "unknown",
    cores: cpu.length,
    memory_gib: roundUs(os.totalmem() / (1024 ** 3)),
    kovar: kovarVersion || "version unavailable",
    node: `${process.version} (V8 ${process.versions.v8})`,
    bun: bun ? bun.version : "not installed",
    quickjs: qjs ? qjs.version : "not installed",
  };
}

function formatUs(value) {
  return Number(value).toFixed(1);
}

function resultMap(engine) {
  return new Map((engine.benchmarks || []).map((result) => [result.name, result]));
}

function cell(result, engineStatus) {
  if (!result) return engineStatus === "not_installed" ? "not_installed" : "—";
  if (result.status === "ok") {
    return `${formatUs(result.median_us)} / ${formatUs(result.p95_us)}`;
  }
  if (result.status === "not_installed") return "not installed";
  if (result.status === "timeout") return `timeout (>${result.timeout_ms} ms)`;
  if (result.status === "not_supported") return "not supported";
  return "error";
}

function ratioText(nativeMedian, baselineMedian) {
  if (!(nativeMedian > 0) || !(baselineMedian > 0)) return "not comparable";
  const ratio = nativeMedian / baselineMedian;
  if (ratio >= 1) return `${ratio.toFixed(1)}× slower`;
  return `${(1 / ratio).toFixed(1)}× faster`;
}

function analysis(native, node, bun, qjs) {
  const nativeMap = resultMap(native);
  const nodeMap = resultMap(node);
  const bunMap = resultMap(bun);
  const bullets = [];
  const coldNative = nativeMap.get("sandbox_cold_eval");
  const coldNode = nodeMap.get("sandbox_cold_eval");
  if (coldNative?.status === "ok" && coldNode?.status === "ok") {
    bullets.push(
      `Cold sandbox creation plus \`1 + 2\`: kovar-script ${formatUs(coldNative.median_us)} µs versus Node.js ${formatUs(coldNode.median_us)} µs median.`,
    );
  }
  for (const name of ["arith_loop", "shape_ic_props", "json_transform", "ts_type_strip_eval"]) {
    const ours = nativeMap.get(name);
    const theirs = nodeMap.get(name);
    if (ours?.status === "ok" && theirs?.status === "ok") {
      bullets.push(
        `\`${name}\`: kovar-script is ${ratioText(ours.median_us, theirs.median_us)} than Node.js on this host (${formatUs(ours.median_us)} µs versus ${formatUs(theirs.median_us)} µs median).`,
      );
    }
  }
  const regexNative = nativeMap.get("redos_linear");
  const regexNode = nodeMap.get("redos_linear");
  const regexBun = bunMap.get("redos_linear");
  if (regexNative?.status === "ok" && regexNode?.status === "timeout") {
    const bunText = regexBun?.status === "ok"
      ? `Bun completed at ${formatUs(regexBun.median_us)} µs median.`
      : "Bun did not produce a completed sample.";
    bullets.push(
      `The nested-quantifier RegExp was linear in kovar-script (${formatUs(regexNative.median_us)} µs median), while Node.js exceeded the ${regexNode.timeout_ms} ms per-sample guard. ${bunText} This isolates an algorithmic Regex engine difference; it is not a general JavaScript throughput ratio.`,
    );
  }
  if (qjs.status === "not_installed") {
    bullets.push("QuickJS was not present in `PATH`; the report records `not_installed` and intentionally contains no QuickJS timings.");
  } else if (qjs.status === "error") {
    bullets.push("QuickJS was detected, but this harness could not complete its measurements; no QuickJS timings were substituted.");
  }
  return bullets;
}

function renderMarkdown(environment, native, node, bun, qjs) {
  const maps = {
    native: resultMap(native),
    node: resultMap(node),
    bun: resultMap(bun),
    qjs: resultMap(qjs),
  };
  const engineStatuses = {
    native: native.status ?? "ok",
    node: node.status ?? "ok",
    bun: bun.status ?? "ok",
    qjs: qjs.status ?? "ok",
  };
  const table = [
    "| Workload | kovar-script (µs) | Node.js (µs) | Bun (µs) | QuickJS (µs) |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...WORKLOAD_ORDER.map((name) => {
      return `| \`${name}\` | ${cell(maps.native.get(name), engineStatuses.native)} | ${cell(maps.node.get(name), engineStatuses.node)} | ${cell(maps.bun.get(name), engineStatuses.bun)} | ${cell(maps.qjs.get(name), engineStatuses.qjs)} |`;
    }),
  ].join("\n");
  const bullets = analysis(native, node, bun, qjs)
    .map((line) => `- ${line}`)
    .join("\n");
  const bunStatus = bun.status === "ok"
    ? `\`ok\` — auto-detected (${bun.runtime?.version ?? "version unavailable"})`
    : bun.status === "not_installed"
      ? "`not_installed` — not installed"
      : `\`${bun.status ?? "error"}\` (${bun.message ?? "unknown error"})`;
  const qjsStatus = qjs.status === "not_installed"
    ? "`not_installed` — not installed"
    : qjs.status === "ok"
      ? `\`ok\` — auto-detected (${qjs.runtime?.version ?? "version unavailable"})`
      : `\`${qjs.status ?? "error"}\` — detected but failed`;
  return `# kovar-script Benchmarks

Generated by \`benchmarks/bench_vs_engines.mjs\` at ${environment.generated_at}.

## Environment

- Host: \`${environment.hostname}\` (${environment.arch})
- OS: ${environment.platform}${environment.os_version ? ` — ${environment.os_version.replaceAll("\n", "; ")}` : ""}
- CPU: ${environment.cpu} (${environment.cores} logical cores)
- Memory: ${environment.memory_gib} GiB
- kovar: \`${environment.kovar}\`
- Node.js: \`${environment.node}\`
- Bun: ${bunStatus}
- QuickJS: ${qjsStatus}

\`\`\`text
${environment.uname}
\`\`\`

| Engine | Status | Version |
| --- | --- | --- |
| kovar-script | \`${native.status ?? "ok"}\` | ${native.runtime?.version ?? "unknown"} |
| Node.js | \`${node.status ?? "ok"}\` | ${node.runtime?.version ?? process.version} |
| Bun | \`${bun.status ?? "ok"}\` | ${bun.runtime?.version ?? "not installed"} |
| QuickJS | \`${qjs.status ?? "ok"}\` | ${qjs.runtime?.version ?? "not installed"} |

## Methodology

- Each cell is **median / nearest-rank P95 latency in microseconds** over the recorded sample count. Lower is better.
- The native Kovar binary is built with \`kovar build -O2\`; its benchmark process emits the JSON consumed by this report.
- Non-TypeScript workloads precompile the fixed workload before sampling. Cold evaluation creates a fresh sandbox for every sample and measures create + eval + teardown.
- Node.js uses \`vm.createContext\` with script execution timeouts. Bun uses the same \`node:vm\` path when available. Neither runtime exposes an explicit vm-context destructor, so Node/Bun cold samples do not include an explicit destruction call.
- The \`ts_type_strip_eval\` source uses an interface, generics, \`satisfies\`, and \`as\`. Node.js uses \`module.stripTypeScriptTypes\`; Bun uses \`Bun.Transpiler\`; kovar-script uses its built-in TypeScript frontend. Each sample includes type stripping, compilation, and evaluation.
- QuickJS measurements, when available, use one QuickJS realm and \`eval\` (the CLI has no vm-context API). Its TypeScript row, when available, is the equivalent pre-stripped JavaScript and is labeled accordingly.
- \`redos_linear\` runs one match per sample with a ${WORKLOAD_SPECS.redos_linear.timeoutMs} ms Node/Bun execution guard. A timeout means no completed timing was observed; no number is fabricated.
- Bun was ${bunStatus}. QuickJS was ${qjsStatus}.

Sample counts: ${WORKLOAD_ORDER.map((name) => `\`${name}\`=${WORKLOAD_SPECS[name].iterations}`).join(", ")}. Warmups: ${WORKLOAD_ORDER.map((name) => `\`${name}\`=${WORKLOAD_SPECS[name].warmup}`).join(", ")}.

## Results

${table}

## Analysis

${bullets || "- No cross-engine comparison was available from this run."}

These are single-host measurements from one run. They are useful for spotting order-of-magnitude and algorithmic differences, not for claiming universal performance. Node.js, Bun, and QuickJS benefit from mature JITs and native RegExp engines; kovar-script trades those for a pure-Kovar portable substrate with explicit fuel/object limits and a linear-time tagged-NFA RegExp path.
`;
}

let tempBenchDir = "";

function parseMarkdownOut() {
  const args = process.argv.slice(2);
  let output = path.join(ROOT, "docs", "benchmarks.md");
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--markdown-out") {
      const value = args[index + 1];
      if (!value) throw new Error("--markdown-out requires a path");
      output = path.resolve(process.cwd(), value);
      index += 1;
    } else if (args[index] !== "--js-worker") {
      throw new Error(`unknown argument: ${args[index]}`);
    }
  }
  return output;
}

function main() {
  if (IS_WORKER) {
    process.stdout.write(JSON.stringify(runJsWorker()));
    return;
  }

  const markdownOut = parseMarkdownOut();
  const command = process.env.KOVAR_BIN || "kovar";
  const kovar = path.isAbsolute(command) || path.basename(command) === command
    ? command
    : path.resolve(command);
  const kovarVersion = readCommand(kovar, ["--version"]);
  const bun = detectCommand("bun", ["--version"]);
  const qjs = detectCommand("qjs", ["--version"]) || detectCommand("quickjs", ["--version"]);
  tempBenchDir = fs.mkdtempSync(path.join(os.tmpdir(), "kovar-script-bench-"));

  try {
    const credentials = collectEnvironment(kovarVersion, bun, qjs);
    const native = runNativeBenchmark(kovar, tempBenchDir, kovarVersion);
    const node = runJsWorker();
    const bunResults = runBunWorker(bun);
    const quickjsResults = runQuickJs(qjs);
    const markdown = renderMarkdown(credentials, native, node, bunResults, quickjsResults);
    fs.mkdirSync(path.dirname(markdownOut), { recursive: true });
    fs.writeFileSync(markdownOut, markdown, "utf8");
    console.log(`Wrote ${path.relative(ROOT, markdownOut)}`);
    console.log(`kovar-script: ${native.benchmarks.map((entry) => `${entry.name}=${entry.median_us}us`).join(", ")}`);
    const describe = (entry) => `${entry.name}=${entry.status === "ok" ? `${entry.median_us}us` : entry.status}`;
    console.log(`node: ${node.benchmarks.map(describe).join(", ")}`);
    if (bunResults.status === "ok") {
      console.log(`bun: ${bunResults.benchmarks.map(describe).join(", ")}`);
    } else {
      console.log(`bun: ${bunResults.status}`);
    }
    console.log(`quickjs: ${quickjsResults.status ?? "ok"}`);
  } finally {
    if (tempBenchDir) fs.rmSync(tempBenchDir, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error?.stack ?? String(error));
  process.exitCode = 1;
}
