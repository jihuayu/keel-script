#!/usr/bin/env node

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "..");
const DEFAULT_CASES_DIR = path.join(ROOT_DIR, "tests", "test262", "cases");
const DEFAULT_HARNESS_DIR = path.join(ROOT_DIR, "tests", "test262", "harness");
const EVALUATOR_SOURCE = path.join(ROOT_DIR, "tools", "kovar_script_eval.kova");
const EDITION_ORDER = ["ES2023", "ES2024", "ES2025", "ES2026", "Core+TS7", "External"];

function usage() {
  console.log(`usage: node scripts/test262_runner.mjs [options]

Options:
  --cases-dir <dir>          Curated test root (default: tests/test262/cases)
  --test262-dir <dir>        Upstream tc39/test262 checkout or test directory
  --filter <substring>       Run cases whose relative path contains the text
  --concurrency <n>          Parallel workers (default: min(8, CPU count))
  --json-out <path>          Write machine-readable results
  --markdown-out <path>      Write the ES2023-ES2026 compatibility matrix
  --strict                   Fail on any non-gap failure or unexpected gap pass
  --require-pass-rate <pct>  Fail when the observed pass rate is below pct
  --keep-bin                 Keep the temporary evaluator binary
  --timeout-ms <n>           Per-case timeout (default: 30000)
  --help                     Show this help`);
}

function parseArgs(argv) {
  const options = {
    casesDir: null,
    test262Dir: null,
    filter: "",
    concurrency: Math.max(1, Math.min(8, os.cpus().length || 1)),
    jsonOut: null,
    markdownOut: null,
    strict: false,
    requirePassRate: null,
    keepBin: false,
    timeoutMs: 30000,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    const [flag, inlineValue] = raw.includes("=") ? raw.split(/=(.*)/s, 2) : [raw, null];
    const nextValue = () => {
      if (inlineValue !== null) return inlineValue;
      index += 1;
      if (index >= argv.length) throw new Error(`${flag} requires a value`);
      return argv[index];
    };

    if (flag === "--help" || flag === "-h") {
      usage();
      process.exit(0);
    } else if (flag === "--cases-dir") {
      options.casesDir = path.resolve(ROOT_DIR, nextValue());
    } else if (flag === "--test262-dir") {
      options.test262Dir = path.resolve(ROOT_DIR, nextValue());
    } else if (flag === "--filter") {
      options.filter = nextValue();
    } else if (flag === "--concurrency") {
      const value = Number(nextValue());
      if (!Number.isInteger(value) || value < 1) throw new Error("--concurrency must be a positive integer");
      options.concurrency = value;
    } else if (flag === "--json-out") {
      options.jsonOut = path.resolve(ROOT_DIR, nextValue());
    } else if (flag === "--markdown-out") {
      options.markdownOut = path.resolve(ROOT_DIR, nextValue());
    } else if (flag === "--strict") {
      options.strict = true;
    } else if (flag === "--require-pass-rate") {
      const value = Number(nextValue());
      if (!Number.isFinite(value) || value < 0 || value > 100) {
        throw new Error("--require-pass-rate must be between 0 and 100");
      }
      options.requirePassRate = value;
    } else if (flag === "--keep-bin") {
      options.keepBin = true;
    } else if (flag === "--timeout-ms") {
      const value = Number(nextValue());
      if (!Number.isInteger(value) || value < 1) throw new Error("--timeout-ms must be a positive integer");
      options.timeoutMs = value;
    } else {
      throw new Error(`unknown option: ${raw}`);
    }
  }
  return options;
}

function resolveExternalTest262(input) {
  const candidates = [];
  const directHarness = path.join(input, "harness");
  const directTest = path.join(input, "test");
  if (fs.existsSync(directHarness) && fs.existsSync(directTest)) {
    candidates.push({ casesDir: directTest, harnessDir: directHarness });
  }
  if (path.basename(input) === "test") {
    const siblingHarness = path.join(path.dirname(input), "harness");
    if (fs.existsSync(input) && fs.existsSync(siblingHarness)) {
      candidates.push({ casesDir: input, harnessDir: siblingHarness });
    }
  }
  const nestedHarness = path.join(input, "test", "harness");
  const nestedTest = path.join(input, "test", "test");
  if (fs.existsSync(nestedHarness) && fs.existsSync(nestedTest)) {
    candidates.push({ casesDir: nestedTest, harnessDir: nestedHarness });
  }
  if (candidates.length === 0) {
    throw new Error(`cannot locate harness/ and test/ under ${input}`);
  }
  return candidates[0];
}

function walkJavaScriptFiles(directory) {
  const files = [];
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (isFixtureEntry(entry.name) || entry.name.startsWith(".") || entry.name === "node_modules") {
      continue;
    }
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkJavaScriptFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      files.push(fullPath);
    }
  }
  return files;
}

function isFixtureEntry(name) {
  return name.startsWith("_") || /(?:^|_)FIXTURE(?:\.|$)/.test(name);
}

function stripQuotes(value) {
  const trimmed = value.trim();
  if ((trimmed.startsWith("\"") && trimmed.endsWith("\"")) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseInlineArray(value) {
  const inner = value.trim().slice(1, -1).trim();
  if (inner === "") return [];
  return inner.split(",").map((item) => stripQuotes(item));
}

function parseInlineMap(value) {
  const inner = value.trim().slice(1, -1).trim();
  const result = {};
  if (inner === "") return result;
  for (const item of inner.split(",")) {
    const colon = item.indexOf(":");
    if (colon < 0) continue;
    result[item.slice(0, colon).trim()] = stripQuotes(item.slice(colon + 1));
  }
  return result;
}

function parseFrontmatter(source) {
  let index = source.startsWith("\uFEFF") ? 1 : 0;
  while (index < source.length) {
    if (/\s/.test(source[index])) {
      index += 1;
      continue;
    }
    if (source.startsWith("/*---\r\n", index) || source.startsWith("/*---\n", index)) {
      break;
    }
    if (source.startsWith("//", index)) {
      const newline = source.indexOf("\n", index + 2);
      index = newline < 0 ? source.length : newline + 1;
      continue;
    }
    if (source.startsWith("/*", index)) {
      const commentEnd = source.indexOf("*/", index + 2);
      if (commentEnd < 0) break;
      index = commentEnd + 2;
      continue;
    }
    break;
  }

  const match = source.slice(index).match(/^\/\*---\r?\n([\s\S]*?)\r?\n---\*\//);
  if (!match) {
    return { data: {}, error: "missing Test262 YAML frontmatter" };
  }
  const lines = match[1].split(/\r?\n/);
  const data = {};
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    const keyMatch = line.match(/^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/);
    if (!keyMatch) continue;
    const key = keyMatch[1];
    const value = keyMatch[2].trim();
    if (value !== "") {
      if (value.startsWith("[") && value.endsWith("]")) {
        data[key] = parseInlineArray(value);
      } else if (value.startsWith("{") && value.endsWith("}")) {
        data[key] = parseInlineMap(value);
      } else {
        data[key] = stripQuotes(value);
      }
      continue;
    }

    const block = [];
    while (index + 1 < lines.length && /^\s+/.test(lines[index + 1])) {
      index += 1;
      block.push(lines[index].trim());
    }
    const meaningful = block.filter((item) => item !== "" && !item.startsWith("#"));
    if (meaningful.length === 0) {
      data[key] = key === "features" || key === "flags" || key === "includes" ? [] : "";
    } else if (meaningful.every((item) => item.startsWith("-"))) {
      data[key] = meaningful.map((item) => stripQuotes(item.slice(1).trim()));
    } else if (meaningful.every((item) => item.includes(":"))) {
      const object = {};
      for (const item of meaningful) {
        const colon = item.indexOf(":");
        if (colon >= 0) object[item.slice(0, colon).trim()] = stripQuotes(item.slice(colon + 1));
      }
      data[key] = object;
    } else {
      data[key] = meaningful.join(" ");
    }
  }
  return { data, error: null };
}

function editionFor(relativePath) {
  const segments = relativePath.toLowerCase().split(/[\\/]/);
  if (segments.includes("es2023")) return "ES2023";
  if (segments.includes("es2024")) return "ES2024";
  if (segments.includes("es2025")) return "ES2025";
  if (segments.includes("es2026")) return "ES2026";
  if (segments.includes("core-ts7") || segments.includes("core+ts7") || segments.includes("core")) {
    return "Core+TS7";
  }
  return "External";
}

function editionRank(edition) {
  const index = EDITION_ORDER.indexOf(edition);
  return index < 0 ? EDITION_ORDER.length : index;
}

function loadCases(casesDir, harnessDir, filter) {
  const files = walkJavaScriptFiles(casesDir).sort();
  const cases = [];
  for (const filePath of files) {
    const relativePath = path.relative(casesDir, filePath);
    if (filter && !relativePath.toLowerCase().includes(filter.toLowerCase())) continue;
    const source = fs.readFileSync(filePath, "utf8");
    const parsed = parseFrontmatter(source);
    const data = parsed.data;
    const expectedGapMatch = source.match(/^\s*\/\/\s*kovar-expected-gap:\s*(.*)$/mi);
    const features = Array.isArray(data.features) && data.features.length > 0
      ? data.features
      : ["general"];
    const flags = Array.isArray(data.flags) ? data.flags : [];
    const includes = Array.isArray(data.includes) ? data.includes : [];
    const edition = editionFor(relativePath);
    cases.push({
      absolutePath: filePath,
      relativePath,
      edition,
      description: data.description || path.basename(filePath, ".js"),
      esid: data.esid || "",
      features,
      flags,
      includes,
      negative: data.negative && typeof data.negative === "object" ? data.negative : null,
      expectedGap: Boolean(expectedGapMatch),
      gapReason: expectedGapMatch ? expectedGapMatch[1].trim() : "",
      harnessDir,
      parseError: parsed.error,
    });
  }
  return cases;
}

function buildEvaluator(keepBin) {
  const command = process.env.KOVAR_BIN || "kovar";
  const compiler = path.isAbsolute(command) || path.basename(command) === command
    ? command
    : path.resolve(command);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "kovar-test262-"));
  const binary = path.join(tempDir, "kovar-script-eval");
  const result = spawnSync(
    compiler,
    ["build", "-O2", EVALUATOR_SOURCE, "-o", binary],
    {
      cwd: ROOT_DIR,
      encoding: "utf8",
      timeout: 180000,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  if (result.error) {
    if (!keepBin) fs.rmSync(tempDir, { recursive: true, force: true });
    throw new Error(`failed to start Kovar compiler '${compiler}': ${result.error.message}`);
  }
  if (result.status !== 0) {
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (!keepBin) fs.rmSync(tempDir, { recursive: true, force: true });
    throw new Error(`evaluator build failed with exit code ${result.status}`);
  }
  if (result.stdout) process.stderr.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  return { compiler, tempDir, binary };
}

function runProcess(command, args, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: ROOT_DIR,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (stdout.length < 1024 * 1024) stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 1024 * 1024) stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr, timedOut, spawnError: error });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut, spawnError: null });
    });
  });
}

function diagnosticFor(stderr) {
  const match = stderr.match(/^ERR:([^:\r\n]+):([^:\r\n]+):(.*)$/m);
  if (!match) return null;
  const phaseMatch = stderr.match(/^PHASE:([A-Za-z]+)\s*$/m);
  return {
    phase: phaseMatch ? phaseMatch[1].toLowerCase() : null,
    name: match[1],
    kind: match[2],
    message: match[3],
  };
}

function expectedPhase(testCase) {
  if (!testCase.negative) return null;
  const phase = testCase.negative.phase || "";
  if (phase === "parse" || phase === "early") return "parse";
  if (phase === "resolution") return "resolution";
  if (phase === "runtime") return "runtime";
  return phase;
}

function executionPlan(testCase) {
  const flags = new Set((testCase.flags || []).map((flag) => String(flag)));
  const raw = flags.has("raw");
  return {
    raw,
    strict: !raw && flags.has("onlyStrict"),
  };
}

function isGapEligible(execution, diagnostic) {
  return !execution.spawnError &&
    !execution.timedOut &&
    (execution.code === 1 || execution.code === 2) &&
    diagnostic !== null &&
    diagnostic.phase !== null;
}

function classifyExecution(testCase, execution) {
  const diagnostic = diagnosticFor(execution.stderr);
  let outcome = "pass";
  let reason = "";

  if (execution.spawnError) {
    outcome = "fail";
    reason = `could not start evaluator: ${execution.spawnError.message}`;
  } else if (execution.timedOut) {
    outcome = "fail";
    reason = `timed out after ${execution.timeoutMs}ms`;
  } else if (testCase.negative) {
    const phase = expectedPhase(testCase);
    const expectedType = testCase.negative.type || "";
    const expectedCode = phase === "parse" ? 2 : 1;
    if (execution.code !== expectedCode) {
      outcome = "fail";
      reason = `expected ${phase} negative exit ${expectedCode}, observed ${execution.code}`;
    } else if (!diagnostic) {
      outcome = "fail";
      reason = `expected ${expectedType || "an error"} diagnostic on stderr`;
    } else if (diagnostic.phase !== phase) {
      outcome = "fail";
      reason = `expected ${phase} phase, observed ${diagnostic.phase || "unphased error"}`;
    } else if (expectedType && diagnostic.name !== expectedType) {
      outcome = "fail";
      reason = `expected ${expectedType}, observed ${diagnostic.name}`;
    }
  } else if (execution.code !== 0) {
    outcome = "fail";
    reason = diagnostic
      ? `${diagnostic.name}: ${diagnostic.message}`
      : `evaluator exited ${execution.code}${execution.stderr ? `: ${execution.stderr.trim()}` : ""}`;
  }

  if (testCase.expectedGap) {
    if (outcome === "pass") {
      outcome = "unexpected-pass";
      reason = "case marked as an expected gap now passes; update the expectation";
    } else if (isGapEligible(execution, diagnostic)) {
      outcome = "gap";
    } else {
      reason = `expected gap not applied to infrastructure failure: ${reason}`;
    }
  }
  return { ...execution, diagnostic, outcome, reason };
}

async function executeCase(binary, testCase, timeoutMs) {
  if (testCase.parseError) {
    const execution = {
      code: null,
      stdout: "",
      stderr: "",
      timedOut: false,
      spawnError: null,
      timeoutMs,
    };
    return {
      ...testCase,
      ...execution,
      outcome: "fail",
      reason: testCase.parseError,
      diagnostic: null,
    };
  }

  const args = [testCase.absolutePath];
  const plan = executionPlan(testCase);
  if (!plan.raw) {
    const harnessFiles = [];
    for (const standardHarness of ["assert.js", "sta.js"]) {
      const harnessPath = path.join(testCase.harnessDir, standardHarness);
      if (fs.existsSync(harnessPath)) harnessFiles.push(harnessPath);
    }
    const missingIncludes = [];
    for (const include of testCase.includes) {
      if (include === "assert.js" || include === "sta.js") continue;
      const includePath = path.join(testCase.harnessDir, include);
      if (fs.existsSync(includePath)) {
        harnessFiles.push(includePath);
      } else {
        missingIncludes.push(include);
      }
    }
    if (missingIncludes.length > 0) {
      return {
        ...testCase,
        code: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        spawnError: null,
        timeoutMs,
        diagnostic: null,
        outcome: "fail",
        reason: `missing harness include(s): ${missingIncludes.join(", ")}`,
      };
    }
    for (const harnessPath of harnessFiles) {
      args.push("--harness", harnessPath);
    }
  }
  if (testCase.flags.includes("module")) args.push("--module");
  if (testCase.flags.includes("async")) args.push("--async");
  if (plan.strict) args.push("--strict");

  const started = process.hrtime.bigint();
  const execution = await runProcess(binary, args, timeoutMs);
  const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
  const classified = classifyExecution(testCase, { ...execution, timeoutMs });
  return {
    ...testCase,
    code: classified.code,
    stdout: classified.stdout,
    stderr: classified.stderr,
    timedOut: classified.timedOut,
    spawnError: classified.spawnError ? classified.spawnError.message : null,
    diagnostic: classified.diagnostic,
    outcome: classified.outcome,
    reason: classified.reason,
    durationMs,
  };
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function workerLoop() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => workerLoop());
  await Promise.all(workers);
  return results;
}

function emptySummary() {
  return { total: 0, passed: 0, failed: 0, gaps: 0, unexpectedPasses: 0 };
}

function addToSummary(summary, result) {
  summary.total += 1;
  if (result.outcome === "pass") summary.passed += 1;
  else if (result.outcome === "gap") summary.gaps += 1;
  else if (result.outcome === "unexpected-pass") summary.unexpectedPasses += 1;
  else summary.failed += 1;
}

function groupByEdition(results) {
  const summaries = new Map();
  for (const edition of EDITION_ORDER) summaries.set(edition, emptySummary());
  for (const result of results) {
    if (!summaries.has(result.edition)) summaries.set(result.edition, emptySummary());
    addToSummary(summaries.get(result.edition), result);
  }
  return [...summaries.entries()]
    .filter(([, summary]) => summary.total > 0)
    .sort(([a], [b]) => editionRank(a) - editionRank(b));
}

function groupByFeature(results) {
  const summaries = new Map();
  for (const result of results) {
    for (const feature of result.features) {
      const key = `${result.edition}\u0000${feature}`;
      if (!summaries.has(key)) {
        summaries.set(key, { edition: result.edition, feature, ...emptySummary() });
      }
      addToSummary(summaries.get(key), result);
    }
  }
  return [...summaries.values()].sort((a, b) => {
    const editionDelta = editionRank(a.edition) - editionRank(b.edition);
    return editionDelta !== 0 ? editionDelta : a.feature.localeCompare(b.feature);
  });
}

function percentage(passed, total) {
  if (total === 0) return 0;
  return (passed / total) * 100;
}

function formatPercent(value) {
  return `${value.toFixed(1)}%`;
}

function maxWidth(values) {
  return Math.max(...values.map((value) => String(value).length));
}

function printTable(headers, rows) {
  const widths = headers.map((header, index) =>
    Math.max(header.length, maxWidth(rows.map((row) => row[index] ?? ""))));
  const render = (row) => row.map((cell, index) => String(cell).padEnd(widths[index])).join("  ");
  console.log(render(headers));
  console.log(widths.map((width) => "-".repeat(width)).join("  "));
  for (const row of rows) console.log(render(row));
}

function printSummary(results, editionSummaries, featureSummaries) {
  console.log("\nEdition summary");
  printTable(
    ["Edition", "Total", "Pass", "Fail", "Gap", "Unexpected pass", "Rate"],
    editionSummaries.map(([edition, summary]) => [
      edition,
      summary.total,
      summary.passed,
      summary.failed,
      summary.gaps,
      summary.unexpectedPasses,
      formatPercent(percentage(summary.passed, summary.total)),
    ]),
  );

  console.log("\nFeature summary");
  printTable(
    ["Edition", "Feature", "Total", "Pass", "Fail", "Gap"],
    featureSummaries.map((summary) => [
      summary.edition,
      summary.feature,
      summary.total,
      summary.passed,
      summary.failed,
      summary.gaps,
    ]),
  );

  const gaps = results.filter((result) => result.outcome === "gap");
  if (gaps.length > 0) {
    console.log(`\nKnown gaps (${gaps.length})`);
    for (const gap of gaps) {
      const detail = gap.reason || gap.gapReason || "unexpected failure";
      console.log(`  GAP  ${gap.relativePath}${gap.gapReason ? ` — ${gap.gapReason}` : ""} [${detail}]`);
    }
  }

  const failures = results.filter((result) => result.outcome === "fail");
  if (failures.length > 0) {
    console.log(`\nFailures (${failures.length})`);
    for (const failure of failures) {
      console.log(`  FAIL ${failure.relativePath} — ${failure.reason || "unexpected failure"}`);
    }
  }

  const unexpected = results.filter((result) => result.outcome === "unexpected-pass");
  if (unexpected.length > 0) {
    console.log(`\nUnexpected expected-gap passes (${unexpected.length})`);
    for (const result of unexpected) {
      console.log(`  PASS ${result.relativePath} — ${result.reason}`);
    }
  }
}

function markdownEscape(value) {
  return String(value).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function resultStatus(result) {
  if (result.outcome === "pass") return "PASS";
  if (result.outcome === "gap") return "GAP";
  if (result.outcome === "unexpected-pass") return "UNEXPECTED PASS";
  return "FAIL";
}

function makeMarkdown({ results, editionSummaries, featureSummaries, totals, command, durationMs }) {
  const timestamp = new Date().toISOString();
  const lines = [];
  lines.push("# ES2023–ES2026 Compatibility Matrix");
  lines.push("");
  lines.push("Generated directly from executed Test262-format cases. No compatibility counts are hardcoded.");
  lines.push("");
  lines.push(`- Generated: \`${timestamp}\``);
  lines.push(`- Command: \`${command}\``);
  lines.push(`- Evaluator: \`${path.relative(ROOT_DIR, EVALUATOR_SOURCE)}\``);
  lines.push(`- Builder: \`${process.env.KOVAR_BIN || "kovar"}\``);
  lines.push(`- Runtime: Node ${process.version} on ${process.platform}/${process.arch}`);
  lines.push(`- Wall time: ${(durationMs / 1000).toFixed(2)}s`);
  lines.push("");
  lines.push("`GAP` means a case intentionally records a real, reproducible failure in the current runtime. Gaps are not counted as passes.");
  lines.push("");
  lines.push("## Overall");
  lines.push("");
  lines.push("| Cases | Pass | Fail | Expected gaps | Unexpected gap passes | Observed pass rate |");
  lines.push("| ---: | ---: | ---: | ---: | ---: | ---: |");
  lines.push(`| ${totals.total} | ${totals.passed} | ${totals.failed} | ${totals.gaps} | ${totals.unexpectedPasses} | ${formatPercent(percentage(totals.passed, totals.total))} |`);
  lines.push("");
  lines.push("## Editions");
  lines.push("");
  lines.push("| Edition | Cases | Pass | Fail | Expected gaps | Unexpected gap passes | Observed pass rate |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const [edition, summary] of editionSummaries) {
    lines.push(`| ${edition} | ${summary.total} | ${summary.passed} | ${summary.failed} | ${summary.gaps} | ${summary.unexpectedPasses} | ${formatPercent(percentage(summary.passed, summary.total))} |`);
  }
  lines.push("");
  lines.push("## Features");
  lines.push("");
  lines.push("| Edition | Feature | Cases | Pass | Fail | Expected gaps |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: |");
  for (const summary of featureSummaries) {
    lines.push(`| ${summary.edition} | \`${markdownEscape(summary.feature)}\` | ${summary.total} | ${summary.passed} | ${summary.failed} | ${summary.gaps} |`);
  }
  lines.push("");
  lines.push("## Case Results");
  lines.push("");
  lines.push("| Status | Edition | Case | Description | Features |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const result of results) {
    lines.push(`| ${resultStatus(result)} | ${result.edition} | \`${markdownEscape(result.relativePath)}\` | ${markdownEscape(result.description)} | ${markdownEscape(result.features.join(", "))} |`);
  }
  lines.push("");
  lines.push("## Expected Gaps");
  lines.push("");
  const gaps = results.filter((result) => result.outcome === "gap");
  if (gaps.length === 0) {
    lines.push("None observed.");
  } else {
    for (const result of gaps) {
      const detail = result.reason || result.gapReason || "unexpected failure";
      lines.push(`- \`${result.relativePath}\` — ${result.gapReason || "known gap"}. Observed: ${detail}`);
    }
  }
  lines.push("");
  lines.push("## Unexpected Failures");
  lines.push("");
  const failures = results.filter((result) => result.outcome === "fail");
  if (failures.length === 0) {
    lines.push("None observed.");
  } else {
    for (const result of failures) {
      lines.push(`- \`${result.relativePath}\` — ${result.reason || "unexpected failure"}`);
    }
  }
  lines.push("");
  const unexpected = results.filter((result) => result.outcome === "unexpected-pass");
  lines.push("## Unexpected Gap Passes");
  lines.push("");
  if (unexpected.length === 0) {
    lines.push("None observed.");
  } else {
    for (const result of unexpected) {
      lines.push(`- \`${result.relativePath}\` — ${result.reason}`);
    }
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function makeJson({ results, editionSummaries, featureSummaries, totals, command, binary, durationMs, evaluatorBuild }) {
  return {
    schema: "kovar.script.test262.v1",
    generatedAt: new Date().toISOString(),
    command,
    evaluator: {
      source: path.relative(ROOT_DIR, EVALUATOR_SOURCE),
      binary,
      compiler: evaluatorBuild.compiler,
    },
    runtime: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
    },
    durationMs,
    totals,
    editions: Object.fromEntries(editionSummaries),
    features: featureSummaries,
    cases: results.map((result) => ({
      path: result.relativePath,
      absolutePath: result.absolutePath,
      edition: result.edition,
      description: result.description,
      esid: result.esid,
      features: result.features,
      flags: result.flags,
      includes: result.includes,
      negative: result.negative,
      expectedGap: result.expectedGap,
      gapReason: result.gapReason,
      outcome: result.outcome,
      exitCode: result.code,
      durationMs: result.durationMs || 0,
      diagnostic: result.diagnostic,
      reason: result.reason,
    })),
  };
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`error: ${error.message}`);
    usage();
    process.exitCode = 2;
    return;
  }

  let caseSource;
  if (options.test262Dir) {
    caseSource = resolveExternalTest262(options.test262Dir);
  } else {
    caseSource = {
      casesDir: options.casesDir || DEFAULT_CASES_DIR,
      harnessDir: DEFAULT_HARNESS_DIR,
    };
  }

  if (!fs.existsSync(caseSource.casesDir)) {
    console.error(`error: cases directory not found: ${caseSource.casesDir}`);
    process.exitCode = 2;
    return;
  }
  if (!fs.existsSync(caseSource.harnessDir)) {
    console.error(`error: harness directory not found: ${caseSource.harnessDir}`);
    process.exitCode = 2;
    return;
  }

  const cases = loadCases(caseSource.casesDir, caseSource.harnessDir, options.filter);
  if (cases.length === 0) {
    console.error("error: no Test262 cases matched");
    process.exitCode = 2;
    return;
  }

  let build;
  let cleaned = false;
  const cleanup = () => {
    if (cleaned || options.keepBin || !build) return;
    cleaned = true;
    fs.rmSync(build.tempDir, { recursive: true, force: true });
  };
  process.on("exit", cleanup);
  process.on("SIGINT", () => {
    cleanup();
    process.exit(130);
  });
  process.on("SIGTERM", () => {
    cleanup();
    process.exit(143);
  });

  try {
    build = buildEvaluator(options.keepBin);
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exitCode = 2;
    return;
  }
  if (options.keepBin) {
    console.log(`evaluator binary: ${build.binary}`);
  }

  console.log(`Running ${cases.length} case(s) from ${caseSource.casesDir}`);
  console.log(`Using ${options.concurrency} worker(s), timeout ${options.timeoutMs}ms`);
  const started = process.hrtime.bigint();
  const results = await mapLimit(
    cases,
    options.concurrency,
    (testCase) => executeCase(build.binary, testCase, options.timeoutMs),
  );
  const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
  results.sort((a, b) => {
    const editionDelta = editionRank(a.edition) - editionRank(b.edition);
    return editionDelta !== 0 ? editionDelta : a.relativePath.localeCompare(b.relativePath);
  });

  const totals = emptySummary();
  for (const result of results) addToSummary(totals, result);
  const editionSummaries = groupByEdition(results);
  const featureSummaries = groupByFeature(results);
  printSummary(results, editionSummaries, featureSummaries);
  console.log(`\nOverall: ${totals.passed}/${totals.total} passed (${formatPercent(percentage(totals.passed, totals.total))}), ` +
    `${totals.failed} failed, ${totals.gaps} expected gap(s), ${totals.unexpectedPasses} unexpected gap pass(es)`);

  const command = [process.execPath, ...process.argv.slice(1)].map((part) =>
    /\s/.test(part) ? JSON.stringify(part) : part).join(" ");
  const report = {
    results,
    editionSummaries,
    featureSummaries,
    totals,
    command,
    binary: build.binary,
    durationMs,
    evaluatorBuild: build,
  };

  if (options.jsonOut) {
    fs.mkdirSync(path.dirname(options.jsonOut), { recursive: true });
    fs.writeFileSync(
      options.jsonOut,
      `${JSON.stringify(makeJson(report), null, 2)}\n`,
    );
    console.log(`JSON results: ${options.jsonOut}`);
  }
  if (options.markdownOut) {
    fs.mkdirSync(path.dirname(options.markdownOut), { recursive: true });
    fs.writeFileSync(options.markdownOut, makeMarkdown(report));
    console.log(`Markdown matrix: ${options.markdownOut}`);
  }

  const strictFailures = results.filter(
    (result) => result.outcome === "fail" || result.outcome === "unexpected-pass",
  );
  if (options.strict && strictFailures.length > 0) {
    console.error(`error: --strict observed ${strictFailures.length} non-gap failure(s)`);
    process.exitCode = 1;
    return;
  }
  if (options.requirePassRate !== null) {
    const observed = percentage(totals.passed, totals.total);
    if (observed + 1e-9 < options.requirePassRate) {
      console.error(`error: observed pass rate ${formatPercent(observed)} is below required ${options.requirePassRate}%`);
      process.exitCode = 1;
    }
  }
}

const IS_MAIN = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (IS_MAIN) {
  main().catch((error) => {
    console.error(`error: ${error.stack || error.message}`);
    process.exitCode = 2;
  });
}

export {
  classifyExecution,
  executionPlan,
  executeCase,
  isFixtureEntry,
  parseFrontmatter,
  walkJavaScriptFiles,
};
