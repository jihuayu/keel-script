/*---
description: The u flag makes dot consume a whole code point
esid: sec-assertion
features: [RegExp, RegExp.unicode]
flags: []
---*/
assert.sameValue(/^.$/u.test("😀"), true);
assert.sameValue(/^.$/.test("😀"), false);
assert.sameValue("😀".match(/./g).length, 2);
assert.sameValue("😀".match(/./gu).length, 1);
