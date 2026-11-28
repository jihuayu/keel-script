/*---
description: Math.sumPrecise preserves negative zero only for all negative-zero inputs
esid: sec-math.sumprecise
features: [Math.sumPrecise]
flags: []
---*/
assert.sameValue(Object.is(Math.sumPrecise([-0, -0]), -0), true);
assert.sameValue(Object.is(Math.sumPrecise([-0, 0]), 0), true);
