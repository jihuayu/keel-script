/*---
description: Generator functions yield values and expose a return value
esid: sec-generator-function-definitions-runtime-semantics-evaluation
features: [generators]
flags: []
---*/
function* values() {
  yield 4;
  yield 9;
  return 12;
}

var iterator = values();
var first = iterator.next();
var second = iterator.next();
var done = iterator.next();

assert.sameValue(first.done, false);
assert.sameValue(first.value, 4);
assert.sameValue(second.value, 9);
assert.sameValue(done.done, true);
assert.sameValue(done.value, 12);
