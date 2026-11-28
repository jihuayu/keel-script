/*---
description: Float16Array exposes BYTES_PER_ELEMENT on the constructor
esid: sec-float16array
features: [Float16Array]
flags: []
---*/
// kovar-expected-gap: Float16Array.BYTES_PER_ELEMENT is absent although the instance property is implemented
assert.sameValue(Float16Array.BYTES_PER_ELEMENT, 2);
