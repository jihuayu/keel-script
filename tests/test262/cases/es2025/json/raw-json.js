/*---
description: JSON.rawJSON preserves a primitive JSON token through stringify
esid: sec-json.rawjson
features: [JSON.rawJSON, JSON.isRawJSON]
flags: []
---*/
var raw = JSON.rawJSON("9007199254740993");

assert.sameValue(JSON.isRawJSON(raw), true);
assert.sameValue(JSON.isRawJSON({ rawJSON: "1" }), false);
assert.sameValue(JSON.stringify({ n: raw }), '{"n":9007199254740993}');
