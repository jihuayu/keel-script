/*---
description: Iterator.from wraps an iterable and toArray collects its values
esid: sec-iterator.from
features: [Iterator.from, Iterator.prototype.toArray]
flags: []
---*/
var iterator = Iterator.from([1, 2, 3]);

assert.sameValue(typeof iterator.next, "function");
assert.compareArray(iterator.toArray(), [1, 2, 3]);
