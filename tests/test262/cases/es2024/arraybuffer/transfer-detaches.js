/*---
description: ArrayBuffer.prototype.transfer detaches the source and preserves bytes
esid: sec-arraybuffer.prototype.transfer
features: [ArrayBuffer.transfer]
flags: []
---*/
var source = new ArrayBuffer(2, { maxByteLength: 8 });
var bytes = new Uint8Array(source);
bytes[0] = 7;
bytes[1] = 9;

var transferred = source.transfer(4);
assert.sameValue(source.detached, true);
assert.sameValue(source.byteLength, 0);
assert.sameValue(transferred.byteLength, 4);
assert.compareArray(Array.from(new Uint8Array(transferred)), [7, 9, 0, 0]);
