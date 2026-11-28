/*---
description: Relative imports resolve against each importing module's directory
esid: sec-source-text-module-records
features: [modules, relative-imports]
flags: [module]
---*/
import { leftValue } from "./_nested/left/entry.js";
import { rightValue } from "./_nested/right/entry.js";

assert.sameValue(leftValue, "left");
assert.sameValue(rightValue, "right");
