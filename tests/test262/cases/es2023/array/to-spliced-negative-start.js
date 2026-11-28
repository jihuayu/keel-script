/*---
description: Array.prototype.toSpliced resolves a negative start index
esid: sec-array.prototype.tospliced
features: [Array.prototype.toSpliced]
flags: []
---*/
var input = [1, 2, 3, 4, 5];
var result = input.toSpliced(-2, 1, 9);

assert.compareArray(result, [1, 2, 3, 9, 5]);
assert.compareArray(input, [1, 2, 3, 4, 5]);
