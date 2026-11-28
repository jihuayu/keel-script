/*---
description: Error.isError recognizes internal Error brands
esid: sec-error.iserror
features: [Error.isError]
flags: []
---*/
assert.sameValue(Error.isError(new Error("x")), true);
assert.sameValue(Error.isError(new TypeError("x")), true);
assert.sameValue(Error.isError(new SuppressedError(1, 2, "x")), true);
assert.sameValue(Error.isError({ name: "Error", message: "x" }), false);
assert.sameValue(Error.isError("Error"), false);
