# KBC1 wire-format acceptance

Run the isolated suite from the repository root:

```bash
KOVAR_BIN=/path/to/kovar ./tests/dwu/018/run.sh
```

Pass `--sanitize=mem` to run the acceptance binary with memory sanitization.

The runner creates a temporary Kovar project, copies the new wire-format
package and tests into it, and leaves the repository untouched.

Coverage includes:

- exact golden binary and hexadecimal fixtures;
- deterministic encode/decode/re-encode round trips;
- SHA-256 plus URI source identity;
- every possible truncation length of the golden fixture;
- post-allocation truncation cleanup, allocation-failure recovery, encoded-size
  and hexadecimal preflight checks, and large constant round trips;
- bad magic, version, header, directory, alignment, overlap, padding,
  trailing-data, UTF-8, URI, constant, float, function, and code corruption;
- declared stack/locals/constants/instructions/recursion/memory limits; and
- decoder policy caps plus encoder-side validation.
