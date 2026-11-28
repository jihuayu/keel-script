# Temporal scope

`builtins.temporal` implements a deliberately pinned subset of the TC39
Temporal proposal.  The module is self-contained: it does not read the host
clock, the host `TZ` environment variable, or a host time-zone database.

## Calendar

- Only the ISO 8601 calendar is accepted.  The canonical identifier is
  `iso8601`; calendar annotations with any other value are rejected.
- Instants span 100,000,000 days on either side of the Unix epoch.
  Plain dates span `-271821-04-19` through `+275760-09-13`, inclusive.
  Plain date-times span the same dates, beginning one nanosecond after
  midnight on the first day and ending at the last nanosecond of the final day.
- Expanded years use a sign and at least six digits when formatted.  Four-digit
  unsigned years are used for 0000 through 9999.

## Time-zone data

The pinned database is a small, reviewable subset of IANA tzdb 2024a.  It is
not a host-zone lookup and does not fall through to `/usr/share/zoneinfo`.

| Identifier | Pin |
| --- | --- |
| `UTC`, `Etc/UTC`, `GMT`, `Z` | fixed offset `+00:00` |
| `America/New_York` | US rules for 1987-2037: second Sunday in March 07:00 UTC through first Sunday in November 06:00 UTC (2007-2037), first Sunday in April through last Sunday in October (1987-2006) |
| `Europe/Berlin` | EU rules for 1996-2037: last Sunday in March 01:00 UTC through last Sunday in October 01:00 UTC |
| `Asia/Tokyo` | fixed offset `+09:00` |
| `Asia/Shanghai` | fixed offset `+08:00` |
| `+HH:MM`, `-HH:MM` | fixed offset in the inclusive range `-23:59` through `+23:59`; optional `:SS` is accepted |

An IANA operation outside the pinned transition years returns
`ZoneRuleOutOfRange`; the implementation never silently substitutes a modern
rule for a historical date.  Fixed-offset zones and `UTC` work throughout the
supported date range.

## Strings and arithmetic

- ISO date, time, date-time, duration, offset, and annotation syntax is parsed
  before value construction.  Fractional seconds accept one through nine
  digits; ten or more digits are rejected.  Canonical output trims trailing
  zeroes and omits the fraction when it is zero.
- A leap-second spelling (`:60`) clamps to `:59` as required by Temporal.
- Epoch nanoseconds are stored as signed `i128`, covering
  `-8640000000000000000000` through `+8640000000000000000000`.  No conversion
  goes through `f64`.
- Calendar overflow is explicit: `constrain` clamps to the last valid day of a
  month, while `reject` reports `InvalidDate`.
- Local time disambiguation supports `compatible`, `earlier`, `later`, and
  `reject`.  `compatible` chooses the later instant in a spring-forward gap and
  the earlier instant in a fall-back fold.
- `ZonedDateTime` date units advance by local calendar arithmetic followed by
  zone resolution.  Time units advance by exact elapsed nanoseconds.
  `Duration.total` and `Duration.round` accept a zone-relative start when a
  calendar unit or a DST-length day is involved.

## Deliberately out of scope

Non-ISO calendars, host-zone discovery, TZif parsing, sub-minute historical
offsets, political transition changes after the pinned years, and the complete
set of IANA identifiers are not implemented.
