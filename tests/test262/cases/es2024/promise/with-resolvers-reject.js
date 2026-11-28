/*---
description: Promise.withResolvers reject function rejects with the exact value
esid: sec-promise.withresolvers
features: [Promise.withResolvers]
flags: [async]
---*/
var reason = { code: "expected" };
var resolvers = Promise.withResolvers();

resolvers.promise.then(function() {
  $DONE(new Error("promise should not fulfill"));
}, function(error) {
  try {
    assert.sameValue(error, reason);
    $DONE();
  } catch (caught) {
    $DONE(caught);
  }
});

resolvers.reject(reason);
