/*---
description: typeof still throws ReferenceError for a lexical binding in its TDZ
esid: sec-typeof-operator
features: [temporal-dead-zone, typeof]
flags: []
negative:
  phase: runtime
  type: ReferenceError
---*/
typeof notInitialized;
let notInitialized = 1;
