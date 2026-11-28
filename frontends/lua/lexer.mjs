import { LuaLexError, makeSpan } from './errors.mjs';

export { LuaLexError, LuaSyntaxError } from './errors.mjs';

export const TokenType = Object.freeze({
    EOF: 'eof',
    NAME: 'name',
    KEYWORD: 'keyword',
    INTEGER: 'integer',
    FLOAT: 'float',
    STRING: 'string',
    SYMBOL: 'symbol',
});

export const TokenKind = TokenType;

const KEYWORD_LOOKUP = new Set([
    'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for',
    'function', 'goto', 'if', 'in', 'local', 'nil', 'not', 'or',
    'repeat', 'return', 'then', 'true', 'until', 'while',
]);

export const KEYWORDS = Object.freeze(new Set(KEYWORD_LOOKUP));

const MULTI_SYMBOLS = Object.freeze([
    '...', '..', '::', '//', '<<', '>>', '~=', '==', '<=', '>=',
]);

const SINGLE_SYMBOLS = new Set('+-*/%^#&~|<>=(){}[];:, .'.replaceAll(' ', ''));

const I64_LIMIT = 1n << 63n;
const U64_LIMIT = 1n << 64n;
const UTF8_LIMIT = 0x7fffffff;

const SIMPLE_ESCAPES = Object.freeze({
    a: 0x07,
    b: 0x08,
    f: 0x0c,
    n: 0x0a,
    r: 0x0d,
    t: 0x09,
    v: 0x0b,
    '\\': 0x5c,
    '"': 0x22,
    "'": 0x27,
});

function isDigit(code) {
    return code >= 0x30 && code <= 0x39;
}

function isHexDigit(code) {
    return (code >= 0x30 && code <= 0x39)
        || (code >= 0x41 && code <= 0x46)
        || (code >= 0x61 && code <= 0x66);
}

function isAsciiLetter(code) {
    return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

function isNameStart(code) {
    return code === 0x5f || isAsciiLetter(code);
}

function isNameContinue(code) {
    return isNameStart(code) || isDigit(code);
}

function isNumeralContinue(code) {
    return isNameContinue(code) || code === 0x2e;
}

function isWhitespaceCode(code) {
    return code === 0x20 || code === 0x09 || code === 0x0b || code === 0x0c;
}

function hexValue(code) {
    if (code >= 0x30 && code <= 0x39) return code - 0x30;
    if (code >= 0x41 && code <= 0x46) return code - 0x41 + 10;
    return code - 0x61 + 10;
}

function appendUtf8(bytes, value) {
    if (value <= 0x7f) {
        bytes.push(value);
    } else if (value <= 0x7ff) {
        bytes.push(0xc0 | (value >> 6), 0x80 | (value & 0x3f));
    } else if (value <= 0xffff) {
        bytes.push(0xe0 | (value >> 12), 0x80 | ((value >> 6) & 0x3f),
            0x80 | (value & 0x3f));
    } else if (value <= 0x1fffff) {
        bytes.push(0xf0 | (value >> 18), 0x80 | ((value >> 12) & 0x3f),
            0x80 | ((value >> 6) & 0x3f), 0x80 | (value & 0x3f));
    } else if (value <= 0x3ffffff) {
        bytes.push(0xf8 | (value >> 24), 0x80 | ((value >> 18) & 0x3f),
            0x80 | ((value >> 12) & 0x3f), 0x80 | ((value >> 6) & 0x3f),
            0x80 | (value & 0x3f));
    } else {
        bytes.push(0xfc | (value >> 30), 0x80 | ((value >> 24) & 0x3f),
            0x80 | ((value >> 18) & 0x3f), 0x80 | ((value >> 12) & 0x3f),
            0x80 | ((value >> 6) & 0x3f), 0x80 | (value & 0x3f));
    }
}

function bytesToBinary(bytes) {
    const chunks = [];
    let chunk = '';
    for (const byte of bytes) {
        chunk += String.fromCharCode(byte);
        if (chunk.length >= 4096) {
            chunks.push(chunk);
            chunk = '';
        }
    }
    chunks.push(chunk);
    return chunks.join('');
}

function bytesToHex(bytes) {
    let result = '';
    for (const byte of bytes) result += byte.toString(16).padStart(2, '0');
    return result;
}

function decodeUtf8(bytes) {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
    } catch {
        return bytesToBinary(bytes);
    }
}

function roundQuotient(quotient, remainder, denominator) {
    const twice = remainder * 2n;
    if (twice > denominator || (twice === denominator && (quotient & 1n) === 1n)) {
        return quotient + 1n;
    }
    return quotient;
}

function parseHexFloat(raw) {
    let body = raw.slice(2);
    let exponent = 0;
    const exponentIndex = body.search(/[pP]/);
    if (exponentIndex >= 0) {
        exponent = Number(body.slice(exponentIndex + 1));
        body = body.slice(0, exponentIndex);
    }
    const point = body.indexOf('.');
    let fractionDigits = 0;
    let digits = body;
    if (point >= 0) {
        fractionDigits = body.length - point - 1;
        digits = body.slice(0, point) + body.slice(point + 1);
    }
    if (digits === '') return 0;
    let significand = 0n;
    for (let index = 0; index < digits.length; index += 1) {
        significand = (significand << 4n) | BigInt(hexValue(digits.charCodeAt(index)));
    }
    if (significand === 0n) return 0;
    let binaryExponent = exponent - 4 * fractionDigits;
    let topExponent = binaryExponent + Math.max(0, significand.toString(2).length - 1);
    if (topExponent > 1023) return Infinity;
    if (topExponent < -1080) return 0;

    if (topExponent >= -1022) {
        const bits = significand.toString(2).length;
        if (bits > 53) {
            const shift = bits - 53;
            const divisor = 1n << BigInt(shift);
            let quotient = significand >> BigInt(shift);
            const remainder = significand & (divisor - 1n);
            quotient = roundQuotient(quotient, remainder, divisor);
            if (quotient === (1n << 53n)) {
                quotient >>= 1n;
                binaryExponent += 1;
            }
            significand = quotient;
            binaryExponent += shift;
        } else if (bits < 53) {
            const shift = 53 - bits;
            significand <<= BigInt(shift);
            binaryExponent -= shift;
        }
        return Number(significand) * (2 ** binaryExponent);
    }

    const scale = binaryExponent + 1074;
    let quantum;
    if (scale >= 0) {
        quantum = significand << BigInt(scale);
    } else {
        const denominator = 1n << BigInt(-scale);
        quantum = roundQuotient(significand / denominator, significand % denominator, denominator);
    }
    return Number(quantum) * (2 ** -1074);
}

function parseDecimalFloat(raw) {
    const value = Number(raw);
    if (Number.isNaN(value)) throw new Error('malformed number');
    return value;
}

function parseNumeral(raw, hexadecimal) {
    if (hexadecimal) {
        const valid = /^(?:[0-9a-fA-F]+(?:\.[0-9a-fA-F]*)?|\.[0-9a-fA-F]+)(?:[pP][+-]?[0-9]+)?$/;
        if (!valid.test(raw.slice(2))) throw new Error('malformed number');
        const isFloat = raw.includes('.') || /[pP]/.test(raw);
        if (isFloat) {
            return { type: TokenType.FLOAT, value: parseHexFloat(raw), raw };
        }
        let unsigned = 0n;
        const digits = raw.slice(2);
        for (let index = 0; index < digits.length; index += 1) {
            unsigned = (unsigned * 16n) + BigInt(hexValue(digits.charCodeAt(index)));
        }
        unsigned %= U64_LIMIT;
        const signed = unsigned >= I64_LIMIT ? unsigned - U64_LIMIT : unsigned;
        return { type: TokenType.INTEGER, value: signed, raw };
    }

    const valid = /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;
    if (!valid.test(raw)) throw new Error('malformed number');
    const isFloat = raw.includes('.') || /[eE]/.test(raw);
    if (isFloat) {
        return { type: TokenType.FLOAT, value: parseDecimalFloat(raw), raw };
    }
    const integer = BigInt(raw);
    if (integer < I64_LIMIT) {
        return { type: TokenType.INTEGER, value: integer, raw };
    }
    return { type: TokenType.FLOAT, value: parseDecimalFloat(raw), raw };
}

export class Lexer {
    constructor(source, options = {}) {
        if (typeof source !== 'string') {
            throw new TypeError('Lua source must be a string');
        }
        this.source = source;
        this.length = source.length;
        this.filename = options.filename ?? null;
        this.index = 0;
        this.line = 1;
        this.lineStart = 0;
        this.comments = [];
    }

    position() {
        return {
            offset: this.index,
            line: this.line,
            column: this.index - this.lineStart + 1,
        };
    }

    span(start, end = this.position()) {
        return makeSpan(start, end);
    }

    currentCode(offset = 0) {
        return this.source.charCodeAt(this.index + offset);
    }

    current(offset = 0) {
        return this.source[this.index + offset];
    }

    fail(detail, start = this.position(), code = 'lexer-error', end = start) {
        throw new LuaLexError(detail, {
            filename: this.filename,
            source: this.source,
            span: this.span(start, end),
            code,
        });
    }

    consumeNewline() {
        const first = this.currentCode();
        this.index += 1;
        const next = this.currentCode();
        if ((next === 10 || next === 13) && next !== first) this.index += 1;
        this.line += 1;
        this.lineStart = this.index;
        return 0x0a;
    }

    longBracketLevel(offset = 0) {
        if (this.current(offset) !== '[') return -1;
        let cursor = this.index + offset + 1;
        while (this.source[cursor] === '=') cursor += 1;
        if (this.source[cursor] === '[') return cursor - (this.index + offset) - 1;
        return -1;
    }

    consumeLongBracket(level, start) {
        const equals = '='.repeat(level);
        this.index += level + 2;
        if (this.current() === '\n' || this.current() === '\r') this.consumeNewline();
        const bytes = [];
        while (this.index < this.length) {
            const char = this.current();
            if (char === ']') {
                let cursor = this.index + 1;
                let count = 0;
                while (this.source[cursor] === '=') {
                    count += 1;
                    cursor += 1;
                }
                if (count === level && this.source[cursor] === ']') {
                    this.index = cursor + 1;
                    return bytes;
                }
            }
            if (char === '\n' || char === '\r') {
                bytes.push(this.consumeNewline());
                continue;
            }
            const codePoint = this.source.codePointAt(this.index);
            if (codePoint <= 0x7f) {
                bytes.push(codePoint);
                this.index += 1;
            } else {
                appendUtf8(bytes, codePoint);
                this.index += codePoint > 0xffff ? 2 : 1;
            }
        }
        this.fail(`unfinished long string (starting with '['${equals}[)`,
            start, 'unfinished-long-string', this.position());
        return bytes;
    }

    skipLongComment(start) {
        const level = this.longBracketLevel();
        const equals = '='.repeat(level);
        this.index += level + 2;
        while (this.index < this.length) {
            const char = this.current();
            if (char === ']') {
                let cursor = this.index + 1;
                let count = 0;
                while (this.source[cursor] === '=') {
                    count += 1;
                    cursor += 1;
                }
                if (count === level && this.source[cursor] === ']') {
                    this.index = cursor + 1;
                    const text = this.source.slice(start.offset, this.index);
                    this.comments.push({
                        type: 'LongComment',
                        kind: 'LongComment',
                        value: text,
                        text,
                        raw: text,
                        long: true,
                        span: this.span(start),
                    });
                    return;
                }
            }
            if (char === '\n' || char === '\r') {
                this.consumeNewline();
            } else {
                const codePoint = this.source.codePointAt(this.index);
                this.index += codePoint > 0xffff ? 2 : 1;
            }
        }
        this.fail(`unfinished long comment (starting with '['${equals}[)`,
            start, 'unfinished-long-comment', this.position());
    }

    skipTrivia() {
        while (this.index < this.length) {
            const code = this.currentCode();
            if (isWhitespaceCode(code) || code === 10 || code === 13) {
                if (code === 10 || code === 13) {
                    this.consumeNewline();
                } else {
                    this.index += 1;
                }
                continue;
            }
            if (this.current() === '-' && this.current(1) === '-') {
                const start = this.position();
                this.index += 2;
                if (this.current() === '[' && this.longBracketLevel() >= 0) {
                    this.skipLongComment(start);
                    continue;
                }
                const contentStart = this.index;
                while (this.index < this.length) {
                    const next = this.currentCode();
                    if (next === 10 || next === 13) break;
                    this.index += 1;
                }
                const text = this.source.slice(start.offset, this.index);
                this.comments.push({
                    type: 'Comment',
                    kind: 'Comment',
                    value: this.source.slice(contentStart, this.index),
                    text,
                    raw: text,
                    long: false,
                    span: this.span(start),
                });
                continue;
            }
            break;
        }
    }

    makeToken(type, value, start, fields = {}) {
        const end = this.position();
        const span = this.span(start, end);
        return {
            type,
            kind: type,
            value,
            raw: this.source.slice(start.offset, end.offset),
            span,
            loc: {
                start: { line: span.start.line, column: span.start.column },
                end: { line: span.end.line, column: span.end.column },
            },
            line: span.start.line,
            column: span.start.column,
            endLine: span.end.line,
            endColumn: span.end.column,
            startOffset: span.start.offset,
            endOffset: span.end.offset,
            ...fields,
        };
    }

    scanName(start) {
        this.index += 1;
        while (this.index < this.length && isNameContinue(this.currentCode())) {
            this.index += 1;
        }
        const value = this.source.slice(start.offset, this.index);
        return this.makeToken(KEYWORD_LOOKUP.has(value) ? TokenType.KEYWORD : TokenType.NAME,
            value, start);
    }

    scanNumeral(start, leadingDot = false) {
        let hexadecimal = false;
        if (leadingDot) {
            this.index += 1;
        } else {
            const first = this.source[start.offset];
            if (first === '0' && (this.current(1) === 'x' || this.current(1) === 'X')) {
                hexadecimal = true;
                this.index += 2;
            }
        }
        const exponentLetters = hexadecimal ? 'pP' : 'eE';
        while (this.index < this.length) {
            const code = this.currentCode();
            if (!isNumeralContinue(code)) break;
            this.index += 1;
            if (exponentLetters.includes(this.current())) {
                this.index += 1;
                if (this.current() === '+' || this.current() === '-') this.index += 1;
            }
        }
        const raw = this.source.slice(start.offset, this.index);
        let parsed;
        try {
            parsed = parseNumeral(raw, hexadecimal);
        } catch {
            this.fail(`malformed number near '${raw}'`, start,
                'malformed-number');
        }
        const fields = parsed.type === TokenType.INTEGER
            ? {
                integer: parsed.value,
                number: Number(parsed.value),
                numericKind: 'integer',
                isInteger: true,
                isFloat: false,
            }
            : {
                number: parsed.value,
                numericKind: 'float',
                isInteger: false,
                isFloat: true,
            };
        return this.makeToken(parsed.type, parsed.value, start, { raw, ...fields });
    }

    readEscape(bytes, escapeStart) {
        const char = this.current();
        if (char === undefined) {
            this.fail('unfinished string', escapeStart, 'unfinished-string');
        }
        if (char === '\n' || char === '\r') {
            bytes.push(this.consumeNewline());
            return;
        }
        if (char === 'z') {
            this.index += 1;
            while (this.index < this.length) {
                const code = this.currentCode();
                if (isWhitespaceCode(code)) {
                    this.index += 1;
                } else if (code === 10 || code === 13) {
                    this.consumeNewline();
                } else {
                    break;
                }
            }
            return;
        }
        if (isDigit(this.currentCode())) {
            let value = 0;
            let count = 0;
            while (count < 3 && isDigit(this.currentCode())) {
                value = (value * 10) + (this.currentCode() - 0x30);
                this.index += 1;
                count += 1;
            }
            if (value > 255) {
                this.fail('decimal escape too large', escapeStart, 'invalid-escape');
            }
            bytes.push(value);
            return;
        }
        if (char === 'x') {
            this.index += 1;
            if (!isHexDigit(this.currentCode()) || !isHexDigit(this.currentCode(1))) {
                this.fail('hexadecimal digit expected', escapeStart, 'invalid-escape');
            }
            bytes.push(hexValue(this.currentCode()) * 16 + hexValue(this.currentCode(1)));
            this.index += 2;
            return;
        }
        if (char === 'u') {
            this.index += 1;
            if (this.current() !== '{') {
                this.fail("missing '{' in \\u{xxxx}", escapeStart, 'invalid-escape');
            }
            this.index += 1;
            let value = 0;
            let digits = 0;
            while (isHexDigit(this.currentCode())) {
                value = (value * 16) + hexValue(this.currentCode());
                if (value > UTF8_LIMIT) {
                    this.fail('UTF-8 value too large', escapeStart, 'invalid-escape');
                }
                digits += 1;
                this.index += 1;
            }
            if (digits === 0) {
                this.fail('hexadecimal digit expected', escapeStart, 'invalid-escape');
            }
            if (this.current() !== '}') {
                this.fail("missing '}' in \\u{xxxx}", escapeStart, 'invalid-escape');
            }
            this.index += 1;
            appendUtf8(bytes, value);
            return;
        }
        const decoded = SIMPLE_ESCAPES[char];
        if (decoded === undefined) {
            this.fail(`invalid escape sequence '\\${char}'`, escapeStart, 'invalid-escape');
        }
        bytes.push(decoded);
        this.index += 1;
    }

    scanShortString(start) {
        const quote = this.current();
        this.index += 1;
        const bytes = [];
        while (this.index < this.length) {
            const char = this.current();
            if (char === quote) {
                this.index += 1;
                const value = bytesToBinary(bytes);
                return this.makeToken(TokenType.STRING, value, start, {
                    bytes: Uint8Array.from(bytes),
                    hex: bytesToHex(bytes),
                    text: decodeUtf8(bytes),
                    long: false,
                    quote,
                });
            }
            if (char === '\n' || char === '\r') {
                this.fail('unfinished string', start, 'unfinished-string');
            }
            if (char === '\\') {
                const escapeStart = this.position();
                this.index += 1;
                this.readEscape(bytes, escapeStart);
                continue;
            }
            const codePoint = this.source.codePointAt(this.index);
            if (codePoint <= 0x7f) {
                bytes.push(codePoint);
                this.index += 1;
            } else {
                appendUtf8(bytes, codePoint);
                this.index += codePoint > 0xffff ? 2 : 1;
            }
        }
        this.fail('unfinished string', start, 'unfinished-string');
        return null;
    }

    scanLongString(start) {
        const level = this.longBracketLevel();
        const bytes = this.consumeLongBracket(level, start);
        const value = bytesToBinary(bytes);
        return this.makeToken(TokenType.STRING, value, start, {
            bytes: Uint8Array.from(bytes),
            hex: bytesToHex(bytes),
            text: decodeUtf8(bytes),
            long: true,
            level,
        });
    }

    nextToken() {
        this.skipTrivia();
        const start = this.position();
        if (this.index >= this.length) {
            return this.makeToken(TokenType.EOF, null, start);
        }
        const code = this.currentCode();
        const char = this.current();
        if (isNameStart(code)) return this.scanName(start);
        if (isDigit(code)) return this.scanNumeral(start);
        if (char === '.' && isDigit(this.currentCode(1))) {
            return this.scanNumeral(start, true);
        }
        if (char === '"' || char === "'") return this.scanShortString(start);
        if (char === '[' && this.longBracketLevel() >= 0) return this.scanLongString(start);
        const multi = MULTI_SYMBOLS.find(symbol => this.source.startsWith(symbol, this.index));
        if (multi !== undefined) {
            this.index += multi.length;
            return this.makeToken(TokenType.SYMBOL, multi, start);
        }
        if (SINGLE_SYMBOLS.has(char)) {
            this.index += 1;
            return this.makeToken(TokenType.SYMBOL, char, start);
        }
        this.fail(`unexpected symbol near '${char}'`, start, 'unexpected-symbol');
        return null;
    }

    next() {
        return this.nextToken();
    }

    tokenize() {
        const tokens = [];
        while (true) {
            const token = this.nextToken();
            tokens.push(token);
            if (token.type === TokenType.EOF) break;
        }
        return tokens;
    }

    *[Symbol.iterator]() {
        while (true) {
            const token = this.nextToken();
            yield token;
            if (token.type === TokenType.EOF) return;
        }
    }
}

export function tokenize(source, options = {}) {
    return new Lexer(source, options).tokenize();
}

export function tokenizeWithComments(source, options = {}) {
    const lexer = new Lexer(source, options);
    const tokens = lexer.tokenize();
    return { tokens, comments: lexer.comments };
}

export const tokenizeLua = tokenize;
export const lex = tokenize;
export const LuaLexer = Lexer;
