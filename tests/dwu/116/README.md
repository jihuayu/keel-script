# DWU 116 Temporal acceptance

Run from the repository root:

```sh
bash tests/dwu/116/run_tests.sh
```

Set `KEELC` to select a compiler, or use `keelc` from `PATH`.  The runner
copies the implementation and tests into an isolated Keel project, checks
formatting, compiles the suite, and runs it both normally and with
`--sanitize=mem`.

Coverage includes:

- canonical ISO parsing and serialization at zero and nine fractional digits;
- negative and expanded positive years;
- rejection of ten fractional digits, malformed offsets, non-ISO calendars,
  unknown critical annotations, and unpinned time-zone years;
- leap-second clamping;
- New York and Berlin spring-forward gaps and fall-back folds under
  `compatible`, `earlier`, `later`, and `reject`;
- UTC, Tokyo, Shanghai, and fixed-offset zones;
- leap-year and month-end `constrain` versus `reject` arithmetic;
- exact `i128` epoch nanoseconds at the maximum supported instant;
- zoned add/subtract/until/since and duration totals/rounding across 23-hour
  and 25-hour local days.
