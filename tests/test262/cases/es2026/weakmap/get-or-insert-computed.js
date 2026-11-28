/*---
description: WeakMap.prototype.getOrInsertComputed receives the key and runs once
esid: sec-weakmap.prototype.getorinsertcomputed
features: [WeakMap.prototype.getOrInsertComputed]
flags: []
---*/
var key = {};
var chosen = {};
var calls = 0;
var weak = new WeakMap();

assert.sameValue(weak.getOrInsertComputed(key, function(received) {
  calls += 1;
  return received === key ? chosen : {};
}), chosen);
assert.sameValue(weak.getOrInsertComputed(key, function() {
  calls += 1;
  return {};
}), chosen);
assert.sameValue(calls, 1);
