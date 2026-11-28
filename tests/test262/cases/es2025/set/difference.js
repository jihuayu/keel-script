/*---
description: Set.prototype.difference removes members present in the other set
esid: sec-set.prototype.difference
features: [Set.prototype.difference, set-methods]
flags: []
---*/
var left = new Set([1, 2, 3]);

assert.compareArray(Array.from(left.difference(new Set([3, 4]))), [1, 2]);
