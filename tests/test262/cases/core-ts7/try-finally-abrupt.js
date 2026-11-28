/*---
description: finally preserves or replaces abrupt completions
esid: sec-try-statement-runtime-semantics-evaluation
features: [try-finally]
flags: []
---*/
var log = [];
function keepReturn() {
  try {
    return 1;
  } finally {
    log.push("finally");
  }
}
function replaceWithThrow() {
  try {
    return 1;
  } finally {
    throw 2;
  }
}
function overrideReturn() {
  try {
    try {
      return 1;
    } finally {
      throw 2;
    }
  } catch (error) {
    return error;
  } finally {
    return 3;
  }
}

assert.sameValue(keepReturn(), 1);
assert.compareArray(log, ["finally"]);
var caught;
try {
  replaceWithThrow();
} catch (error) {
  caught = error;
}
assert.sameValue(caught, 2);
assert.sameValue(overrideReturn(), 3);
