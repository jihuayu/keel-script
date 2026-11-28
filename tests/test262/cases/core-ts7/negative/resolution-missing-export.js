/*---
description: Missing module exports are reported during resolution
esid: sec-source-text-module-records
features: [modules]
flags: [module]
negative:
  phase: resolution
  type: SyntaxError
---*/
import { missingExport } from "./_resolution-helper.js";

missingExport;
