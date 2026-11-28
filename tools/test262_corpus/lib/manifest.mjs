import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  computeCorpusDigest,
  computeHarnessDigest,
  computeShardDigests,
  sha256,
  sortedCasePaths,
} from "./digest.mjs";
import { Test262CorpusError } from "./errors.mjs";
import { parseTest262Case, TEST262_FLAGS } from "./frontmatter.mjs";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_MANIFEST_PATH = path.resolve(
  MODULE_DIR,
  "..",
  "corpus_manifest.json",
);

const MANIFEST_SCHEMA = "kovar.test262-corpus-manifest.v1";
const SHA256_TAG = /^sha256:[0-9a-f]{64}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const COMMIT_SHA = /^[0-9a-f]{40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STANDARD_FLAGS = new Set(TEST262_FLAGS);
// Preserve a leading BOM so re-encoding the decoded source yields the original bytes.
const CASE_DECODER = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function manifestFail(message, {
  manifestPath = null,
  code = "ERR_TEST262_MANIFEST",
} = {}) {
  throw new Test262CorpusError(message, {
    code,
    source: manifestPath,
  });
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireObject(value, field, manifestPath) {
  if (!isObject(value)) {
    manifestFail(`'${field}' must be an object`, { manifestPath });
  }
}

function checkKeys(value, required, optional, field, manifestPath) {
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      manifestFail(`unknown ${field} field '${key}'`, { manifestPath });
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) {
      manifestFail(`missing ${field} field '${key}'`, { manifestPath });
    }
  }
}

function requireString(value, field, manifestPath, {
  pattern = null,
  nonEmpty = true,
} = {}) {
  if (typeof value !== "string" || (nonEmpty && value.trim() === "")) {
    manifestFail(`'${field}' must be a non-empty string`, { manifestPath });
  }
  if (pattern !== null && !pattern.test(value)) {
    manifestFail(`'${field}' has an invalid format`, { manifestPath });
  }
  return value;
}

function requireHttpsUrl(value, field, manifestPath) {
  requireString(value, field, manifestPath);
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    manifestFail(`'${field}' must be an absolute URL`, { manifestPath });
  }
  if (parsed.protocol !== "https:") {
    manifestFail(`'${field}' must use https`, { manifestPath });
  }
  return parsed;
}

function verifyUpstreamUrls(manifest, manifestPath) {
  const { repository, commit } = manifest.upstream;
  const parsed = requireHttpsUrl(repository, "upstream.repository", manifestPath);
  if (repository !== `${parsed.origin}${parsed.pathname}` ||
      parsed.pathname === "/") {
    manifestFail("'upstream.repository' must identify a repository by its HTTPS path", {
      manifestPath,
    });
  }
  requireString(commit, "upstream.commit", manifestPath, { pattern: COMMIT_SHA });
  const base = `${repository.replace(/\/$/, "")}/blob/${commit}`;
  for (const [url, field, upstreamPath] of [
    [manifest.license.url, "license.url", "LICENSE"],
    [manifest.featureCatalog.source, "featureCatalog.source", "features.txt"],
  ]) {
    if (url !== `${base}/${upstreamPath}`) {
      manifestFail(`'${field}' must point to ${upstreamPath} at the declared repository and commit`, {
        manifestPath,
      });
    }
  }
}

function requireRelativePath(value, field, manifestPath, {
  allowParent = false,
  extension = null,
} = {}) {
  requireString(value, field, manifestPath);
  if (value.includes("\\") || value.includes("\0") || path.posix.isAbsolute(value)) {
    manifestFail(`'${field}' must be a POSIX relative path`, { manifestPath });
  }
  const segments = value.split("/");
  if (segments.some((segment) => segment === "" || segment === ".")) {
    manifestFail(`'${field}' contains an empty or current-directory segment`, { manifestPath });
  }
  if (!allowParent && segments.includes("..")) {
    manifestFail(`'${field}' must not escape its base directory`, { manifestPath });
  }
  if (extension !== null && !value.endsWith(extension)) {
    manifestFail(`'${field}' must end with ${extension}`, { manifestPath });
  }
}

function requireStringArray(value, field, manifestPath, {
  sorted = false,
  nonEmpty = false,
} = {}) {
  if (!Array.isArray(value) || (nonEmpty && value.length === 0)) {
    manifestFail(`'${field}' must be ${nonEmpty ? "a non-empty " : "an "}array`, {
      manifestPath,
    });
  }
  const seen = new Set();
  value.forEach((item, index) => {
    if (typeof item !== "string" || item.trim() === "") {
      manifestFail(`'${field}[${index}]' must be a non-empty string`, { manifestPath });
    }
    if (seen.has(item)) {
      manifestFail(`'${field}' contains duplicate entry '${item}'`, { manifestPath });
    }
    seen.add(item);
    if (sorted && index > 0 && compareText(value[index - 1], item) >= 0) {
      manifestFail(`'${field}' must be sorted lexicographically`, { manifestPath });
    }
  });
}

function requireDigest(value, field, manifestPath) {
  requireString(value, field, manifestPath, { pattern: SHA256_TAG });
}

function requireContainedPath(baseDirectory, resolved, field, options) {
  const relative = path.relative(baseDirectory, resolved);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    manifestFail(`'${field}' escapes ${baseDirectory}`, options);
  }
  return relative;
}

function resolveContainedPath(baseDirectory, relativePath, field, options) {
  const resolved = path.resolve(baseDirectory, relativePath);
  const relative = requireContainedPath(baseDirectory, resolved, field, options);
  let current = baseDirectory;
  let realPath;
  try {
    for (const segment of relative.split(path.sep)) {
      current = path.join(current, segment);
      if (fs.lstatSync(current).isSymbolicLink()) {
        manifestFail(`symbolic links are not allowed in '${field}': ${current}`, options);
      }
    }
    realPath = fs.realpathSync(resolved);
  } catch (error) {
    if (error instanceof Test262CorpusError) throw error;
    manifestFail(`cannot resolve '${field}' at ${resolved}: ${error.message}`, options);
  }
  requireContainedPath(baseDirectory, realPath, field, options);
  return realPath;
}

function readPinnedFile(filePath, field, options) {
  let stats;
  try {
    stats = fs.lstatSync(filePath);
  } catch {
    manifestFail(`cannot read ${field} at ${filePath}`, options);
  }
  if (!stats.isFile() || stats.isSymbolicLink()) {
    manifestFail(`${field} must be a regular file: ${filePath}`, options);
  }
  return fs.readFileSync(filePath);
}

export function parseFeatureCatalog(text, {
  sourceName = "features.txt",
} = {}) {
  if (typeof text !== "string") {
    throw new Test262CorpusError("feature catalog must be text", {
      code: "ERR_TEST262_FEATURE_CATALOG",
      source: sourceName,
    });
  }

  const tags = [];
  const seen = new Set();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const tag = line.replace(/\s+#.*$/, "").trim();
    if (/\s/.test(tag)) {
      throw new Test262CorpusError(`invalid feature tag '${tag}'`, {
        code: "ERR_TEST262_FEATURE_CATALOG",
        source: sourceName,
      });
    }
    if (seen.has(tag)) {
      throw new Test262CorpusError(`duplicate feature tag '${tag}'`, {
        code: "ERR_TEST262_FEATURE_CATALOG",
        source: sourceName,
      });
    }
    seen.add(tag);
    tags.push(tag);
  }
  return tags.sort(compareText);
}

export function validateManifest(manifest, {
  manifestPath = null,
} = {}) {
  requireObject(manifest, "manifest", manifestPath);
  checkKeys(
    manifest,
    ["schema", "upstream", "license", "harness", "featureCatalog", "flags", "corpus"],
    ["$schema"],
    "manifest",
    manifestPath,
  );
  if (manifest.schema !== MANIFEST_SCHEMA) {
    manifestFail(`'schema' must be '${MANIFEST_SCHEMA}'`, { manifestPath });
  }
  if (Object.hasOwn(manifest, "$schema")) {
    requireString(manifest.$schema, "$schema", manifestPath);
  }

  requireObject(manifest.upstream, "upstream", manifestPath);
  checkKeys(
    manifest.upstream,
    ["repository", "commit", "ref", "capturedAt"],
    [],
    "upstream",
    manifestPath,
  );
  requireString(manifest.upstream.ref, "upstream.ref", manifestPath);
  requireString(manifest.upstream.capturedAt, "upstream.capturedAt", manifestPath, {
    pattern: DATE,
  });

  requireObject(manifest.license, "license", manifestPath);
  checkKeys(
    manifest.license,
    ["spdx", "copyright", "url", "path", "sha256"],
    [],
    "license",
    manifestPath,
  );
  requireString(manifest.license.spdx, "license.spdx", manifestPath);
  requireString(manifest.license.copyright, "license.copyright", manifestPath);
  requireRelativePath(manifest.license.path, "license.path", manifestPath);
  requireString(manifest.license.sha256, "license.sha256", manifestPath, {
    pattern: SHA256_HEX,
  });

  requireObject(manifest.harness, "harness", manifestPath);
  checkKeys(
    manifest.harness,
    ["root", "standard", "files", "expectedDigest"],
    [],
    "harness",
    manifestPath,
  );
  requireRelativePath(manifest.harness.root, "harness.root", manifestPath);
  requireStringArray(manifest.harness.standard, "harness.standard", manifestPath, {
    sorted: true,
    nonEmpty: true,
  });
  if (!Array.isArray(manifest.harness.files) || manifest.harness.files.length === 0) {
    manifestFail("'harness.files' must be a non-empty array", { manifestPath });
  }
  const harnessPaths = new Set();
  manifest.harness.files.forEach((file, index) => {
    const field = `harness.files[${index}]`;
    requireObject(file, field, manifestPath);
    checkKeys(file, ["path", "sha256", "upstreamPath"], [], field, manifestPath);
    requireRelativePath(file.path, `${field}.path`, manifestPath, { extension: ".js" });
    requireString(file.sha256, `${field}.sha256`, manifestPath, {
      pattern: SHA256_HEX,
    });
    requireRelativePath(
      file.upstreamPath,
      `${field}.upstreamPath`,
      manifestPath,
      { extension: ".js" },
    );
    if (harnessPaths.has(file.path)) {
      manifestFail(`duplicate harness file '${file.path}'`, { manifestPath });
    }
    harnessPaths.add(file.path);
  });
  for (let index = 1; index < manifest.harness.files.length; index += 1) {
    if (compareText(
      manifest.harness.files[index - 1].path,
      manifest.harness.files[index].path,
    ) >= 0) {
      manifestFail("'harness.files' must be sorted by path", { manifestPath });
    }
  }
  for (const standard of manifest.harness.standard) {
    if (!harnessPaths.has(standard)) {
      manifestFail(`standard harness '${standard}' is not declared in harness.files`, {
        manifestPath,
      });
    }
  }
  requireDigest(manifest.harness.expectedDigest, "harness.expectedDigest", manifestPath);

  requireObject(manifest.featureCatalog, "featureCatalog", manifestPath);
  checkKeys(
    manifest.featureCatalog,
    ["source", "path", "sourceSha256", "tags", "extensions"],
    [],
    "featureCatalog",
    manifestPath,
  );
  verifyUpstreamUrls(manifest, manifestPath);
  if (computeHarnessDigest(manifest.harness.files, manifest.upstream) !==
      manifest.harness.expectedDigest) {
    manifestFail("'harness.expectedDigest' does not match the declared upstream pin and files", {
      manifestPath,
      code: "ERR_TEST262_MANIFEST_HARNESS_DIGEST",
    });
  }
  requireRelativePath(manifest.featureCatalog.path, "featureCatalog.path", manifestPath);
  requireString(
    manifest.featureCatalog.sourceSha256,
    "featureCatalog.sourceSha256",
    manifestPath,
    { pattern: SHA256_HEX },
  );
  requireStringArray(manifest.featureCatalog.tags, "featureCatalog.tags", manifestPath, {
    sorted: true,
    nonEmpty: true,
  });
  requireStringArray(
    manifest.featureCatalog.extensions,
    "featureCatalog.extensions",
    manifestPath,
    { sorted: true },
  );
  const officialTags = new Set(manifest.featureCatalog.tags);
  for (const extension of manifest.featureCatalog.extensions) {
    if (officialTags.has(extension)) {
      manifestFail(`extension feature '${extension}' is already an official tag`, {
        manifestPath,
      });
    }
  }

  requireObject(manifest.flags, "flags", manifestPath);
  checkKeys(manifest.flags, ["known", "mutuallyExclusive"], [], "flags", manifestPath);
  requireStringArray(manifest.flags.known, "flags.known", manifestPath, {
    sorted: true,
    nonEmpty: true,
  });
  const knownFlags = new Set(manifest.flags.known);
  for (const flag of STANDARD_FLAGS) {
    if (!knownFlags.has(flag)) {
      manifestFail(`standard Test262 flag '${flag}' is missing from flags.known`, {
        manifestPath,
      });
    }
  }
  if (!Array.isArray(manifest.flags.mutuallyExclusive)) {
    manifestFail("'flags.mutuallyExclusive' must be an array", { manifestPath });
  }
  manifest.flags.mutuallyExclusive.forEach((group, index) => {
    const field = `flags.mutuallyExclusive[${index}]`;
    requireStringArray(group, field, manifestPath, {
      sorted: true,
      nonEmpty: true,
    });
    if (group.length < 2) {
      manifestFail(`'${field}' must contain at least two flags`, { manifestPath });
    }
    for (const flag of group) {
      if (!knownFlags.has(flag)) {
        manifestFail(`'${field}' references unknown flag '${flag}'`, { manifestPath });
      }
    }
  });

  requireObject(manifest.corpus, "corpus", manifestPath);
  checkKeys(
    manifest.corpus,
    [
      "root",
      "includeExtensions",
      "excludeNamePrefixes",
      "excludeNameSuffixes",
      "fixtures",
      "shards",
      "expectedDigest",
    ],
    [],
    "corpus",
    manifestPath,
  );
  requireRelativePath(manifest.corpus.root, "corpus.root", manifestPath, {
    allowParent: true,
  });
  requireStringArray(
    manifest.corpus.includeExtensions,
    "corpus.includeExtensions",
    manifestPath,
    { sorted: true, nonEmpty: true },
  );
  for (const extension of manifest.corpus.includeExtensions) {
    if (!extension.startsWith(".")) {
      manifestFail(`invalid corpus extension '${extension}'`, { manifestPath });
    }
  }
  requireStringArray(
    manifest.corpus.excludeNamePrefixes,
    "corpus.excludeNamePrefixes",
    manifestPath,
    { sorted: true },
  );
  requireStringArray(
    manifest.corpus.excludeNameSuffixes,
    "corpus.excludeNameSuffixes",
    manifestPath,
    { sorted: true },
  );
  if (!Array.isArray(manifest.corpus.fixtures)) {
    manifestFail("'corpus.fixtures' must be an array", { manifestPath });
  }
  manifest.corpus.fixtures.forEach((file, index) => {
    const field = `corpus.fixtures[${index}]`;
    requireObject(file, field, manifestPath);
    checkKeys(file, ["path", "sha256"], [], field, manifestPath);
    requireRelativePath(file.path, `${field}.path`, manifestPath);
    requireString(file.sha256, `${field}.sha256`, manifestPath, { pattern: SHA256_HEX });
    if (index > 0 && compareText(manifest.corpus.fixtures[index - 1].path, file.path) >= 0) {
      manifestFail("'corpus.fixtures' must have unique paths sorted lexicographically", {
        manifestPath,
      });
    }
  });
  if (!Number.isInteger(manifest.corpus.shards) ||
      manifest.corpus.shards < 1 ||
      manifest.corpus.shards > 1024) {
    manifestFail("'corpus.shards' must be an integer between 1 and 1024", {
      manifestPath,
    });
  }
  requireDigest(manifest.corpus.expectedDigest, "corpus.expectedDigest", manifestPath);

  return manifest;
}

export function loadManifest(manifestPath = DEFAULT_MANIFEST_PATH) {
  const absolutePath = path.resolve(manifestPath);
  let source;
  try {
    source = fs.readFileSync(absolutePath, "utf8");
  } catch (error) {
    manifestFail(`cannot read manifest at ${absolutePath}: ${error.message}`, {
      manifestPath: absolutePath,
      code: "ERR_TEST262_MANIFEST_READ",
    });
  }

  let manifest;
  try {
    manifest = JSON.parse(source);
  } catch (error) {
    manifestFail(`invalid manifest JSON: ${error.message}`, {
      manifestPath: absolutePath,
      code: "ERR_TEST262_MANIFEST_JSON",
    });
  }
  return validateManifest(manifest, { manifestPath: absolutePath });
}

export function verifyProvenance(manifest, {
  manifestPath = DEFAULT_MANIFEST_PATH,
} = {}) {
  verifyUpstreamUrls(manifest, manifestPath);
  const baseDirectory = fs.realpathSync(path.dirname(path.resolve(manifestPath)));
  const licenseOptions = { manifestPath, code: "ERR_TEST262_LICENSE_FILE" };
  const catalogOptions = { manifestPath, code: "ERR_TEST262_FEATURE_CATALOG_FILE" };
  const licensePath = resolveContainedPath(
    baseDirectory,
    manifest.license.path,
    "license.path",
    licenseOptions,
  );
  const catalogPath = resolveContainedPath(
    baseDirectory,
    manifest.featureCatalog.path,
    "featureCatalog.path",
    catalogOptions,
  );

  const licenseBytes = readPinnedFile(licensePath, "license", licenseOptions);
  const licenseSha256 = sha256(licenseBytes);
  if (licenseSha256 !== manifest.license.sha256) {
    throw new Test262CorpusError(
      `license digest mismatch: expected ${manifest.license.sha256}, got ${licenseSha256}`,
      {
        code: "ERR_TEST262_LICENSE_DIGEST",
        source: licensePath,
      },
    );
  }

  const catalogBytes = readPinnedFile(catalogPath, "feature catalog", catalogOptions);
  const catalogSha256 = sha256(catalogBytes);
  if (catalogSha256 !== manifest.featureCatalog.sourceSha256) {
    throw new Test262CorpusError(
      `feature catalog digest mismatch: expected ${manifest.featureCatalog.sourceSha256}, got ${catalogSha256}`,
      {
        code: "ERR_TEST262_FEATURE_CATALOG_DIGEST",
        source: catalogPath,
      },
    );
  }
  const catalogTags = parseFeatureCatalog(catalogBytes.toString("utf8"), {
    sourceName: catalogPath,
  });
  if (catalogTags.length !== manifest.featureCatalog.tags.length ||
      catalogTags.some((tag, index) => tag !== manifest.featureCatalog.tags[index])) {
    throw new Test262CorpusError(
      "manifest featureCatalog.tags do not match the pinned features.txt",
      {
        code: "ERR_TEST262_FEATURE_CATALOG_TAGS",
        source: catalogPath,
      },
    );
  }

  return {
    license: {
      path: licensePath,
      sha256: licenseSha256,
    },
    featureCatalog: {
      path: catalogPath,
      sha256: catalogSha256,
      officialTags: catalogTags,
    },
  };
}

export function verifyHarness(manifest, {
  manifestPath = DEFAULT_MANIFEST_PATH,
} = {}) {
  const baseDirectory = fs.realpathSync(path.dirname(path.resolve(manifestPath)));
  const options = { manifestPath, code: "ERR_TEST262_HARNESS_FILE" };
  const harnessRoot = resolveContainedPath(
    baseDirectory,
    manifest.harness.root,
    "harness.root",
    options,
  );

  const files = manifest.harness.files.map((file) => {
    const filePath = resolveContainedPath(
      harnessRoot,
      file.path,
      `harness.files.${file.path}`,
      options,
    );
    const bytes = readPinnedFile(filePath, `harness file '${file.path}'`, options);
    const actualSha256 = sha256(bytes);
    if (actualSha256 !== file.sha256) {
      throw new Test262CorpusError(
        `harness digest mismatch for ${file.path}: expected ${file.sha256}, got ${actualSha256}`,
        {
          code: "ERR_TEST262_HARNESS_DIGEST",
          source: filePath,
        },
      );
    }
    return {
      path: file.path,
      sha256: actualSha256,
      absolutePath: filePath,
      upstreamPath: file.upstreamPath,
    };
  });

  const digest = computeHarnessDigest(files, manifest.upstream);
  if (digest !== manifest.harness.expectedDigest) {
    throw new Test262CorpusError(
      `harness set digest mismatch: expected ${manifest.harness.expectedDigest}, got ${digest}`,
      {
        code: "ERR_TEST262_HARNESS_SET_DIGEST",
        source: harnessRoot,
      },
    );
  }
  return { root: harnessRoot, digest, files };
}

function isExcludedName(name, manifest) {
  return manifest.corpus.excludeNamePrefixes.some((prefix) => name.startsWith(prefix)) ||
    manifest.corpus.excludeNameSuffixes.some((suffix) => name.endsWith(suffix));
}

export function discoverTest262Files(corpusRoot, manifest) {
  let rootStats;
  try {
    rootStats = fs.lstatSync(path.resolve(corpusRoot));
  } catch {
    throw new Test262CorpusError(`corpus directory does not exist: ${corpusRoot}`, {
      code: "ERR_TEST262_CORPUS_ROOT",
      source: corpusRoot,
    });
  }
  if (rootStats.isSymbolicLink()) {
    throw new Test262CorpusError(`symbolic links are not allowed as a corpus root: ${corpusRoot}`, {
      code: "ERR_TEST262_CORPUS_SYMLINK",
      source: corpusRoot,
    });
  }
  if (!rootStats.isDirectory()) {
    throw new Test262CorpusError(`corpus root is not a directory: ${corpusRoot}`, {
      code: "ERR_TEST262_CORPUS_ROOT",
      source: corpusRoot,
    });
  }

  const files = [];
  const fixturePaths = new Set(manifest.corpus.fixtures.map((file) => file.path));
  function walk(directory) {
    const entries = fs.readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => compareText(left.name, right.name));
    for (const entry of entries) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Test262CorpusError(`symbolic links are not allowed in a corpus: ${entryPath}`, {
          code: "ERR_TEST262_CORPUS_SYMLINK",
          source: entryPath,
        });
      }
      if (entry.isDirectory()) {
        if (!isExcludedName(entry.name, manifest)) {
          walk(entryPath);
        }
      } else if (entry.isFile() &&
          !isExcludedName(entry.name, manifest) &&
          manifest.corpus.includeExtensions.some((extension) => entry.name.endsWith(extension)) &&
          !fixturePaths.has(path.relative(corpusRoot, entryPath).split(path.sep).join("/"))) {
        files.push(entryPath);
      }
    }
  }
  walk(corpusRoot);
  return files.sort((left, right) => compareText(
    path.relative(corpusRoot, left).split(path.sep).join("/"),
    path.relative(corpusRoot, right).split(path.sep).join("/"),
  ));
}

function verifyCorpusFixtures(fixtures, corpusRoot, manifestPath) {
  const baseDirectory = fs.realpathSync(corpusRoot);
  const options = { manifestPath, code: "ERR_TEST262_CORPUS_FIXTURE_FILE" };
  return fixtures.map((file) => {
    const field = `corpus fixture '${file.path}'`;
    const filePath = resolveContainedPath(baseDirectory, file.path, field, options);
    const actualSha256 = sha256(readPinnedFile(filePath, field, options));
    if (actualSha256 !== file.sha256) {
      throw new Test262CorpusError(
        `fixture digest mismatch for ${file.path}: expected ${file.sha256}, got ${actualSha256}`,
        { code: "ERR_TEST262_CORPUS_FIXTURE_DIGEST", source: filePath },
      );
    }
    return { path: file.path, sha256: actualSha256 };
  });
}

export function buildCorpus({
  manifest,
  manifestPath = DEFAULT_MANIFEST_PATH,
  corpusDir = null,
}) {
  if (manifest === undefined) {
    manifest = loadManifest(manifestPath);
  }
  validateManifest(manifest, { manifestPath });

  const absoluteManifestPath = path.resolve(manifestPath);
  const corpusRoot = corpusDir === null
    ? path.resolve(path.dirname(absoluteManifestPath), manifest.corpus.root)
    : path.resolve(corpusDir);
  const knownFeatures = [
    ...manifest.featureCatalog.tags,
    ...manifest.featureCatalog.extensions,
  ];
  const knownHarness = manifest.harness.files.map((file) => file.path);
  const files = discoverTest262Files(corpusRoot, manifest);
  const fixtures = verifyCorpusFixtures(manifest.corpus.fixtures, corpusRoot, absoluteManifestPath);
  const cases = sortedCasePaths(files.map((filePath) => {
    const relativePath = path.relative(corpusRoot, filePath).split(path.sep).join("/");
    let bytes;
    try {
      bytes = fs.readFileSync(filePath);
    } catch (error) {
      throw new Test262CorpusError(`cannot read case '${relativePath}': ${error.message}`, {
        code: "ERR_TEST262_CASE_READ",
        source: filePath,
      });
    }
    let source;
    try {
      source = CASE_DECODER.decode(bytes);
    } catch {
      throw new Test262CorpusError(`case '${relativePath}' is not valid UTF-8`, {
        code: "ERR_TEST262_CASE_ENCODING",
        source: filePath,
      });
    }
    const testCase = parseTest262Case(source, {
      relativePath,
      sourceName: relativePath,
      knownFeatures,
      knownFlags: manifest.flags.known,
      mutuallyExclusiveFlags: manifest.flags.mutuallyExclusive,
      knownHarness,
    });
    return {
      ...testCase,
      absolutePath: filePath,
      sourceSha256: sha256(bytes),
    };
  }));

  return {
    corpusRoot,
    files,
    cases,
    fixtures,
    digest: computeCorpusDigest(cases, fixtures),
    shards: computeShardDigests(cases, manifest.corpus.shards),
  };
}

export function loadCorpus({
  manifestPath = DEFAULT_MANIFEST_PATH,
  manifest = undefined,
  corpusDir = null,
  verify = true,
} = {}) {
  const absoluteManifestPath = path.resolve(manifestPath);
  const loadedManifest = manifest === undefined
    ? loadManifest(absoluteManifestPath)
    : validateManifest(manifest, { manifestPath: absoluteManifestPath });

  const provenance = verify
    ? verifyProvenance(loadedManifest, { manifestPath: absoluteManifestPath })
    : null;
  const harness = verify
    ? verifyHarness(loadedManifest, { manifestPath: absoluteManifestPath })
    : null;
  const corpus = buildCorpus({
    manifest: loadedManifest,
    manifestPath: absoluteManifestPath,
    corpusDir,
  });

  if (corpus.digest !== loadedManifest.corpus.expectedDigest) {
    throw new Test262CorpusError(
      `corpus digest mismatch: expected ${loadedManifest.corpus.expectedDigest}, got ${corpus.digest}`,
      {
        code: "ERR_TEST262_CORPUS_DIGEST",
        source: corpus.corpusRoot,
      },
    );
  }

  return {
    manifest: loadedManifest,
    manifestPath: absoluteManifestPath,
    provenance,
    harness,
    ...corpus,
  };
}

export function validateCorpus(options = {}) {
  try {
    return { ok: true, ...loadCorpus(options) };
  } catch (error) {
    return { ok: false, error };
  }
}
