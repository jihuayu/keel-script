/*---
description: Error options preserve the exact cause value
esid: sec-error.prototype.cause
features: [Error.cause]
flags: []
---*/
var cause = { code: "offline" };
var error = new Error("request failed", { cause: cause });

assert.sameValue(error.message, "request failed");
assert.sameValue(error.cause, cause);
