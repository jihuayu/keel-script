function fail(): never {
  throw new TypeError("expected fuzz failure");
}

fail();
