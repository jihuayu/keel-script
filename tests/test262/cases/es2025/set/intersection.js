/*---
description: Set.prototype.intersection keeps shared members
esid: sec-set.prototype.intersection
features: [Set.prototype.intersection, set-methods]
flags: []
---*/
var left = new Set([1, 2, 3]);
var right = new Set([3, 2, 4]);

assert.compareArray(Array.from(left.intersection(right)), [2, 3]);
