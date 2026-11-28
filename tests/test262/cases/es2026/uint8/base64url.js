/*---
description: Uint8Array supports base64url and omitted padding
esid: sec-uint8array.prototype.tobase64
features: [Uint8Array.fromBase64, Uint8Array.prototype.toBase64]
flags: []
---*/
var bytes = Uint8Array.fromBase64("-_8", { alphabet: "base64url" });

assert.sameValue(bytes.toHex(), "fbff");
assert.sameValue(bytes.toBase64({ alphabet: "base64url", omitPadding: true }), "-_8");
