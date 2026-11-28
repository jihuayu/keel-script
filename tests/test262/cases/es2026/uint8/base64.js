/*---
description: Uint8Array converts to and from standard padded base64
esid: sec-uint8array.frombse64
features: [Uint8Array.fromBase64, Uint8Array.prototype.toBase64]
flags: []
---*/
var bytes = Uint8Array.fromBase64("AP8Qfw==");

assert.sameValue(bytes.toHex(), "00ff107f");
assert.sameValue(bytes.toBase64(), "AP8Qfw==");
