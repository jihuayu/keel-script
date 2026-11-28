/*---
description: for-let creates a fresh binding for each loop iteration
esid: sec-for-statement-runtime-semantics-labelledevaluation
features: [let, closures]
flags: []
---*/
var callbacks = [];
for (let index = 0; index < 3; index++) {
  callbacks.push(function() {
    return index;
  });
}

assert.compareArray(callbacks.map(function(callback) {
  return callback();
}), [0, 1, 2]);
