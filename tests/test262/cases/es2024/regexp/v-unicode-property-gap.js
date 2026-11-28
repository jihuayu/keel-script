/*---
description: The v flag supports Unicode property escapes in set notation
esid: sec-compileatom
features: [RegExp.unicodeSets]
flags: []
---*/
// kovar-expected-gap: Unicode property escapes such as \p{ASCII} are rejected by x.script.ts RegExp compilation
assert.sameValue(/^[\p{ASCII}]+$/v.test("abc"), true);
