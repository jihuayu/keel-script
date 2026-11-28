/*---
description: Object.groupBy groups values under property keys
esid: sec-object.groupby
features: [Object.groupBy]
flags: []
---*/
var grouped = Object.groupBy([1, 2, 3, 4], function(value) {
  return value % 2 === 0 ? "even" : "odd";
});

assert.compareArray(grouped.odd, [1, 3]);
assert.compareArray(grouped.even, [2, 4]);
