/*---
description: Map.prototype.getOrInsertComputed calls its callback once for a missing key
esid: sec-map.prototype.getorinsertcomputed
features: [Map.prototype.getOrInsertComputed]
flags: []
---*/
var calls = 0;
var map = new Map();

assert.sameValue(map.getOrInsertComputed("key", function(key) {
  calls += 1;
  return key + "!";
}), "key!");
assert.sameValue(map.getOrInsertComputed("key", function() {
  calls += 1;
  return "wrong";
}), "key!");
assert.sameValue(calls, 1);
