/*---
description: Promise.try forwards arguments and adopts an async return
esid: sec-promise.try
features: [Promise.try]
flags: [async]
---*/
Promise.try(async function(left, right) {
  return left + await Promise.resolve(right);
}, 20, 22).then(function(value) {
  try {
    assert.sameValue(value, 42);
    $DONE();
  } catch (error) {
    $DONE(error);
  }
}, $DONE);
