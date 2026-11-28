import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  canonicalJson,
  computeCorpusDigest,
  computeShardDigests,
  createCaseDescriptor,
  shardCorpus,
  sha256,
  sortedCasePaths,
} from "../../../tools/test262_corpus/lib/digest.mjs";
import {
  filterCases,
  filterCasesByFeature,
  filterCasesByFlags,
} from "../../../tools/test262_corpus/lib/filter.mjs";
import { parseTest262Case } from "../../../tools/test262_corpus/lib/frontmatter.mjs";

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

function walkFixtureDirectory(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith("_") || entry.name.startsWith(".")) continue;
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFixtureDirectory(absolutePath));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      files.push(absolutePath);
    }
  }
  return files;
}

function loadFixtureCases() {
  return walkFixtureDirectory(FIXTURE_ROOT)
    .map((absolutePath) => {
      const source = fs.readFileSync(absolutePath, "utf8");
      const relativePath = path.relative(FIXTURE_ROOT, absolutePath).split(path.sep).join("/");
      const testCase = parseTest262Case(source, {
        relativePath,
        knownFeatures: KNOWN_FEATURES,
        knownHarness: KNOWN_HARNESS,
      });
      return {
        ...testCase,
        sourceSha256: sha256(source),
      };
    })
    .sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
}

test("the golden corpus digest is stable across discovery and metadata ordering", () => {
  const cases = loadFixtureCases();
  const jsonPath = "module/data.json";
  const fixtures = [{
    path: jsonPath,
    sha256: sha256(fs.readFileSync(path.join(FIXTURE_ROOT, jsonPath))),
  }];
  assert.equal(cases.length, 6);
  const digest = computeCorpusDigest(cases, fixtures);
  assert.equal(
    digest,
    "sha256:46ba02498767ee369de9305a3f5fd9ee08dc3c9e196409268c8f48e37b589ca4",
  );

  const reversed = [...cases].reverse();
  assert.equal(computeCorpusDigest(reversed, fixtures), digest);

  const reorderedMetadata = cases.map((testCase) => ({
    ...testCase,
    features: [...testCase.features].reverse(),
    flags: [...testCase.flags].reverse(),
    locale: [...testCase.locale].reverse(),
  }));
  assert.equal(computeCorpusDigest(reorderedMetadata, fixtures), digest);
  assert.deepEqual(sortedCasePaths(reversed).map((testCase) => testCase.path),
    cases.map((testCase) => testCase.path));
});

test("corpus digests change for source or case metadata changes and canonical JSON sorts keys", () => {
  const [first] = loadFixtureCases();
  const original = computeCorpusDigest([first]);
  const { sourceSha256: _staleSha256, ...firstWithoutHash } = first;
  const sourceChanged = computeCorpusDigest([{
    ...firstWithoutHash,
    source: `${first.source}\n`,
  }]);
  assert.notEqual(sourceChanged, original);
  assert.throws(
    () => computeCorpusDigest([{ ...first, source: `${first.source}\n` }]),
    (error) => error.code === "ERR_TEST262_CASE_SOURCE",
  );

  const metadataChanged = computeCorpusDigest([{
    ...first,
    features: [...first.features, "Promise"],
  }]);
  assert.notEqual(metadataChanged, original);

  assert.equal(
    canonicalJson({ z: 1, a: { y: 2, b: 3 } }),
    '{"a":{"b":3,"y":2},"z":1}',
  );
  assert.deepEqual(createCaseDescriptor(first).path, first.path);
});

test("shard assignment and shard digests are deterministic and exhaustive", () => {
  const cases = loadFixtureCases();
  assert.deepEqual(
    computeShardDigests(cases, 3),
    [
      {
        index: 0,
        count: 2,
        digest: "sha256:8762aa7b63309a86c7ad97d11dc6fd946112895e701c018cd4c332c950a2972b",
      },
      {
        index: 1,
        count: 2,
        digest: "sha256:bd3d99eb652629616de9d3f7cbaf4463ebc6d6e67c85717411b177a2e7d441f4",
      },
      {
        index: 2,
        count: 2,
        digest: "sha256:b03f1d1626fe2e68c8a1342e30c9e9e71ca5fe639b250f7ac1aa3509bd8d6dfa",
      },
    ],
  );

  const forward = shardCorpus(cases, 3).map((shard) =>
    shard.map((testCase) => testCase.path));
  const backward = shardCorpus([...cases].reverse(), 3).map((shard) =>
    shard.map((testCase) => testCase.path));
  assert.deepEqual(backward, forward);
  assert.deepEqual(
    forward.flat().sort(),
    cases.map((testCase) => testCase.path).sort(),
  );
});

test("feature and flag filters compose without mutating input cases", () => {
  const cases = loadFixtureCases();
  const paths = (selected) => selected.map((testCase) => testCase.path);

  assert.deepEqual(paths(filterCasesByFeature(cases, ["Promise"])), [
    "async/done-callback.js",
  ]);
  assert.deepEqual(
    paths(filterCasesByFeature(cases, ["Promise", "Set.prototype.union"])),
    [
      "async/done-callback.js",
      "feature-gated/set-union.js",
    ],
  );
  assert.deepEqual(
    paths(filterCases(cases, {
      features: ["Promise", "Set.prototype.union"],
      featureMode: "all",
    })),
    [],
  );
  assert.deepEqual(paths(filterCasesByFlags(cases, ["module"])), [
    "module/import-attributes.js",
  ]);
  assert.deepEqual(paths(filterCases(cases, { flags: ["module", "async"] })), []);
  assert.deepEqual(paths(filterCases(cases, { pathIncludes: "ASYNC/" })), [
    "async/done-callback.js",
  ]);
  assert.deepEqual(paths(filterCases(cases, {
    excludeFeatures: ["set-methods"],
    excludeFlags: ["module"],
  })), [
    "async/done-callback.js",
    "negative/parse-error.js",
    "negative/runtime-error.js",
    "positive/array-at.js",
  ]);

  assert.throws(
    () => filterCases(cases, { featureMode: "some" }),
    (error) => error.code === "ERR_TEST262_FILTER",
  );
  assert.throws(
    () => filterCases(cases, { flags: "async" }),
    (error) => error.code === "ERR_TEST262_FILTER",
  );
});
