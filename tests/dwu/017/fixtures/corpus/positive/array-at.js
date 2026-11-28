// Copyright (C) 2023 Ecma International.  All rights reserved.
// This code is governed by the BSD license found in the LICENSE file.
/*---
description: Array.prototype.at supports negative indexes
esid: sec-array.prototype.at
features:
  - Array.prototype.at
flags: []
locale: [en, en-US]
---*/
const values = [1, 2, 3];

assert.sameValue(values.at(-1), 3);
assert.sameValue(values.at(-4), undefined);
