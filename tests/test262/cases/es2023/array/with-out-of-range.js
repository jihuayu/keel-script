/*---
description: Array.prototype.with rejects an out-of-range index with RangeError
esid: sec-array.prototype.with
features: [Array.prototype.with]
flags: []
negative:
  phase: runtime
  type: RangeError
---*/
[1, 2].with(2, 0);
