/*---
description: Set.prototype.isDisjointFrom detects overlap
esid: sec-set.prototype.isdisjointfrom
features: [Set.prototype.isDisjointFrom, set-methods]
flags: []
---*/
var source = new Set([1, 2, 3]);

assert.sameValue(source.isDisjointFrom(new Set([7, 8])), true);
assert.sameValue(source.isDisjointFrom(new Set([3])), false);
