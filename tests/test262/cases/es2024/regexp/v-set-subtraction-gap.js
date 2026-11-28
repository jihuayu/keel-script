/*---
description: The v flag supports character class subtraction
esid: sec-compileatom
features: [RegExp.unicodeSets]
flags: []
---*/
// kovar-expected-gap: v-mode class subtraction syntax is rejected by x.script.ts RegExp compilation
assert.sameValue(/^[\p{ASCII}--[0-9]]+$/v.test("abc"), true);
assert.sameValue(/^[\p{ASCII}--[0-9]]+$/v.test("abc1"), false);
