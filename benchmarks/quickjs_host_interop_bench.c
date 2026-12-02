// QuickJS C API Host <-> Script Function Binding & Array Data Transfer Benchmark Suite
// Build:
//   gcc -O2 benchmarks/quickjs_host_interop_bench.c -I/path/to/quickjs /path/to/quickjs/libquickjs.a -lm -lpthread -ldl -o quickjs_host_interop_bench

#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <time.h>
#include "quickjs.h"

static int64_t now_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (int64_t)ts.tv_sec * 1000000000LL + (int64_t)ts.tv_nsec;
}

static int cmp_i64(const void *a, const void *b) {
    int64_t va = *(const int64_t *)a;
    int64_t vb = *(const int64_t *)b;
    return (va > vb) - (va < vb);
}

static int64_t median_us(int64_t *samples, int n) {
    qsort(samples, n, sizeof(int64_t), cmp_i64);
    return samples[n / 2] / 1000;
}

static JSValue c_host_mad(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    int64_t a = 0, b = 0;
    JS_ToInt64(ctx, &a, argv[0]);
    JS_ToInt64(ctx, &b, argv[1]);
    return JS_NewInt64(ctx, a * 3 + b);
}

static JSValue c_std_sum_ta(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    double sum = 0.0;
    for (uint32_t i = 0; i < 16384; i++) {
        JSValue v = JS_GetPropertyUint32(ctx, argv[0], i);
        double d = 0.0;
        JS_ToFloat64(ctx, &d, v);
        JS_FreeValue(ctx, v);
        sum += d;
    }
    return JS_NewFloat64(ctx, sum);
}

static JSValue c_fast_sum_ta(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    size_t byte_offset = 0, byte_len = 0, bytes_per_elem = 0;
    JSValue ab = JS_GetTypedArrayBuffer(ctx, argv[0], &byte_offset, &byte_len, &bytes_per_elem);
    size_t ab_size = 0;
    uint8_t *raw = JS_GetArrayBuffer(ctx, &ab_size, ab);
    JS_FreeValue(ctx, ab);
    const double *ptr = (const double *)(raw + byte_offset);
    size_t len = byte_len / sizeof(double);
    double sum = 0.0;
    for (size_t i = 0; i < len; i++) {
        sum += ptr[i];
    }
    return JS_NewFloat64(ctx, sum);
}

static void noop_free_ab(JSRuntime *rt, void *opaque, void *ptr) {
    (void)rt;
    (void)opaque;
    (void)ptr;
}

int main(void) {
    JSRuntime *rt = JS_NewRuntime();
    JSContext *ctx = JS_NewContext(rt);
    JSValue global = JS_GetGlobalObject(ctx);

    JS_SetPropertyStr(ctx, global, "hostMad", JS_NewCFunction(ctx, c_host_mad, "hostMad", 2));
    JS_SetPropertyStr(ctx, global, "stdSumTa", JS_NewCFunction(ctx, c_std_sum_ta, "stdSumTa", 1));
    JS_SetPropertyStr(ctx, global, "fastSumTa", JS_NewCFunction(ctx, c_fast_sum_ta, "fastSumTa", 1));

    const char *src =
        "function benchHostMad() { let s = 0; for (let i = 0; i < 100000; i = i + 1) { s = s + hostMad(i, 7); } return s; }\n"
        "function scriptAdd(a, b) { return a * 3 + b; }\n"
        "function dotArr(a, b) { let s = 0.0; for (let i = 0; i < 4096; i = i + 1) { s = s + a[i] * b[i]; } return s; }\n"
        "function dotTa(ab1, ab2) { const a = new Float64Array(ab1); const b = new Float64Array(ab2); let s = 0.0; for (let i = 0; i < 4096; i = i + 1) { s = s + a[i] * b[i]; } return s; }\n"
        "function mutateFrame(ab, n) { const buf = new Uint8Array(ab); for (let i = 0; i < n; i = i + 1) { buf[i] = (buf[i] + 1) & 255; } return buf[0] + buf[n - 1]; }\n"
        "const bigTa = new Float64Array(16384); for (let i = 0; i < 16384; i = i + 1) { bigTa[i] = (i & 63) * 0.25; }\n"
        "function benchStdSlice() { let s = 0.0; for (let i = 0; i < 500; i = i + 1) { s = s + stdSumTa(bigTa); } return s; }\n"
        "function benchFastSlice() { let s = 0.0; for (let i = 0; i < 500; i = i + 1) { s = s + fastSumTa(bigTa); } return s; }\n";

    JSValue eval_res = JS_Eval(ctx, src, strlen(src), "<interop>", JS_EVAL_TYPE_GLOBAL);
    JS_FreeValue(ctx, eval_res);

    JSValue fn_host_mad = JS_GetPropertyStr(ctx, global, "benchHostMad");
    JSValue fn_script_add = JS_GetPropertyStr(ctx, global, "scriptAdd");
    JSValue fn_dot_arr = JS_GetPropertyStr(ctx, global, "dotArr");
    JSValue fn_dot_ta = JS_GetPropertyStr(ctx, global, "dotTa");
    JSValue fn_mutate = JS_GetPropertyStr(ctx, global, "mutateFrame");
    JSValue fn_std_slice = JS_GetPropertyStr(ctx, global, "benchStdSlice");
    JSValue fn_fast_slice = JS_GetPropertyStr(ctx, global, "benchFastSlice");

    int64_t s1[7], s2[7], s3_copy[7], s3_zc[7], s4_copy[7], s4_zc[7], s5_std[7], s5_fast[7];

    for (int r = 0; r < 7; r++) {
        int64_t t0 = now_ns();
        JSValue v = JS_Call(ctx, fn_host_mad, JS_UNDEFINED, 0, NULL);
        JS_FreeValue(ctx, v);
        s1[r] = now_ns() - t0;
    }

    for (int r = 0; r < 7; r++) {
        int64_t t0 = now_ns();
        for (int i = 0; i < 100000; i++) {
            JSValue args[2] = { JS_NewInt32(ctx, i), JS_NewInt32(ctx, 7) };
            JSValue v = JS_Call(ctx, fn_script_add, JS_UNDEFINED, 2, args);
            JS_FreeValue(ctx, v);
        }
        s2[r] = now_ns() - t0;
    }

    double *host_v1 = (double *)malloc(4096 * sizeof(double));
    double *host_v2 = (double *)malloc(4096 * sizeof(double));
    for (int i = 0; i < 4096; i++) {
        host_v1[i] = (i & 31) * 0.5;
        host_v2[i] = (i & 15) * 0.25;
    }
    for (int r = 0; r < 7; r++) {
        int64_t t0 = now_ns();
        for (int iter = 0; iter < 100; iter++) {
            JSValue a1 = JS_NewArray(ctx);
            JSValue a2 = JS_NewArray(ctx);
            for (uint32_t i = 0; i < 4096; i++) {
                JS_SetPropertyUint32(ctx, a1, i, JS_NewFloat64(ctx, host_v1[i]));
                JS_SetPropertyUint32(ctx, a2, i, JS_NewFloat64(ctx, host_v2[i]));
            }
            JSValue args[2] = { a1, a2 };
            JSValue v = JS_Call(ctx, fn_dot_arr, JS_UNDEFINED, 2, args);
            JS_FreeValue(ctx, v);
            JS_FreeValue(ctx, a1);
            JS_FreeValue(ctx, a2);
        }
        int64_t t1 = now_ns();
        for (int iter = 0; iter < 100; iter++) {
            JSValue ab1 = JS_NewArrayBuffer(ctx, (uint8_t *)host_v1, 4096 * sizeof(double), noop_free_ab, NULL, 0);
            JSValue ab2 = JS_NewArrayBuffer(ctx, (uint8_t *)host_v2, 4096 * sizeof(double), noop_free_ab, NULL, 0);
            JSValue args[2] = { ab1, ab2 };
            JSValue v = JS_Call(ctx, fn_dot_ta, JS_UNDEFINED, 2, args);
            JS_FreeValue(ctx, v);
            JS_DetachArrayBuffer(ctx, ab1);
            JS_DetachArrayBuffer(ctx, ab2);
            JS_FreeValue(ctx, ab1);
            JS_FreeValue(ctx, ab2);
        }
        int64_t t2 = now_ns();
        s3_copy[r] = t1 - t0;
        s3_zc[r] = t2 - t1;
    }

    uint8_t *frame = (uint8_t *)malloc(65536);
    for (int i = 0; i < 65536; i++) frame[i] = (uint8_t)(i & 255);
    for (int r = 0; r < 7; r++) {
        int64_t t0 = now_ns();
        for (int iter = 0; iter < 50; iter++) {
            JSValue ab = JS_NewArrayBufferCopy(ctx, frame, 65536);
            JSValue args[2] = { ab, JS_NewInt32(ctx, 65536) };
            JSValue v = JS_Call(ctx, fn_mutate, JS_UNDEFINED, 2, args);
            JS_FreeValue(ctx, v);
            size_t sz = 0;
            uint8_t *p = JS_GetArrayBuffer(ctx, &sz, ab);
            volatile int64_t sum_back = 0;
            for (int i = 0; i < 65536; i++) sum_back += p[i];
            (void)sum_back;
            JS_FreeValue(ctx, ab);
        }
        int64_t t1 = now_ns();
        for (int iter = 0; iter < 50; iter++) {
            JSValue ab = JS_NewArrayBuffer(ctx, frame, 65536, noop_free_ab, NULL, 0);
            JSValue args[2] = { ab, JS_NewInt32(ctx, 65536) };
            JSValue v = JS_Call(ctx, fn_mutate, JS_UNDEFINED, 2, args);
            JS_FreeValue(ctx, v);
            JS_DetachArrayBuffer(ctx, ab);
            JS_FreeValue(ctx, ab);
        }
        int64_t t2 = now_ns();
        s4_copy[r] = t1 - t0;
        s4_zc[r] = t2 - t1;
    }

    for (int r = 0; r < 7; r++) {
        int64_t t0 = now_ns();
        JSValue v1 = JS_Call(ctx, fn_std_slice, JS_UNDEFINED, 0, NULL);
        JS_FreeValue(ctx, v1);
        int64_t t1 = now_ns();
        JSValue v2 = JS_Call(ctx, fn_fast_slice, JS_UNDEFINED, 0, NULL);
        JS_FreeValue(ctx, v2);
        int64_t t2 = now_ns();
        s5_std[r] = t1 - t0;
        s5_fast[r] = t2 - t1;
    }

    printf("QJS:script_to_host_100k=%lld\n", (long long)median_us(s1, 7));
    printf("QJS:host_to_script_100k=%lld\n", (long long)median_us(s2, 7));
    printf("QJS:host_to_script_f64_4096_copy=%lld\n", (long long)median_us(s3_copy, 7));
    printf("QJS:host_to_script_f64_4096_zc=%lld\n", (long long)median_us(s3_zc, 7));
    printf("QJS:bidi_u8_frame_64k_copy=%lld\n", (long long)median_us(s4_copy, 7));
    printf("QJS:bidi_u8_frame_64k_zc=%lld\n", (long long)median_us(s4_zc, 7));
    printf("QJS:script_ta_to_host_slice_16k_std=%lld\n", (long long)median_us(s5_std, 7));
    printf("QJS:script_ta_to_host_slice_16k_fast=%lld\n", (long long)median_us(s5_fast, 7));

    free(host_v1);
    free(host_v2);
    free(frame);
    JS_FreeValue(ctx, fn_host_mad);
    JS_FreeValue(ctx, fn_script_add);
    JS_FreeValue(ctx, fn_dot_arr);
    JS_FreeValue(ctx, fn_dot_ta);
    JS_FreeValue(ctx, fn_mutate);
    JS_FreeValue(ctx, fn_std_slice);
    JS_FreeValue(ctx, fn_fast_slice);
    JS_FreeValue(ctx, global);
    JS_FreeContext(ctx);
    JS_FreeRuntime(rt);
    return 0;
}
