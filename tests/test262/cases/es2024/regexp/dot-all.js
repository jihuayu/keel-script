/*---
description: The s flag makes dot match line terminators
esid: sec-assertion
features: [RegExp, RegExp.dotAll]
flags: []
---*/
assert.sameValue(/a.b/s.test("a\nb"), true);
assert.sameValue(/a.b/.test("a\nb"), false);
