/*---
description: Math.sumPrecise propagates NaN and handles infinities
esid: sec-math.sumprecise
features: [Math.sumPrecise]
flags: []
---*/
assert.sameValue(Number.isNaN(Math.sumPrecise([1, NaN])), true);
assert.sameValue(Number.isNaN(Math.sumPrecise([Infinity, -Infinity])), true);
assert.sameValue(Math.sumPrecise([1, Infinity]), Infinity);
assert.sameValue(Math.sumPrecise([-Infinity, 1]), -Infinity);
