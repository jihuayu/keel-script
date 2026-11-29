function descend(value: number): number {
  return value === 0 ? 0 : descend(value - 1) + 1;
}

descend(512);
