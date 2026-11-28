/*---
description: Optional chains short-circuit and preserve method receivers
esid: sec-optional-chaining
features: [optional-chaining]
flags: []
---*/
var absent = null;
var effects = 0;
assert.sameValue(absent?.a[effects++].b(effects++), undefined);
assert.sameValue(effects, 0);

var present = { a: [{ n: 42, value() { return this.n; } }] };
assert.sameValue(present?.a[0].value(), 42);
assert.sameValue((present?.a[0].value)(), 42);
assert.throws(TypeError, function() {
  present?.missing.value();
});
