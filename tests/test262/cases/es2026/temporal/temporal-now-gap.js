/*---
description: Temporal is available as an ES2026 global
esid: sec-temporal
features: [Temporal]
flags: []
---*/
// kovar-expected-gap: Temporal is not implemented by x.script.ts
assert.sameValue(typeof Temporal, "object");
assert.sameValue(typeof Temporal.Now.instant(), "object");
