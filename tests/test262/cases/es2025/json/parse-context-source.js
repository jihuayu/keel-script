/*---
description: JSON.parse reviver context.source preserves numeric source text
esid: sec-json.parse
features: [JSON.parse, json-parse-with-source]
flags: []
---*/
var parsed;
var sourceText;
var result = JSON.parse('{"n":9007199254740993,"s":"a\\u0062"}', function(key, value, context) {
  if (key === "n") {
    sourceText = context.source;
  }
  if (key === "") {
    parsed = value;
  }
  return value;
});

assert.sameValue(sourceText, "9007199254740993");
assert.sameValue(parsed.n, 9007199254740992);
assert.sameValue(parsed.s, "ab");
