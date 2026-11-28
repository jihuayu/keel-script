/*---
description: using runs disposal before a return completes
esid: sec-using-declarations
features: [explicit-resource-management, Symbol.dispose]
flags: []
---*/
var order = [];
function run() {
  using resource = {
    [Symbol.dispose]() {
      order.push("dispose");
    }
  };
  order.push("body");
  return 42;
}

assert.sameValue(run(), 42);
assert.compareArray(order, ["body", "dispose"]);
