import { Test262CorpusError } from "./errors.mjs";
import { sortedCasePaths } from "./digest.mjs";

function stringArray(value, name) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || item === "")) {
    throw new Test262CorpusError(`'${name}' must be an array of non-empty strings`, {
      code: "ERR_TEST262_FILTER",
    });
  }
  return value;
}

function caseList(cases, key) {
  if (Array.isArray(cases[key])) return cases[key];
  if (cases.metadata && Array.isArray(cases.metadata[key])) return cases.metadata[key];
  return [];
}

export function filterCases(cases, {
  features = [],
  flags = [],
  excludeFeatures = [],
  excludeFlags = [],
  featureMode = "any",
  pathIncludes = "",
} = {}) {
  const wantedFeatures = stringArray(features, "features");
  const wantedFlags = stringArray(flags, "flags");
  const unwantedFeatures = new Set(stringArray(excludeFeatures, "excludeFeatures"));
  const unwantedFlags = new Set(stringArray(excludeFlags, "excludeFlags"));
  if (featureMode !== "any" && featureMode !== "all") {
    throw new Test262CorpusError("featureMode must be 'any' or 'all'", {
      code: "ERR_TEST262_FILTER",
    });
  }
  if (typeof pathIncludes !== "string") {
    throw new Test262CorpusError("pathIncludes must be a string", {
      code: "ERR_TEST262_FILTER",
    });
  }

  const pathNeedle = pathIncludes.toLowerCase();
  return sortedCasePaths(cases).filter((testCase) => {
    const testFeatures = caseList(testCase, "features");
    const testFlags = caseList(testCase, "flags");
    const casePath = String(testCase.path ?? testCase.relativePath ?? "").toLowerCase();

    if (wantedFeatures.length > 0) {
      const matches = featureMode === "all"
        ? wantedFeatures.every((feature) => testFeatures.includes(feature))
        : wantedFeatures.some((feature) => testFeatures.includes(feature));
      if (!matches) return false;
    }
    if (!wantedFlags.every((flag) => testFlags.includes(flag))) return false;
    if (testFeatures.some((feature) => unwantedFeatures.has(feature))) return false;
    if (testFlags.some((flag) => unwantedFlags.has(flag))) return false;
    if (pathNeedle !== "" && !casePath.includes(pathNeedle)) return false;
    return true;
  });
}

export function filterCasesByFeature(cases, features, {
  mode = "any",
} = {}) {
  return filterCases(cases, { features, featureMode: mode });
}

export function filterCasesByFlags(cases, flags) {
  return filterCases(cases, { flags });
}
