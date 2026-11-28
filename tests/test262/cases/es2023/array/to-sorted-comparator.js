/*---
description: Array.prototype.toSorted honors a custom comparator
esid: sec-array.prototype.tosorted
features: [Array.prototype.toSorted]
flags: []
---*/
var items = [{ n: 2 }, { n: 1 }, { n: 3 }];
var ordered = items.toSorted(function(a, b) {
  return b.n - a.n;
});

assert.compareArray(ordered.map(function(item) { return item.n; }), [3, 2, 1]);
assert.compareArray(items.map(function(item) { return item.n; }), [2, 1, 3]);
