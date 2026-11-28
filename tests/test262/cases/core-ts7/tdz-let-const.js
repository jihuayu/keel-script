/*---
description: let and const bindings remain in the temporal dead zone until initialization
esid: sec-let-and-const-declarations
features: [let, const, temporal-dead-zone]
flags: []
---*/
var letName;
var constName;

try {
  value;
  let value = 1;
} catch (error) {
  letName = error.name;
}

try {
  typeof other;
  const other = 1;
} catch (error) {
  constName = error.name;
}

assert.sameValue(letName, "ReferenceError");
assert.sameValue(constName, "ReferenceError");
