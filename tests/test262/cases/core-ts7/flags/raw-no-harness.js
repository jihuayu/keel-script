// Copyright 2026 Kovar Authors
/* SPDX-License-Identifier: BSD-3-Clause */

/*---
description: Raw tests run without standard or requested harness files
esid: sec-test262-raw
features: [test262-flags]
flags: [raw]
includes: [assert.js]
---*/
if (typeof Test262Error !== "undefined") {
  throw new Error("raw test unexpectedly loaded a harness file");
}
