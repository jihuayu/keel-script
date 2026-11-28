/*---
description: Array.prototype.at accepts negative indices and clamps out-of-range reads
esid: sec-array.prototype.at
features: [Array.prototype.at]
flags: []
---*/
var values = [1, 2, 3];

assert.sameValue(values.at(-1), 3);
assert.sameValue(values.at(0), 1);
assert.sameValue(values.at(3), undefined);
