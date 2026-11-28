/*---
description: Array.prototype.with resolves negative indices in a copy
esid: sec-array.prototype.with
features: [Array.prototype.with]
flags: []
---*/
var input = [10, 20, 30];
var result = input.with(-2, 99);

assert.notSameValue(result, input);
assert.compareArray(result, [10, 99, 30]);
assert.compareArray(input, [10, 20, 30]);
