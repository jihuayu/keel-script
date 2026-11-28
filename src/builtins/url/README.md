# WHATWG URL builtin

`builtins.url` provides a pure-Keel WHATWG URL record and
`URLSearchParams` implementation.

## Entry points

- `URL.parse(input)` parses an absolute URL.
- `URL.parse_with_base(input, base)` resolves a URL against a base.
- `URL` getters include `protocol`, `host_text`, `hostname`, `port_text`,
  `pathname`, `search`, `hash`, `origin`, `href`, and `to_json`.
- `URL` setters mirror web-platform behavior: invalid assignments leave the
  record unchanged and return `false`, valid assignments return `true`.
- `URL.search_params()` returns a live parameter view; mutations update
  `search` and `href`.
- `URLSearchParams.parse`, `from_pairs`, and `from_records` construct parameter
  lists. The type exposes `append`, `delete`, `delete_value`, `get`,
  `get_all`, `has`, `has_value`, `set`, `sort`, and `to_string`.

The package depends only on the Keel standard library. It is intentionally
self-contained so it can be embedded by a host runtime without importing the
RFC 3986-only `std.url` package.
