/*---
description: Iterator.concat lazily concatenates iterable sources
esid: sec-iterator.concat
features: [Iterator.concat, Iterator.prototype.map]
flags: []
---*/
var calls = 0;
var iterator = Iterator.concat([1, 2], new Set([3, 4]))
  .map(function(value) {
    calls += 1;
    return value * 2;
  });

assert.sameValue(calls, 0);
assert.compareArray(iterator.toArray(), [2, 4, 6, 8]);
assert.sameValue(calls, 4);
