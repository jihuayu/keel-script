interface Point {
  x: number;
  y: number;
}

type Pair<T> = [T, T];

function identity<T>(value: T): T {
  return value;
}

const point: Point = { x: 20, y: 22 } satisfies Point;
const pair: Pair<number> = [point.x, point.y];
const selected = identity<Point>(point as Point)!;

selected.x + selected.y + pair[0] - pair[1];
