/*---
description: Set.prototype.isSupersetOf checks every other-set member
esid: sec-set.prototype.issupersetof
features: [Set.prototype.isSupersetOf, set-methods]
flags: []
---*/
var source = new Set([1, 2, 3]);

assert.sameValue(source.isSupersetOf(new Set([2, 3])), true);
assert.sameValue(source.isSupersetOf(new Set([3, 4])), false);
