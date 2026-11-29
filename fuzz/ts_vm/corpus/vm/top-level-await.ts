async function compute(): Promise<number> {
  return await Promise.resolve(42);
}

await compute();
