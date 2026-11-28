/*---
description: Assigning to a const binding throws TypeError
esid: sec-putvalue
features: [const]
flags: []
negative:
  phase: runtime
  type: TypeError
---*/
const value = 1;
value = 2;
