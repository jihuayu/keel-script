import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  extractFrontmatter,
  parseFrontmatter,
  parseTest262Case,
  parseYamlSubset,
} from "../../../tools/test262_corpus/lib/frontmatter.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_ROOT = path.join(HERE, "fixtures", "corpus");
const KNOWN_FEATURES = [
  "Array.prototype.at",
  "Promise",
  "Set.prototype.union",
  "import-attributes",
  "json-modules",
  "set-methods",
  "syntax",
];
const KNOWN_HARNESS = ["assert.js", "doneprintHandle.js"];

function readFixture(relativePath) {
  return fs.readFileSync(path.join(FIXTURE_ROOT, relativePath), "utf8");
}

function parseFixture(relativePath) {
  return parseTest262Case(readFixture(relativePath), {
    relativePath,
    knownFeatures: KNOWN_FEATURES,
    knownHarness: KNOWN_HARNESS,
  });
}

function expectCorpusError(callback, code, pattern) {
  assert.throws(callback, (error) => {
    assert.equal(error.name, "Test262CorpusError");
    assert.equal(error.code, code);
    if (pattern) assert.match(error.message, pattern);
    return true;
  });
}

test("golden fixtures cover positive, negative, async, module, and feature-gated metadata", () => {
  const positive = parseFixture("positive/array-at.js");
  assert.deepEqual(positive.flags, []);
  assert.deepEqual(positive.features, ["Array.prototype.at"]);
  assert.deepEqual(positive.locale, ["en", "en-US"]);
  assert.equal(positive.negative, null);
  assert.match(positive.body, /values\.at\(-1\)/);

  const parseNegative = parseFixture("negative/parse-error.js");
  assert.deepEqual(parseNegative.negative, {
    phase: "parse",
    type: "SyntaxError",
  });

  const runtimeNegative = parseFixture("negative/runtime-error.js");
  assert.deepEqual(runtimeNegative.flags, ["noStrict"]);
  assert.deepEqual(runtimeNegative.negative, {
    phase: "runtime",
    type: "TypeError",
  });

  const asyncCase = parseFixture("async/done-callback.js");
  assert.deepEqual(asyncCase.flags, ["async"]);
  assert.deepEqual(asyncCase.includes, ["assert.js", "doneprintHandle.js"]);
  assert.deepEqual(asyncCase.locale, ["en", "de-DE"]);
  assert.match(asyncCase.body, /\$DONE\(\)/);

  const moduleCase = parseFixture("module/import-attributes.js");
  assert.deepEqual(moduleCase.flags, ["module"]);
  assert.deepEqual(moduleCase.features, ["import-attributes", "json-modules"]);

  const gated = parseFixture("feature-gated/set-union.js");
  assert.deepEqual(gated.features, ["Set.prototype.union", "set-methods"]);
});

test("the golden module resolves its JSON import", async () => {
  const moduleUrl = new URL("./fixtures/corpus/module/import-attributes.js", import.meta.url);
  const { answer } = await import(moduleUrl);
  assert.equal(answer, 42);
});

test("leading comments, a BOM, block scalars, quoting, and inline collections parse deterministically", () => {
  const source = `\uFEFF// SPDX-FileCopyrightText: Example
/* SPDX-License-Identifier: BSD-3-Clause */

/*---
description: |
  A deterministic parser test
  with two lines
esid: sec-example
features:
  - Array.prototype.at
flags: ['onlyStrict', "async"]
includes:
  - assert.js
negative: {phase: runtime, type: TypeError}
locale: [en, 'de-DE']
---*/
"use strict";`;

  const parsed = parseFrontmatter(source, {
    sourceName: "determinism.js",
    knownFeatures: KNOWN_FEATURES,
    knownHarness: KNOWN_HARNESS,
  });

  assert.equal(parsed.openingLine, 4);
  assert.equal(parsed.closingLine, 16);
  assert.equal(parsed.data.description, "A deterministic parser test\nwith two lines\n");
  assert.deepEqual(parsed.metadata.features, ["Array.prototype.at"]);
  assert.deepEqual(parsed.metadata.flags, ["onlyStrict", "async"]);
  assert.deepEqual(parsed.metadata.includes, ["assert.js"]);
  assert.deepEqual(parsed.metadata.negative, {
    phase: "runtime",
    type: "TypeError",
  });
  assert.deepEqual(parsed.metadata.locale, ["en", "de-DE"]);
});

test("the YAML subset parser preserves includes order and rejects duplicate keys", () => {
  const parsed = parseYamlSubset(`features:
  - Promise
  - Array.prototype.at
includes:
  - assert.js
  - doneprintHandle.js
negative:
  phase: runtime
  type: TypeError`);

  assert.deepEqual(parsed.features, ["Promise", "Array.prototype.at"]);
  assert.deepEqual(parsed.includes, ["assert.js", "doneprintHandle.js"]);

  expectCorpusError(
    () => parseYamlSubset("flags: []\nflags: [async]"),
    "ERR_TEST262_FRONTMATTER",
    /duplicate frontmatter key 'flags'/,
  );
});

test("metadata validation rejects malformed or unsafe Test262 fields", () => {
  const base = `/*---
features: [Array.prototype.at]
flags: []
---*/
`;

  expectCorpusError(
    () => parseFrontmatter("const value = 1;", { sourceName: "missing.js" }),
    "ERR_TEST262_FRONTMATTER_MISSING",
    /missing Test262 YAML frontmatter/,
  );
  expectCorpusError(
    () => parseFrontmatter("/*---\nflags: []\n"),
    "ERR_TEST262_FRONTMATTER",
    /unterminated Test262 frontmatter/,
  );
  expectCorpusError(
    () => parseFrontmatter(`/*---
features: [Array.prototype.at]
flags: [async]
---*/`, {
      knownFeatures: KNOWN_FEATURES,
      knownFlags: ["module"],
    }),
    "ERR_TEST262_UNKNOWN_FLAGS",
    /unknown flags tag/,
  );
  expectCorpusError(
    () => parseFrontmatter(base, {
      knownFeatures: ["syntax"],
    }),
    "ERR_TEST262_UNKNOWN_FEATURES",
    /unknown features tag/,
  );
  expectCorpusError(
    () => parseFrontmatter(`/*---
features: [syntax]
negative: {phase: execution, type: TypeError}
---*/`),
    "ERR_TEST262_FRONTMATTER",
    /negative\.phase/,
  );
  expectCorpusError(
    () => parseFrontmatter(`/*---
features: [syntax]
negative: {phase: runtime, type: TypeError, extra: value}
---*/`),
    "ERR_TEST262_FRONTMATTER",
    /unknown negative field 'extra'/,
  );
  expectCorpusError(
    () => parseFrontmatter(`/*---
features: [syntax]
includes: [../assert.js]
---*/`, { knownHarness: KNOWN_HARNESS }),
    "ERR_TEST262_FRONTMATTER",
    /invalid includes entry/,
  );
  expectCorpusError(
    () => parseFrontmatter(`/*---
features: [syntax]
includes: [propertyHelper.js]
---*/`, { knownHarness: KNOWN_HARNESS }),
    "ERR_TEST262_UNKNOWN_INCLUDE",
    /not declared by the manifest/,
  );
  expectCorpusError(
    () => parseFrontmatter(`/*---
features:
\t- syntax
---*/`),
    "ERR_TEST262_FRONTMATTER",
    /tabs are not allowed/,
  );
  expectCorpusError(
    () => parseFrontmatter(`/*---
features: [syntax
---*/`),
    "ERR_TEST262_FRONTMATTER",
    /unterminated inline array/,
  );
  expectCorpusError(
    () => parseFrontmatter(`/*---
features: [syntax]
flags: [raw, onlyStrict]
---*/`),
    "ERR_TEST262_FRONTMATTER",
    /cannot be combined/,
  );
  expectCorpusError(
    () => parseFrontmatter(`/*---
features: [syntax]
locale: [not a locale]
---*/`),
    "ERR_TEST262_FRONTMATTER",
    /invalid locale entry/,
  );
});

test("frontmatter extraction reports physical line numbers and isolated bodies", () => {
  const source = `// leading
/* block */

/*---
features: []
---*/
body line`;
  const extracted = extractFrontmatter(source, { sourceName: "lines.js" });
  assert.equal(extracted.openingLine, 4);
  assert.equal(extracted.closingLine, 6);
  assert.equal(extracted.startLine, 5);
  assert.equal(extracted.bodyStartLine, 7);
  assert.equal(extracted.body, "body line");
});

test("explicit null does not stand in for absent collection metadata", () => {
  for (const field of ["negative", "flags", "features", "includes", "locale"]) {
    for (const value of ["null", "~"]) {
      expectCorpusError(
        () => parseFrontmatter(`/*---\n${field}: ${value}\n---*/`),
        "ERR_TEST262_FRONTMATTER",
        new RegExp(`'${field}' must be`),
      );
    }
  }
});
