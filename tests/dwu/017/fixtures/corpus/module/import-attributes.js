/*---
description: JSON modules use import attributes in module code
esid: sec-import-call-runtime-semantics-evaluation
features: [import-attributes, json-modules]
flags: [module]
---*/
import data from "./data.json" with { type: "json" };

export const answer = data.answer;
