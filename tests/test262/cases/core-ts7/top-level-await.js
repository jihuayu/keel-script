/*---
description: Modules can await at top level before completing evaluation
esid: sec-moduleevaluation
features: [top-level-await]
flags: [module]
---*/
var value = await Promise.resolve(40);
var restored = await Promise.resolve(value + 2);

assert.sameValue(restored, 42);
