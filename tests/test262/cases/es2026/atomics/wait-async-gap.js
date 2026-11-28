/*---
description: Atomics.waitAsync is available for non-blocking shared-memory waits
esid: sec-atomics.waitasync
features: [Atomics.waitAsync]
flags: []
---*/
// kovar-expected-gap: Atomics and Atomics.waitAsync are not implemented by x.script.ts
assert.sameValue(typeof Atomics, "object");
assert.sameValue(typeof Atomics.waitAsync, "function");
