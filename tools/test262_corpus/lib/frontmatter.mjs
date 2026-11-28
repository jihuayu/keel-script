import { Test262CorpusError } from "./errors.mjs";

export const TEST262_FLAGS = Object.freeze([
  "CanBlockIsFalse",
  "CanBlockIsTrue",
  "async",
  "generated",
  "module",
  "noStrict",
  "non-deterministic",
  "onlyStrict",
  "raw",
]);

export const NEGATIVE_PHASES = Object.freeze([
  "parse",
  "resolution",
  "runtime",
]);

const DEFAULT_FLAGS = new Set(TEST262_FLAGS);
const NEGATIVE_KEYS = new Set(["phase", "type"]);
const BCP47_TAG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
const ERROR_NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const KEY_PATTERN = /^([A-Za-z_][A-Za-z0-9_-]*):(.*)$/;

function fail(message, {
  code = "ERR_TEST262_FRONTMATTER",
  source = "<input>",
  line = null,
  column = null,
} = {}) {
  throw new Test262CorpusError(message, { code, source, line, column });
}

function stripCarriageReturn(line) {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}

export function extractFrontmatter(source, {
  sourceName = "<input>",
} = {}) {
  if (typeof source !== "string") {
    fail("frontmatter source must be a string", {
      code: "ERR_TEST262_SOURCE",
      source: sourceName,
    });
  }

  const text = source.startsWith("\uFEFF") ? source.slice(1) : source;
  const lines = text.split("\n");
  let lineIndex = 0;

  while (lineIndex < lines.length) {
    const line = stripCarriageReturn(lines[lineIndex]);
    const trimmed = line.trim();

    if (trimmed === "" || trimmed.startsWith("//")) {
      lineIndex += 1;
      continue;
    }

    if (trimmed.startsWith("/*")) {
      if (trimmed.startsWith("/*---")) {
        if (!/^\/\*---[ \t]*$/.test(trimmed)) {
          fail("malformed Test262 frontmatter opener", {
            source: sourceName,
            line: lineIndex + 1,
          });
        }

        const openingLine = lineIndex + 1;
        lineIndex += 1;
        const yamlLines = [];
        let closed = false;

        while (lineIndex < lines.length) {
          const candidate = stripCarriageReturn(lines[lineIndex]);
          if (/^---\*\/[ \t]*$/.test(candidate)) {
            closed = true;
            break;
          }
          yamlLines.push(candidate);
          lineIndex += 1;
        }

        if (!closed) {
          fail("unterminated Test262 frontmatter", {
            source: sourceName,
            line: openingLine,
          });
        }

        const closingLine = lineIndex + 1;
        return {
          raw: yamlLines.join("\n"),
          yamlLines,
          openingLine,
          closingLine,
          startLine: openingLine + 1,
          bodyStartLine: closingLine + 1,
          body: lines.slice(lineIndex + 1).join("\n"),
        };
      }

      let commentEnd = lineIndex;
      while (commentEnd < lines.length && !lines[commentEnd].includes("*/")) {
        commentEnd += 1;
      }
      if (commentEnd >= lines.length) {
        fail("unterminated comment before Test262 frontmatter", {
          source: sourceName,
          line: lineIndex + 1,
        });
      }

      const commentText = stripCarriageReturn(lines[commentEnd]);
      const trailing = commentText.slice(commentText.indexOf("*/") + 2).trim();
      if (trailing !== "") {
        fail("unexpected source before Test262 frontmatter", {
          source: sourceName,
          line: commentEnd + 1,
        });
      }
      lineIndex = commentEnd + 1;
      continue;
    }

    break;
  }

  fail("missing Test262 YAML frontmatter", {
    code: "ERR_TEST262_FRONTMATTER_MISSING",
    source: sourceName,
    line: Math.min(lineIndex + 1, lines.length),
  });
}

function splitTopLevel(input, line) {
  const parts = [];
  let start = 0;
  let quote = null;
  let depth = 0;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];

    if (quote === "'") {
      if (character === "'") {
        if (input[index + 1] === "'") {
          index += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }

    if (quote === "\"") {
      if (character === "\\") {
        index += 1;
      } else if (character === "\"") {
        quote = null;
      }
      continue;
    }

    if (character === "'" || character === "\"") {
      quote = character;
    } else if (character === "[" || character === "{") {
      depth += 1;
    } else if (character === "]" || character === "}") {
      depth -= 1;
      if (depth < 0) {
        fail("unexpected closing delimiter", { line });
      }
    } else if (character === "," && depth === 0) {
      parts.push(input.slice(start, index));
      start = index + 1;
    }
  }

  if (quote !== null) {
    fail("unterminated quoted scalar", { line });
  }
  if (depth !== 0) {
    fail("unbalanced inline collection", { line });
  }
  parts.push(input.slice(start));
  return parts;
}

function stripInlineComment(value) {
  let quote = null;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];

    if (quote === "'") {
      if (character === "'") {
        if (value[index + 1] === "'") {
          index += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }

    if (quote === "\"") {
      if (character === "\\") {
        index += 1;
      } else if (character === "\"") {
        quote = null;
      }
      continue;
    }

    if (character === "'" || character === "\"") {
      quote = character;
    } else if (character === "#" && (index === 0 || /\s/.test(value[index - 1]))) {
      return value.slice(0, index).trimEnd();
    }
  }

  return value.trimEnd();
}

function parseSingleQuoted(value, line) {
  let result = "";
  for (let index = 1; index < value.length; index += 1) {
    const character = value[index];
    if (character === "'") {
      if (value[index + 1] === "'") {
        result += "'";
        index += 1;
      } else {
        if (index !== value.length - 1) {
          fail("unexpected characters after quoted scalar", { line });
        }
        return result;
      }
    } else {
      result += character;
    }
  }
  fail("unterminated single-quoted scalar", { line });
}

function parseDoubleQuoted(value, line) {
  let result = "";
  const escapes = {
    "\"": "\"",
    "\\": "\\",
    "/": "/",
    "0": "\0",
    "a": "\x07",
    "b": "\b",
    "e": "\x1B",
    "f": "\f",
    "n": "\n",
    "r": "\r",
    "t": "\t",
    "v": "\v",
  };

  for (let index = 1; index < value.length; index += 1) {
    const character = value[index];
    if (character === "\"") {
      if (index !== value.length - 1) {
        fail("unexpected characters after quoted scalar", { line });
      }
      return result;
    }
    if (character !== "\\") {
      result += character;
      continue;
    }

    index += 1;
    if (index >= value.length) {
      fail("unterminated escape sequence", { line });
    }
    const escaped = value[index];
    if (Object.hasOwn(escapes, escaped)) {
      result += escapes[escaped];
      continue;
    }
    if (escaped === "x" || escaped === "u") {
      const width = escaped === "x" ? 2 : 4;
      const digits = value.slice(index + 1, index + 1 + width);
      if (!new RegExp(`^[0-9A-Fa-f]{${width}}$`).test(digits)) {
        fail("invalid hexadecimal escape sequence", { line });
      }
      result += String.fromCodePoint(Number.parseInt(digits, 16));
      index += width;
      continue;
    }
    fail(`unsupported escape sequence \\${escaped}`, { line });
  }
  fail("unterminated double-quoted scalar", { line });
}

function parseScalar(value, line) {
  const trimmed = stripInlineComment(value).trim();
  if (trimmed === "") return "";
  if (trimmed === "null" || trimmed === "~") return null;
  if (trimmed.startsWith("'")) return parseSingleQuoted(trimmed, line);
  if (trimmed.startsWith("\"")) return parseDoubleQuoted(trimmed, line);
  return trimmed;
}

function setOwn(target, key, value, line) {
  if (Object.hasOwn(target, key)) {
    fail(`duplicate frontmatter key '${key}'`, { line });
  }
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: true,
    value,
    writable: true,
  });
}

function findTopLevelColon(value) {
  let quote = null;
  let depth = 0;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (quote === "'") {
      if (character === "'") {
        if (value[index + 1] === "'") {
          index += 1;
        } else {
          quote = null;
        }
      }
    } else if (quote === "\"") {
      if (character === "\\") {
        index += 1;
      } else if (character === "\"") {
        quote = null;
      }
    } else if (character === "'" || character === "\"") {
      quote = character;
    } else if (character === "[" || character === "{") {
      depth += 1;
    } else if (character === "]" || character === "}") {
      depth -= 1;
    } else if (character === ":" && depth === 0) {
      return index;
    }
  }
  return -1;
}

function parseInlineArray(value, line) {
  if (!value.endsWith("]")) {
    fail("unterminated inline array", { line });
  }
  const inner = value.slice(1, -1).trim();
  if (inner === "") return [];

  return splitTopLevel(inner, line).map((item) => {
    if (item.trim() === "") {
      fail("empty inline array item", { line });
    }
    return parseInlineValue(item, line);
  });
}

function parseInlineMap(value, line) {
  if (!value.endsWith("}")) {
    fail("unterminated inline mapping", { line });
  }
  const inner = value.slice(1, -1).trim();
  const result = {};
  if (inner === "") return result;

  for (const item of splitTopLevel(inner, line)) {
    const colon = findTopLevelColon(item);
    if (colon < 0) {
      fail("inline mapping entry is missing ':'", { line });
    }
    const key = item.slice(0, colon).trim();
    const rawValue = item.slice(colon + 1).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key)) {
      fail("invalid inline mapping key", { line });
    }
    if (rawValue === "") {
      fail("inline mapping entry has no value", { line });
    }
    setOwn(result, key, parseInlineValue(rawValue, line), line);
  }
  return result;
}

function parseInlineValue(value, line) {
  const trimmed = stripInlineComment(value).trim();
  if (trimmed.startsWith("[")) return parseInlineArray(trimmed, line);
  if (trimmed.startsWith("{")) return parseInlineMap(trimmed, line);
  return parseScalar(trimmed, line);
}

export function parseYamlSubset(raw, {
  sourceName = "<input>",
  startLine = 1,
} = {}) {
  const infos = raw.split(/\r?\n/).map((text, index) => {
    const indentation = /^[ \t]*/.exec(text)[0];
    if (indentation.includes("\t")) {
      fail("tabs are not allowed for frontmatter indentation", {
        source: sourceName,
        line: startLine + index,
        column: indentation.indexOf("\t") + 1,
      });
    }
    const content = text.slice(indentation.length);
    return {
      content,
      indent: indentation.length,
      line: startLine + index,
      text,
      blank: content.trim() === "",
      comment: content.startsWith("#"),
    };
  });

  function parserFail(message, info) {
    fail(message, {
      source: sourceName,
      line: info?.line ?? startLine,
    });
  }

  function skipIgnorable(index) {
    let cursor = index;
    while (cursor < infos.length && (infos[cursor].blank || infos[cursor].comment)) {
      cursor += 1;
    }
    return cursor;
  }

  function parseKey(info) {
    const match = KEY_PATTERN.exec(info.content);
    if (!match || (match[2] !== "" && !/^[ \t]/.test(match[2]))) {
      parserFail("expected a 'key: value' mapping entry", info);
    }
    return {
      key: match[1],
      value: match[2].trimStart(),
    };
  }

  function parseBlockScalar(index, parentIndent, style, chomp) {
    const blockLines = [];
    let cursor = index;

    while (cursor < infos.length) {
      const info = infos[cursor];
      if (!info.blank && info.indent <= parentIndent) break;
      blockLines.push(info.text);
      cursor += 1;
    }

    const nonBlank = blockLines.filter((line) => line.trim() !== "");
    const contentIndent = nonBlank.length === 0
      ? parentIndent + 1
      : Math.min(...nonBlank.map((line) => /^[ ]*/.exec(line)[0].length));
    const unindented = blockLines.map((line) =>
      line.trim() === "" ? "" : line.slice(contentIndent));
    let result = style === "|"
      ? unindented.join("\n")
      : unindented.reduce((combined, line, lineIndex) => {
        if (lineIndex === 0) return line;
        if (line === "" || unindented[lineIndex - 1] === "") return `${combined}\n${line}`;
        return `${combined} ${line}`;
      }, "");

    if (chomp === "-") {
      result = result.replace(/\n+$/, "");
    } else if (result !== "") {
      result = `${result.replace(/\n+$/, "")}\n`;
    }

    return { value: result, next: cursor };
  }

  let cursor = 0;

  function parseSequence(indent) {
    const result = [];

    while (true) {
      cursor = skipIgnorable(cursor);
      if (cursor >= infos.length) break;
      const info = infos[cursor];
      if (info.indent < indent) break;
      if (info.indent > indent) {
        parserFail("unexpected indentation in sequence", info);
      }
      if (!info.content.startsWith("-")) break;
      if (info.content.length > 1 && !/^[ \t]/.test(info.content[1])) {
        parserFail("sequence items require whitespace after '-'", info);
      }

      const rawItem = info.content.slice(1);
      const item = stripInlineComment(rawItem).trim();
      cursor += 1;

      if (item === "") {
        const next = skipIgnorable(cursor);
        if (next < infos.length && infos[next].indent > indent) {
          const child = parseNode(next);
          result.push(child.value);
          cursor = child.next;
        } else {
          result.push("");
        }
        continue;
      }

      if (findTopLevelColon(item) >= 0 && !item.startsWith("{")) {
        parserFail("mapping entries inside sequences are not supported", info);
      }
      result.push(parseInlineValue(item, info.line));
    }

    return result;
  }

  function parseMapping(indent) {
    const result = {};

    while (true) {
      cursor = skipIgnorable(cursor);
      if (cursor >= infos.length) break;
      const info = infos[cursor];
      if (info.indent < indent) break;
      if (info.indent > indent) {
        parserFail("unexpected indentation in mapping", info);
      }
      if (info.content.startsWith("-")) {
        parserFail("sequence item is not valid in a mapping", info);
      }

      const entry = parseKey(info);
      cursor += 1;
      const rawValue = stripInlineComment(entry.value).trim();
      let value;

      if (rawValue === "") {
        const next = skipIgnorable(cursor);
        if (next < infos.length && infos[next].indent > indent) {
          const child = parseNode(next);
          value = child.value;
          cursor = child.next;
        } else {
          value = "";
        }
      } else if (/^[|>][+-]?$/.test(rawValue)) {
        const block = parseBlockScalar(
          cursor,
          indent,
          rawValue[0],
          rawValue.endsWith("-") ? "-" : rawValue.endsWith("+") ? "+" : "",
        );
        value = block.value;
        cursor = block.next;
      } else {
        value = parseInlineValue(rawValue, info.line);
      }

      setOwn(result, entry.key, value, info.line);
    }

    return result;
  }

  function parseNode(index) {
    const info = infos[index];
    const isSequence = info.content.startsWith("-") &&
      (info.content.length === 1 || /^[ \t]/.test(info.content[1]));
    const value = isSequence ? parseSequence(info.indent) : parseMapping(info.indent);
    return { value, next: cursor };
  }

  const first = skipIgnorable(0);
  if (first >= infos.length) {
    cursor = infos.length;
    return {};
  }
  const node = parseNode(first);
  cursor = skipIgnorable(node.next);
  if (cursor < infos.length) {
    parserFail("unexpected content after frontmatter mapping", infos[cursor]);
  }
  return node.value;
}

function stringList(data, key, {
  known = null,
  sourceName,
  pattern = null,
  allowEmpty = true,
  optional = true,
} = {}) {
  if (!Object.hasOwn(data, key)) {
    if (!optional) {
      fail(`'${key}' is required`, { source: sourceName });
    }
    return [];
  }
  const value = data[key];
  if (!Array.isArray(value)) {
    fail(`'${key}' must be an array`, { source: sourceName });
  }
  if (!allowEmpty && value.length === 0) {
    fail(`'${key}' must not be empty`, { source: sourceName });
  }

  const seen = new Set();
  return value.map((item) => {
    if (typeof item !== "string" || item.trim() === "") {
      fail(`'${key}' entries must be non-empty strings`, { source: sourceName });
    }
    if (seen.has(item)) {
      fail(`'${key}' contains duplicate entry '${item}'`, { source: sourceName });
    }
    if (known !== null && !known.has(item)) {
      fail(`unknown ${key} tag '${item}'`, {
        code: `ERR_TEST262_UNKNOWN_${key.toUpperCase()}`,
        source: sourceName,
      });
    }
    if (pattern !== null && !pattern.test(item)) {
      fail(`invalid ${key} entry '${item}'`, { source: sourceName });
    }
    seen.add(item);
    return item;
  });
}

function normalizeFlags(data, sourceName, knownFlags, mutuallyExclusiveFlags) {
  const flags = stringList(data, "flags", {
    known: knownFlags,
    sourceName,
  });
  const selected = new Set(flags);
  if (selected.has("onlyStrict") && selected.has("noStrict")) {
    fail("'onlyStrict' and 'noStrict' are mutually exclusive", { source: sourceName });
  }
  if (selected.has("raw") && (selected.has("onlyStrict") || selected.has("noStrict"))) {
    fail("'raw' cannot be combined with a strictness flag", { source: sourceName });
  }
  for (const group of mutuallyExclusiveFlags) {
    const conflicts = group.filter((flag) => selected.has(flag));
    if (conflicts.length > 1) {
      fail(`flags ${conflicts.map((flag) => `'${flag}'`).join(", ")} are mutually exclusive`, {
        source: sourceName,
      });
    }
  }
  return flags;
}

function normalizeIncludes(data, sourceName, knownHarness) {
  const includes = stringList(data, "includes", {
    pattern: /^(?!\/)(?!.*\\)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.js$/,
    sourceName,
  });
  if (knownHarness !== null) {
    for (const include of includes) {
      if (!knownHarness.has(include)) {
        fail(`include '${include}' is not declared by the manifest`, {
          code: "ERR_TEST262_UNKNOWN_INCLUDE",
          source: sourceName,
        });
      }
    }
  }
  return includes;
}

function normalizeNegative(data, sourceName) {
  if (!Object.hasOwn(data, "negative")) return null;
  const value = data.negative;
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    fail("'negative' must be a mapping with phase and type", { source: sourceName });
  }

  for (const key of Object.keys(value)) {
    if (!NEGATIVE_KEYS.has(key)) {
      fail(`unknown negative field '${key}'`, { source: sourceName });
    }
  }
  if (typeof value.phase !== "string" || !NEGATIVE_PHASES.includes(value.phase)) {
    fail("negative.phase must be parse, resolution, or runtime", { source: sourceName });
  }
  if (typeof value.type !== "string" || !ERROR_NAME.test(value.type)) {
    fail("negative.type must be an ECMAScript error constructor name", { source: sourceName });
  }

  return { phase: value.phase, type: value.type };
}

export function normalizeCaseMetadata(data, {
  sourceName = "<input>",
  knownFeatures = null,
  knownFlags = DEFAULT_FLAGS,
  mutuallyExclusiveFlags = [],
  knownHarness = null,
} = {}) {
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    fail("frontmatter must be a mapping", { source: sourceName });
  }

  const featureSet = knownFeatures === null ? null
    : knownFeatures instanceof Set ? knownFeatures : new Set(knownFeatures);
  const flagSet = knownFlags === null ? null
    : knownFlags instanceof Set ? knownFlags : new Set(knownFlags);
  const harnessSet = knownHarness === null ? null
    : knownHarness instanceof Set ? knownHarness : new Set(knownHarness);

  const description = data.description ?? "";
  const esid = data.esid ?? "";
  if (typeof description !== "string") {
    fail("'description' must be a string", { source: sourceName });
  }
  if (typeof esid !== "string") {
    fail("'esid' must be a string", { source: sourceName });
  }

  return {
    description,
    esid,
    features: stringList(data, "features", {
      known: featureSet,
      sourceName,
    }),
    flags: normalizeFlags(data, sourceName, flagSet, mutuallyExclusiveFlags),
    includes: normalizeIncludes(data, sourceName, harnessSet),
    negative: normalizeNegative(data, sourceName),
    locale: stringList(data, "locale", {
      pattern: BCP47_TAG,
      sourceName,
    }),
  };
}

export function parseFrontmatter(source, {
  sourceName = "<input>",
  knownFeatures = null,
  knownFlags = DEFAULT_FLAGS,
  mutuallyExclusiveFlags = [],
  knownHarness = null,
} = {}) {
  const extracted = extractFrontmatter(source, { sourceName });
  const data = parseYamlSubset(extracted.raw, {
    sourceName,
    startLine: extracted.startLine,
  });
  const metadata = normalizeCaseMetadata(data, {
    sourceName,
    knownFeatures,
    knownFlags,
    mutuallyExclusiveFlags,
    knownHarness,
  });
  return { ...extracted, data, metadata };
}

export function parseTest262Case(source, {
  relativePath = "<memory>",
  sourceName = relativePath,
  ...options
} = {}) {
  const parsed = parseFrontmatter(source, { sourceName, ...options });
  return {
    path: relativePath,
    source,
    body: parsed.body,
    data: parsed.data,
    ...parsed.metadata,
    frontmatter: {
      openingLine: parsed.openingLine,
      closingLine: parsed.closingLine,
      bodyStartLine: parsed.bodyStartLine,
    },
  };
}
