/*---
description: using combines a body throw and a disposal throw in SuppressedError
esid: sec-using-declarations
features: [explicit-resource-management, SuppressedError]
flags: []
---*/
var bodyError = new Error("body");
var disposeError = new Error("dispose");
var caught;

try {
  using resource = {
    [Symbol.dispose]() {
      throw disposeError;
    }
  };
  throw bodyError;
} catch (error) {
  caught = error;
}

assert.sameValue(caught.name, "SuppressedError");
assert.sameValue(caught.error, disposeError);
assert.sameValue(caught.suppressed, bodyError);
