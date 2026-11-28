/*---
description: Array.fromAsync awaits inputs and mapper results in order
esid: sec-array.fromasync
features: [Array.fromAsync]
flags: [async]
---*/
Array.fromAsync([Promise.resolve(4), 7], async function(value, index) {
  return await Promise.resolve(value) + index;
}).then(function(items) {
  try {
    assert.compareArray(items, [4, 8]);
    $DONE();
  } catch (error) {
    $DONE(error);
  }
}, $DONE);
