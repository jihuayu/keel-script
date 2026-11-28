/*---
description: Map.prototype.getOrInsert stores only when the key is absent
esid: sec-map.prototype.getorinsert
features: [Map.prototype.getOrInsert]
flags: []
---*/
var map = new Map();
var existing = { existing: true };
map.set("key", existing);

assert.sameValue(map.getOrInsert("key", 1), existing);
assert.sameValue(map.getOrInsert("new", 2), 2);
assert.sameValue(map.get("new"), 2);
assert.sameValue(map.size, 2);
