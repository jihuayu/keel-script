function fib(value: number): number {
  return value < 2 ? value : fib(value - 1) + fib(value - 2);
}

const values = [fib(10), fib(12), fib(14)];
values.reduce((left: number, right: number) => left + right, 0);
