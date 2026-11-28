/*---
description: Uint8Array converts to and from exact hexadecimal data
esid: sec-uint8array.fromhex
features: [Uint8Array.fromHex, Uint8Array.prototype.toHex]
flags: []
---*/
var bytes = Uint8Array.fromHex("00ff107f");

assert.sameValue(bytes.length, 4);
assert.sameValue(bytes[0], 0);
assert.sameValue(bytes[1], 255);
assert.sameValue(bytes[2], 16);
assert.sameValue(bytes[3], 127);
assert.sameValue(bytes.toHex(), "00ff107f");
