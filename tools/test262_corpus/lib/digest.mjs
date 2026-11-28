import { createHash } from "node:crypto";
import path from "node:path";

import { Test262CorpusError } from "./errors.mjs";

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function taggedSha256(value) {
  return `sha256:${sha256(value)}`;
}

function canonicalize(value, seen = new Set()) {
  if (value === null || typeof value !== "object") {
    if (typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") {
      throw new TypeError(`cannot canonicalize ${typeof value}`);
    }
    return value;
  }
  if (seen.has(value)) {
    throw new TypeError("cannot canonicalize a cyclic value");
  }
  seen.add(value);

  let result;
  if (Array.isArray(value)) {
    result = value.map((item) => canonicalize(item, seen));
  } else {
    result = {};
    for (const key of Object.keys(value).sort()) {
      Object.defineProperty(result, key, {
        configurable: true,
        enumerable: true,
        value: canonicalize(value[key], seen),
        writable: true,
      });
    }
  }

  seen.delete(value);
  return result;
}

export function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

export function normalizeCorpusPath(relativePath) {
  if (typeof relativePath !== "string" || relativePath.trim() === "") {
    throw new Test262CorpusError("case path must be a non-empty string", {
      code: "ERR_TEST262_CASE_PATH",
    });
  }
  if (path.isAbsolute(relativePath)) {
    throw new Test262CorpusError(`case path must be relative: ${relativePath}`, {
      code: "ERR_TEST262_CASE_PATH",
    });
  }

  const normalized = path.posix.normalize(relativePath.replaceAll("\\", "/"));
  if (normalized === ".." || normalized.startsWith("../")) {
    throw new Test262CorpusError(`case path escapes the corpus root: ${relativePath}`, {
      code: "ERR_TEST262_CASE_PATH",
    });
  }
  return normalized.replace(/^\.\//, "");
}

function sortedMetadataList(value) {
  return [...value].sort();
}

function negativeDescriptor(negative) {
  if (negative === null || negative === undefined) return null;
  return {
    phase: negative.phase,
    type: negative.type,
  };
}

export function createCaseDescriptor(testCase) {
  if (testCase === null || typeof testCase !== "object") {
    throw new TypeError("test case must be an object");
  }
  const descriptorPath = normalizeCorpusPath(testCase.path ?? testCase.relativePath);
  const source = testCase.source;
  const sourceSha256 = typeof source === "string" ? sha256(source) : null;
  const providedSha256 = typeof testCase.sourceSha256 === "string"
    ? testCase.sourceSha256
    : null;
  if (sourceSha256 === null && providedSha256 === null) {
    throw new Test262CorpusError(`case '${descriptorPath}' has no source or sourceSha256`, {
      code: "ERR_TEST262_CASE_SOURCE",
    });
  }
  if (sourceSha256 !== null && providedSha256 !== null && sourceSha256 !== providedSha256) {
    throw new Test262CorpusError(`case '${descriptorPath}' has a stale sourceSha256`, {
      code: "ERR_TEST262_CASE_SOURCE",
    });
  }

  const features = testCase.features ?? [];
  const flags = testCase.flags ?? [];
  const includes = testCase.includes ?? [];
  const locale = testCase.locale ?? [];
  for (const [name, items] of Object.entries({ features, flags, includes, locale })) {
    if (!Array.isArray(items) || items.some((item) => typeof item !== "string")) {
      throw new Test262CorpusError(`case '${descriptorPath}' has invalid ${name}`, {
        code: "ERR_TEST262_CASE_METADATA",
      });
    }
  }

  return {
    schema: "kovar.test262.case.v1",
    path: descriptorPath,
    sourceSha256: providedSha256 ?? sourceSha256,
    description: testCase.description ?? "",
    esid: testCase.esid ?? "",
    features: sortedMetadataList(features),
    flags: sortedMetadataList(flags),
    includes: [...includes],
    negative: negativeDescriptor(testCase.negative),
    locale: sortedMetadataList(locale),
  };
}

export function sortedCasePaths(cases) {
  return [...cases].sort((left, right) => {
    const leftPath = normalizeCorpusPath(left.path ?? left.relativePath);
    const rightPath = normalizeCorpusPath(right.path ?? right.relativePath);
    return leftPath < rightPath ? -1 : leftPath > rightPath ? 1 : 0;
  });
}

export function computeCorpusDigest(cases, fixtures = []) {
  const descriptors = sortedCasePaths(cases).map(createCaseDescriptor);
  const input = {
    schema: fixtures.length === 0 ? "kovar.test262.corpus.v1" : "kovar.test262.corpus.v2",
    cases: descriptors,
  };
  if (fixtures.length !== 0) {
    input.fixtures = sortedCasePaths(fixtures).map((file) => ({
      path: normalizeCorpusPath(file.path),
      sha256: file.sha256,
    }));
  }
  return taggedSha256(canonicalJson(input));
}

export function computeHarnessDigest(files, { repository, commit }) {
  const normalized = files.map((file) => {
    if (typeof file.path !== "string" || typeof file.upstreamPath !== "string" ||
        !/^[0-9a-f]{64}$/.test(file.sha256)) {
      throw new Test262CorpusError(
        "harness digest entries require local and upstream paths and SHA-256",
        { code: "ERR_TEST262_HARNESS_DESCRIPTOR" },
      );
    }
    return {
      path: normalizeCorpusPath(file.path),
      upstreamPath: normalizeCorpusPath(file.upstreamPath),
      sha256: file.sha256,
    };
  }).sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);

  return taggedSha256(canonicalJson({
    schema: "kovar.test262.harness.v2",
    repository,
    commit,
    files: normalized,
  }));
}

export function shardCountForCases(cases, requestedShards) {
  if (requestedShards === undefined || requestedShards === null) {
    return Math.max(1, Math.min(64, cases.length || 1));
  }
  if (!Number.isInteger(requestedShards) || requestedShards < 1 || requestedShards > 1024) {
    throw new Test262CorpusError("shard count must be an integer between 1 and 1024", {
      code: "ERR_TEST262_SHARD_COUNT",
    });
  }
  return requestedShards;
}

export function shardCorpus(cases, shardCount = undefined) {
  const count = shardCountForCases(cases, shardCount);
  const shards = Array.from({ length: count }, () => []);
  for (const testCase of sortedCasePaths(cases)) {
    const casePath = normalizeCorpusPath(testCase.path ?? testCase.relativePath);
    const bucket = Number(BigInt(`0x${sha256(casePath).slice(0, 12)}`) % BigInt(count));
    shards[bucket].push(testCase);
  }
  return shards;
}

export function computeShardDigests(cases, shardCount = undefined) {
  const shards = shardCorpus(cases, shardCount);
  return shards.map((shard, index) => ({
    index,
    count: shard.length,
    digest: taggedSha256(canonicalJson({
      schema: "kovar.test262.shard.v1",
      index,
      total: shards.length,
      cases: shard.map(createCaseDescriptor),
    })),
  }));
}
