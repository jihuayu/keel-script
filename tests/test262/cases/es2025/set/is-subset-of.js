/*---
description: Set.prototype.isSubsetOf checks every receiver member
esid: sec-set.prototype.issubsetof
features: [Set.prototype.isSubsetOf, set-methods]
flags: []
---*/
var source = new Set([1, 2, 3]);

assert.sameValue(new Set([2, 3]).isSubsetOf(source), true);
assert.sameValue(new Set([2, 4]).isSubsetOf(source), false);
