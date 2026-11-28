/*---
description: ESM imports observe live updates to exported bindings
esid: sec-source-text-module-records
features: [modules, live-bindings]
flags: [module]
---*/
import { count, increment } from "./_live-state.js";

assert.sameValue(count, 1);
increment();
assert.sameValue(count, 2);
