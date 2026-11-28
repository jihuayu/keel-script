/*---
description: WeakMap.prototype.getOrInsert retains the first value for a key
esid: sec-weakmap.prototype.getorinsert
features: [WeakMap.prototype.getOrInsert]
flags: []
---*/
var key = {};
var value = {};
var weak = new WeakMap();

assert.sameValue(weak.getOrInsert(key, value), value);
assert.sameValue(weak.getOrInsert(key, {}), value);
assert.sameValue(weak.get(key), value);
