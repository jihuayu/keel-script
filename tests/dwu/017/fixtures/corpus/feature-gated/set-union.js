/*---
description: Set union is available behind the set-methods feature gate
esid: sec-set.prototype.union
features: [Set.prototype.union, set-methods]
flags: []
---*/
const left = new Set([1, 2]);
const right = new Set([2, 3]);

assert.compareArray([...left.union(right)], [1, 2, 3]);
