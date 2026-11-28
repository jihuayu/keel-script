/*---
description: TypeScript overload headers and fake this parameters are erased
esid: sec-typescript-type-stripping
features: [typescript, overloads, this-parameter]
flags: []
---*/
function pick(this: { base: number }, value: number, extra: number): number;
function pick(this: { base: number }, value: string, extra: number): string;
function pick(this: { base: number }, value: number | string, extra: number) {
  return typeof value === "number" ? this.base + value + extra : value;
}

assert.sameValue(pick.call({ base: 1 }, 4, 2), 7);
assert.sameValue(pick.call({ base: 1 }, "value", 2), "value");
