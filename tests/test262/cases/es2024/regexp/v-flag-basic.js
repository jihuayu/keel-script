/*---
description: The RegExp v flag enables Unicode-aware matching
esid: sec-patterns
features: [RegExp, RegExp.unicodeSets]
flags: []
---*/
assert.sameValue(/^.$/v.test("😀"), true);
assert.sameValue(/^[abc]+$/v.test("cab"), true);
assert.throws(SyntaxError, function() {
  new RegExp(".", "uv");
});
