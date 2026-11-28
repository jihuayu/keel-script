/*---
description: import type declarations are erased and do not require runtime exports
esid: sec-typescript-type-stripping
features: [typescript, import-type]
flags: [module]
---*/
import type { Payload } from "./_types-only.ts";

interface Envelope {
  payload: Payload;
}

const envelope: Envelope = { payload: 42 } as Envelope;

assert.sameValue(envelope.payload, 42);
