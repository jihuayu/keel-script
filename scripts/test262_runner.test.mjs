import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  classifyExecution,
  executionPlan,
  executeCase,
  isFixtureEntry,
  parseFrontmatter,
  walkJavaScriptFiles,
} from "./test262_runner.mjs";

test("parseFrontmatter accepts license and copyright comments before metadata", () => {
  const parsed = parseFrontmatter(`// Copyright 2026 Example Authors
/* SPDX-License-Identifier: BSD-3-Clause */

/*---
description: Leading comments are allowed
features:
  - modules
flags: [raw, onlyStrict]
---*/
`);

  assert.equal(parsed.error, null);
  assert.equal(parsed.data.description, "Leading comments are allowed");
  assert.deepEqual(parsed.data.features, ["modules"]);
  assert.deepEqual(parsed.data.flags, ["raw", "onlyStrict"]);
});

test("fixture names are excluded recursively from standalone discovery", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kovar-test262-discovery-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  fs.mkdirSync(path.join(root, "nested"), { recursive: true });
  fs.mkdirSync(path.join(root, "group_FIXTURE"), { recursive: true });
  fs.writeFileSync(path.join(root, "case.js"), "");
  fs.writeFileSync(path.join(root, "template_FIXTURE.js"), "");
  fs.writeFileSync(path.join(root, "_FIXTURE.js"), "");
  fs.writeFileSync(path.join(root, "_helper.js"), "");
  fs.writeFileSync(path.join(root, "nested", "case.js"), "");
  fs.writeFileSync(path.join(root, "group_FIXTURE", "case.js"), "");

  const discovered = walkJavaScriptFiles(root)
    .map((file) => path.relative(root, file))
    .sort();
  assert.deepEqual(discovered, ["case.js", "nested/case.js"]);
  assert.equal(isFixtureEntry("shared_FIXTURE.js"), true);
  assert.equal(isFixtureEntry("_FIXTURE"), true);
});

test("raw, onlyStrict, and noStrict produce distinct execution plans", () => {
  assert.deepEqual(executionPlan({ flags: ["raw"] }), { raw: true, strict: false });
  assert.deepEqual(executionPlan({ flags: ["raw", "onlyStrict"] }), { raw: true, strict: false });
  assert.deepEqual(executionPlan({ flags: ["onlyStrict"] }), { raw: false, strict: true });
  assert.deepEqual(executionPlan({ flags: ["noStrict"] }), { raw: false, strict: false });
});

test("resolution negatives require a resolution-phase diagnostic", () => {
  const testCase = {
    negative: { phase: "resolution", type: "SyntaxError" },
    expectedGap: false,
  };
  const execution = {
    code: 1,
    stdout: "",
    stderr: "",
    timedOut: false,
    spawnError: null,
    timeoutMs: 1000,
  };

  const runtimeFailure = classifyExecution(testCase, {
    ...execution,
    stderr: "PHASE:runtime\nERR:SyntaxError:SyntaxError:thrown while evaluating\n",
  });
  assert.equal(runtimeFailure.outcome, "fail");
  assert.match(runtimeFailure.reason, /expected resolution phase, observed runtime/);

  const resolutionFailure = classifyExecution(testCase, {
    ...execution,
    stderr: "PHASE:resolution\nERR:SyntaxError:SyntaxError:missing export\n",
  });
  assert.equal(resolutionFailure.outcome, "pass");
});

test("expected gaps only absorb evaluator failures with phase diagnostics", () => {
  const testCase = { negative: null, expectedGap: true, gapReason: "known gap" };
  const execution = {
    code: 1,
    stdout: "",
    stderr: "PHASE:runtime\nERR:ReferenceError:ReferenceError:missing feature\n",
    timedOut: false,
    spawnError: null,
    timeoutMs: 1000,
  };

  assert.equal(classifyExecution(testCase, execution).outcome, "gap");

  const spawnFailure = classifyExecution(testCase, {
    ...execution,
    stderr: "",
    spawnError: new Error("spawn failed"),
  });
  assert.equal(spawnFailure.outcome, "fail");
  assert.match(spawnFailure.reason, /infrastructure failure/);

  const timeoutFailure = classifyExecution(testCase, {
    ...execution,
    stderr: "",
    timedOut: true,
  });
  assert.equal(timeoutFailure.outcome, "fail");
  assert.match(timeoutFailure.reason, /infrastructure failure/);

  const evaluatorInfrastructureFailure = classifyExecution(testCase, {
    ...execution,
    code: 4,
    stderr: "PHASE:runtime\nERR:IOError:HostError:cannot read module\n",
  });
  assert.equal(evaluatorInfrastructureFailure.outcome, "fail");
  assert.match(evaluatorInfrastructureFailure.reason, /infrastructure failure/);
});

test("metadata and harness failures are not converted to expected gaps", async () => {
  const parseFailure = await executeCase("/unused", {
    absolutePath: "/unused",
    relativePath: "parse-error.js",
    expectedGap: true,
    parseError: "missing Test262 YAML frontmatter",
  }, 1000);
  assert.equal(parseFailure.outcome, "fail");

  const missingHarness = await executeCase("/unused", {
    absolutePath: "/unused",
    relativePath: "missing-harness.js",
    expectedGap: true,
    parseError: null,
    flags: [],
    includes: ["missing-harness.js"],
    harnessDir: path.join(os.tmpdir(), "kovar-test262-missing-harness"),
  }, 1000);
  assert.equal(missingHarness.outcome, "fail");
});
