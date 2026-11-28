/*---
description: Calling a non-callable value fails during evaluation
esid: sec-call
features:
  - syntax
flags:
  - noStrict
negative:
  phase: runtime
  type: TypeError
---*/
const notCallable = null;

notCallable();
