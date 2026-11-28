import assert from 'node:assert/strict';
import test from 'node:test';
import { receiveResults, verifyModule } from './bytecode.mjs';
import { runLuaFixture } from './reference.mjs';

function sample() {
    return {
        format: 'lua-vm/0.5.0',
        constants: [['nil'], ['bool', false], ['i64', '-9223372036854775808'],
            ['f64', '8000000000000000'], ['bytes', '00ff']],
        functions: [
            {
                parent: null, regs: 4, params: 0, vararg: true,
                upvalues: [['environment', 0]],
                locals: [{ reg: 1, start: 1, end: 5, kind: 'const' }],
                code: [
                    ['load', 1, 4],
                    ['closure', 0, 1],
                    ['vararg', 0, 'all'],
                    ['call', 0, 1, 1, true, 0, 'all'],
                    ['return', 4, 0, true],
                ],
            },
            {
                parent: 0, regs: 3, params: 1, vararg: true,
                upvalues: [['local', 0], ['upvalue', 0]],
                locals: [{ reg: 0, start: 0, end: 5, kind: 'local' }],
                code: [
                    ['getup', 1, 0],
                    ['branch', 1, 4],
                    ['vararg', 2, 1],
                    ['return', 1, 2, false],
                    ['return', 0, 1, false],
                ],
            },
        ],
    };
}

test('the schema accepts a lexical capture, branches, a loop and fixed/open arities', () => {
    verifyModule(sample());
    const module = sample();
    module.functions[1].code[3] = ['jump', 1];
    verifyModule(module);
    module.functions[0].code[4] = ['tail', 0, 0, 0, true];
    verifyModule(module);
    module.functions[0].code[4] = ['yield', 4, 0, true, 0, 'all'];
    module.functions[0].code.push(['return', 4, 0, true]);
    verifyModule(module);
});

test('the public verifier validates indexed constants without calling input methods', () => {
    const module = sample();
    module.constants.forEach = () => assert.fail('the verifier called an input method');
    assert.doesNotThrow(() => verifyModule(module));
    module.constants[4] = ['unsupported', ''];
    assert.throws(() => verifyModule(module), { message: 'constant' });
});

test('the public verifier rejects unexpected enumerable keys on schema records', () => {
    const module = sample();
    const prototype = module.functions[0];
    for (const [record, message] of [
        [module, 'module schema'], [prototype, 'prototype schema'], [prototype.locals[0], 'local schema'],
    ]) {
        for (const key of ['extra', Symbol('extra')]) {
            Object.defineProperty(record, key, {
                configurable: true,
                enumerable: true,
                get() { assert.fail('the verifier read an unexpected property'); },
            });
            assert.throws(() => verifyModule(module), { message });
            delete record[key];
        }
        Object.defineProperty(record, 'hidden', { value: true });
    }
    assert.doesNotThrow(() => verifyModule(module));
});

test('a write on scope exit can initialize the next local in the same register', () => {
    const module = sample();
    const fn = module.functions[0];
    module.functions = [fn];
    fn.locals = [
        { reg: 0, start: 1, end: 2, kind: 'local' },
        { reg: 0, start: 2, end: 3, kind: 'const' },
    ];
    fn.code = [['load', 0, 0], ['move', 0, 0], ['return', 0, 1, false]];
    verifyModule(module);

    fn.code[1] = ['move', 1, 0];
    assert.throws(() => verifyModule(module), { message: 'local needs initializer' });
    fn.code[1] = ['move', 0, 0];
    fn.locals.pop();
    assert.throws(() => verifyModule(module), { message: 'uninitialized register' });
});

const invalid = [
    ['module schema', module => { module.format = 'lua-vm/0.4.0'; }],
    ['constant', module => { module.constants[0] = ['external', 'process']; }],
    ['constant', module => { module.constants[2][1] = '9223372036854775808'; }],
    ['constant', module => { module.constants[3][1] = '1.5'; }],
    ['constant', module => { module.constants[4][1] = 'xyz'; }],
    ['prototype parent', module => { module.functions[1].parent = 1; }],
    ['entry environment', module => { module.functions[0].upvalues = []; }],
    ['capture index', module => { module.functions[1].upvalues[0][1] = 1; }],
    ['capture out of scope', module => { module.functions[0].locals[0].start = 2; }],
    ['read-only capture', module => { module.functions[1].code[0] = ['setup', 0, 0]; }],
    ['read-only local', module => { module.functions[0].code[1] = ['closure', 1, 1]; }],
    ['opcode', module => { module.functions[0].code[0] = ['hostCall', 1]; }],
    ['operand', module => { module.functions[0].code[0] = ['load', 1, 20]; }],
    ['operand', module => { module.functions[1].code[1][2] = -1; }],
    ['window bounds', module => { module.functions[1].code[3] = ['return', 2, 2, false]; }],
    ['open pack flow', module => { module.functions[0].code[2] = ['move', 2, 1]; }],
    ['open pack flow', module => { module.functions[0].code[3][4] = false; }],
    ['open pack flow', module => { module.functions[0].code[4][3] = false; }],
    ['open pack flow', module => {
        module.functions[1].code[4] = ['append', 0, 1];
        module.functions[1].code.push(['return', 0, 1, false]);
    }],
    ['open pack join', module => {
        module.functions[1].code[1][2] = 3;
        module.functions[1].code[2] = ['vararg', 0, 'all'];
        module.functions[1].code[3] = ['return', 0, 1, true];
    }],
    ['non-variadic', module => { module.functions[1].vararg = false; }],
    ['uninitialized register', module => { module.functions[1].code[0] = ['move', 1, 2]; }],
    ['uninitialized register', module => {
        module.functions[1].code[1][2] = 3;
        module.functions[1].code.pop();
        module.functions[1].locals[0].end = 4;
    }],
    ['unreachable code', module => { module.functions[0].code.push(['return', 0, 0, false]); }],
    ['fallthrough', module => { module.functions[1].code[4] = ['move', 1, 0]; }],
    ['jump into local scope', module => {
        module.functions[1].locals.push({ reg: 2, start: 3, end: 5, kind: 'local' });
    }],
    ['tail with pending close', module => {
        module.functions[0].locals[0].kind = 'close';
        module.functions[0].code[4] = ['tail', 0, 0, 0, true];
    }],
];
for (const [index, [code, mutate]] of invalid.entries()) {
    test(`verifier denies ${code} (case ${index + 1})`, () => {
        const module = sample();
        mutate(module);
        assert.throws(() => verifyModule(module), { message: code });
    });
}

test('fixed, open, and discard receivers distinguish empty and nil-bearing packs', () => {
    assert.deepEqual(receiveResults([], 'all'), []);
    assert.deepEqual(receiveResults([null], 'all'), [null]);
    assert.deepEqual(receiveResults(['a', null, 'b'], 2), ['a', null]);
    assert.deepEqual(receiveResults(['a', null], 4), ['a', null, null, null]);
    assert.deepEqual(receiveResults([null], 0), []);
    assert.throws(() => receiveResults(Array(257).fill(null), 0), /result pack/);
    assert.throws(() => receiveResults(Array(1), 1), /result pack/);
    assert.throws(() => receiveResults([], -1), /result count/);
});

test('Lua source fixtures cover lexical bindings, result contexts, tail calls and unwind', () => {
    runLuaFixture('lowering');
});
