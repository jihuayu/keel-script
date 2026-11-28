# DWU 093: WHATWG URL and URLSearchParams

This suite exercises the standalone URL builtin under `src/builtins/url`.

## Run

```sh
bash tests/dwu/093/run_tests.sh
```

Compiler resolution is:

1. `KEELC`, when set;
2. `$ROOT/build/keelc`;
3. `/Users/jihuayu/code/keel/build/keelc`;
4. `keelc` on `PATH`.

The runner uses a private compiler-cache directory, checks formatting, runs
the vectors normally and under `--sanitize=mem`, verifies whitespace, and
confirms that tests do not modify the scoped worktree.

## Coverage

- Absolute special, hierarchical, and opaque URL parsing.
- Special-scheme default ports, credentials, origins, and serialization.
- Relative resolution including same-scheme references, authority changes,
  query/fragment-only references, and opaque bases.
- WHATWG dot-segment removal, including case-insensitive `%2e` forms.
- IPv4 decimal/octal/hex shorthand and IPv6 canonical compression.
- UTS46-compatible ASCII lowering, fullwidth mapping, and punycode labels.
- Component setters with web-platform silent-failure behavior.
- `URLSearchParams` pair parsing, mutation, duplicate handling, stable UTF-16
  sorting, form encoding, and malformed UTF-8 replacement.
- Live `URL.searchParams` mutation synchronization with `URL.search` and
  `URL.href`.
