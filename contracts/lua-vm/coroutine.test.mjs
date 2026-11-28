import assert from 'node:assert/strict';
import test from 'node:test';
import { CoroutineRealm } from './coroutine.mjs';
import { runLuaFixture } from './reference.mjs';

test('nested resumes transfer the executor and preserve nil-bearing result counts', () => {
    const realm = new CoroutineRealm(100);
    realm.create('parent');
    realm.create('child');
    assert.equal(realm.status('parent'), 'suspended');
    realm.resume('parent', ['first', null]);
    assert.deepEqual(realm.receive(), ['first', null]);
    assert.equal(realm.status('main'), 'normal');
    assert.equal(realm.status('parent'), 'running');
    realm.resume('child');
    assert.equal(realm.status('parent'), 'normal');
    assert.equal(realm.status('child'), 'running');
    assert.throws(() => realm.resume('child'), /cannot resume/);
    assert.throws(() => realm.resume('parent'), /cannot resume/);
    assert.throws(() => realm.close('parent'), /cannot close/);
    assert.throws(() => realm.resume('foreign'), /foreign or unknown/);
    realm.yield(['pause', null], ['lua', 'protected']);
    assert.equal(realm.status('parent'), 'running');
    assert.equal(realm.status('child'), 'suspended');
    assert.deepEqual(realm.receive(), ['pause', null]);
    realm.resume('child', [null]);
    assert.deepEqual(realm.receive(), [null]);
    realm.finish([]);
    assert.deepEqual(realm.receive(), []);
    assert.equal(realm.status('child'), 'dead');
    assert.throws(() => realm.resume('child'), /cannot resume/);
    realm.finish();
    assert.equal(realm.status('main'), 'running');
});

test('yield denial leaves the current state and handoff intact', () => {
    const realm = new CoroutineRealm(40);
    realm.create('worker');
    assert.throws(() => realm.yield(), /cannot yield/);
    realm.resume('worker', [null]);
    for (const boundary of ['host', 'islandBorrow', 'messageHandler', 'errorClose', 'explicitClose', 'builtinCallback', 'unknown']) {
        assert.throws(() => realm.yield(['denied'], [boundary, 'lua']), /cannot yield/);
        assert.equal(realm.status('worker'), 'running');
    }
    assert.throws(() => realm.yield(), /pending handoff/);
    assert.deepEqual(realm.receive(), [null]);
    realm.yield();
    assert.equal(realm.status('worker'), 'suspended');
});

test('active, normal, suspended, and handoff edges retain all published frame groups', () => {
    const realm = new CoroutineRealm(250);
    realm.create('parent');
    realm.create('child');
    realm.create('orphan');
    const fields = ['closure', 'registers', 'varargs', 'openResults', 'upvalues', 'handlers', 'cleanup', 'pending'];
    const values = [...fields, 'waiting', 'payload', 'orphanValue', 'key', 'value', 'metatable', 'pin'];
    for (const item of values) realm.defineValue(item);
    realm.defineValue('table', ['key', 'value', 'metatable']);
    realm.defineValue('wrap', ['child']);
    realm.setFrames('parent', [{ registers: ['waiting'] }]);
    realm.setFrames('child', [Object.fromEntries(fields.map(field => [field, [field]]))]);
    realm.setFrames('orphan', [{ registers: ['orphanValue'] }]);
    realm.resume('parent');
    realm.resume('child', ['payload', null]);
    const expected = new Set(['main', 'parent', 'child', ...fields, 'waiting', 'payload']);
    assert.deepEqual(realm.rootsAtSafepoint(), expected);
    // Publish the arguments at the receiver before releasing the handoff.
    realm.setFrames('child', [
        Object.fromEntries(fields.map(field => [field, [field]])),
        { registers: ['payload'] },
    ]);
    realm.receive();
    assert.deepEqual(realm.rootsAtSafepoint(), expected);
    realm.yield(['payload', null]);
    assert.deepEqual(realm.rootsAtSafepoint(), new Set(['main', 'parent', 'waiting', 'payload']));
    assert.deepEqual(realm.rootsAtSafepoint({ globals: ['wrap', 'table'], pins: ['pin'] }),
        new Set([...expected, 'wrap', 'table', 'key', 'value', 'metatable', 'pin']));
    realm.receive();
});

test('open captures retain the suspended owner and close to the same shared cell', () => {
    const realm = new CoroutineRealm(100);
    realm.create('thread');
    realm.defineValue('initial');
    realm.defineValue('mutated');
    realm.setFrames('thread', [{ id: 'captured frame', registers: ['initial'] }]);
    assert.equal(realm.capture('cell', 'thread', 0, 0), 'cell');
    assert.equal(realm.capture('second', 'thread', 0, 0), 'cell');
    realm.defineValue('escaped closure', ['cell']);
    realm.setFrames('thread', [{}, { id: 'captured frame', registers: ['mutated'] }]);
    assert.equal(realm.capture('moved', 'thread', 1, 0), 'cell');
    assert.deepEqual(realm.rootsAtSafepoint({ globals: ['escaped closure'] }),
        new Set(['main', 'escaped closure', 'cell', 'thread', 'mutated']));
    assert.deepEqual(realm.close('thread'), [true]);
    assert.deepEqual(realm.rootsAtSafepoint({ globals: ['escaped closure'] }),
        new Set(['main', 'escaped closure', 'cell', 'mutated']));
});

test('replacing frames and dropping slots close captures using the prior publication', () => {
    for (const replacement of [[], [{ registers: ['new'] }], [{ id: 'original', registers: [] }]]) {
        const realm = new CoroutineRealm(100);
        realm.create('thread');
        realm.defineValue('old');
        realm.defineValue('new');
        realm.setFrames('thread', [{ id: 'original', registers: ['old'] }]);
        realm.capture('old cell', 'thread', 0, 0);
        realm.setFrames('thread', replacement);
        assert.deepEqual(realm.rootsAtSafepoint({ pins: ['old cell'] }), new Set(['main', 'old cell', 'old']));

        realm.setFrames('thread', [{ id: 'original', registers: ['new'] }]);
        assert.equal(realm.capture('new cell', 'thread', 0, 0), 'new cell');
        realm.resume('thread');
        realm.finish();
        assert.deepEqual(realm.rootsAtSafepoint({ pins: ['old cell', 'new cell'] }),
            new Set(['main', 'old cell', 'old', 'new cell', 'new']));
    }
});

test('reusing an initialized slot closes its old lexical capture only', () => {
    const realm = new CoroutineRealm(100);
    realm.create('thread');
    for (const value of ['initial', 'updated', 'replacement', 'other']) realm.defineValue(value);
    const publish = (value, binding) => realm.setFrames('thread', [{
        id: 'frame', registers: [value, 'other'], registerBindings: [binding, 'unchanged'],
    }]);

    publish('initial', 'first binding');
    assert.equal(realm.capture('old cell', 'thread', 0, 0), 'old cell');
    assert.equal(realm.capture('other cell', 'thread', 0, 1), 'other cell');
    publish('updated', 'first binding');
    assert.equal(realm.capture('same cell', 'thread', 0, 0), 'old cell');

    publish('replacement', 'second binding');
    assert.deepEqual(realm.rootsAtSafepoint({ pins: ['old cell'] }), new Set(['main', 'old cell', 'updated']));
    assert.equal(realm.capture('new cell', 'thread', 0, 0), 'new cell');
    assert.equal(realm.capture('same other cell', 'thread', 0, 1), 'other cell');
    assert.deepEqual(realm.rootsAtSafepoint({ pins: ['new cell', 'other cell'] }),
        new Set(['main', 'new cell', 'other cell', 'thread', 'replacement', 'other']));
});

test('register binding snapshots use slot indices even with a custom iterator', () => {
    const realm = new CoroutineRealm(100);
    realm.create('thread');
    realm.defineValue('old');
    realm.defineValue('new');
    realm.setFrames('thread', [{ id: 'frame', registers: ['old'], registerBindings: ['old binding'] }]);
    realm.capture('old cell', 'thread', 0, 0);

    const bindings = ['new binding'];
    bindings[Symbol.iterator] = function* () { yield 'old binding'; };
    realm.setFrames('thread', [{ id: 'frame', registers: ['new'], registerBindings: bindings }]);

    assert.equal(realm.capture('new cell', 'thread', 0, 0), 'new cell');
    assert.deepEqual(realm.rootsAtSafepoint({ pins: ['old cell'] }), new Set(['main', 'old cell', 'old']));
});

test('frame publication rejects register binding accessors and proxies without invoking them', () => {
    const realm = new CoroutineRealm(100);
    realm.create('thread');
    const closeOwner = () => { realm.close('thread'); return ['binding']; };
    const bindingAccessor = { get registerBindings() { return closeOwner(); } };
    const slotAccessor = Object.defineProperty([], 0, { get: closeOwner });
    const bindingProxy = new Proxy(['binding'], { get: closeOwner, getOwnPropertyDescriptor: closeOwner });
    for (const frame of [bindingAccessor, { registerBindings: slotAccessor }, { registerBindings: bindingProxy }]) {
        assert.throws(() => realm.setFrames('thread', [frame]), { message: 'invalid register bindings' });
        assert.equal(realm.status('thread'), 'suspended');
    }
    const frameProxy = new Proxy({}, { get: closeOwner, getOwnPropertyDescriptor: closeOwner });
    assert.throws(() => realm.setFrames('thread', [frameProxy]), { message: 'invalid frame' });
    assert.equal(realm.status('thread'), 'suspended');
    assert.equal(realm.fuel, 99);
});

test('frame publication rechecks owner liveness after snapshotting', () => {
    const realm = new CoroutineRealm(100);
    realm.create('thread');
    realm.defineValue('old');
    realm.defineValue('new');
    realm.setFrames('thread', [{ registers: ['old'] }]);
    realm.capture('cell', 'thread', 0, 0);

    const frame = {
        get registers() {
            realm.close('thread');
            return ['new'];
        },
    };
    assert.throws(() => realm.setFrames('thread', [frame]), { message: 'dead frame owner' });
    assert.equal(realm.status('thread'), 'dead');
    assert.throws(() => realm.capture('new cell', 'thread', 0, 0), { message: 'invalid capture' });
    assert.deepEqual(realm.rootsAtSafepoint({ pins: ['thread', 'cell'] }), new Set(['main', 'thread', 'cell', 'old']));
});

test('sparse registers keep their slot indices and publish only initialized roots', () => {
    const realm = new CoroutineRealm(20);
    realm.defineValue('live');
    const registers = new Array(5);
    registers[2] = 'live';
    registers[3] = null;
    Object.setPrototypeOf(registers, Object.assign(Object.create(Array.prototype), { 0: 'inherited' }));
    realm.setFrames('main', [{ registers }]);
    registers[1] = 'unpublished';
    delete registers[2];

    assert.deepEqual(realm.rootsAtSafepoint(), new Set(['main', 'live']));
    assert.equal(realm.fuel, 15);
    for (const slot of [0, 1, 4, 'length']) {
        assert.throws(() => realm.capture('hole', 'main', 0, slot), /invalid capture/);
    }
    assert.equal(realm.capture('live cell', 'main', 0, 2), 'live cell');
    assert.equal(realm.capture('nil cell', 'main', 0, 3), 'nil cell');
});

test('failed dead stacks and errors are rooted until close and receiver handoff', () => {
    const realm = new CoroutineRealm(90);
    realm.create('thread');
    realm.defineValue('cleanup');
    realm.defineValue('error value');
    realm.setFrames('thread', [{ cleanup: ['cleanup'] }]);
    realm.resume('thread');
    realm.fail('error value');
    assert.equal(realm.status('thread'), 'dead');
    assert.deepEqual(realm.receive(), ['error value']);
    assert.deepEqual(realm.rootsAtSafepoint({ globals: ['thread'] }),
        new Set(['main', 'thread', 'cleanup', 'error value']));
    assert.deepEqual(realm.close('thread'), [false, 'error value']);
    assert.deepEqual(realm.rootsAtSafepoint({ globals: ['thread'] }), new Set(['main', 'thread', 'error value']));
    realm.receive();
    assert.deepEqual(realm.close('thread'), [true]);
    assert.deepEqual(realm.rootsAtSafepoint(), new Set(['main']));
});

test('capture rejects failed owners even while their registers and open cells are retained', () => {
    const realm = new CoroutineRealm(100);
    realm.create('thread');
    realm.defineValue('saved');
    realm.setFrames('thread', [{ registers: ['saved', null] }]);
    realm.resume('thread');
    assert.equal(realm.capture('cell', 'thread', 0, 0), 'cell');

    realm.fail(null);
    assert.equal(realm.status('thread'), 'dead');
    assert.throws(() => realm.capture('alias', 'thread', 0, 0), { message: 'invalid capture' });
    assert.throws(() => realm.capture('new cell', 'thread', 0, 1), { message: 'invalid capture' });
    assert.deepEqual(realm.rootsAtSafepoint({ pins: ['cell'] }), new Set(['main', 'cell', 'thread', 'saved']));
});

test('fuel is shared across resume and yield and aborts before an unpaid transfer', () => {
    const realm = new CoroutineRealm(6);
    realm.create('thread');
    realm.resume('thread', [null]);
    assert.equal(realm.fuel, 3);
    realm.receive();
    realm.yield([null]);
    assert.equal(realm.fuel, 1);
    realm.receive();
    assert.throws(() => realm.resume('thread', [null]), /fuel exhausted/);
    assert.equal(realm.fuel, 0);
    assert.equal(realm.status('main'), 'dead');
    assert.equal(realm.status('thread'), 'dead');
    assert.deepEqual(realm.receive(), []);
    assert.throws(() => realm.charge(), /realm stopped/);
    assert.throws(() => new CoroutineRealm(1).rootsAtSafepoint(), /fuel exhausted/);
});

test('safepoints charge per initialized register without materializing all values', ({ mock }) => {
    const realm = new CoroutineRealm(4);
    realm.setFrames('main', [{ registers: Array(10_000).fill(null) }]);
    const charge = mock.method(realm, 'charge');
    mock.method(Object, 'values', () => assert.fail('safepoint materialized all register values'));

    assert.throws(() => realm.rootsAtSafepoint(), { message: 'fuel exhausted' });
    assert.deepEqual(charge.mock.calls.map(call => call.arguments[0] ?? 1), [2, 1, 1, 1]);
    assert.equal(realm.fuel, 0);
    assert.equal(realm.status('main'), 'dead');
});

test('collection denies missing root publication, outstanding borrows, and dangling roots', () => {
    for (const snapshot of [{ published: false }, { borrowed: true }]) {
        const realm = new CoroutineRealm(20);
        assert.throws(() => realm.rootsAtSafepoint(snapshot), /unsafe safepoint/);
        assert.throws(() => realm.charge(), /realm stopped/);
    }
    assert.throws(() => new CoroutineRealm(20).rootsAtSafepoint({ pins: ['absent'] }), /dangling root/);
});

test('Lua source fixtures exercise resume, wrap, yield boundaries, close and error paths', () => {
    runLuaFixture('coroutines');
});
