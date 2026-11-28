/*---
description: Resizing an ArrayBuffer updates tracking TypedArray views
esid: sec-arraybuffer.prototype.resize
features: [resizable-arraybuffer]
flags: []
---*/
var buffer = new ArrayBuffer(2, { maxByteLength: 8 });
var view = new Uint8Array(buffer);
view[0] = 7;

buffer.resize(5);
assert.sameValue(view.length, 5);
assert.sameValue(view[0], 7);
assert.sameValue(view[4], 0);

buffer.resize(1);
assert.sameValue(view.length, 1);
assert.sameValue(view[0], 7);
