/*---
description: Cyclic modules can call hoisted functions with TDZ-aware exports
esid: sec-cyclic-module-records
features: [modules, cyclic-imports]
flags: [module]
---*/
import { answer } from "./_cycle-a.js";

assert.sameValue(answer, 42);
