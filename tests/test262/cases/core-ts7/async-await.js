/*---
description: Async functions resume after awaited promises
esid: sec-async-function-definitions-runtime-semantics-evaluation
features: [async-functions, await]
flags: [async]
---*/
async function double(value) {
  return (await Promise.resolve(value)) * 2;
}

double(21).then(function(value) {
  try {
    assert.sameValue(value, 42);
    $DONE();
  } catch (error) {
    $DONE(error);
  }
}, $DONE);
