/*---
description: JSON.parse reports malformed input as a runtime SyntaxError
esid: sec-json.parse
features: [JSON.parse, syntax]
flags: []
negative:
  phase: runtime
  type: SyntaxError
---*/
JSON.parse("{");
