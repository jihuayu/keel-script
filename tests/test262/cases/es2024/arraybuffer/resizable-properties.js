/*---
description: Resizable ArrayBuffer exposes resizable and maxByteLength
esid: sec-get-arraybuffer.prototype.maxbytelength
features: [resizable-arraybuffer]
flags: []
---*/
var resizable = new ArrayBuffer(2, { maxByteLength: 8 });
var fixed = new ArrayBuffer(2);

assert.sameValue(resizable.resizable, true);
assert.sameValue(resizable.maxByteLength, 8);
assert.sameValue(resizable.byteLength, 2);
assert.sameValue(fixed.resizable, false);
assert.sameValue(fixed.maxByteLength, 2);
