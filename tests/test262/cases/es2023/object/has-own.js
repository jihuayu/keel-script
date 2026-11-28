/*---
description: Object.hasOwn distinguishes own and inherited properties
esid: sec-object.hasown
features: [Object.hasOwn]
flags: []
---*/
var prototype = { inherited: 1 };
var object = Object.create(prototype);
object.own = 2;

assert.sameValue(Object.hasOwn(object, "own"), true);
assert.sameValue(Object.hasOwn(object, "inherited"), false);
assert.sameValue(Object.hasOwn(Object.create(null), "missing"), false);
