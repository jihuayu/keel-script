/*---
description: Float16Array rounds binary64 inputs to binary16
esid: sec-float16array
features: [Float16Array]
flags: []
---*/
var values = new Float16Array([1.0006, 1.5]);

assert.sameValue(values.BYTES_PER_ELEMENT, 2);
assert.sameValue(values.length, 2);
assert.sameValue(values[0], 1.0009765625);
assert.sameValue(values[1], 1.5);
