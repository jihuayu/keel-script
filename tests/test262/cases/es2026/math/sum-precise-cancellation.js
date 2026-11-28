/*---
description: Math.sumPrecise recovers a small term from catastrophic cancellation
esid: sec-math.sumprecise
features: [Math.sumPrecise]
flags: []
---*/
assert.sameValue(Math.sumPrecise([1e20, 1, -1e20]), 1);
