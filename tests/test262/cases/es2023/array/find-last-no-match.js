/*---
description: Array.prototype.findLast returns undefined when nothing matches
esid: sec-array.prototype.findlast
features: [Array.prototype.findLast]
flags: []
---*/
assert.sameValue([1, 2, 3].findLast(function(value) {
  return value > 10;
}), undefined);
