/*---
description: Promise.withResolvers returns a promise, resolve function, and reject function
esid: sec-promise.withresolvers
features: [Promise.withResolvers]
flags: []
---*/
var resolvers = Promise.withResolvers();

assert.sameValue(resolvers.promise instanceof Promise, true);
assert.sameValue(typeof resolvers.resolve, "function");
assert.sameValue(typeof resolvers.reject, "function");
assert.sameValue(Object.hasOwn(resolvers, "promise"), true);
