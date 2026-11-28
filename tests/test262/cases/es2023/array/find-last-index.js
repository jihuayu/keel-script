/*---
description: Array.prototype.findLastIndex returns the final matching index
esid: sec-array.prototype.findlastindex
features: [Array.prototype.findLastIndex]
flags: []
---*/
assert.sameValue([1, 2, 1, 3].findLastIndex(function(value) {
  return value === 1;
}), 2);
assert.sameValue([1, 2, 3].findLastIndex(function(value) {
  return value > 10;
}), -1);
