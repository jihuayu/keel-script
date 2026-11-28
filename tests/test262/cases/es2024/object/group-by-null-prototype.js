/*---
description: Object.groupBy returns an object with a null prototype
esid: sec-object.groupby
features: [Object.groupBy]
flags: []
---*/
var grouped = Object.groupBy([1], function() {
  return "key";
});

assert.sameValue(Object.getPrototypeOf(grouped), null);
assert.sameValue(Object.hasOwn(grouped, "key"), true);
