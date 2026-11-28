/*---
description: An explicitly present undefined cause remains an own property
esid: sec-error.prototype.cause
features: [Error.cause]
flags: []
---*/
var error = new Error("failed", { cause: undefined });

assert.sameValue(Object.hasOwn(error, "cause"), true);
assert.sameValue(error.cause, undefined);
