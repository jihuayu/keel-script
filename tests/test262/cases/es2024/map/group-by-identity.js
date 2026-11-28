/*---
description: Map.groupBy preserves object identity for keys
esid: sec-map.groupby
features: [Map.groupBy]
flags: []
---*/
var oddKey = {};
var evenKey = {};
var grouped = Map.groupBy([1, 2, 3, 4], function(value) {
  return value % 2 === 0 ? evenKey : oddKey;
});

assert.compareArray(grouped.get(oddKey), [1, 3]);
assert.compareArray(grouped.get(evenKey), [2, 4]);
assert.sameValue(grouped.has({}), false);
