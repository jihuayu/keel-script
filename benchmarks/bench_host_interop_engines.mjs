#!/usr/bin/env node
// Cross-engine Host <-> Script Function Binding & Array Data Transfer Benchmark Runner
// Compares:
// 1. kovar-script (`benchmarks/host_interop_bench.kova`: Baseline vs Tier A vs Tier B)
// 2. QuickJS (`2026-06-04 -O2` C API: `JS_NewCFunction`, `JS_Call`, `JS_NewArray` copy vs `JS_NewArrayBuffer` zero-copy + `JS_DetachArrayBuffer`, `JS_GetPropertyUint32` vs `JS_GetTypedArrayBuffer`)
// 3. Node.js (direct V8 execution without `node:vm`, plus N-API / TypedArray copy vs zero-copy shared `ArrayBuffer` view)

import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

function medianUs(fn, iters = 7) {
  fn();
  const samples = [];
  for (let i = 0; i < iters; i++) {
    const t0 = performance.now();
    fn();
    samples.push((performance.now() - t0) * 1000);
  }
  samples.sort((a, b) => a - b);
  return Number(samples[Math.floor(samples.length / 2)].toFixed(2));
}

export function runNodeDirectInteropBench() {
  const hostTable = {
    mad: (a, b) => a * 3 + b,
    stdSumTa: (ta) => {
      let s = 0.0;
      for (let i = 0; i < ta.length; i++) s += Number(ta[i]);
      return s;
    },
    fastSumTa: (ta) => {
      let s = 0.0;
      for (let i = 0; i < ta.length; i++) s += ta[i];
      return s;
    },
  };

  function scriptAdd(a, b) {
    return a * 3 + b;
  }
  function dotArr(a, b) {
    let s = 0.0;
    for (let i = 0; i < 4096; i++) s += a[i] * b[i];
    return s;
  }
  function dotTa(a, b) {
    let s = 0.0;
    for (let i = 0; i < 4096; i++) s += a[i] * b[i];
    return s;
  }
  function mutateFrame(buf, n) {
    for (let i = 0; i < n; i++) buf[i] = (buf[i] + 1) & 255;
    return buf[0] + buf[n - 1];
  }

  const hostV1 = new Float64Array(4096);
  const hostV2 = new Float64Array(4096);
  for (let i = 0; i < 4096; i++) {
    hostV1[i] = (i & 31) * 0.5;
    hostV2[i] = (i & 15) * 0.25;
  }

  const frameU8 = new Uint8Array(65536);
  for (let i = 0; i < 65536; i++) frameU8[i] = i & 255;

  const bigTa = new Float64Array(16384);
  for (let i = 0; i < 16384; i++) bigTa[i] = (i & 63) * 0.25;
  const bigArr = Array.from(bigTa);

  return {
    script_to_host_100k: medianUs(() => {
      let s = 0;
      for (let i = 0; i < 100000; i++) s += hostTable.mad(i, 7);
      return s;
    }),
    host_to_script_100k_apply: medianUs(() => {
      let s = 0;
      for (let i = 0; i < 100000; i++) s += scriptAdd.apply(undefined, [i, 7]);
      return s;
    }),
    host_to_script_100k_direct: medianUs(() => {
      let s = 0;
      for (let i = 0; i < 100000; i++) s += scriptAdd(i, 7);
      return s;
    }),
    host_to_script_f64_4096_copy: medianUs(() => {
      let s = 0;
      for (let iter = 0; iter < 100; iter++) {
        const a1 = Array.from(hostV1);
        const a2 = Array.from(hostV2);
        s += dotArr(a1, a2);
      }
      return s;
    }),
    host_to_script_f64_4096_zc: medianUs(() => {
      let s = 0;
      for (let iter = 0; iter < 100; iter++) {
        const v1 = new Float64Array(hostV1.buffer, hostV1.byteOffset, 4096);
        const v2 = new Float64Array(hostV2.buffer, hostV2.byteOffset, 4096);
        s += dotTa(v1, v2);
      }
      return s;
    }),
    bidi_u8_frame_64k_copy: medianUs(() => {
      let sumBack = 0;
      for (let iter = 0; iter < 50; iter++) {
        const copy = new Uint8Array(frameU8);
        mutateFrame(copy, 65536);
        for (let i = 0; i < 65536; i++) sumBack += copy[i];
      }
      return sumBack;
    }),
    bidi_u8_frame_64k_zc: medianUs(() => {
      let s = 0;
      for (let iter = 0; iter < 50; iter++) {
        const view = new Uint8Array(frameU8.buffer, frameU8.byteOffset, 65536);
        s += mutateFrame(view, 65536);
      }
      return s;
    }),
    script_ta_to_host_slice_16k_boxed: medianUs(() => {
      let s = 0.0;
      for (let i = 0; i < 500; i++) s += hostTable.stdSumTa(bigArr);
      return s;
    }),
    script_ta_to_host_slice_16k_fast: medianUs(() => {
      let s = 0.0;
      for (let i = 0; i < 500; i++) s += hostTable.fastSumTa(bigTa);
      return s;
    }),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify(runNodeDirectInteropBench(), null, 2));
}
