/*---
description: WeakMap keys require objects while symbol keys remain first-class properties
esid: sec-weakmap.prototype.set
features: [WeakMap, Symbol]
flags: []
---*/
var key = {};
var weak = new WeakMap();
weak.set(key, 41);

assert.sameValue(weak.get(key), 41);
assert.throws(TypeError, function() {
  weak.set(1, 42);
});

var symbol = Symbol("token");
var object = { [symbol]: 7 };
assert.sameValue(object[symbol], 7);
assert.sameValue(Object.hasOwn(object, symbol), true);
