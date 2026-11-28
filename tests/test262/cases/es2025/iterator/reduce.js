/*---
description: Iterator.prototype.reduce preserves order and the seeded accumulator
esid: sec-iterator.prototype.reduce
features: [Iterator.prototype.reduce]
flags: []
---*/
var result = Iterator.from([1, 2, 3]).reduce(function(accumulator, value) {
  return accumulator * 10 + value;
}, 0);

assert.sameValue(result, 123);
