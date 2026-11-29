# TypeScript VM fuzz harness

Seeded, replayable differential fuzzing for the TypeScript frontend, bytecode
verifier, precompiler artifact decoder, and bounded JavaScript/TypeScript VM.

## Run

```bash
KEEL_BIN=/Users/jihuayu/code/keel/build/keelc bash fuzz/ts_vm/run_tests.sh
```

Each acceptance run keeps its logs and failure bundles in a unique
`<timestamp>-<id>/` subdirectory of `fuzz/ts_vm/failures/`. Set
`TS_VM_ARTIFACTS_DIR` to choose a different parent directory. The script
prints each captured log before returning.

The TypeScript runtime is stored as legacy multi-file `.kova` packages. The
test script uses `prepare_project.py` to fold those packages into an isolated
Keel project, checks and builds `worker.keel`, then runs the acceptance matrix:

- two identical seeded runs with byte-for-byte identical logs and digests
- every checked-in corpus entry plus seeded mutations for every target
- every corpus entry under `--sanitize=mem`
- a deterministic synthetic failure with input, seed, limits, toolchain
  identity, and replay-signature preservation

The local `keel.mod`, `x/`, and `src/` API mirrors let the direct
`keelc check fuzz/ts_vm/worker.keel` command resolve the worker imports without
the folded project. The acceptance script still checks and builds the worker
against the real runtime, verifier, and precompiler sources.

## Direct harness use

Build `worker.keel` inside the prepared project, then run:

```bash
KEEL_BIN=/path/to/keelc node fuzz/ts_vm/run.mjs \
  --seed 136 \
  --iterations 12 \
  --max-bytes 16384 \
  --budget-steps 20000 \
  --budget-ms 5000 \
  --target all \
  --worker /path/to/worker \
  --out-dir /tmp/ts-vm-failures
```

Targets are `parser`, `verifier`, `precompile`, `vm`, and `all`. The parser
target covers lexing, parsing, type stripping, and compilation; the verifier
target decodes and checks KBC1; the precompile target decodes and checks KPB1;
the VM target executes with fuel, object, call-depth, arena, byte, and
wall-clock limits.

Every failure is written as a directory containing `input.bin` and
`manifest.json`. The manifest records the exact seed, target, case index,
limits, failure class/signature, worker mode plus binary SHA-256, compiler
version/commit, effective host target triple, sanitizer mode, and the separate
repository commit. `--worker-source` accepts both a Keel project entrypoint
and a standalone `.keel` file. The runner builds the worker once and supervises
the binary directly. It fingerprints either the standalone file or the project
sources, including symlinked files and reachable path dependencies.

```bash
KEEL_BIN=/path/to/keelc node fuzz/ts_vm/run.mjs \
  --replay /tmp/ts-vm-failures/<case> \
  --worker /path/to/worker
```

Replay requires a contained regular `input.bin`, validates the saved limits
against the hard caps, and verifies worker, toolchain, and repository
provenance before reporting `REPLAY exact=true`. The worker always runs
before any recorded synthetic fault is applied, and a synthetic marker is
only recorded when injection actually occurred. Replay reads up to 1 MiB from
a regular `manifest.json`. Runs require `--max-bytes` to cover every selected
corpus fixture. Older corpus bundles can still replay with their saved worker
limit when the preserved input fits the hard byte cap.

## Bounds

The runner rejects limits above these hard caps before generating cases:

| Option | Hard cap |
| --- | ---: |
| `--iterations` | 10000 |
| `--max-bytes` | 65536 |
| `--budget-steps` | 5000000 |
| `--budget-ms` | 30000 |

Corpus is deterministic and ordered by each target's `_cases.json`; mutations
use a fixed SplitMix64 PRNG. Run digests hash each ordered input hash with its
normalized outcome and exclude elapsed time, PIDs, and temporary paths.
