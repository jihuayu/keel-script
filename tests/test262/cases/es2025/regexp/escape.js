/*---
description: RegExp.escape produces a pattern that matches the literal input
esid: sec-regexp.escape
features: [RegExp.escape]
flags: []
---*/
var literal = "a+b[0]";
var escaped = RegExp.escape(literal);
var matcher = new RegExp("^" + escaped + "$");

assert.sameValue(escaped, "\\x61\\+b\\[0\\]");
assert.sameValue(matcher.test(literal), true);
assert.sameValue(matcher.test("aaab0"), false);
