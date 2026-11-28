/*---
description: Promise.withResolvers resolves its promise asynchronously
esid: sec-promise.withresolvers
features: [Promise.withResolvers]
flags: [async]
---*/
var resolvers = Promise.withResolvers();
var order = [];

resolvers.promise.then(function(value) {
  try {
    assert.sameValue(order.join(","), "sync,after");
    assert.sameValue(value, 42);
    $DONE();
  } catch (error) {
    $DONE(error);
  }
});

order.push("sync");
resolvers.resolve(42);
order.push("after");
