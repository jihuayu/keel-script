/*---
description: onlyStrict remains strict when harness files precede a body directive
esid: sec-test262-onlystrict-harness-directive
features: [test262-flags]
flags: [onlyStrict]
---*/
"use strict";
assert.throws(ReferenceError, function() {
  undeclaredStrictVariable = 1;
});
assert.sameValue(typeof undeclaredStrictVariable, "undefined");
