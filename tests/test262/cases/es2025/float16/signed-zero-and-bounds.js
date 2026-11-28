/*---
description: Float16Array preserves signed zero and the maximum finite value
esid: sec-float16array
features: [Float16Array]
flags: []
---*/
var values = new Float16Array([-0, 65504, 65520]);

assert.sameValue(Object.is(values[0], -0), true);
assert.sameValue(values[0] === 0, true);
assert.sameValue(values[1], 65504);
assert.sameValue(values[2], Infinity);
