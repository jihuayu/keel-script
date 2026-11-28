/*---
description: using disposes resources in LIFO order and skips nullish bindings
esid: sec-using-declarations
features: [explicit-resource-management, Symbol.dispose]
flags: []
---*/
var log = [];
{
  using first = { [Symbol.dispose]() { log.push("first"); } };
  using ignored = null;
  using second = { [Symbol.dispose]() { log.push("second"); } };
  using missing = undefined;
  log.push("body");
}

assert.compareArray(log, ["body", "second", "first"]);
