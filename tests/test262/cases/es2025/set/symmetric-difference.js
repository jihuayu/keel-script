/*---
description: Set.prototype.symmetricDifference keeps non-shared members
esid: sec-set.prototype.symmetricdifference
features: [Set.prototype.symmetricDifference, set-methods]
flags: []
---*/
var left = new Set([1, 2, 3]);

assert.compareArray(Array.from(left.symmetricDifference(new Set([3, 4]))), [1, 2, 4]);
