/*---
description: Object.groupBy passes the value and zero-based index to its callback
esid: sec-object.groupby
features: [Object.groupBy]
flags: []
---*/
var seen = [];
var grouped = Object.groupBy(["a", "b"], function(value, index) {
  seen.push(value + index);
  return index === 0 ? "first" : "second";
});

assert.compareArray(seen, ["a0", "b1"]);
assert.compareArray(grouped.first, ["a"]);
assert.compareArray(grouped.second, ["b"]);
