import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { sha256 } from "../../../tools/test262_corpus/lib/digest.mjs";
import { filterCases } from "../../../tools/test262_corpus/lib/filter.mjs";
import {
  DEFAULT_MANIFEST_PATH,
  buildCorpus,
  loadCorpus,
  loadManifest,
  parseFeatureCatalog,
  validateManifest,
  verifyHarness,
  verifyProvenance,
} from "../../../tools/test262_corpus/lib/manifest.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const TOOLS_ROOT = path.join(ROOT, "tools", "test262_corpus");
const FIXTURE_ROOT = path.join(HERE, "fixtures", "corpus");
const CLI = path.join(TOOLS_ROOT, "cli.mjs");
const FIXTURE_CORPUS_DIGEST =
  "sha256:46ba02498767ee369de9305a3f5fd9ee08dc3c9e196409268c8f48e37b589ca4";
const JSON_FIXTURE = {
  path: "module/data.json",
  sha256: "7df4c3a5d2d577e3d08a941a2c77ba83defcee03618320b2e3643854336df3e4",
};

function errorCode(expectedCode) {
  return (error) => {
    assert.equal(error.name, "Test262CorpusError");
    assert.equal(error.code, expectedCode);
    return true;
  };
}

test("the pinned manifest validates provenance, harness, corpus, and shard digests", () => {
  const manifest = loadManifest(DEFAULT_MANIFEST_PATH);
  assert.equal(manifest.upstream.repository, "https://github.com/tc39/test262");
  assert.equal(manifest.upstream.commit, "4e4505c343d64b3c25da2338f2594504b0728594");
  assert.equal(manifest.license.spdx, "BSD-3-Clause");
  assert.equal(manifest.featureCatalog.tags.length, 199);
  assert.equal(manifest.featureCatalog.extensions.length, 72);
  assert.deepEqual(manifest.featureCatalog.tags,
    parseFeatureCatalog(fs.readFileSync(path.join(TOOLS_ROOT, "features.txt"), "utf8")));
  assert.equal(manifest.harness.files.length, 3);

  const provenance = verifyProvenance(manifest, {
    manifestPath: DEFAULT_MANIFEST_PATH,
  });
  assert.equal(
    provenance.license.sha256,
    "4dd9244dfe8197c75348c4b24ab53d29d3b1cfad143ac76b5a3d8942aa354ce0",
  );
  assert.equal(
    provenance.featureCatalog.sha256,
    "2f8dfa3d3ba98ae4618692c30f7c365069fb55d5899add707f50749f648ba039",
  );

  const harness = verifyHarness(manifest, {
    manifestPath: DEFAULT_MANIFEST_PATH,
  });
  assert.equal(
    harness.digest,
    "sha256:2b6502431f49d3386a79d57fd6203da0936fdb0d46d90dd1cc352149bc5e2f89",
  );
  assert.deepEqual(harness.files.map((file) => file.path),
    ["assert.js", "doneprintHandle.js", "sta.js"]);

  const report = loadCorpus();
  assert.equal(report.cases.length, 102);
  const fixturePaths = report.fixtures.map((file) => file.path);
  assert.deepEqual(fixturePaths, [
    "core-ts7/esm/_cycle-a.js",
    "core-ts7/esm/_cycle-b.js",
    "core-ts7/esm/_live-state.js",
    "core-ts7/negative/_resolution-helper.js",
    "es2025/modules/_fixtures/import-attributes.json",
    "es2026/modules/_nested/left/entry.js",
    "es2026/modules/_nested/left/helper.js",
    "es2026/modules/_nested/right/entry.js",
    "es2026/modules/_nested/right/helper.js",
  ]);
  assert.equal(report.cases.some((testCase) => fixturePaths.includes(testCase.path)), false);
  assert.equal(
    report.digest,
    "sha256:7ef8fe25264af0d5e150506071281ce8f084a03ad4d1c2f5af590e43914e97b6",
  );
  assert.equal(report.shards.length, 8);
  assert.equal(
    report.shards.reduce((total, shard) => total + shard.count, 0),
    report.cases.length,
  );
  assert.equal(loadCorpus().digest, report.digest);
});

test("harness tampering and provenance mismatches fail closed", (t) => {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "kovar-test262-manifest-"));
  t.after(() => fs.rmSync(tempDirectory, { recursive: true, force: true }));

  const manifest = structuredClone(loadManifest());
  const tempManifestPath = path.join(tempDirectory, "corpus_manifest.json");
  fs.writeFileSync(tempManifestPath, JSON.stringify(manifest, null, 2));
  fs.cpSync(path.join(TOOLS_ROOT, "harness"), path.join(tempDirectory, "harness"), {
    recursive: true,
  });

  const valid = verifyHarness(manifest, { manifestPath: tempManifestPath });
  assert.equal(valid.digest, manifest.harness.expectedDigest);

  fs.appendFileSync(path.join(tempDirectory, "harness", "assert.js"), "\n// tampered\n");
  assert.throws(
    () => verifyHarness(manifest, { manifestPath: tempManifestPath }),
    errorCode("ERR_TEST262_HARNESS_DIGEST"),
  );

  const tamperedLicense = structuredClone(manifest);
  tamperedLicense.license.sha256 = "0".repeat(64);
  assert.throws(
    () => verifyProvenance(tamperedLicense, { manifestPath: DEFAULT_MANIFEST_PATH }),
    errorCode("ERR_TEST262_LICENSE_DIGEST"),
  );

  const tamperedCatalog = structuredClone(manifest);
  tamperedCatalog.featureCatalog.tags = ["Promise"];
  assert.throws(
    () => verifyProvenance(tamperedCatalog, { manifestPath: DEFAULT_MANIFEST_PATH }),
    errorCode("ERR_TEST262_FEATURE_CATALOG_TAGS"),
  );
});

test("provenance URLs and harness descriptors are tied to the same upstream pin", () => {
  const manifest = structuredClone(loadManifest());
  const originalCommit = manifest.upstream.commit;
  const originalSource = manifest.featureCatalog.source;

  manifest.featureCatalog.source = originalSource.replace("/tc39/", "/another-owner/");
  assert.throws(() => verifyProvenance(manifest), {
    code: "ERR_TEST262_MANIFEST",
    message: /'featureCatalog.source' must point to/,
  });
  manifest.featureCatalog.source = originalSource;

  manifest.upstream.commit = "a".repeat(40);
  assert.throws(() => validateManifest(manifest), {
    code: "ERR_TEST262_MANIFEST",
    message: /'license.url' must point to/,
  });
  manifest.license.url = manifest.license.url.replace(originalCommit, manifest.upstream.commit);
  manifest.featureCatalog.source = originalSource.replace(originalCommit, manifest.upstream.commit);
  assert.throws(() => validateManifest(manifest), errorCode("ERR_TEST262_MANIFEST_HARNESS_DIGEST"));
  assert.throws(() => verifyHarness(manifest), errorCode("ERR_TEST262_HARNESS_SET_DIGEST"));

  const renamedHarness = structuredClone(loadManifest());
  renamedHarness.harness.files[0].upstreamPath = "harness/different.js";
  assert.throws(
    () => validateManifest(renamedHarness),
    errorCode("ERR_TEST262_MANIFEST_HARNESS_DIGEST"),
  );
});

test("malformed and corrupted manifests are rejected before corpus loading", (t) => {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "kovar-test262-corrupt-"));
  t.after(() => fs.rmSync(tempDirectory, { recursive: true, force: true }));

  const malformedPath = path.join(tempDirectory, "malformed.json");
  fs.writeFileSync(malformedPath, "{ definitely not JSON");
  assert.throws(
    () => loadManifest(malformedPath),
    errorCode("ERR_TEST262_MANIFEST_JSON"),
  );

  const unknownFieldPath = path.join(tempDirectory, "unknown-field.json");
  const unknownField = structuredClone(loadManifest());
  unknownField.unexpected = true;
  fs.writeFileSync(unknownFieldPath, JSON.stringify(unknownField));
  assert.throws(
    () => loadManifest(unknownFieldPath),
    errorCode("ERR_TEST262_MANIFEST"),
  );

  const badCommitPath = path.join(tempDirectory, "bad-commit.json");
  const badCommit = structuredClone(loadManifest());
  badCommit.upstream.commit = "not-a-sha";
  fs.writeFileSync(badCommitPath, JSON.stringify(badCommit));
  assert.throws(
    () => loadManifest(badCommitPath),
    errorCode("ERR_TEST262_MANIFEST"),
  );

  const unsortedTags = structuredClone(loadManifest());
  unsortedTags.featureCatalog.tags.reverse();
  fs.writeFileSync(path.join(tempDirectory, "unsorted.json"), JSON.stringify(unsortedTags));
  assert.throws(
    () => loadManifest(path.join(tempDirectory, "unsorted.json")),
    errorCode("ERR_TEST262_MANIFEST"),
  );

  const badHarnessDigest = structuredClone(loadManifest());
  badHarnessDigest.harness.expectedDigest = `sha256:${"0".repeat(64)}`;
  fs.writeFileSync(path.join(tempDirectory, "harness-digest.json"),
    JSON.stringify(badHarnessDigest));
  assert.throws(
    () => loadManifest(path.join(tempDirectory, "harness-digest.json")),
    errorCode("ERR_TEST262_MANIFEST_HARNESS_DIGEST"),
  );

  const badCorpusDigest = structuredClone(loadManifest());
  badCorpusDigest.corpus.expectedDigest = `sha256:${"0".repeat(64)}`;
  assert.throws(
    () => loadCorpus({
      manifest: badCorpusDigest,
      manifestPath: DEFAULT_MANIFEST_PATH,
    }),
    errorCode("ERR_TEST262_CORPUS_DIGEST"),
  );
  assert.throws(
    () => validateManifest({ ...badCorpusDigest, corpus: null }),
    errorCode("ERR_TEST262_MANIFEST"),
  );

  const cli = spawnSync(process.execPath, [
    CLI,
    "validate",
    "--manifest",
    badCommitPath,
  ], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /error:/);
});

test("the golden fixture corpus loads with exclusions and deterministic shards", () => {
  const manifest = structuredClone(loadManifest());
  manifest.corpus.expectedDigest = FIXTURE_CORPUS_DIGEST;
  manifest.corpus.fixtures = [JSON_FIXTURE];
  manifest.corpus.includeExtensions.push(".json");

  const report = loadCorpus({
    manifest,
    manifestPath: DEFAULT_MANIFEST_PATH,
    corpusDir: FIXTURE_ROOT,
  });
  assert.equal(report.corpusRoot, FIXTURE_ROOT);
  assert.equal(report.cases.length, 6);
  assert.deepEqual(report.fixtures, [JSON_FIXTURE]);
  assert.equal(report.digest, FIXTURE_CORPUS_DIGEST);
  assert.equal(report.cases.some((testCase) => testCase.path.includes("_fixtures")), false);
  assert.deepEqual(report.cases.map((testCase) => testCase.path), [
    "async/done-callback.js",
    "feature-gated/set-union.js",
    "module/import-attributes.js",
    "negative/parse-error.js",
    "negative/runtime-error.js",
    "positive/array-at.js",
  ]);
  assert.deepEqual(report.shards.map((shard) => shard.count), [1, 0, 2, 2, 0, 0, 1, 0]);
  assert.equal(report.shards.reduce((total, shard) => total + shard.count, 0), 6);

  const selected = filterCases(report.cases, {
    features: ["Promise", "Set.prototype.union"],
    featureMode: "any",
  });
  assert.deepEqual(selected.map((testCase) => testCase.path), [
    "async/done-callback.js",
    "feature-gated/set-union.js",
  ]);
});

test("missing, modified, or unpinned runtime fixture files invalidate the corpus", (t) => {
  const corpusDir = fs.mkdtempSync(path.join(os.tmpdir(), "kovar-test262-fixtures-"));
  t.after(() => fs.rmSync(corpusDir, { recursive: true, force: true }));
  fs.cpSync(FIXTURE_ROOT, corpusDir, { recursive: true });

  const manifest = structuredClone(loadManifest());
  manifest.corpus.expectedDigest = FIXTURE_CORPUS_DIGEST;
  manifest.corpus.fixtures = [JSON_FIXTURE];
  const options = { manifest, corpusDir };
  const fixturePath = path.join(corpusDir, JSON_FIXTURE.path);

  fs.appendFileSync(fixturePath, "\n");
  assert.throws(() => loadCorpus(options), errorCode("ERR_TEST262_CORPUS_FIXTURE_DIGEST"));
  manifest.corpus.fixtures = [{
    path: JSON_FIXTURE.path,
    sha256: sha256(fs.readFileSync(fixturePath)),
  }];
  assert.throws(() => loadCorpus(options), errorCode("ERR_TEST262_CORPUS_DIGEST"));

  manifest.corpus.fixtures = [];
  assert.throws(() => loadCorpus(options), errorCode("ERR_TEST262_CORPUS_DIGEST"));

  manifest.corpus.fixtures = [JSON_FIXTURE];
  fs.unlinkSync(fixturePath);
  assert.throws(() => loadCorpus(options), errorCode("ERR_TEST262_CORPUS_FIXTURE_FILE"));

  const alias = "_fixtures/linked-module";
  fs.symlinkSync(path.join(FIXTURE_ROOT, "module"), path.join(corpusDir, alias), "dir");
  manifest.corpus.fixtures = [{ ...JSON_FIXTURE, path: `${alias}/data.json` }];
  assert.throws(() => loadCorpus(options), {
    code: "ERR_TEST262_CORPUS_FIXTURE_FILE",
    message: /symbolic links are not allowed/,
  });
});

test("the CLI validates and filters the pinned corpus", () => {
  const validation = spawnSync(process.execPath, [CLI, "validate", "--json"], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 30000,
  });
  assert.ifError(validation.error);
  assert.equal(validation.status, 0, validation.stderr);
  const report = JSON.parse(validation.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.upstream.commit, "4e4505c343d64b3c25da2338f2594504b0728594");
  assert.equal(report.corpus.cases, 102);
  assert.equal(report.corpus.fixtures.length, 9);
  assert.equal(report.harness.files.length, 3);
  assert.equal(report.harness.files[0].upstreamPath, "harness/assert.js");

  const listing = spawnSync(process.execPath, [
    CLI,
    "list",
    "--features",
    "Promise.try",
    "--flags",
    "async",
  ], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 30000,
  });
  assert.ifError(listing.error);
  assert.equal(listing.status, 0, listing.stderr);
  assert.deepEqual(listing.stdout.trim().split(/\r?\n/), [
    "es2025/promise/try-async.js",
    "es2025/promise/try-sync.js",
  ]);
});

test("the corpus loader enforces manifest flag groups", (t) => {
  const corpusDir = fs.mkdtempSync(path.join(os.tmpdir(), "kovar-test262-flags-"));
  t.after(() => fs.rmSync(corpusDir, { recursive: true, force: true }));

  const manifest = structuredClone(loadManifest());
  manifest.corpus.fixtures = [];
  manifest.flags.mutuallyExclusive.push(["async", "generated", "module"]);
  const casePath = path.join(corpusDir, "case.js");
  fs.writeFileSync(casePath, "/*---\nflags: [module]\n---*/\n");
  assert.deepEqual(buildCorpus({ manifest, corpusDir }).cases[0].flags, ["module"]);

  fs.writeFileSync(casePath, "/*---\nflags: [generated, module]\n---*/\n");
  assert.throws(() => buildCorpus({ manifest, corpusDir }), {
    code: "ERR_TEST262_FRONTMATTER",
    message: /'generated', 'module' are mutually exclusive/,
  });
});

test("case hashes cover original bytes and malformed UTF-8 fails before parsing", (t) => {
  const corpusDir = fs.mkdtempSync(path.join(os.tmpdir(), "kovar-test262-encoding-"));
  t.after(() => fs.rmSync(corpusDir, { recursive: true, force: true }));

  const manifest = structuredClone(loadManifest());
  manifest.corpus.fixtures = [];
  const casePath = path.join(corpusDir, "case.js");
  const header = "\uFEFF/*---\r\n---*/\r\n// ";
  const valid = Buffer.from(`${header}\uFFFD\r\n`);
  fs.writeFileSync(casePath, valid);
  const report = buildCorpus({ manifest, corpusDir });
  assert.equal(report.cases[0].sourceSha256, sha256(valid));
  assert.equal(report.cases[0].source, valid.toString("utf8"));

  const invalid = Buffer.concat([Buffer.from(header), Buffer.from([0xff]), Buffer.from("\r\n")]);
  assert.equal(invalid.toString("utf8"), valid.toString("utf8"));
  fs.writeFileSync(casePath, invalid);
  assert.throws(() => buildCorpus({ manifest, corpusDir }), errorCode("ERR_TEST262_CASE_ENCODING"));
});

test("pinned paths reject symlink components even when target bytes match", (t) => {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "kovar-test262-pins-"));
  t.after(() => fs.rmSync(tempDirectory, { recursive: true, force: true }));

  const manifest = structuredClone(loadManifest());
  const manifestPath = path.join(tempDirectory, "corpus_manifest.json");
  fs.symlinkSync(TOOLS_ROOT, path.join(tempDirectory, "external"), "dir");
  manifest.license.path = "external/LICENSE.test262";
  assert.throws(() => verifyProvenance(manifest, { manifestPath }), {
    code: "ERR_TEST262_LICENSE_FILE",
    message: /symbolic links are not allowed/,
  });

  manifest.license.path = "LICENSE.test262";
  fs.copyFileSync(path.join(TOOLS_ROOT, manifest.license.path),
    path.join(tempDirectory, manifest.license.path));
  const catalogDir = path.join(tempDirectory, "catalog");
  fs.mkdirSync(catalogDir);
  fs.copyFileSync(path.join(TOOLS_ROOT, "features.txt"), path.join(catalogDir, "features.txt"));
  fs.symlinkSync(catalogDir, path.join(tempDirectory, "catalog-link"), "dir");
  manifest.featureCatalog.path = "catalog-link/features.txt";
  assert.throws(() => verifyProvenance(manifest, { manifestPath }), {
    code: "ERR_TEST262_FEATURE_CATALOG_FILE",
    message: /symbolic links are not allowed/,
  });

  fs.symlinkSync(path.join(TOOLS_ROOT, "harness"), path.join(tempDirectory, "harness"), "dir");
  assert.throws(() => verifyHarness(manifest, { manifestPath }), {
    code: "ERR_TEST262_HARNESS_FILE",
    message: /symbolic links are not allowed/,
  });
});

test("the CLI rejects a symlink as the corpus override root", (t) => {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "kovar-test262-root-"));
  t.after(() => fs.rmSync(tempDirectory, { recursive: true, force: true }));
  const corpusDir = path.join(tempDirectory, "corpus-link");
  const manifest = loadManifest();
  const originalRoot = path.resolve(TOOLS_ROOT, manifest.corpus.root);
  fs.symlinkSync(originalRoot, corpusDir, "dir");

  const validation = spawnSync(process.execPath, [CLI, "validate", "--corpus-dir", corpusDir], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.ifError(validation.error);
  assert.equal(validation.status, 1);
  assert.match(validation.stderr, /symbolic links are not allowed as a corpus root/);
});
