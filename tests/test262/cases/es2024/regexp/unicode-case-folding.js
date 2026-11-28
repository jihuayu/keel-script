/*---
description: Unicode-aware ignoreCase uses simple case folding
esid: sec-runtime-semantics-canonicalize-ch
features: [RegExp, RegExp.unicode]
flags: []
---*/
assert.sameValue(/^k$/iu.test("\u212A"), true);
assert.sameValue(/^k$/i.test("\u212A"), false);
assert.sameValue(/\w/iu.test("\u017F"), true);
