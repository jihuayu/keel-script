/*---
description: await using waits for async disposal and falls back to Symbol.dispose
esid: sec-await-using-declarations
features: [explicit-resource-management, Symbol.asyncDispose, Symbol.dispose]
flags: [async]
---*/
(async function() {
  var order = [];
  {
    await using first = {
      async [Symbol.asyncDispose]() {
        await Promise.resolve();
        order.push("first");
      }
    };
    await using second = {
      [Symbol.dispose]() {
        order.push("second");
      }
    };
    order.push("body");
  }
  try {
    assert.compareArray(order, ["body", "second", "first"]);
    $DONE();
  } catch (error) {
    $DONE(error);
  }
})().catch($DONE);
