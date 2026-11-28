/*---
description: Iterator.prototype.flatMap flattens mapped iterables
esid: sec-iterator.prototype.flatmap
features: [Iterator.prototype.flatMap]
flags: []
---*/
var result = Iterator.from([1, 2])
  .flatMap(function(value) { return [value, value * 10]; })
  .toArray();

assert.compareArray(result, [1, 10, 2, 20]);
