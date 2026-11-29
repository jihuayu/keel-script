# Temporal

`builtins.temporal` is a pinned, host-independent subset of TC39 Temporal over
the ISO 8601 calendar.  See `SCOPE.md` for the supported calendar, time-zone
rules, and arithmetic boundaries.

The public entry point exports:

- `Instant` with exact signed-`i128` epoch nanoseconds;
- `Duration` with calendar, week/day, and nanosecond fields;
- `PlainDate`, `PlainTime`, `PlainDateTime`, `PlainYearMonth`, and
  `PlainMonthDay`;
- `ZonedDateTime` with pinned IANA or fixed-offset zones;
- `TemporalError`, `Overflow`, `Disambiguation`, `RoundingMode`, and
  `DurationUnit`.

Every string parser validates the complete ISO value before construction.
`to_string()` emits the canonical form, including trimmed fractional seconds
and expanded signed years.  Zoned date units advance through local calendar
arithmetic and zone resolution; time units advance by elapsed nanoseconds.

`Duration.new` and `Duration.from_fields` return a `Result` and accept field
values from `-9223372036854775807` through `9223372036854775807`. Read individual
fields through getters such as `days()`.

Example:

```keel
import builtins.temporal.{Duration, ZonedDateTime}

let start = ZonedDateTime.from_string(
    "2024-03-10T00:00[America/New_York]") catch |err| {
    println(err.format())
    return 1
}
let day = Duration.new(0, 0, 0, 1, 0, 0, 0, 0, 0, 0) catch |err| {
    println(err.format())
    return 1
}
let next = start.add(day) catch |err| {
    println(err.format())
    return 1
}
println(next.to_string())
```

Verification:

```sh
bash tests/dwu/116/run_tests.sh
```
