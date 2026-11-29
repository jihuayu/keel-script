#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const HARNESS_ROOT = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HARNESS_ROOT, "../..");
const CASE_SCHEMA = "ts-vm-fuzz-case-v1";
const CORPUS_SCHEMA = "ts-vm-fuzz-corpus-v1";
const MAX_REPLAY_MANIFEST_BYTES = 1024 * 1024;
const TARGETS = ["parser", "verifier", "precompile", "vm"];
const HARD_LIMITS = {
  iterations: 10_000,
  maxBytes: 64 * 1024,
  budgetSteps: 5_000_000,
  budgetMs: 30_000,
};
const DEFAULTS = {
  seed: 1n,
  iterations: 8,
  maxBytes: 16 * 1024,
  budgetSteps: 20_000,
  budgetMs: 1_000,
  target: "all",
};

function usage() {
  return `usage: run.mjs [options]
  --seed <u64>              seeded PRNG seed (default ${DEFAULTS.seed})
  --iterations <n>          generated mutations per target (default ${DEFAULTS.iterations})
  --max-bytes <n>           maximum input bytes (default ${DEFAULTS.maxBytes})
  --budget-steps <n>        VM/compile step budget (default ${DEFAULTS.budgetSteps})
  --budget-ms <n>           per-case wall-clock deadline (default ${DEFAULTS.budgetMs})
  --target <${TARGETS.join("|")}|all>
  --out-dir <dir>           failure artifact directory
  --worker <path>           prebuilt worker executable
  --worker-source <path>    worker source built once and supervised directly
  --engine <path>           keelc executable (or KEEL_BIN)
  --sanitize=mem            build and run the worker source with memory sanitization
  --inject-failure=synthetic-stop
                            test hook: preserve a deterministic synthetic failure
  --replay <case-dir>       replay one preserved case and verify its signature
  --help
`;
}

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(2);
}

function parseUnsigned(text, flag, maximum) {
  if (!/^(?:0|[1-9][0-9]*)$/.test(text)) {
    fail(`${flag} must be an unsigned decimal integer`);
  }
  const value = BigInt(text);
  if (value > maximum) {
    fail(`${flag} exceeds the hard limit ${maximum}`);
  }
  return value;
}

function parsePositive(text, flag, maximum) {
  const value = parseUnsigned(text, flag, maximum);
  if (value === 0n) {
    fail(`${flag} must be positive`);
  }
  return Number(value);
}

function parseArgs(argv) {
  const options = {
    seed: DEFAULTS.seed,
    iterations: DEFAULTS.iterations,
    maxBytes: DEFAULTS.maxBytes,
    budgetSteps: DEFAULTS.budgetSteps,
    budgetMs: DEFAULTS.budgetMs,
    target: DEFAULTS.target,
    outDir: path.join(HARNESS_ROOT, "failures"),
    worker: process.env.TS_VM_WORKER ?? "",
    workerSource: "",
    engine: process.env.KEEL_BIN ?? "",
    sanitizer: "none",
    injection: "",
    replay: "",
    help: false,
    seen: new Set(),
  };
  const valueFlags = new Map([
    ["--seed", "seed"],
    ["--iterations", "iterations"],
    ["--max-bytes", "maxBytes"],
    ["--budget-steps", "budgetSteps"],
    ["--budget-ms", "budgetMs"],
    ["--target", "target"],
    ["--out-dir", "outDir"],
    ["--worker", "worker"],
    ["--worker-source", "workerSource"],
    ["--engine", "engine"],
    ["--replay", "replay"],
  ]);
  for (let index = 0; index < argv.length; index += 1) {
    let arg = argv[index];
    let inlineValue = "";
    if (arg.startsWith("--") && arg.includes("=")) {
      const equals = arg.indexOf("=");
      inlineValue = arg.slice(equals + 1);
      arg = arg.slice(0, equals);
    }
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    if (arg === "--sanitize") {
      let value = inlineValue;
      if (value === "") {
        value = argv[index + 1];
        index += 1;
      }
      if (value !== "mem") {
        fail("--sanitize must be --sanitize=mem");
      }
      options.sanitizer = "mem";
      continue;
    }
    if (arg === "--inject-failure") {
      const value = inlineValue || argv[index + 1];
      if (!inlineValue) index += 1;
      if (value !== "synthetic-stop") {
        fail("--inject-failure only supports synthetic-stop");
      }
      options.injection = value;
      continue;
    }
    if (!valueFlags.has(arg)) {
      fail(`unknown argument: ${arg}`);
    }
    if (options.seen.has(arg)) {
      fail(`duplicate argument: ${arg}`);
    }
    options.seen.add(arg);
    const value = inlineValue || argv[index + 1];
    if (value === undefined || value === "") {
      fail(`missing value for ${arg}`);
    }
    if (!inlineValue) index += 1;
    const key = valueFlags.get(arg);
    if (key === "seed") {
      options.seed = parseUnsigned(value, arg, (1n << 64n) - 1n);
    } else if (key === "iterations") {
      options.iterations = Number(
        parseUnsigned(value, arg, BigInt(HARD_LIMITS.iterations)),
      );
    } else if (key === "maxBytes") {
      options.maxBytes = parsePositive(value, arg, HARD_LIMITS.maxBytes);
    } else if (key === "budgetSteps") {
      options.budgetSteps = parsePositive(value, arg, HARD_LIMITS.budgetSteps);
    } else if (key === "budgetMs") {
      options.budgetMs = parsePositive(value, arg, HARD_LIMITS.budgetMs);
    } else if (key === "target") {
      if (value !== "all" && !TARGETS.includes(value)) {
        fail(`unsupported target '${value}'`);
      }
      options.target = value;
    } else {
      options[key] = value;
    }
  }
  if (options.help) return options;
  if (options.replay !== "") {
    for (const flag of ["--seed", "--iterations", "--max-bytes", "--budget-steps", "--budget-ms", "--target"]) {
      if (options.seen.has(flag)) {
        fail(`${flag} cannot be combined with --replay`);
      }
    }
  }
  if (options.sanitizer === "mem" && options.workerSource === "") {
    fail("--sanitize=mem requires --worker-source");
  }
  if (options.workerSource === "") {
    if (options.worker === "") {
      fail("set --worker/TS_VM_WORKER or provide --worker-source");
    }
    options.worker = path.resolve(options.worker);
    if (!isExecutableFile(options.worker)) {
      fail(`worker does not exist or is not executable: ${options.worker}`);
    }
  } else {
    options.workerSource = path.resolve(options.workerSource);
    if (!fs.existsSync(options.workerSource)) {
      fail(`worker source does not exist: ${options.workerSource}`);
    }
    if (options.engine === "") {
      fail("--worker-source requires --engine or KEEL_BIN");
    }
  }
  if (options.engine === "") {
    fail("toolchain identity requires --engine or KEEL_BIN");
  }
  options.engine = resolveExecutable(options.engine);
  options.outDir = path.resolve(options.outDir);
  return options;
}

function isExecutableFile(candidate) {
  try {
    if (!fs.statSync(candidate).isFile()) return false;
    fs.accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveExecutable(candidate) {
  if (candidate.includes(path.sep)) {
    const resolved = path.resolve(candidate);
    if (!isExecutableFile(resolved)) {
      fail(`executable does not exist or is not executable: ${candidate}`);
    }
    return resolved;
  }
  for (const directory of (process.env.PATH ?? "").split(path.delimiter)) {
    if (directory === "") continue;
    const resolved = path.resolve(directory, candidate);
    if (isExecutableFile(resolved)) return resolved;
  }
  fail(`cannot resolve executable: ${candidate}`);
}

function commandText(command, args) {
  const completed = spawnSync(command, args, {
    encoding: "utf8",
    timeout: 5_000,
    maxBuffer: 1024 * 1024,
    env: process.env,
  });
  return completed.status === 0 ? completed.stdout.trim() : "";
}

function findGitRoot(start) {
  let current = start;
  while (true) {
    if (fs.existsSync(path.join(current, ".git"))) return current;
    const parent = path.dirname(current);
    if (parent === current) return "";
    current = parent;
  }
}

function gitValue(root, args) {
  if (root === "") return "unknown";
  return commandText("git", ["-C", root, ...args]) || "unknown";
}

function targetTriple() {
  if (process.env.KEEL_TARGET_TRIPLE) return process.env.KEEL_TARGET_TRIPLE;
  const fromCc = commandText("cc", ["-dumpmachine"]);
  if (fromCc !== "") return fromCc;
  const arch = process.arch === "x64" ? "x86_64" : process.arch;
  const platform = process.platform === "darwin" ? "apple-darwin" : process.platform;
  return `${arch}-${platform}`;
}

function toolchainIdentity(options) {
  const compilerVersion = commandText(options.engine, ["--version"]);
  if (compilerVersion === "") {
    fail(`cannot read compiler version from ${options.engine}`);
  }
  let realEngine = options.engine;
  try {
    realEngine = fs.realpathSync(options.engine);
  } catch {}
  const compilerRoot = findGitRoot(path.dirname(realEngine));
  const compilerCommit =
    process.env.KEEL_GIT_COMMIT ??
    process.env.KEEL_TOOLCHAIN_COMMIT ??
    gitValue(compilerRoot, ["rev-parse", "HEAD"]);
  return {
    compilerVersion,
    compilerCommit,
    compilerPath: realEngine,
    targetTriple: targetTriple(),
    sanitizer: options.sanitizer,
    sanitizerFlags:
      options.sanitizer === "mem" ? ["--sanitize=mem"] : [],
    nodeVersion: process.version,
  };
}

function repoIdentity() {
  return {
    commit: gitValue(REPO_ROOT, ["rev-parse", "HEAD"]),
    branch: gitValue(REPO_ROOT, ["branch", "--show-current"]),
    dirty: gitValue(REPO_ROOT, ["status", "--porcelain"]) !== "",
  };
}

function sha256(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function fileSha256(file) {
  return sha256(fs.readFileSync(file));
}

function readBoundedRegularFile(file, maximum, label) {
  let stat;
  try {
    stat = fs.lstatSync(file);
  } catch (error) {
    fail(`${label} is missing: ${file}: ${error.message}`);
  }
  if (!stat.isFile()) {
    fail(`${label} is not a regular file`);
  }
  if (stat.size > maximum) {
    fail(`${label} exceeds ${maximum} bytes`);
  }
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
  let fd;
  try {
    fd = fs.openSync(file, flags);
  } catch (error) {
    fail(`cannot open ${label}: ${error.message}`);
  }
  try {
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.size !== stat.size) {
      fail(`${label} changed while opening`);
    }
    if (opened.size > maximum) {
      fail(`${label} exceeds ${maximum} bytes`);
    }
    const data = Buffer.alloc(opened.size);
    let offset = 0;
    while (offset < data.length) {
      const read = fs.readSync(fd, data, offset, data.length - offset, null);
      if (read === 0) break;
      offset += read;
    }
    if (offset !== data.length) {
      fail(`${label} was truncated while reading`);
    }
    const extra = Buffer.alloc(1);
    if (fs.readSync(fd, extra, 0, 1, null) !== 0) {
      fail(`${label} changed while reading`);
    }
    return data;
  } finally {
    fs.closeSync(fd);
  }
}

function sourceProjectFingerprint(projectRoot) {
  const hash = crypto.createHash("sha256");
  const visitedDirectories = new Set();
  const pendingRoots = [{ directory: projectRoot, prefix: "" }];
  const visit = (directory, prefix) => {
    let realDirectory;
    try {
      realDirectory = fs.realpathSync(directory);
    } catch {
      return;
    }
    if (visitedDirectories.has(realDirectory)) return;
    visitedDirectories.add(realDirectory);
    const entries = fs.readdirSync(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      const relative = path
        .join(prefix, entry.name)
        .split(path.sep)
        .join("/");
      // Symlinked dependency roots are visited through manifest paths below.
      if (entry.isDirectory()) {
        visit(full, relative);
        continue;
      }
      if (
        relative !== "keel.mod" &&
        relative !== "kovar.mod" &&
        relative !== "keel.lock" &&
        !relative.endsWith("/keel.mod") &&
        !relative.endsWith("/kovar.mod") &&
        !relative.endsWith("/keel.lock") &&
        !relative.endsWith(".keel") &&
        !relative.endsWith(".bmeta")
      ) {
        continue;
      }
      try {
        if (!fs.statSync(full).isFile()) continue;
      } catch {
        continue;
      }
      let content;
      try {
        content = fs.readFileSync(full);
      } catch (error) {
        if (
          entry.isSymbolicLink() &&
          ["EACCES", "EPERM", "ENOENT"].includes(error.code)
        ) {
          continue;
        }
        throw error;
      }
      hash.update(`${relative}\0${content.length}\0`);
      hash.update(content);
      hash.update("\0");
      if (
        path.basename(relative) === "keel.mod" ||
        path.basename(relative) === "kovar.mod"
      ) {
        const pattern = /["']?path["']?\s*:\s*["']([^"']+)["']/g;
        for (const match of content.toString("utf8").matchAll(pattern)) {
          pendingRoots.push({
            directory: path.resolve(path.dirname(full), match[1]),
            prefix: "",
          });
        }
      }
    }
  };
  while (pendingRoots.length > 0) {
    const root = pendingRoots.shift();
    const prefix =
      root.directory === projectRoot
        ? ""
        : path.relative(projectRoot, root.directory).split(path.sep).join("/");
    visit(root.directory, prefix);
  }
  return hash.digest("hex");
}

function makeRng(seed) {
  let state = BigInt.asUintN(64, seed + 0x9e3779b97f4a7c15n);
  function nextU64() {
    state = BigInt.asUintN(64, state + 0x9e3779b97f4a7c15n);
    let value = state;
    value = BigInt.asUintN(64, (value ^ (value >> 30n)) * 0xbf58476d1ce4e5b9n);
    value = BigInt.asUintN(64, (value ^ (value >> 27n)) * 0x94d049bb133111ebn);
    return BigInt.asUintN(64, value ^ (value >> 31n));
  }
  return {
    u64: nextU64,
    below(limit) {
      if (limit <= 0n) return 0n;
      const range = 1n << 64n;
      const cutoff = range - (range % limit);
      while (true) {
        const value = nextU64();
        if (value < cutoff) return value % limit;
      }
    },
    int(limit) {
      return Number(this.below(BigInt(limit)));
    },
    bytes(length) {
      const out = Buffer.alloc(length);
      for (let index = 0; index < length; index += 1) {
        out[index] = Number(this.below(256n));
      }
      return out;
    },
    pick(values) {
      return values[this.int(values.length)];
    },
  };
}

function trimToBytes(buffer, maximum) {
  return buffer.length <= maximum ? buffer : buffer.subarray(0, maximum);
}

function textBuffer(text, maximum) {
  return trimToBytes(Buffer.from(text, "utf8"), maximum);
}

const PARSER_FRAGMENTS = [
  "(",
  ")",
  "{",
  "}",
  "[",
  "]",
  ";",
  ",",
  ":",
  "=>",
  "?.",
  "??",
  "...",
  "interface",
  "type",
  "const",
  "let",
  "function",
  "return",
  "\\uD800",
  "\\uDFFF",
  "😀",
  "\u0301",
  "'",
  "\"",
  "`${",
  "*/",
  "/*",
];

function mutateText(rng, base, maximum) {
  const fragments = base.toString("utf8").split("\n");
  const mode = rng.int(6);
  if (mode === 0 && fragments.length > 0) {
    const line = fragments[rng.int(fragments.length)];
    return textBuffer(line + "\n" + line, maximum);
  }
  if (mode === 1) {
    const text = base.toString("utf8");
    const cut = text.length === 0 ? 0 : rng.int(text.length);
    return textBuffer(text.slice(0, cut), maximum);
  }
  if (mode === 2) {
    let text = base.toString("utf8");
    const insertAt = text.length === 0 ? 0 : rng.int(text.length + 1);
    text =
      text.slice(0, insertAt) +
      rng.pick(PARSER_FRAGMENTS) +
      text.slice(insertAt);
    return textBuffer(text, maximum);
  }
  if (mode === 3) {
    let text = base.toString("utf8");
    const start = text.length === 0 ? 0 : rng.int(text.length);
    const length = 1 + rng.int(Math.min(16, Math.max(1, text.length - start)));
    text = text.slice(0, start) + text.slice(start + length);
    return textBuffer(text, maximum);
  }
  if (mode === 4) {
    return textBuffer(
      `/*${rng.pick(PARSER_FRAGMENTS)}*/ ` + base.toString("utf8"),
      maximum,
    );
  }
  return trimToBytes(Buffer.from(base), maximum);
}

function parserCase(seed, iteration, rng, corpus, maximum) {
  const mode = rng.int(6);
  const depth = 8 + rng.int(96);
  if (mode === 0) {
    return textBuffer(
      "const value: number = " +
        "(".repeat(depth) +
        "1" +
        ")".repeat(depth) +
        "; value;\n",
      maximum,
    );
  }
  if (mode === 1) {
    return textBuffer(
      `type Deep<T> = ${"Array<".repeat(Math.min(depth, 64))}T${">".repeat(
        Math.min(depth, 64),
      )};\n` +
        `const text: string = "\\uD800" + "😀" + "\\uDFFF";\n` +
        "text.length;\n",
      maximum,
    );
  }
  if (mode === 2) {
    return textBuffer(
      "let value = " + "1+".repeat(96) + "1;\n",
      maximum,
    );
  }
  if (mode === 3) {
    const count = Math.max(1, Math.floor(maximum / 8));
    return textBuffer("/*" + "(".repeat(count) + "*/\n", maximum);
  }
  const base = corpus[rng.int(corpus.length)];
  return mutateText(rng, base, maximum);
}

function writeLeInteger(rng, buffer, offset, width) {
  if (offset < 0 || offset + width > buffer.length) return;
  const values = [
    0n,
    1n,
    0x7fn,
    0xffn,
    0x7fffn,
    0xffffn,
    0x7fffffffn,
    0xffffffffn,
    BigInt(buffer.length),
    BigInt(Math.max(0, buffer.length - 1)),
    BigInt(buffer.length + 1),
  ];
  const value = rng.pick(values) & ((1n << BigInt(width * 8)) - 1n);
  for (let index = 0; index < width; index += 1) {
    buffer[offset + index] = Number((value >> BigInt(index * 8)) & 0xffn);
  }
}

function mutateBinary(rng, base, maximum, structural) {
  let data = Buffer.from(base);
  if (data.length === 0) {
    return trimToBytes(Buffer.from([0, 1, 2, 3]), maximum);
  }
  const mode = rng.int(structural ? 8 : 10);
  if (mode === 0) {
    const offset = rng.int(data.length);
    data[offset] ^= 1 << rng.int(8);
  } else if (mode === 1) {
    const width = rng.pick([1, 2, 4, 8]);
    const offset = rng.int(Math.max(1, data.length - width + 1));
    writeLeInteger(rng, data, offset, width);
  } else if (mode === 2) {
    data = data.subarray(0, rng.int(data.length));
  } else if (mode === 3) {
    const extra = Buffer.alloc(1 + rng.int(Math.min(32, maximum)));
    for (let index = 0; index < extra.length; index += 1) {
      extra[index] = rng.int(256);
    }
    data = Buffer.concat([data, extra]);
  } else if (mode === 4) {
    const start = rng.int(data.length);
    const end = start + rng.int(Math.max(1, data.length - start));
    const at = rng.int(data.length + 1);
    data = Buffer.concat([
      data.subarray(0, at),
      data.subarray(start, end),
      data.subarray(at),
    ]);
  } else if (mode === 5) {
    const start = rng.int(data.length);
    const end = start + rng.int(Math.max(1, data.length - start));
    data.fill(rng.int(256), start, end);
  } else if (mode === 6) {
    writeLeInteger(
      rng,
      data,
      rng.int(data.length),
      rng.pick([1, 2, 4, 8]),
    );
  } else if (mode === 7) {
    data = Buffer.concat([Buffer.alloc(rng.int(8)), data]);
  } else if (mode === 8) {
    const offset = rng.int(Math.min(data.length, 32));
    data[offset] = rng.pick([0, 1, 2, 0x4b, 0x80, 0xff]);
  } else {
    const offset = 32 + rng.int(Math.min(Math.max(1, data.length - 32), 120));
    data[offset] = rng.pick([0, 1, 2, 3, 4, 5, 0x10, 0x7f, 0xff]);
  }
  return trimToBytes(data, maximum);
}

function verifierCase(seed, iteration, rng, corpus, maximum) {
  const data = Buffer.from(corpus[rng.int(corpus.length)]);
  if (iteration === 0 && data.length > 32) {
    const entry = 32 + rng.int(5) * 24;
    if (entry + 8 < data.length) {
      writeLeInteger(rng, data, entry + 4, 4);
    }
    return trimToBytes(data, maximum);
  }
  return mutateBinary(rng, data, maximum, true);
}

function precompileCase(seed, iteration, rng, corpus, maximum) {
  const data = Buffer.from(corpus[rng.int(corpus.length)]);
  if (iteration === 0 && data.length > 104) {
    const entry = 32 + rng.int(6) * 12;
    const offset = rng.pick([
      entry,
      entry + 2,
      entry + 4,
      entry + 8,
      rng.int(Math.min(data.length, 104)),
    ]);
    data[offset] = rng.pick([0, 1, 2, 4, 8, 0x10, 0x7f, 0xff]);
    return trimToBytes(data, maximum);
  }
  return mutateBinary(rng, data, maximum, true);
}

function vmCase(seed, iteration, rng, corpus, maximum) {
  const mode = iteration % 7;
  if (mode === 0) {
    const limit = 8 + rng.int(80);
    return textBuffer(
      `let total: number = 0; for (let index = 0; index < ${limit}; index += 1) { total += index; } total;\n`,
      maximum,
    );
  }
  if (mode === 1) {
    const loop = rng.pick([
      "while (true) {}",
      "for (;;) {}",
      "do {} while (true);",
      "let value = 0; while (true) { value += 1; }",
    ]);
    return textBuffer(`${loop}\n`, maximum);
  }
  if (mode === 2) {
    return textBuffer(
      "const values: object[] = []; while (true) { values.push({ value: values.length }); }\n",
      maximum,
    );
  }
  if (mode === 3) {
    return textBuffer(
      "function descend(value: number): number { return value === 0 ? 0 : descend(value - 1) + 1; } descend(512);\n",
      maximum,
    );
  }
  if (mode === 4) {
    return textBuffer(
      rng.pick([
        "const broken: number = ;\n",
        "function broken( { return 1; }\n",
        "const value = `unterminated ${name\n",
        "class { constructor( { } }\n",
      ]),
      maximum,
    );
  }
  if (mode === 5) {
    return textBuffer(
      `interface Box<T> { value: T } const box: Box<number> = { value: ${rng.int(1000)} }; box.value;\n`,
      maximum,
    );
  }
  const base = corpus[rng.int(corpus.length)];
  return mutateText(rng, base, maximum);
}

function parseCaseExtra() {
  return { seedText: "", iteration: 0, expected: null, expectedCode: null, origin: "" };
}

const TARGET_IMPL = {
  parser: {
    generator: parserCase,
    extra: parseCaseExtra,
  },
  verifier: {
    generator: verifierCase,
    extra: parseCaseExtra,
  },
  precompile: {
    generator: precompileCase,
    extra: parseCaseExtra,
  },
  vm: {
    generator: vmCase,
    extra: parseCaseExtra,
  },
};

function selectedTargets(target) {
  return target === "all" ? [...TARGETS] : [target];
}

function loadCorpus(target) {
  const directory = path.join(HARNESS_ROOT, "corpus", target);
  const manifestPath = path.join(directory, "_cases.json");
  if (!fs.existsSync(manifestPath)) {
    fail(`missing corpus manifest: ${manifestPath}`);
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (error) {
    fail(`invalid corpus manifest ${manifestPath}: ${error.message}`);
  }
  if (manifest.schema !== CORPUS_SCHEMA || !Array.isArray(manifest.cases)) {
    fail(`invalid corpus schema in ${manifestPath}`);
  }
  return manifest.cases.map((entry, index) => {
    if (
      typeof entry.file !== "string" ||
      entry.file.includes("/") ||
      entry.file.includes("\\") ||
      !["accept", "reject", "limit"].includes(entry.expected)
    ) {
      fail(`invalid corpus entry ${target}[${index}]`);
    }
    const file = path.join(directory, entry.file);
    if (!fs.existsSync(file)) {
      fail(`missing corpus input: ${file}`);
    }
    const minBudgetSteps = entry.minBudgetSteps ?? 0;
    if (
      !Number.isSafeInteger(minBudgetSteps) ||
      minBudgetSteps < 0 ||
      minBudgetSteps > HARD_LIMITS.budgetSteps
    ) {
      fail(`invalid corpus minBudgetSteps for ${target}[${index}]`);
    }
    return {
      id: `${target}/corpus/${entry.file}`,
      target,
      data: fs.readFileSync(file),
      origin: `corpus:${entry.file}`,
      expected: entry.expected,
      expectedCode: typeof entry.code === "string" ? entry.code : null,
      allowFuelExhausted: entry.allowFuelExhausted === true,
      minBudgetSteps,
      iteration: -1,
      seedText: "",
    };
  });
}

function generateCases(target, options) {
  const corpus = loadCorpus(target);
  const accepted = corpus.filter((entry) => entry.expected === "accept");
  if (accepted.length === 0) {
    fail(`corpus for ${target} needs at least one accepted control`);
  }
  const baselines = accepted.map((entry) => entry.data);
  const cases = corpus.map((entry) => {
    if (options.budgetSteps >= entry.minBudgetSteps) {
      return { ...entry, allowFuelExhausted: false };
    }
    if (entry.allowFuelExhausted) return entry;
    return { ...entry, expected: null, expectedCode: null };
  });
  for (let iteration = 0; iteration < options.iterations; iteration += 1) {
    const rng = makeRng(options.seed ^ (BigInt(iteration + 1) << 32n));
    const impl = TARGET_IMPL[target];
    const data = impl.generator(
      options.seed,
      iteration,
      rng,
      baselines,
      options.maxBytes,
    );
    if (data.length > options.maxBytes) {
      fail(`generated ${target} case exceeds --max-bytes`);
    }
    const extra = impl.extra();
    cases.push({
      id: `${target}/seed/${options.seed.toString()}/${iteration}`,
      target,
      data,
      origin: `seed:${iteration}`,
      expected: null,
      expectedCode: null,
      iteration,
      seedText: options.seed.toString(),
    });
  }
  for (const entry of cases) {
    if (entry.data.length > options.maxBytes) {
      fail(
        `${entry.id} is ${entry.data.length} bytes, exceeding --max-bytes ${options.maxBytes}`,
      );
    }
  }
  return cases;
}

function boundedText(buffer, maximum = 16 * 1024) {
  const text = Buffer.isBuffer(buffer) ? buffer.toString("utf8") : String(buffer ?? "");
  return text.length <= maximum ? text : `${text.slice(0, maximum)}...<truncated>`;
}

function normalizePath(text, runRoot) {
  if (runRoot === "") return text;
  return text.split(runRoot).join("<temp>");
}

function findWorkerProjectRoot(sourceDirectory) {
  let current = sourceDirectory;
  while (true) {
    if (
      fs.existsSync(path.join(current, "keel.mod")) ||
      fs.existsSync(path.join(current, "kovar.mod"))
    ) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) return "";
    current = parent;
  }
}

function buildSourceWorker(options) {
  const sourcePath = fs.realpathSync(options.workerSource);
  const sourceDirectory = fs.statSync(sourcePath).isDirectory()
    ? sourcePath
    : path.dirname(sourcePath);
  const projectRoot = findWorkerProjectRoot(sourceDirectory);
  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), "ts-vm-worker-"));
  const binary = path.join(buildDir, "worker");
  const args = ["build", options.workerSource, "-o", binary];
  // Mach-O debug symbols embed the temporary object path and change the binary digest.
  if (process.platform === "darwin") args.push("--link-lib=-S");
  const completed = spawnSync(
    options.engine,
    args,
    {
      cwd: projectRoot || sourceDirectory,
      env: {
        ...process.env,
        KEEL_SANITIZE_MEM: options.sanitizer === "mem" ? "1" : "",
      },
      encoding: "utf8",
      timeout: 300_000,
      maxBuffer: 4 * 1024 * 1024,
    },
  );
  if (
    completed.error ||
    completed.status !== 0 ||
    !isExecutableFile(binary)
  ) {
    fs.rmSync(buildDir, { recursive: true, force: true });
    const output = `${completed.stdout ?? ""}${completed.stderr ?? ""}`.trim();
    const reason = completed.error?.code ?? `exit ${completed.status}`;
    fail(
      `failed to build worker source (${reason}): ${boundedText(output, 8 * 1024)}`,
    );
  }
  process.on("exit", () => {
    try {
      fs.rmSync(buildDir, { recursive: true, force: true });
    } catch {}
  });
  return { binary, projectRoot };
}

function prepareWorkerRuntime(options) {
  if (options.workerSource === "") {
    return { path: options.worker, mode: "binary" };
  }
  const built = buildSourceWorker(options);
  return { path: built.binary, mode: "source", projectRoot: built.projectRoot };
}

function workerProvenance(options, runtime) {
  let sourceFingerprint = null;
  if (runtime.mode === "source") {
    sourceFingerprint = runtime.projectRoot
      ? sourceProjectFingerprint(runtime.projectRoot)
      : fileSha256(options.workerSource);
  }
  return {
    mode: runtime.mode,
    sanitizer: options.sanitizer,
    sha256: fileSha256(runtime.path),
    sourceFingerprint,
  };
}

function workerInvocation(options) {
  return { command: options.workerRuntime.path, prefix: [] };
}

function executeCase(entry, options, inputPath, runRoot) {
  const invocation = workerInvocation(options);
  const args = [
    ...invocation.prefix,
    entry.target,
    inputPath,
    String(options.budgetSteps),
    String(options.maxBytes),
  ];
  const started = process.hrtime.bigint();
  const completed = spawnSync(invocation.command, args, {
    cwd: runRoot || process.cwd(),
    env: {
      ...process.env,
      KEEL_SANITIZE_MEM: options.sanitizer === "mem" ? "1" : "",
    },
    encoding: "utf8",
    timeout: options.budgetMs,
    maxBuffer: 1024 * 1024,
  });
  const elapsedMs = Number((process.hrtime.bigint() - started) / 1_000_000n);
  const rawStdout = typeof completed.stdout === "string" ? completed.stdout : "";
  const rawStderr = typeof completed.stderr === "string" ? completed.stderr : "";
  const stdout = boundedText(rawStdout);
  const stderr = normalizePath(boundedText(rawStderr), runRoot);
  const stderrFull = normalizePath(rawStderr, runRoot);
  let outcome = null;
  let parseError = "";
  if (completed.status === 0 && !completed.error && rawStdout.trim() !== "") {
    try {
      outcome = JSON.parse(rawStdout.trim());
    } catch (error) {
      parseError = error.message;
    }
  }
  return {
    outcome,
    parseError,
    status: completed.status,
    signal: completed.signal,
    errorCode: completed.error?.code ?? "",
    errorMessage: completed.error?.message ?? "",
    stdout,
    stderr,
    stderrFull,
    elapsedMs,
  };
}

function syntheticFailure(entry, inputHash) {
  const signature = sha256(
    `synthetic-stop|${entry.target}|${inputHash}|${entry.data.length}`,
  );
  return {
    class: "synthetic",
    signature,
    detail: "injected deterministic synthetic-stop failure",
  };
}

function classifyFailure(entry, execution, options) {
  if (execution.errorCode === "ETIMEDOUT") {
    return {
      class: "timeout",
      signature: sha256(`timeout|${entry.target}|${options.budgetMs}`),
      detail: `worker exceeded ${options.budgetMs} ms (elapsed ${execution.elapsedMs} ms)`,
    };
  }
  if (execution.errorCode === "ENOBUFS") {
    return {
      class: "output_limit",
      signature: sha256(`output_limit|${entry.target}`),
      detail: "worker output exceeded the supervisor buffer",
    };
  }
  if (execution.errorCode !== "") {
    return {
      class: "worker_spawn",
      signature: sha256(
        `worker_spawn|${entry.target}|${execution.errorCode}|${execution.errorMessage}`,
      ),
      detail: `${execution.errorCode}: ${execution.errorMessage}`,
    };
  }
  if (execution.signal) {
    return {
      class: "signal",
      signature: sha256(`signal|${entry.target}|${execution.signal}|${execution.stderr}`),
      detail: `worker terminated by ${execution.signal}: ${execution.stderr}`,
    };
  }
  if (execution.status !== 0) {
    return {
      class: "nonzero_exit",
      signature: sha256(
        `nonzero_exit|${entry.target}|${execution.status}|${execution.stderr}`,
      ),
      detail: `worker exited ${execution.status}: ${execution.stderr}`,
    };
  }
  if (execution.outcome === null) {
    return {
      class: "invalid_output",
      signature: sha256(
        `invalid_output|${entry.target}|${execution.parseError}|${execution.stdout}`,
      ),
      detail: `worker output was not valid JSON: ${execution.parseError}`,
    };
  }
  if (execution.outcome.schema !== "ts-vm-fuzz-worker-v1") {
    return {
      class: "invalid_output",
      signature: sha256(`worker_schema|${entry.target}|${execution.outcome.schema}`),
      detail: `unexpected worker schema: ${execution.outcome.schema}`,
    };
  }
  if (execution.outcome.status === "error") {
    return {
      class: "invariant",
      signature: sha256(
        `worker_error|${entry.target}|${execution.outcome.code}|${execution.outcome.detail}`,
      ),
      detail: `${execution.outcome.code}: ${execution.outcome.detail}`,
    };
  }
  if (
    execution.outcome.metrics?.liveBytesDelta !== 0 ||
    execution.outcome.metrics?.liveHandlesDelta !== 0
  ) {
    return {
      class: "leak",
      signature: sha256(
        `leak|${entry.target}|${execution.outcome.metrics?.liveBytesDelta}|${execution.outcome.metrics?.liveHandlesDelta}`,
      ),
      detail: `worker leak audit changed: bytes=${execution.outcome.metrics?.liveBytesDelta} handles=${execution.outcome.metrics?.liveHandlesDelta}`,
    };
  }
  const sanitizerText = execution.stderrFull ?? execution.stderr;
  if (
    /\b(AddressSanitizer|LeakSanitizer|UndefinedBehaviorSanitizer|runtime error:)\b/.test(
      sanitizerText,
    )
  ) {
    return {
      class: "sanitizer",
      signature: sha256(`sanitizer|${entry.target}|${sanitizerText}`),
      detail: sanitizerText,
    };
  }
  if (
    entry.allowFuelExhausted &&
    execution.outcome.status === "limit" &&
    execution.outcome.code === "fuel_exhausted"
  ) {
    return null;
  }
  if (entry.expected !== null && execution.outcome.status !== entry.expected) {
    const expected = entry.allowFuelExhausted
      ? `${entry.expected} or fuel_exhausted`
      : entry.expected;
    return {
      class: "invariant",
      signature: sha256(
        `expected_status|${entry.id}|${entry.expected}|${execution.outcome.status}`,
      ),
      detail: `expected ${expected}, got ${execution.outcome.status}/${execution.outcome.code}`,
    };
  }
  if (
    entry.expectedCode !== null &&
    execution.outcome.code !== entry.expectedCode
  ) {
    return {
      class: "invariant",
      signature: sha256(
        `expected_code|${entry.id}|${entry.expectedCode}|${execution.outcome.code}`,
      ),
      detail: `expected code ${entry.expectedCode}, got ${execution.outcome.code}`,
    };
  }
  return null;
}

function normalizedOutcome(execution) {
  const outcome = execution.outcome;
  return {
    status: outcome.status,
    code: outcome.code,
    metrics: {
      inputBytes: outcome.metrics?.inputBytes ?? 0,
      tokens: outcome.metrics?.tokens ?? 0,
      functions: outcome.metrics?.functions ?? 0,
      constants: outcome.metrics?.constants ?? 0,
      instructions: outcome.metrics?.instructions ?? 0,
      outputBytes: outcome.metrics?.outputBytes ?? 0,
      budgetSteps: outcome.metrics?.budgetSteps ?? 0,
      fuelRemaining: outcome.metrics?.fuelRemaining ?? 0,
      liveBytesDelta: outcome.metrics?.liveBytesDelta ?? 0,
      liveHandlesDelta: outcome.metrics?.liveHandlesDelta ?? 0,
    },
  };
}

function writeFailure(
  entry,
  options,
  input,
  failure,
  execution,
  identity,
  repo,
  worker,
  syntheticFault,
) {
  fs.mkdirSync(options.outDir, { recursive: true });
  const baseName = `${String(entry.seedText || options.seed)}-${entry.target}-${entry.iteration}-${failure.class}`;
  let caseDir = path.join(options.outDir, baseName);
  let suffix = 1;
  while (fs.existsSync(caseDir)) {
    caseDir = path.join(options.outDir, `${baseName}-${suffix}`);
    suffix += 1;
  }
  fs.mkdirSync(caseDir, { recursive: false });
  const inputName = "input.bin";
  fs.writeFileSync(path.join(caseDir, inputName), input);
  const manifest = {
    schema: CASE_SCHEMA,
    caseId: entry.id,
    seed: entry.seedText || options.seed.toString(),
    target: entry.target,
    caseIndex: entry.iteration,
    origin: entry.origin,
    limits: {
      maxBytes: options.maxBytes,
      budgetSteps: options.budgetSteps,
      budgetMs: options.budgetMs,
    },
    input: {
      file: inputName,
      bytes: input.length,
      sha256: sha256(input),
    },
    expected: entry.expected,
    expectedCode: entry.expectedCode,
    ...(entry.allowFuelExhausted ? { allowFuelExhausted: true } : {}),
    actual: execution.outcome ? normalizedOutcome(execution) : null,
    failure: {
      ...failure,
      detail: boundedText(failure.detail, 16 * 1024),
    },
    syntheticFault,
    worker,
    toolchain: identity,
    repo,
  };
  fs.writeFileSync(
    path.join(caseDir, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  return caseDir;
}

function digestLine(hash, entry, execution) {
  hash.update(entry.target);
  hash.update("\0");
  hash.update(entry.id);
  hash.update("\0");
  hash.update(`${sha256(entry.data)}\n`);
  if (execution?.outcome) {
    hash.update(JSON.stringify(normalizedOutcome(execution)));
    hash.update("\n");
  } else {
    hash.update(`failure|${execution?.status}|${execution?.signal}|${execution?.errorCode}\n`);
  }
}

function runGenerated(options, identity, repo, worker) {
  const runRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ts-vm-fuzz-"));
  const digest = crypto.createHash("sha256");
  let failures = 0;
  let total = 0;
  try {
    for (const target of selectedTargets(options.target)) {
      const cases = generateCases(target, options);
      for (const entry of cases) {
        const caseDir = path.join(runRoot, "case");
        fs.mkdirSync(caseDir, { recursive: true });
        const inputPath = path.join(caseDir, "input.bin");
        fs.writeFileSync(inputPath, entry.data);
        const execution = executeCase(entry, options, inputPath, runRoot);
        total += 1;
        let failure = classifyFailure(entry, execution, options);
        let syntheticFault = "";
        if (
          failure === null &&
          options.injection !== "" &&
          entry.iteration === 0 &&
          entry.origin.startsWith("seed:")
        ) {
          syntheticFault = options.injection;
          failure = syntheticFailure(entry, sha256(entry.data));
        }
        if (failure !== null) {
          failures += 1;
          digestLine(digest, entry, execution);
          const saved = writeFailure(
            entry,
            options,
            entry.data,
            failure,
            execution,
            identity,
            repo,
            worker,
            syntheticFault,
          );
          console.log(
            `FAIL ${entry.target} ${entry.iteration} ${failure.class} ${failure.signature} ${saved}`,
          );
          console.log(`RUN_DIGEST sha256:${digest.digest("hex")}`);
          console.log(`SUMMARY cases=${total} failures=${failures}`);
          return 1;
        }
        digestLine(digest, entry, execution);
        console.log(
          `CASE ${entry.target} ${entry.iteration} ${execution.outcome.status} ${execution.outcome.code}`,
        );
      }
    }
    console.log(`RUN_DIGEST sha256:${digest.digest("hex")}`);
    console.log(`SUMMARY cases=${total} failures=${failures}`);
    return failures === 0 ? 0 : 1;
  } finally {
    fs.rmSync(runRoot, { recursive: true, force: true });
  }
}

function replayLimit(value, label, maximum) {
  if (!Number.isSafeInteger(value) || value <= 0 || value > maximum) {
    fail(`replay limit ${label} must be a positive integer <= ${maximum}`);
  }
  return value;
}

function replayLimits(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    fail("replay manifest is missing its resource limits");
  }
  return {
    maxBytes: replayLimit(value.maxBytes, "maxBytes", HARD_LIMITS.maxBytes),
    budgetSteps: replayLimit(
      value.budgetSteps,
      "budgetSteps",
      HARD_LIMITS.budgetSteps,
    ),
    budgetMs: replayLimit(value.budgetMs, "budgetMs", HARD_LIMITS.budgetMs),
  };
}

function validateReplayManifest(manifest, maxInputBytes) {
  if (!TARGETS.includes(manifest.target)) {
    fail(`replay target is unsupported: ${manifest.target}`);
  }
  if (typeof manifest.caseId !== "string" || manifest.caseId === "") {
    fail("replay manifest is missing its case id");
  }
  if (typeof manifest.seed !== "string") {
    fail("replay manifest seed is invalid");
  }
  if (!Number.isSafeInteger(manifest.caseIndex) || manifest.caseIndex < -1) {
    fail("replay manifest case index is invalid");
  }
  if (typeof manifest.origin !== "string") {
    fail("replay manifest origin is invalid");
  }
  if (
    manifest.expected !== null &&
    !["accept", "reject", "limit"].includes(manifest.expected)
  ) {
    fail("replay manifest expected status is invalid");
  }
  if (
    manifest.expectedCode !== null &&
    typeof manifest.expectedCode !== "string"
  ) {
    fail("replay manifest expected code is invalid");
  }
  if (
    manifest.allowFuelExhausted !== undefined &&
    typeof manifest.allowFuelExhausted !== "boolean"
  ) {
    fail("replay manifest fuel exhaustion expectation is invalid");
  }
  const failure = manifest.failure;
  if (
    failure === null ||
    typeof failure !== "object" ||
    Array.isArray(failure) ||
    typeof failure.class !== "string" ||
    failure.class === "" ||
    typeof failure.detail !== "string" ||
    typeof failure.signature !== "string" ||
    !/^[0-9a-f]{64}$/.test(failure.signature)
  ) {
    fail("replay manifest failure record is invalid");
  }
  if (
    manifest.syntheticFault !== undefined &&
    manifest.syntheticFault !== "" &&
    manifest.syntheticFault !== "synthetic-stop"
  ) {
    fail(`unsupported replay synthetic fault: ${manifest.syntheticFault}`);
  }
  if (
    manifest.toolchain === null ||
    typeof manifest.toolchain !== "object" ||
    Array.isArray(manifest.toolchain)
  ) {
    fail("replay manifest is missing its toolchain identity");
  }
  const input = manifest.input;
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    fail("replay manifest is missing its input record");
  }
  if (input.file !== "input.bin") {
    fail("replay input must be the contained file input.bin");
  }
  if (!Number.isSafeInteger(input.bytes) || input.bytes < 0) {
    fail("replay input length is invalid");
  }
  if (input.bytes > maxInputBytes) {
    fail(`replay input exceeds ${maxInputBytes} bytes`);
  }
  if (
    typeof input.sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(input.sha256)
  ) {
    fail("replay input digest is invalid");
  }
}

function readReplayInput(caseDir, record, maxInputBytes) {
  const input = readBoundedRegularFile(
    path.join(caseDir, "input.bin"),
    maxInputBytes,
    "replay input",
  );
  if (input.length !== record.bytes || sha256(input) !== record.sha256) {
    fail("replay input bytes do not match the preserved artifact");
  }
  return input;
}

function readReplay(caseDir) {
  const manifestPath = path.join(caseDir, "manifest.json");
  const manifestBytes = readBoundedRegularFile(
    manifestPath,
    MAX_REPLAY_MANIFEST_BYTES,
    "replay manifest",
  );
  let manifest;
  try {
    manifest = JSON.parse(manifestBytes.toString("utf8"));
  } catch (error) {
    fail(`invalid replay manifest: ${error.message}`);
  }
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) {
    fail("replay manifest is not an object");
  }
  if (manifest.schema !== CASE_SCHEMA) {
    fail(`unsupported replay schema: ${manifest.schema}`);
  }
  const limits = replayLimits(manifest.limits);
  // Older corpus bundles may contain the full fixture with a lower worker limit.
  const corpus = typeof manifest.origin === "string" && manifest.origin.startsWith("corpus:");
  const maxInputBytes = corpus ? HARD_LIMITS.maxBytes : limits.maxBytes;
  validateReplayManifest(manifest, maxInputBytes);
  const input = readReplayInput(caseDir, manifest.input, maxInputBytes);
  return { manifest, input, limits };
}

function identityMismatches(saved, current) {
  const fields = [
    ["compilerVersion", "compiler version"],
    ["compilerCommit", "compiler commit"],
    ["targetTriple", "target triple"],
    ["sanitizer", "sanitizer"],
  ];
  const mismatches = [];
  for (const [field, label] of fields) {
    if (saved[field] !== current[field]) {
      mismatches.push(`${label}: saved=${saved[field]} current=${current[field]}`);
    }
  }
  return mismatches;
}

function workerMismatches(saved, current) {
  if (saved === null || typeof saved !== "object" || Array.isArray(saved)) {
    return ["worker provenance: saved manifest has no worker identity"];
  }
  const mismatches = [];
  if (saved.mode !== current.mode) {
    mismatches.push(`worker mode: saved=${saved.mode} current=${current.mode}`);
    return mismatches;
  }
  if (saved.sanitizer !== current.sanitizer) {
    mismatches.push(
      `worker sanitizer: saved=${saved.sanitizer} current=${current.sanitizer}`,
    );
  }
  if (
    typeof saved.sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(saved.sha256)
  ) {
    mismatches.push("worker binary digest: saved manifest is invalid");
  }
  if (saved.sha256 !== current.sha256) {
    mismatches.push(
      `worker binary: saved=${saved.sha256} current=${current.sha256}`,
    );
  }
  if (current.mode === "source") {
    if (
      typeof saved.sourceFingerprint !== "string" ||
      !/^[0-9a-f]{64}$/.test(saved.sourceFingerprint)
    ) {
      mismatches.push("worker source fingerprint: saved manifest is invalid");
    } else if (saved.sourceFingerprint !== current.sourceFingerprint) {
      mismatches.push(
        `worker source: saved=${saved.sourceFingerprint} current=${current.sourceFingerprint}`,
      );
    }
  } else if (current.mode !== "binary") {
    mismatches.push(`worker mode: unsupported saved mode ${saved.mode}`);
  }
  return mismatches;
}

function runReplay(options, identity, repo, worker) {
  const { manifest, input, limits: savedLimits } = readReplay(options.replay);
  const currentRepo = repo;
  const mismatches = [
    ...identityMismatches(manifest.toolchain, identity),
    ...workerMismatches(manifest.worker, worker),
  ];
  if (manifest.repo?.commit !== currentRepo.commit) {
    mismatches.push(
      `repository commit: saved=${manifest.repo?.commit} current=${currentRepo.commit}`,
    );
  }
  if (mismatches.length > 0) {
    console.error("REPLAY identity mismatches:");
    for (const mismatch of mismatches) console.error(`  ${mismatch}`);
  }
  const limits = { ...options, ...savedLimits };
  const entry = {
    id: manifest.caseId,
    target: manifest.target,
    data: input,
    origin: manifest.origin,
    expected: manifest.expected,
    expectedCode: manifest.expectedCode,
    allowFuelExhausted: manifest.allowFuelExhausted === true,
    iteration: manifest.caseIndex,
    seedText: manifest.seed,
  };
  let execution = null;
  const replayRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ts-vm-replay-"));
  try {
    const replayInput = path.join(replayRoot, "input.bin");
    fs.writeFileSync(replayInput, input);
    execution = executeCase(entry, limits, replayInput, replayRoot);
  } finally {
    fs.rmSync(replayRoot, { recursive: true, force: true });
  }
  let failure = classifyFailure(entry, execution, limits);
  console.log(
    `REPLAY worker executed=true status=${execution.outcome?.status ?? "none"} code=${execution.outcome?.code ?? "none"}`,
  );
  const syntheticFault =
    typeof manifest.syntheticFault === "string" ? manifest.syntheticFault : "";
  if (syntheticFault !== "" && failure === null) {
    failure = syntheticFailure(entry, sha256(input));
  }
  const savedSignature = manifest.failure.signature;
  const replaySignature = failure?.signature ?? "";
  const exact =
    mismatches.length === 0 &&
    failure !== null &&
    failure.class === manifest.failure.class &&
    replaySignature === savedSignature;
  if (failure === null) {
    console.error(
      `REPLAY failure not reproduced: expected ${manifest.failure.class} ${savedSignature}`,
    );
  } else if (replaySignature !== savedSignature) {
    console.error(
      `REPLAY signature mismatch: saved=${savedSignature} replay=${replaySignature}`,
    );
  }
  console.log(
    `REPLAY exact=${exact} case=${manifest.caseId} class=${manifest.failure.class} signature=${savedSignature}`,
  );
  return exact ? 0 : 4;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return 0;
  }
  options.workerRuntime = prepareWorkerRuntime(options);
  const worker = workerProvenance(options, options.workerRuntime);
  const identity = toolchainIdentity(options);
  const repo = repoIdentity();
  if (options.replay !== "") {
    return runReplay(options, identity, repo, worker);
  }
  return runGenerated(options, identity, repo, worker);
}

process.exitCode = main();
