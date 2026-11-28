/*---
description: Iterator helper composition is lazy until consumption
esid: sec-iterator-helper-objects
features: [Iterator.prototype.map, Iterator.prototype.take]
flags: []
---*/
var calls = 0;
var iterator = Iterator.from([1, 2, 3, 4])
  .map(function(value) {
    calls += 1;
    return value;
  })
  .take(2);

assert.sameValue(calls, 0);
assert.compareArray(iterator.toArray(), [1, 2]);
assert.sameValue(calls, 2);
