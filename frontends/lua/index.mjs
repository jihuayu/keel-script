export * from './errors.mjs';
export * from './ast.mjs';
export * from './lexer.mjs';
export * from './parser.mjs';
export * from './resolver.mjs';

import { tokenize } from './lexer.mjs';
import { parse } from './parser.mjs';
import { resolve } from './resolver.mjs';

export const FRONTEND_VERSION = 'lua-5.4.8/0.1.0';

export function compile(source, options = {}) {
    return resolve(source, options);
}

export function check(source, options = {}) {
    try {
        resolve(source, options);
        return { ok: true, error: null };
    } catch (error) {
        return { ok: false, error };
    }
}

export const frontend = Object.freeze({
    version: FRONTEND_VERSION,
    tokenize,
    parse,
    resolve,
    analyze: resolve,
    compile,
    check,
});

export default frontend;
