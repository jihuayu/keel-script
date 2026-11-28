/*---
description: Async tests complete through the $DONE harness callback
esid: sec-promise-resolve
features:
  - Promise
flags:
  - async
includes:
  - assert.js
  - doneprintHandle.js
locale:
  - en
  - de-DE
---*/
Promise.resolve(42).then(
  function (value) {
    assert.sameValue(value, 42);
    $DONE();
  },
  $DONE
);
