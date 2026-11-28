/*---
description: JSON import attributes expose the parsed module as the default export
esid: sec-source-text-module-records
features: [import-attributes, json-modules]
flags: [module]
---*/
import config from "./_fixtures/import-attributes.json" with { type: "json" };

assert.sameValue(config.answer, 42);
assert.sameValue(Object.hasOwn(config, "answer"), true);
