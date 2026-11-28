# RegExp `u`/`v` grammar gate

`regexp.grammar_gate` is the unified entry point for ECMAScript RegExp
validation across legacy, `u`, and `v` modes. It combines the strict Unicode
property catalogs from `regexp.property_escape` with the UnicodeSets parser
and set algebra from `regexp.v_sets`.

## Flags and modes

```keel
import regexp.grammar_gate.{RegexpFlags, RegexpMode, parse_pattern}

let flags = RegexpFlags.parse("dgiv") catch |err| {
    println(err.format())
    return 1
}
assert_eq(flags.mode(), RegexpMode.UnicodeSets)

let parsed = parse_pattern("^[\\p{ASCII}--\\p{Decimal_Number}]+$", "v") catch |err| {
    println(err.format())
    return 1
}
```

Accepted flags are `d`, `g`, `i`, `m`, `s`, `u`, `v`, and `y`. Duplicate
flags, unknown flag bytes, and the combined `uv` spelling are rejected.

The parser selects exactly one of three grammars:

- legacy (no `u`/`v`): Annex B identity escapes, legacy octal/control escapes,
  loose quantifier braces, and permissive character-class ranges;
- `u`: strict Unicode pattern grammar, code-point escapes, Unicode property
  escapes, and Unicode-aware identity-escape restrictions;
- `v`: strict UnicodeSets grammar with nested classes, `&&`, `--`,
  `\q{...}` string disjunctions, and properties of strings.

`parse_pattern` validates the complete pattern, checks forward and named
backreferences after capture discovery, counts captures and classes, and
returns a `ParsedPattern`. `parse_regexp_literal` additionally accepts the
`/pattern/flags` literal form.

## Unicode properties and classes

`parse_unicode_property` parses one strict `\p{...}` or `\P{...}` escape.
`resolve_property_escape` returns a `ClassSet`:

- General_Category values, binary properties, `Script=...`, and
  `Script_Extensions=...` use the Unicode 16.0.0 SDK ranges;
- the seven ECMAScript properties of strings are accepted only in `v` mode;
- `u`-mode `/i` negation complements first and then applies simple-case-fold
  closure;
- `v`-mode `/i` negation forms the positive fold closure first and then
  complements it.

`resolve_character_class` validates one complete character class in the mode
selected by its flags. In `v` mode it delegates to `regexp.v_sets`, preserving
its nested-class depth limit, reserved-double-punctuator rules, string-set
algebra, and negation restrictions. In `u` and legacy modes the gate resolves
the class against the same Unicode tables and simple-fold closure.

`class_matches_code_point` and `class_matches_string` apply the correct
ignore-case query semantics to a resolved set. The `v` representation keeps
canonical fold targets, so callers should use these helpers instead of raw
range membership when `i` is active.

## Linked Unicode dataset

The gate pins the same Unicode 16.0.0 identity as
`std.unicode.properties`:

```text
version = 16.0.0
sha256  = 2a6f2d6a242e53bbfb7bc3a9fcf5dfcf7182cbcb798abf9465412565d64f0515
fnv1a64 = f96e7db945892f36
```

`dataset_metadata()` returns the gate constants, the property-alias version,
the linked SDK version/digest, and the SDK integrity flag.
`verify_dataset_metadata()` rejects any mismatch, and `dataset_parity_ok()`
is its boolean form.

The FNV value is standard FNV-1a-64 over the UTF-8 bytes of:

```text
"16.0.0\n" + DATASET_SHA256
```

There is no trailing newline. `fnv1a64_hex` exposes the same hash primitive.

The stage-1 compiler shares top-level helper names across packages. Both
upstream packages remain read-only, so the gate imports the generated
`property_escape` alias catalog and the authoritative `v_sets` parser rather
than colliding private helpers. Property resolution still uses the same
Unicode 16 SDK ranges and simple folding data.

## Verification

```sh
bash tests/dwu/113/run_tests.sh
```

The DWU 113 runner checks formatting, builds an isolated project with the
pinned Unicode 16 SDK, and runs its suite plus DWU 090 and DWU 091 in normal
and `--sanitize=mem` modes. It also requires zero skipped tests, runs
`git diff --check`, and confirms the scoped worktree is unchanged.
