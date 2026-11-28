# RegExp Unicode property escapes

`regexp.property_escape` implements the ECMAScript `\p{...}` / `\P{...}`
syntax against the Unicode 16.0.0 tables exposed by
`std.unicode.properties`.

## Parsing

```keel
import regexp.property_escape.{parse, parse_at, parse_with_mode}

let letter = parse("\\p{L}") catch |err| { println(err.format()); return 1 }
let script = parse("\\P{scx=Kana}") catch |err| { println(err.format()); return 1 }
let string_property = parse_with_mode("\\p{RGI_Emoji}", true) catch |err| {
    println(err.format())
    return 1
}
```

Accepted forms are:

- a lone binary property name, such as `\p{ASCII}` or `\p{Extended_Pictographic}`;
- a lone `General_Category` value, such as `\p{L}`, `\p{Letter}`, or `\p{LC}`;
- `General_Category=<value>` / `gc=<value>`;
- `Script=<value>` / `sc=<value>`;
- `Script_Extensions=<value>` / `scx=<value>`;
- the seven ECMAScript properties of strings in `v` mode.

Property names and values are case-sensitive, as required by ECMAScript.
The parser does not use Unicode loose matching. Every failure returns a
`PropertyEscapeError` with a stable code, byte offset, byte length, and
human-readable message.

`parse_at` / `parse_at_mode` parse one escape at an offset without requiring
the remainder of the input to be empty, which lets a RegExp parser embed this
module directly.

## Ranges

`resolve` and `resolve_text` return sorted, disjoint, maximal ranges over
`U+0000..U+10FFFF`. In `u` mode, `\P{...}` applies the exact domain complement
first and ignore-case matching then applies a closure over Unicode
simple-case-fold equivalence classes. In `v` mode, an ignore-case negated
property first forms the fold closure of the positive set and then complements
that closure, so the entire fold-equivalence group is excluded. Use
`resolve_with_mode` when the `v` flag is active.

The module also exposes the primitives needed by `v`-mode class algebra:
`complement`, `union`, `intersection`, `subtract`, and `case_fold`.
`PropertyRange` values are owned by a `Vec`; destroy returned vectors when
they are no longer needed.

Properties of strings do not have code-point ranges. Use
`string_property_matches` with a `v`-mode `PropertyEscape`:

```keel
let rgi = parse_with_mode("\\p{RGI_Emoji}", true) catch |err| {
    println(err.format())
    return 1
}
if string_property_matches("🇨🇳", rgi) {
    // The complete code-point sequence is an RGI emoji.
}
```

## Generated data

`aliases.keel` is generated from Unicode 16.0.0 `PropertyAliases.txt` and
`PropertyValueAliases.txt`. `case_fold_data.keel` is generated from the
`C` and `S` mappings in `CaseFolding-16.0.0.txt`.

```sh
python3 -B src/regexp/property_escape/generate_tables.py \
  --ucd-dir /path/to/unicode16/data/16.0.0 \
  --case-folding /path/to/CaseFolding-16.0.0.txt \
  --out-dir src/regexp/property_escape
```

The binary catalog is deliberately narrower than the full UCD binary property
set and follows the names and aliases ECMAScript engines expose (including the
UCD short alias `WSpace`). UCD-only binary properties such as
`Composition_Exclusion`, `Hyphen`, and `Other_Alphabetic` are rejected, while
the ECMAScript entries `ASCII`, `Any`, and `Assigned` are included. Likewise,
`Katakana_Or_Hiragana` (`Hrkt`) is excluded because it is not a valid
ECMAScript `Script` or `Script_Extensions` value.

## Verification

```sh
bash tests/dwu/090/run_tests.sh
```

The runner checks formatting, compiles the module in an isolated project,
and runs the suite normally and with `--sanitize=mem`.
