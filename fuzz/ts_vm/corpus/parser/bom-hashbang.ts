#!/usr/bin/env -S deno run
type Payload = { readonly answer: number };
const payload: Payload = { answer: 42 };
payload.answer;
