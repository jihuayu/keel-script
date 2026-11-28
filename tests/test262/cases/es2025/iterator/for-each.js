/*---
description: Iterator.prototype.forEach visits every value in order
esid: sec-iterator.prototype.foreach
features: [Iterator.prototype.forEach]
flags: []
---*/
var visited = [];
Iterator.from([7, 8]).forEach(function(value) {
  visited.push(value);
});

assert.compareArray(visited, [7, 8]);
