/*---
description: Array.prototype.toSorted returns a sorted copy without mutating its receiver
esid: sec-array.prototype.tosorted
features: [Array.prototype.toSorted]
flags: []
---*/
var input = [3, 1, 2, 1];
var result = input.toSorted();

assert.notSameValue(result, input);
assert.compareArray(result, [1, 1, 2, 3]);
assert.compareArray(input, [3, 1, 2, 1]);
