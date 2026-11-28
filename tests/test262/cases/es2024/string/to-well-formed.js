/*---
description: String.prototype.toWellFormed replaces lone surrogates with U+FFFD
esid: sec-string.prototype.towellformed
features: [String.prototype.toWellFormed]
flags: []
---*/
assert.sameValue("\uD800x".toWellFormed(), "\uFFFDx");
assert.sameValue("😀".toWellFormed(), "😀");
