import { duringCycle } from "./_cycle-b.js";

export var marker = 1;
export let lexical = 2;

export function hoisted() {
  let tdz;
  try {
    lexical;
  } catch (error) {
    tdz = error.name;
  }
  return marker === undefined && tdz === "ReferenceError" ? 42 : -1;
}

export const answer = duringCycle;
