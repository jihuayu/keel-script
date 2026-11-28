/*---
description: Derived classes compose super, private fields, brands, and static blocks
esid: sec-class-definitions-runtime-semantics-evaluation
features: [class, super, private-fields, static-blocks]
flags: []
---*/
class Base {
  constructor(value) {
    this.value = value;
  }
  doubled() {
    return this.value * 2;
  }
}

class Derived extends Base {
  #extra = 1;
  static {
    this.marker = 42;
  }
  constructor(value) {
    super(value);
  }
  get total() {
    return super.doubled() + this.#extra;
  }
  hasBrand(other) {
    return #extra in other;
  }
}

var instance = new Derived(5);
assert.sameValue(instance.total, 11);
assert.sameValue(Derived.marker, 42);
assert.sameValue(instance.hasBrand(instance), true);
assert.sameValue(instance.hasBrand({}), false);
