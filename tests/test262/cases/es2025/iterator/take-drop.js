/*---
description: Iterator.prototype.take and drop bound the consumed sequence
esid: sec-iterator.prototype.take
features: [Iterator.prototype.take, Iterator.prototype.drop]
flags: []
---*/
var result = Iterator.from([1, 2, 3, 4, 5])
  .drop(1)
  .take(2)
  .toArray();

assert.compareArray(result, [2, 3]);
