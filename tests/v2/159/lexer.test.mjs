import assert from 'node:assert/strict';
import test from 'node:test';
import {
    KEYWORDS,
    Lexer,
    TokenType,
    lex,
    tokenize,
    tokenizeWithComments,
} from '../../../frontends/lua/lexer.mjs';
import { LuaLexError } from '../../../frontends/lua/errors.mjs';

function significant(source) {
    return tokenize(source).filter(token => token.type !== TokenType.EOF);
}

function single(source) {
    const tokens = significant(source);
    assert.equal(tokens.length, 1, `expected one token for ${source}`);
    return tokens[0];
}

test('lexes every Lua 5.4.8 keyword and representative names', () => {
    assert.deepEqual([...KEYWORDS], [
        'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for',
        'function', 'goto', 'if', 'in', 'local', 'nil', 'not', 'or',
        'repeat', 'return', 'then', 'true', 'until', 'while',
    ]);
    const tokens = significant([...KEYWORDS].join(' '));
    assert.equal(tokens.length, KEYWORDS.size);
    for (const token of tokens) assert.equal(token.type, TokenType.KEYWORD);
    const names = significant('_ _a a1 _ENV self very_long_name');
    assert.deepEqual(names.map(token => token.value), ['_', '_a', 'a1', '_ENV', 'self', 'very_long_name']);
    assert.ok(names.every(token => token.type === TokenType.NAME && token.kind === 'name'));
});

test('mutating the public keyword snapshot leaves tokenization unchanged', () => {
    const keywords = [...KEYWORDS];
    try {
        KEYWORDS.delete('return');
        KEYWORDS.add('identifier');
        assert.equal(single('return').type, TokenType.KEYWORD);
        assert.equal(single('identifier').type, TokenType.NAME);
    } finally {
        KEYWORDS.clear();
        for (const keyword of keywords) KEYWORDS.add(keyword);
    }
});

test('emits all operators in longest-match order', () => {
    const source = '... .. :: // << >> ~= == <= >= + - * / % ^ # & ~ | < > = ( ) { } [ ] ; : , .';
    const values = significant(source).map(token => token.value);
    assert.deepEqual(values, [
        '...', '..', '::', '//', '<<', '>>', '~=', '==', '<=', '>=',
        '+', '-', '*', '/', '%', '^', '#', '&', '~', '|', '<', '>', '=',
        '(', ')', '{', '}', '[', ']', ';', ':', ',', '.',
    ]);
    assert.ok(significant(source).every(token => token.type === TokenType.SYMBOL));
});

test('tracks byte-oriented offsets and 1-based line/column spans across newline forms', () => {
    const source = 'local x\r\nlocal y\nlocal z\rreturn z';
    const tokens = significant(source);
    assert.deepEqual(tokens.filter(token => token.value === 'local').map(token => token.line),
        [1, 2, 3]);
    const returnToken = tokens.find(token => token.value === 'return');
    assert.equal(returnToken.line, 4);
    assert.equal(returnToken.column, 1);
    assert.equal(returnToken.startOffset, source.indexOf('return'));
    const x = tokens[1];
    assert.deepEqual(x.span, {
        start: { offset: 6, line: 1, column: 7 },
        end: { offset: 7, line: 1, column: 8 },
    });
    assert.deepEqual(x.loc, { start: { line: 1, column: 7 }, end: { line: 1, column: 8 } });
    assert.equal(tokenize(source).at(-1).line, 4);
});

test('decodes every short-string escape and preserves byte strings', () => {
    const token = single(String.raw`"\a\b\f\n\r\t\v\\\"\'\65\x42\u{43}"`);
    assert.equal(token.type, TokenType.STRING);
    assert.equal(token.hex, '07080c0a0d090b5c2227414243');
    assert.equal(token.value, '\x07\x08\x0c\x0a\x0d\x09\x0b\\"\'ABC');
    assert.equal(token.bytes.length, 13);
    assert.equal(token.long, false);
    assert.equal(token.text, '\x07\x08\x0c\n\r\t\x0b\\"\'ABC');
});

test('supports decimal, hexadecimal, Unicode and extended UTF-8 escapes', () => {
    assert.equal(single(String.raw`"\255"`).hex, 'ff');
    assert.equal(single(String.raw`"\000"`).hex, '00');
    assert.equal(single(String.raw`"\u{41}"`).hex, '41');
    assert.equal(single(String.raw`"\u{7ff}"`).hex, 'dfbf');
    assert.equal(single(String.raw`"\u{800}"`).hex, 'e0a080');
    assert.equal(single(String.raw`"\u{1f600}"`).hex, 'f09f9880');
    assert.equal(single(String.raw`"\u{10ffff}"`).hex, 'f48fbfbf');
    assert.equal(single(String.raw`"\u{200000}"`).hex, 'f888808080');
    assert.equal(single(String.raw`"\u{7fffffff}"`).hex, 'fdbfbfbfbfbf');
    assert.equal(single(String.raw`"\u{1f600}"`).text, '😀');
});

test('\\z skips whitespace and escaped newlines normalize to one line feed', () => {
    const skipped = single(String.raw`"a\z  ` + '\r\n\t ' + String.raw`b"`);
    assert.equal(skipped.value, 'ab');
    const escaped = single('"a\\\r\nb"');
    assert.equal(escaped.value, 'a\nb');
    assert.equal(escaped.endLine, 2);
    const doubleEscaped = single('"a\\\n\rb"');
    assert.equal(doubleEscaped.value, 'a\nb');
    assert.equal(doubleEscaped.endLine, 2);
});

test('normalizes long-string newlines and skips one initial newline', () => {
    const token = single('[=[\r\nx\r\ny\n\r z\r]=]');
    assert.equal(token.long, true);
    assert.equal(token.level, 1);
    assert.equal(token.value, 'x\ny\n z\n');
    assert.equal(token.hex, '780a790a207a0a');
    assert.equal(token.line, 1);
    assert.equal(token.endLine, 5);
});

test('long brackets require matching levels and allow inner shorter closers', () => {
    assert.equal(single('[[hello]]').value, 'hello');
    assert.equal(single('[==[a]=]b]==]').value, 'a]=]b');
    assert.equal(single('[[a]=]b]]').value, 'a]=]b');
    assert.throws(() => tokenize('[=[unterminated'), {
        name: 'LuaLexError',
        code: 'unfinished-long-string',
    });
});

test('skips short and long comments without altering positions', () => {
    const source = '-- one\r\n--[=[ two\nthree ]=]\nreturn 1 -- tail';
    const result = tokenizeWithComments(source);
    assert.deepEqual(result.tokens.map(token => token.value), ['return', 1n, null]);
    assert.equal(result.tokens[0].line, 4);
    assert.equal(result.comments.length, 3);
    assert.equal(result.comments[0].type, 'Comment');
    assert.equal(result.comments[1].type, 'LongComment');
    assert.equal(result.comments[1].long, true);
    assert.equal(result.comments[1].span.end.line, 3);
});

test('a malformed long-bracket opener after -- is an ordinary short comment', () => {
    const result = tokenizeWithComments('--[=not long\nreturn 2');
    assert.deepEqual(result.tokens.map(token => token.value), ['return', 2n, null]);
    assert.equal(result.comments[0].long, false);
    assert.match(result.comments[0].value, /\[=not long/);
    assert.throws(() => tokenize('--[=[ unfinished'), {
        code: 'unfinished-long-comment',
    });
});

test('classifies decimal and hexadecimal numerals into i64 and f64 tokens', () => {
    const cases = [
        ['0', TokenType.INTEGER, 0n],
        ['42', TokenType.INTEGER, 42n],
        ['9223372036854775807', TokenType.INTEGER, 9223372036854775807n],
        ['9223372036854775808', TokenType.FLOAT, 9223372036854775808],
        ['0x0', TokenType.INTEGER, 0n],
        ['0x2B3c', TokenType.INTEGER, 11068n],
        ['0XfF', TokenType.INTEGER, 255n],
        ['0xA.8P1', TokenType.FLOAT, 21],
        ['0x7fffffffffffffff', TokenType.INTEGER, 9223372036854775807n],
        ['0x8000000000000000', TokenType.INTEGER, -9223372036854775808n],
        ['0xffffffffffffffff', TokenType.INTEGER, -1n],
        ['0x10000000000000000', TokenType.INTEGER, 0n],
        ['0x1e2', TokenType.INTEGER, 482n],
        ['0x1.8p1', TokenType.FLOAT, 3],
        ['.5', TokenType.FLOAT, 0.5],
        ['1.', TokenType.FLOAT, 1],
        ['1.e2', TokenType.FLOAT, 100],
        ['1e+3', TokenType.FLOAT, 1000],
        ['0x.8p1', TokenType.FLOAT, 1],
        ['0x1p-1074', TokenType.FLOAT, Number.MIN_VALUE],
        ['0x1.fffffffffffffp1023', TokenType.FLOAT, Number.MAX_VALUE],
    ];
    for (const [source, type, value] of cases) {
        const token = single(source);
        assert.equal(token.type, type, source);
        assert.equal(token.value, value, source);
        assert.equal(token.raw, source);
        if (type === TokenType.INTEGER) {
            assert.equal(token.integer, value);
            assert.equal(token.numericKind, 'integer');
        } else {
            assert.equal(token.number, value);
            assert.equal(token.numericKind, 'float');
        }
    }
});

test('rounds hexadecimal floating numerals to binary64 correctly', () => {
    assert.equal(single('0x1p1024').value, Infinity);
    assert.equal(single('0x1p-1075').value, 0);
    assert.equal(single('0x1.0000000000001p0').value, 1 + 2 ** -52);
    assert.equal(single('0x1.00000000000008p0').value, 1);
    assert.equal(single('0x1.00000000000018p0').value, 1 + 2 ** -51);
    assert.equal(single('0x0.0000000000001p-1022').value, Number.MIN_VALUE);
    assert.equal(single('0x1.fffffffffffff8p1023').value, Infinity);
});

test('reports malformed numerals using the full Lua numeral extent', () => {
    for (const source of ['0x', '1..2', '1...', '1e', '1e+', '0x1p', '0x1p+',
        '123abc', '1_000', '0x1.2.3', '0x1g', '1e2e3']) {
        assert.throws(() => tokenize(source), {
            name: 'LuaLexError',
            code: 'malformed-number',
        }, source);
    }
    assert.deepEqual(significant('1 ...').map(token => token.value), [1n, '...']);
    assert.deepEqual(significant('1 .. 2').map(token => token.value), [1n, '..', 2n]);
});

test('rejects invalid string escapes and unfinished strings with useful spans', () => {
    for (const source of ['"\\q"', '"\\256"', '"\\x4"', '"\\u{}"', '"\\u{80000000}"',
        '"\\u{41"', '"abc', '"line\nbreak"', "'\\\n"]) {
        assert.throws(() => tokenize(source), LuaLexError, source);
    }
    try {
        tokenize('  "unterminated');
        assert.fail('expected a lexer error');
    } catch (error) {
        assert.equal(error.code, 'unfinished-string');
        assert.equal(error.phase, 'lexer');
        assert.equal(error.line, 1);
        assert.equal(error.column, 3);
        assert.equal(error.sourceLine, '  "unterminated');
    }
});

test('Lexer is iterable and lex aliases tokenize', () => {
    const lexer = new Lexer('return ...');
    assert.deepEqual([...lexer].map(token => token.value), ['return', '...', null]);
    assert.deepEqual(lex('return 1').map(token => token.value), tokenize('return 1').map(token => token.value));
    assert.throws(() => new Lexer(null), TypeError);
    assert.throws(() => tokenize('@'), { code: 'unexpected-symbol' });
});
