/*---
description: String.prototype.isWellFormed detects lone surrogate code units
esid: sec-string.prototype.iswellformed
features: [String.prototype.isWellFormed]
flags: []
---*/
assert.sameValue("abc".isWellFormed(), true);
assert.sameValue("\uD800".isWellFormed(), false);
assert.sameValue("😀".isWellFormed(), true);
