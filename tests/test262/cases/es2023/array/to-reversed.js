/*---
description: Array.prototype.toReversed returns a reversed copy
esid: sec-array.prototype.toreversed
features: [Array.prototype.toReversed]
flags: []
---*/
var input = [1, 2, 3, 4];
var result = input.toReversed();

assert.notSameValue(result, input);
assert.compareArray(result, [4, 3, 2, 1]);
assert.compareArray(input, [1, 2, 3, 4]);
