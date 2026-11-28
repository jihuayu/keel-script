/*---
description: The y flag anchors matching at lastIndex
esid: sec-assertion
features: [RegExp, RegExp.sticky]
flags: []
---*/
var matcher = /a/y;
matcher.lastIndex = 1;
var match = matcher.exec("ba");

assert.sameValue(match.index, 1);
assert.sameValue(match[0], "a");
assert.sameValue(matcher.lastIndex, 2);
