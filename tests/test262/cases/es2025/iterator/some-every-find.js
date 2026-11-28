/*---
description: Iterator.prototype predicates observe values and short-circuit
esid: sec-iterator.prototype.some
features: [Iterator.prototype.some, Iterator.prototype.every, Iterator.prototype.find]
flags: []
---*/
var checks = 0;
assert.sameValue(Iterator.from([1, 2, 3]).some(function(value) {
  checks += 1;
  return value === 2;
}), true);
assert.sameValue(checks, 2);
assert.sameValue(Iterator.from([2, 4]).every(function(value) {
  return value % 2 === 0;
}), true);
assert.sameValue(Iterator.from([1, 3, 4]).find(function(value) {
  return value > 2;
}), 3);
