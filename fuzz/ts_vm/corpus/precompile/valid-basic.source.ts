interface Box<T> {
  value: T;
}

const box: Box<number> = { value: 42 };
box.value;
