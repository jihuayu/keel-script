/*---
description: Invalid variable initializer syntax is rejected during compilation
esid: sec-ecmascript-language-lexical-grammar
features: [syntax]
flags: []
negative:
  phase: parse
  type: SyntaxError
---*/
let broken = ;
