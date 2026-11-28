import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { CapabilityBroker, copySnapshot, Islands } from './island.mjs';

const nil = { tag: 'nil' };
const bool = value => ({ tag: 'bool', value });
const i64 = value => ({ tag: 'i64', value });
const f64 = value => ({ tag: 'f64', value });
const bytes = value => ({ tag: 'bytes', value });
const table = (...entries) => ({ tag: 'table', entries });

test('snapshot copies preserve scalar tags, float bits, byte strings, and graph aliasing', () => {
    const sample = [nil, bool(false), i64('-9223372036854775808'), i64('9223372036854775807'),
        f64('8000000000000000'), f64('7ff8000000000001'), bytes('00ffc3a9')];
    for (const value of sample) {
        const copy = copySnapshot(value);
        assert.deepEqual(copy, value);
        assert.notEqual(copy, value);
    }
    const child = table([bool(false), bytes('00ff')]);
    const source = table([f64('8000000000000000'), child], [i64('4'), child]);
    const copy = copySnapshot(source);
    assert.deepEqual(copy.entries[0][0], i64('0'));
    assert.equal(copy.entries[0][1], copy.entries[1][1]);
    assert.notEqual(copy.entries[0][1], child);
    assert.deepEqual(source.entries[0][0], f64('8000000000000000'));
    assert.deepEqual(copySnapshot(table([f64('43e0000000000000'), bool(true)])).entries[0][0],
        f64('43e0000000000000')); // 2^63 lies outside the i64 key range.
});

test('snapshot rejects unsupported values and pointers even when nested', () => {
    for (const tag of ['closure', 'upvalue', 'coroutine', 'userdata', 'external', 'realmRef',
        'hostPointer', 'borrow', 'handle']) {
        assert.throws(() => copySnapshot(table([i64('1'), table([bytes('78'), { tag, value: '7' }])])),
            { message: 'denied value' });
    }
    assert.throws(() => copySnapshot({ ...table(), metatable: table() }), /table schema/);
    assert.throws(() => copySnapshot({ ...bytes('ff'), pointer: 'address' }), /denied value/);
    assert.throws(() => copySnapshot(f64('NaN')), /scalar schema/);
    assert.throws(() => copySnapshot(bytes('0')), /scalar schema/);
    assert.throws(() => copySnapshot(i64('9223372036854775808')), /integer range/);
});

test('snapshot denies invalid keys, cycles, excess depth and budget exhaustion', () => {
    for (const key of [nil, table(), f64('7ff8000000000001')]) {
        assert.throws(() => copySnapshot(table([key, bool(true)])), /denied key/);
    }
    assert.throws(() => copySnapshot(table([i64('0'), bool(true)], [f64('8000000000000000'), bool(false)])),
        /duplicate key/);
    assert.throws(() => copySnapshot(table([bool(false), nil])), /nil table entry/);
    assert.throws(() => copySnapshot(table([bool(false)])), /entry schema/);
    const cycle = table();
    cycle.entries.push([i64('1'), cycle]);
    assert.throws(() => copySnapshot(cycle), /cyclic table/);
    const wrap = (value, levels) => {
        for (let i = 0; i < levels; i += 1) value = table([bool(false), value]);
        return value;
    };
    const shared = wrap(table(), 10);
    assert.doesNotThrow(() => copySnapshot(wrap(shared, 22)));
    assert.throws(() => copySnapshot(table([bool(false), shared], [bool(true), wrap(shared, 22)])),
        /snapshot depth/);
    assert.throws(() => copySnapshot(bytes('001122'), 3), /copy budget/);
    assert.throws(() => copySnapshot(nil, -1), /invalid copy budget/);
});

test('snapshot charges for an empty table header and entries array', () => {
    assert.throws(() => copySnapshot(table(), 3), { message: 'copy budget' });
    assert.deepEqual(copySnapshot(table(), 4), table());
});

test('snapshot bounds wire graph work without enumerating record or array properties', ({ mock }) => {
    const scalar = bool(true);
    const pair = [i64('1'), scalar];
    const input = table(pair);
    const oversized = new Array(0xffff_ffff);
    const unexpectedRead = () => assert.fail('snapshot traversed properties outside its budget or schema');
    Object.defineProperty(oversized, 0, { get: unexpectedRead });
    for (const record of [input, input.entries, pair, scalar]) {
        Object.defineProperty(record, Symbol('extra'), { get: unexpectedRead });
        for (let index = 0; index < 10_000; index += 1) record[`extra${index}`] = true;
        Object.setPrototypeOf(record, new Proxy(Object.getPrototypeOf(record), {
            ownKeys: unexpectedRead,
        }));
    }

    mock.method(Reflect, 'ownKeys', unexpectedRead);
    mock.method(Object, 'keys', unexpectedRead);
    mock.method(Object, 'getOwnPropertyNames', unexpectedRead);
    mock.method(Object, 'getOwnPropertySymbols', unexpectedRead);
    mock.method(Object, 'getOwnPropertyDescriptors', unexpectedRead);
    assert.throws(() => copySnapshot({ tag: 'table', entries: oversized }, 15), { message: 'copy budget' });
    assert.throws(() => copySnapshot(input, 14), { message: 'copy budget' });
    const copied = copySnapshot(input, 15);
    mock.restoreAll();
    assert.deepEqual(copied, table([i64('1'), bool(true)]));
});

test('mutable crossing is transactional and move or freeze consumes the old owner token', () => {
    const islands = new Islands();
    const input = table([bytes('6b'), bytes('00')]);
    const token = islands.createMutable('realm A', input);
    input.entries[0][1].value = 'ff';
    assert.deepEqual(islands.readMutable(token, 'realm A'), table([bytes('6b'), bytes('00')]));
    assert.throws(() => islands.readMutable(token, 'realm B'), /mutable ownership/);
    assert.throws(() => islands.writeMutable({}, 'realm A', nil), /mutable ownership/);
    const malformed = table([i64('1'), bool(false)], [i64('2'), { tag: 'hostPointer', value: '0' }]);
    assert.throws(() => islands.writeMutable(token, 'realm A', malformed), /denied value/);
    assert.throws(() => islands.writeMutable(token, 'realm A', bytes('010203'), 3), /copy budget/);
    assert.deepEqual(islands.readMutable(token, 'realm A'), table([bytes('6b'), bytes('00')]));
    const moved = islands.moveMutable(token, 'realm A', 'realm B');
    assert.throws(() => islands.readMutable(token, 'realm A'), /mutable ownership/);
    islands.writeMutable(moved, 'realm B', table([bytes('6b'), bytes('00ff')]));
    const share = islands.freezeMutable(moved, 'realm B');
    assert.throws(() => islands.writeMutable(moved, 'realm B', nil), /mutable ownership/);
    assert.throws(() => islands.readFrozen({}, 'data'), /frozen share/);
    assert.throws(() => islands.readFrozen(share, 'module'), /frozen share/);
    assert.throws(() => islands.readFrozen(share, 'data', 1), /copy budget/);
    const imported = islands.readFrozen(share, 'data');
    imported.entries[0][1].value = '01';
    assert.deepEqual(islands.readFrozen(share, 'data'), table([bytes('6b'), bytes('00ff')]));
});

test('mutable writes reject snapshot accessors and proxies without reading them', () => {
    const islands = new Islands();
    const token = islands.createMutable('owner', bool(false));
    const unexpectedRead = () => assert.fail('snapshot read called user code');
    const accessor = (object, key) => Object.defineProperty(object, key, {
        enumerable: true,
        get: unexpectedRead,
    });
    const proxy = value => new Proxy(value, {
        get: unexpectedRead,
        ownKeys: unexpectedRead,
        getOwnPropertyDescriptor: unexpectedRead,
    });

    const withAccessors = [
        accessor(bool(true), 'tag'),
        accessor(table(), 'entries'),
        table([i64('1'), accessor(bool(true), 'value')]),
        table(accessor([i64('1'), bool(true)], 0)),
        { tag: 'table', entries: accessor([[i64('1'), bool(true)]], 0) },
    ];
    for (const value of withAccessors) {
        assert.throws(() => islands.writeMutable(token, 'owner', value), { message: 'snapshot accessor' });
    }
    for (const value of [proxy(nil), { tag: 'table', entries: proxy([]) },
        table(proxy([i64('1'), bool(true)])), table([proxy(i64('1')), bool(true)]),
        table([i64('1'), proxy(bool(true))])]) {
        assert.throws(() => islands.writeMutable(token, 'owner', value), { message: 'snapshot proxy' });
    }
    assert.deepEqual(islands.readMutable(token, 'owner'), bool(false));
    islands.writeMutable(token, 'owner', bool(true));
    assert.deepEqual(islands.readMutable(token, 'owner'), bool(true));
});

function moduleBuilder() {
    return {
        format: 'lua-vm/0.5.0',
        constants: [['bytes', '00ff']],
        functions: [{
            parent: null, regs: 1, params: 0, vararg: true, upvalues: [['environment', 0]], locals: [],
            code: [['load', 0, 0], ['return', 0, 1, false]],
        }],
    };
}

test('a frozen module shares the exact verified bytes independently of producer and reader mutation', () => {
    const islands = new Islands();
    const module = moduleBuilder();
    const original = structuredClone(module);
    const share = islands.freezeModule(module);
    module.constants[0] = ['external', 'unverified'];
    assert.throws(() => islands.freezeModule(module), /constant/);
    const consumer = islands.readFrozen(share, 'module');
    consumer.functions[0].code[1] = ['hostCall', 0];
    assert.deepEqual(islands.readFrozen(share, 'module'), original);
    assert.throws(() => islands.freezeModule(consumer), /opcode/);
});

test('frozen modules publish only schema fields and indexed tuple elements', () => {
    const islands = new Islands();
    const module = moduleBuilder();
    module.constants[0].extra = { tag: 'hostPointer', value: 'unverified' };
    module.functions[0].upvalues.extra = module;
    const share = islands.freezeModule(module);
    assert.deepEqual(islands.readFrozen(share, 'module'), moduleBuilder());

    Object.defineProperty(module.functions[0].code[0], 'extra', {
        enumerable: true,
        get() { assert.fail('an unknown property was read'); },
    });
    module.extra = 'unverified';
    assert.deepEqual(islands.readFrozen(islands.freezeModule(module), 'module'), moduleBuilder());
});

test('module snapshots apply list, payload, and cumulative analysis limits while copying', () => {
    const islands = new Islands();
    const module = moduleBuilder();
    const oversized = Array(4097);
    Object.defineProperty(oversized, 0, {
        enumerable: true,
        get() { assert.fail('an oversized list was traversed'); },
    });
    assert.throws(() => islands.freezeModule({ ...module, constants: oversized }), { message: 'module lists' });
    assert.throws(() => islands.freezeModule({ ...module, functions: oversized }), { message: 'module lists' });
    assert.throws(() => islands.freezeModule({ ...module, constants: [['bytes', 'ab'.repeat(4097)]] }),
        { message: 'constant' });

    const entry = module.functions[0];
    assert.throws(() => islands.freezeModule({ ...module, functions: [{ ...entry, code: oversized }] }),
        { message: 'prototype lists' });

    const code = Array(2048).fill(['load', 0, 0]);
    code[code.length - 1] = ['return', 0, 1, false];
    const overBudget = Array(code.length);
    Object.defineProperty(overBudget, 0, {
        enumerable: true,
        get() { assert.fail('a prototype over the analysis budget was traversed'); },
    });
    module.functions = [
        { ...entry, regs: 256, code },
        { ...entry, parent: 0, regs: 256, upvalues: [], code: overBudget },
    ];
    assert.throws(() => islands.freezeModule(module), { message: 'module analysis budget' });
});

test('capability use checks a live grant, resource identity, realm, kind and operation', () => {
    const broker = new CapabilityBroker();
    broker.register(6, 'records', ['read', 'write']);
    assert.throws(() => broker.issue('realm A', 6, 'read'), /capability denied/);
    broker.setGrant('realm A', 'records', ['read', 'scan']);
    broker.setGrant('realm B', 'records', ['read']);
    const token = broker.issue('realm A', 6, 'read');
    assert.equal(broker.use(token, 'realm A', 'records', 'read'), 'read');
    assert.throws(() => broker.issue('realm A', 6, 'scan'), /capability denied/);
    assert.throws(() => broker.issue('realm A', 6, 'write'), /capability denied/);
    assert.throws(() => broker.use(token, 'realm B', 'records', 'read'), /capability denied/);
    assert.throws(() => broker.use(token, 'realm A', 'files', 'read'), /capability denied/);
    assert.throws(() => broker.use(token, 'realm A', 'records', 'write'), /capability denied/);
    assert.throws(() => broker.use({ slot: 6, generation: 1 }, 'realm A', 'records', 'read'),
        /capability denied/);
    assert.throws(() => broker.use(structuredClone(token), 'realm A', 'records', 'read'),
        /capability denied/);
    assert.throws(() => copySnapshot(token), /denied value/);
});

test('reset grants, revoked tokens, teardown and slot reuse cannot restore stale authority', () => {
    const broker = new CapabilityBroker();
    const realm = 'realm A';
    const kind = 'records';
    const read = token => broker.use(token, realm, kind, 'read');
    const issue = () => broker.issue(realm, 6, 'read');
    broker.register(6, kind, ['read']);
    broker.setGrant(realm, kind, ['read']);
    const original = issue();
    broker.setGrant(realm, kind, []);
    assert.throws(() => read(original), /capability denied/);
    broker.setGrant(realm, kind, ['read']);
    assert.throws(() => read(original), /capability denied/);
    const removed = issue();
    broker.revokeToken(removed);
    assert.throws(() => read(removed), /capability denied/);
    const oldSlot = issue();
    broker.revokeResource(6);
    assert.throws(() => read(oldSlot), /capability denied/);
    broker.register(6, kind, ['read']);
    assert.throws(() => read(oldSlot), /capability denied/);
    const oldRealm = issue();
    broker.teardownRealm(realm);
    assert.throws(() => read(oldRealm), /capability denied/);
    broker.setGrant(realm, kind, ['read']);
    assert.throws(() => read(oldRealm), /capability denied/);
    assert.equal(read(issue()), 'read');
});

test('Realm teardown releases the Realm and its grants while tokens survive', () => {
    const result = spawnSync(process.execPath, ['--expose-gc', '--input-type=module', '--eval', `
        import assert from 'node:assert/strict';
        import { setImmediate as nextTurn } from 'node:timers/promises';
        import { CapabilityBroker } from ${JSON.stringify(new URL('./island.mjs', import.meta.url).href)};

        const broker = new CapabilityBroker();
        broker.register(6, 'records', ['read']);
        broker.setGrant('other realm', 'records', ['read']);
        const otherToken = broker.issue('other realm', 6, 'read');

        function teardownWithLiveTokens() {
            const realm = {};
            const priorGrantMarker = {};
            const finalGrantMarker = {};
            broker.setGrant(realm, 'records', ['read', priorGrantMarker]);
            const priorToken = broker.issue(realm, 6, 'read');
            broker.setGrant(realm, 'records', ['read', finalGrantMarker]);
            const finalToken = broker.issue(realm, 6, 'read');
            broker.teardownRealm(realm);
            return {
                tokens: [priorToken, finalToken],
                references: new Map([
                    ['Realm', new WeakRef(realm)],
                    ['prior grant marker', new WeakRef(priorGrantMarker)],
                    ['final grant marker', new WeakRef(finalGrantMarker)],
                ]),
            };
        }

        const { tokens, references } = teardownWithLiveTokens();
        for (let attempt = 0; attempt < 8 && references.size > 0; attempt += 1) {
            await nextTurn();
            globalThis.gc();
            for (const [label, reference] of references) {
                if (reference.deref() === undefined) references.delete(label);
            }
        }
        assert.deepEqual([...references.keys()], []);
        for (const token of tokens) {
            assert.throws(() => broker.use(token, 'other realm', 'records', 'read'), /capability denied/);
            broker.revokeToken(token);
        }
        assert.equal(broker.use(otherToken, 'other realm', 'records', 'read'), 'read');
    `], { encoding: 'utf8', timeout: 10_000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
});
