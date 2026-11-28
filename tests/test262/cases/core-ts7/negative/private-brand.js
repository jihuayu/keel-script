/*---
description: Reading a private field from an unrelated receiver throws TypeError
esid: sec-privatefieldget
features: [private-fields]
flags: []
negative:
  phase: runtime
  type: TypeError
---*/
class Box {
  #value = 1;
  read(other) {
    return other.#value;
  }
}

new Box().read({});
