/*---
description: Set.prototype.union returns source order without duplicates
esid: sec-set.prototype.union
features: [Set.prototype.union, set-methods]
flags: []
---*/
var left = new Set([1, 2, 3]);
var right = new Set([3, 4]);

assert.compareArray(Array.from(left.union(right)), [1, 2, 3, 4]);
assert.compareArray(Array.from(left), [1, 2, 3]);
