# DWU 094: ECMAScript Date

Run from the repository root:

```sh
bash tests/dwu/094/run_tests.sh
```

The runner copies `src/builtins/date` into an isolated Keel project, checks
formatting and types, runs the acceptance suite, and repeats it under
`--sanitize=mem`. It verifies that verification leaves the scoped worktree
unchanged.

## API shape

`builtins.date` exposes the ECMA-262 time algorithms with both their standard
names (`TimeClip`, `MakeDay`, `MakeDate`, `YearFromTime`, `WeekDay`, and so
on) and snake-case aliases used by Keel callers.

`Date` stores a clipped time value plus an explicit pinned display zone. This
keeps local getters and setters deterministic instead of reading the host
`TZ`. Important entry points include:

- `Date.from_time`, `Date.from_time_in_zone`, `Date.from_iso`;
- `Date.utc` / `Date.UTC`, `Date.parse`, `Date.parse_in_zone`, and
  `Date.from_local_components`;
- UTC and local getters such as `get_utc_full_year` / `get_full_year`;
- `get_timezone_offset`, which follows `getTimezoneOffset` and reports
  minutes with the opposite sign of the local UTC offset;
- rollover-aware UTC and local setters;
- `to_iso_string`, `to_utc_string`, `to_date_string`, `to_time_string`, and
  `to_json`.

`Clock` is a caller-supplied millisecond clock. `Date.now(clock)` never reads
the wall clock, so tests and hosts control time explicitly.

## Pinned time behavior

- Time values are clipped to the exact inclusive range
  `-8640000000000000..8640000000000000` ms and normalized to positive zero.
- Gregorian conversion is proleptic, with astronomical year zero and the
  full `-271821..275760` Date range.
- `UTC`, `America/New_York`, `Europe/Berlin`, `Asia/Tokyo`, and fixed offsets
  are supported without host timezone discovery.
- New York uses the modeled post-1967 US rule eras, including the 1974/1975
  exceptions and the 2007 rule change. Berlin uses the 1980 introduction and
  the EU rules from 1981 onward. Tokyo is pinned to JST.
- Local gap/fold resolution follows the ECMAScript local-field conversion
  behavior. A spring-forward nonexistent time advances by the gap, and a
  fall-back wall time selects the earlier offset.

## Parsing

The parser accepts the date-only forms `YYYY`, `YYYY-MM`, and `YYYY-MM-DD`,
plus `T` date-times with `HH:mm`, optional `:ss`, optional exactly-three-digit
milliseconds, and `Z` or `±HH:MM`. Expanded years use an explicit sign and six
digits. Impossible dates, time fields, offsets, and fractions are rejected.

Date-only strings are UTC. Date-times without an offset use the explicitly
selected local zone; the convenience `parse_date` entry point pins that zone
to UTC.
