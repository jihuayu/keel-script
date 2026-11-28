#!/usr/bin/env node

import path from "node:path";
import process from "node:process";

import { filterCases } from "./lib/filter.mjs";
import { DEFAULT_MANIFEST_PATH, loadCorpus } from "./lib/manifest.mjs";

function usage() {
  console.log(`usage: node tools/test262_corpus/cli.mjs <command> [options]

Commands:
  validate                  Verify manifest, provenance, harness, and corpus digests
  list                      List cases after filtering
  digest                    Print corpus and shard digests

Options:
  --manifest <path>         Manifest path (default: tools/test262_corpus/corpus_manifest.json)
  --corpus-dir <path>       Override the manifest corpus root
  --features <a,b>          Include cases with any (or all) of these feature tags
  --flags <a,b>             Require every listed Test262 flag
  --exclude-features <a,b>  Exclude cases with any listed feature tag
  --exclude-flags <a,b>     Exclude cases with any listed flag
  --feature-mode <any|all>  Feature matching mode (default: any)
  --path <substring>        Case-insensitive relative path filter
  --json                    Emit machine-readable output
  --help                    Show this help`);
}

function splitList(value, option) {
  if (value === "") return [];
  const items = value.split(",").map((item) => item.trim());
  if (items.some((item) => item === "")) {
    throw new Error(`${option} contains an empty value`);
  }
  return items;
}

function parseArgs(argv) {
  const options = {
    command: null,
    manifestPath: DEFAULT_MANIFEST_PATH,
    corpusDir: null,
    features: [],
    flags: [],
    excludeFeatures: [],
    excludeFlags: [],
    featureMode: "any",
    pathIncludes: "",
    json: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (raw === "--help" || raw === "-h") {
      options.help = true;
      continue;
    }
    if (raw === "--json") {
      options.json = true;
      continue;
    }
    if (!raw.startsWith("--")) {
      if (options.command !== null) {
        throw new Error(`unexpected argument: ${raw}`);
      }
      options.command = raw;
      continue;
    }

    const [flag, inlineValue] = raw.includes("=")
      ? raw.split(/=(.*)/s, 2)
      : [raw, null];
    const nextValue = () => {
      if (inlineValue !== null) return inlineValue;
      index += 1;
      if (index >= argv.length) throw new Error(`${flag} requires a value`);
      return argv[index];
    };

    if (flag === "--manifest") {
      options.manifestPath = path.resolve(process.cwd(), nextValue());
    } else if (flag === "--corpus-dir") {
      options.corpusDir = path.resolve(process.cwd(), nextValue());
    } else if (flag === "--features") {
      options.features.push(...splitList(nextValue(), flag));
    } else if (flag === "--flags") {
      options.flags.push(...splitList(nextValue(), flag));
    } else if (flag === "--exclude-features") {
      options.excludeFeatures.push(...splitList(nextValue(), flag));
    } else if (flag === "--exclude-flags") {
      options.excludeFlags.push(...splitList(nextValue(), flag));
    } else if (flag === "--feature-mode") {
      options.featureMode = nextValue();
    } else if (flag === "--path") {
      options.pathIncludes = nextValue();
    } else {
      throw new Error(`unknown option: ${flag}`);
    }
  }

  return options;
}

function serializeCase(testCase) {
  return {
    path: testCase.path,
    description: testCase.description,
    esid: testCase.esid,
    features: testCase.features,
    flags: testCase.flags,
    includes: testCase.includes,
    negative: testCase.negative,
    locale: testCase.locale,
    sourceSha256: testCase.sourceSha256,
  };
}

function printValidation(report) {
  console.log(`manifest: ${report.manifestPath}`);
  console.log(`upstream: ${report.manifest.upstream.repository}@${report.manifest.upstream.commit}`);
  console.log(`license: ${report.provenance.license.sha256}`);
  console.log(`feature catalog: ${report.provenance.featureCatalog.sha256}`);
  console.log(`harness: ${report.harness.files.length} files ${report.harness.digest}`);
  console.log(`corpus: ${report.cases.length} cases ${report.digest}`);
  console.log(`corpus fixtures: ${report.fixtures.length} files verified`);
  for (const shard of report.shards) {
    console.log(`shard ${shard.index}: ${shard.count} cases ${shard.digest}`);
  }
}

function main(argv) {
  const options = parseArgs(argv);
  if (options.help || options.command === null) {
    usage();
    return 0;
  }
  if (!["validate", "list", "digest"].includes(options.command)) {
    throw new Error(`unknown command: ${options.command}`);
  }

  const report = loadCorpus({
    manifestPath: options.manifestPath,
    corpusDir: options.corpusDir,
  });

  if (options.command === "validate") {
    if (options.json) {
      console.log(JSON.stringify({
        ok: true,
        manifest: report.manifestPath,
        upstream: report.manifest.upstream,
        license: report.provenance.license,
        featureCatalog: {
          path: report.provenance.featureCatalog.path,
          sha256: report.provenance.featureCatalog.sha256,
          officialTags: report.provenance.featureCatalog.officialTags.length,
          extensionTags: report.manifest.featureCatalog.extensions.length,
        },
        harness: {
          digest: report.harness.digest,
          files: report.harness.files.map((file) => ({
            path: file.path,
            upstreamPath: file.upstreamPath,
            sha256: file.sha256,
          })),
        },
        corpus: {
          root: report.corpusRoot,
          cases: report.cases.length,
          fixtures: report.fixtures,
          digest: report.digest,
          shards: report.shards,
        },
      }, null, 2));
    } else {
      printValidation(report);
    }
    return 0;
  }

  if (options.command === "digest") {
    const output = {
      corpus: report.digest,
      cases: report.cases.length,
      shards: report.shards,
    };
    if (options.json) {
      console.log(JSON.stringify(output, null, 2));
    } else {
      console.log(`corpus ${output.corpus} (${output.cases} cases)`);
      for (const shard of output.shards) {
        console.log(`shard ${shard.index}: ${shard.count} cases ${shard.digest}`);
      }
    }
    return 0;
  }

  const selected = filterCases(report.cases, {
    features: options.features,
    flags: options.flags,
    excludeFeatures: options.excludeFeatures,
    excludeFlags: options.excludeFlags,
    featureMode: options.featureMode,
    pathIncludes: options.pathIncludes,
  });
  if (options.json) {
    console.log(JSON.stringify(selected.map(serializeCase), null, 2));
  } else {
    for (const testCase of selected) {
      console.log(testCase.path);
    }
  }
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  const message = typeof error.format === "function" ? error.format() : error.message;
  console.error(`error: ${message}`);
  process.exitCode = 1;
}
