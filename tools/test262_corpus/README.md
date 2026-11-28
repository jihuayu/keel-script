# Test262 Corpus Manifest

This directory pins the Test262 inputs used by the deterministic corpus
loader. It is intentionally self-contained: validation performs no network
access and executes no corpus code.

## Pinned Inputs

- `corpus_manifest.json` records the upstream `tc39/test262` commit, license,
  feature-tag catalog, standard harness files, runtime fixtures, discovery
  rules, shard count, and the expected digest of the curated corpus in
  `tests/test262/cases`.
- `harness/assert.js`, `harness/sta.js`, and `harness/doneprintHandle.js` are
  the unmodified upstream harness files at that commit.
- `features.txt` and `LICENSE.test262` are byte-identical copies of the
  upstream metadata and license.
- `corpus_manifest.schema.json` documents the manifest shape. The loader
  applies the stricter semantic checks described below.

Every file digest in the manifest is SHA-256. The harness digest binds the
local and upstream paths and byte digests to the upstream repository and
commit. The license and feature catalog URLs must point to their respective
files at that commit. The corpus digest covers sorted case descriptors containing
the POSIX relative path, source digest, normalized frontmatter, and negative
expectation. It also covers the sorted paths and byte digests of runtime
dependencies declared in `corpus.fixtures`. Fixture files are verified
separately and omitted from case lists and shard assignment. Feature, flag,
and locale ordering are normalized for the digest. The loader preserves
`includes` order because it is execution-significant.

Shard assignment is stable for a fixed shard count. Each case is assigned by
the first 48 bits of `SHA-256(relativePath)` modulo the shard count, then each
shard is independently hashed. Adding a case therefore does not reshuffle
unrelated case assignments.

## Validation

```bash
node tools/test262_corpus/cli.mjs validate
node tools/test262_corpus/cli.mjs digest --json
```

Validation fails on malformed or unknown manifest fields, non-HTTPS upstream
metadata, duplicate or unsorted catalogs, unsafe paths, missing files, harness
or license digest drift, unknown feature/flag/include values, invalid
frontmatter, symlinks in the corpus, or a corpus digest mismatch.

To inspect the golden acceptance corpus against its independently pinned
digest, use the test suite:

```bash
node --test tests/dwu/017/*.test.mjs
```

## Filtering

```bash
node tools/test262_corpus/cli.mjs list \
  --features Promise.try,Promise.withResolvers \
  --flags async \
  --feature-mode any
```

Feature filters match any requested tag by default; `--feature-mode all`
requires every requested tag. Flag filters require every listed flag.
Exclusions apply after inclusion, and `--path` performs a case-insensitive
substring match on the corpus-relative path.

All commands accept `--manifest <path>` and `--corpus-dir <path>`. The latter
is primarily useful for validation tests: the overriding corpus must still
match `corpus.expectedDigest`, so silently accepting an edited corpus is not
possible.

## Programmatic Use

```js
import { loadCorpus } from "./tools/test262_corpus/lib/manifest.mjs";
import { filterCases } from "./tools/test262_corpus/lib/filter.mjs";

const report = loadCorpus();
const negativeCases = filterCases(report.cases, {
  pathIncludes: "negative/",
});

console.log(report.digest, negativeCases.map((testCase) => testCase.path));
```

The loader exports `parseFrontmatter`, `parseTest262Case`, `loadManifest`,
`verifyProvenance`, `verifyHarness`, `buildCorpus`, `loadCorpus`,
`validateCorpus`, `computeCorpusDigest`, `computeShardDigests`, and the filter
helpers from the modules under `lib/`.

Manifest digests are deliberately not auto-updated. Any provenance or corpus
change must be reviewed and the expected digests updated in the same commit.
