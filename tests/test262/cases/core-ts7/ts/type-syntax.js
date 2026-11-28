/*---
description: TypeScript 7 type syntax is erased without changing runtime behavior
esid: sec-typescript-type-stripping
features: [typescript, type-stripping, interface, generics, satisfies]
flags: []
---*/
interface Point {
  x: number;
  y: number;
}

type Pair<T> = [T, T];

function identity<T>(value: T): T {
  return value;
}

const point: Point = { x: 1, y: 2 } satisfies Point;
const pair: Pair<number> = [3, 4];
const selected = identity<Point>(point as Point)!;

assert.sameValue(selected.x + selected.y, 3);
assert.compareArray(pair, [3, 4]);
