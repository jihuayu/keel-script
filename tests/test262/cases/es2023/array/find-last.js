/*---
description: Array.prototype.findLast visits from the end and returns the value
esid: sec-array.prototype.findlast
features: [Array.prototype.findLast]
flags: []
---*/
var visits = [];
var result = [1, 4, 2, 4, 3].findLast(function(value, index) {
  visits.push(index);
  return value === 4;
});

assert.sameValue(result, 4);
assert.compareArray(visits, [4, 3]);
