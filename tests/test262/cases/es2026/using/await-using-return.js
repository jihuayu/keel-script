/*---
description: await using unwinds before an async function returns
esid: sec-await-using-declarations
features: [explicit-resource-management, Symbol.asyncDispose]
flags: [async]
---*/
var order = [];

(async function() {
  async function run() {
    await using resource = {
      async [Symbol.asyncDispose]() {
        await Promise.resolve();
        order.push("dispose");
      }
    };
    order.push("body");
    return 42;
  }

  try {
    assert.sameValue(await run(), 42);
    assert.compareArray(order, ["body", "dispose"]);
    $DONE();
  } catch (error) {
    $DONE(error);
  }
})().catch($DONE);
