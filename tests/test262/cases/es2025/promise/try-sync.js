/*---
description: Promise.try adopts a synchronous return value
esid: sec-promise.try
features: [Promise.try]
flags: [async]
---*/
Promise.try(function() {
  return 42;
}).then(function(value) {
  try {
    assert.sameValue(value, 42);
    $DONE();
  } catch (error) {
    $DONE(error);
  }
}, $DONE);
