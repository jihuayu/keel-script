interface Item<T> {
  value: T;
}

type Pair = [number, number];

function pick<T>(item: Item<T>): T {
  return item.value;
}

const pair: Pair = [20, 22];
const item: Item<number> = { value: pair[0] + pair[1] };
pick<number>(item as Item<number>)!;
