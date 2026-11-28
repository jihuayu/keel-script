/*---
description: Iterator.prototype.map and filter transform values in order
esid: sec-iterator.prototype.map
features: [Iterator.prototype.map, Iterator.prototype.filter]
flags: []
---*/
var result = Iterator.from([1, 2, 3, 4])
  .map(function(value) { return value * 2; })
  .filter(function(value) { return value > 4; })
  .toArray();

assert.compareArray(result, [6, 8]);
