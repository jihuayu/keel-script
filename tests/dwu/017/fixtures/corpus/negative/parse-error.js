/*---
description: A malformed declaration is rejected while parsing
esid: sec-ecmascript-language-statements-and-declarations
features: [syntax]
flags: []
negative: {phase: parse, type: SyntaxError}
---*/
let missingInitializer = ;
