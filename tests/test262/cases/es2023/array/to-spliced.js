/*---
description: Array.prototype.toSpliced inserts and deletes in a copy
esid: sec-array.prototype.tospliced
features: [Array.prototype.toSpliced]
flags: []
---*/
var input = [1, 2, 3, 4];
var result = input.toSpliced(1, 2, "x", "y", "z");

assert.notSameValue(result, input);
assert.compareArray(result, [1, "x", "y", "z", 4]);
assert.compareArray(input, [1, 2, 3, 4]);
