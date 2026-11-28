import { types } from 'node:util';

const yieldable = new Set(['lua', 'protected', 'metamethod', 'normalClose']);
const frameFields = [
    'closure', 'varargs', 'openResults', 'upvalues', 'handlers', 'cleanup', 'pending',
];

function check(condition, code) {
    if (!condition) throw new Error(code);
}

function copyRegisters(registers) {
    const { length } = registers;
    check(Number.isInteger(length) && length >= 0 && length <= 0xffff_ffff, 'invalid registers');
    const snapshot = new Map();
    for (let slot = 0; slot < length; slot += 1) {
        if (Object.hasOwn(registers, slot)) snapshot.set(slot, registers[slot]);
    }
    return snapshot;
}

function ownBinding(source, key) {
    const property = Object.getOwnPropertyDescriptor(source, key);
    if (!property) return undefined;
    check(Object.hasOwn(property, 'value'), 'invalid register bindings');
    return property.value;
}

function copyRegisterBindings(frame) {
    const snapshot = Object.create(null);
    const bindings = ownBinding(frame, 'registerBindings');
    if (bindings == null) return snapshot;
    check(!types.isProxy(bindings) && Array.isArray(bindings), 'invalid register bindings');
    for (let slot = 0; slot < bindings.length; slot += 1) {
        const binding = ownBinding(bindings, slot);
        if (binding !== undefined) snapshot[slot] = binding;
    }
    return snapshot;
}

export class CoroutineRealm {
    #threads = new Map();
    #heap = new Map();
    #captures = new Map();
    #current = 'main';
    #handoff = [];
    #fuel;
    #fatal = false;

    constructor(fuel) {
        check(Number.isSafeInteger(fuel) && fuel >= 0, 'invalid fuel');
        this.#fuel = fuel;
        this.#threads.set('main', { state: 'running', resumer: null, frames: [], failure: [] });
    }

    get fuel() { return this.#fuel; }

    #abort(code) {
        this.#fatal = true;
        this.#current = null;
        this.#handoff = [];
        this.#heap.clear();
        this.#captures.clear();
        for (const thread of this.#threads.values()) {
            Object.assign(thread, { state: 'dead', resumer: null, frames: [], failure: [] });
        }
        throw new Error(code);
    }

    charge(units = 1) {
        check(!this.#fatal, 'realm stopped');
        check(Number.isSafeInteger(units) && units > 0, 'invalid charge');
        if (units > this.#fuel) {
            this.#fuel = 0;
            this.#abort('fuel exhausted');
        }
        this.#fuel -= units;
    }

    // Fixture setup uses symbolic heap nodes. Thread IDs double as thread object IDs.
    defineValue(id, edges = []) {
        check(!this.#threads.has(id) && !this.#heap.has(id) && !this.#captures.has(id), 'duplicate value');
        this.#heap.set(id, [...edges]);
    }

    #thread(id) {
        const thread = this.#threads.get(id);
        check(thread, 'foreign or unknown thread');
        return thread;
    }

    create(id) {
        check(!this.#threads.has(id) && !this.#heap.has(id) && !this.#captures.has(id), 'duplicate thread');
        this.charge();
        this.#threads.set(id, { state: 'suspended', resumer: null, frames: [], failure: [] });
    }

    status(id) { return this.#thread(id).state; }

    setFrames(id, frames) {
        const thread = this.#thread(id);
        check(thread.state !== 'dead', 'dead frame owner');
        check(!types.isProxy(frames) && Array.isArray(frames), 'invalid frames');
        const snapshots = [];
        const { length } = frames;
        for (let index = 0; index < length; index += 1) {
            const frame = frames[index];
            check(frame != null && !types.isProxy(frame), 'invalid frame');
            snapshots.push({
                identity: frame.id ?? frame,
                registers: copyRegisters(frame.registers ?? []),
                registerBindings: copyRegisterBindings(frame),
                ...Object.fromEntries(frameFields.map(field => [field, [...(frame[field] ?? [])]])),
            });
        }
        check(thread.state !== 'dead', 'dead frame owner');
        this.#replaceFrames(id, snapshots);
    }

    capture(id, owner, frame, slot) {
        const thread = this.#thread(owner);
        check(thread.state !== 'dead', 'invalid capture');
        const published = thread.frames[frame];
        check(thread.state !== 'dead' && published?.registers.has(slot), 'invalid capture');
        for (const [cell, capture] of this.#captures) {
            if (capture.owner === owner && capture.frame === published && capture.slot === slot) return cell;
        }
        check(!this.#threads.has(id) && !this.#heap.has(id) && !this.#captures.has(id), 'duplicate upvalue');
        this.#captures.set(id, { owner, frame: published, slot });
        return id;
    }

    #replaceFrames(id, frames) {
        const nextFrames = new Map(frames.map(frame => [frame.identity, frame]));
        check(nextFrames.size === frames.length, 'duplicate frame identity');
        for (const [cell, capture] of this.#captures) {
            if (capture.owner !== id) continue;
            const { frame, slot } = capture;
            const next = nextFrames.get(frame.identity);
            if (next?.registers.has(slot)
                && Object.is(next.registerBindings[slot], frame.registerBindings[slot])) {
                capture.frame = next;
                continue;
            }
            const value = frame.registers.get(slot);
            this.#captures.delete(cell);
            this.#heap.set(cell, [value]);
        }
        this.#thread(id).frames = frames;
    }

    resume(id, args = []) {
        const thread = this.#thread(id);
        check(thread.state === 'suspended', 'cannot resume');
        check(this.#handoff.length === 0, 'pending handoff');
        this.charge(1 + args.length);
        this.#thread(this.#current).state = 'normal';
        thread.state = 'running';
        thread.resumer = this.#current;
        this.#current = id;
        this.#handoff = [...args];
    }

    #transfer(next, values, retainFrames) {
        const thread = this.#thread(this.#current);
        check(thread.resumer !== null, 'no resume boundary');
        check(this.#handoff.length === 0, 'pending handoff');
        const releaseCost = retainFrames ? 0 : this.#captures.size + thread.frames.length;
        this.charge(1 + values.length + releaseCost);
        this.#handoff = [...values];
        if (!retainFrames) this.#replaceFrames(this.#current, []);
        this.#current = thread.resumer;
        this.#thread(this.#current).state = 'running';
        thread.resumer = null;
        thread.state = next;
    }

    yield(values = [], boundaries = []) {
        check(this.#current !== 'main' && boundaries.every(boundary => yieldable.has(boundary)),
            'cannot yield');
        this.#transfer('suspended', values, true);
    }

    finish(values = []) {
        this.#transfer('dead', values, false);
    }

    fail(error) {
        const thread = this.#thread(this.#current);
        this.#transfer('dead', [error], true);
        thread.failure = [error];
    }

    close(id) {
        const thread = this.#thread(id);
        check(thread.state === 'dead' || thread.state === 'suspended', 'cannot close');
        check(this.#handoff.length === 0, 'pending handoff');
        this.charge(1 + this.#captures.size + thread.frames.length);
        this.#handoff = thread.failure;
        this.#replaceFrames(id, []);
        const outcome = thread.failure.length ? [false, ...thread.failure] : [true];
        Object.assign(thread, { state: 'dead', frames: [], failure: [] });
        return outcome;
    }

    // At a modeled receive, the caller has published any live destination slots.
    receive() {
        const values = this.#handoff;
        this.#handoff = [];
        return values;
    }

    rootsAtSafepoint({ globals = [], pins = [], published = true, borrowed = false } = {}) {
        if (!published || borrowed) this.#abort('unsafe safepoint');
        this.charge(2 + globals.length + pins.length + this.#handoff.length);
        const live = new Set();
        const work = [...globals, ...pins, ...this.#handoff, this.#current];
        const enqueue = values => {
            if (values.length === 0) return;
            this.charge(values.length);
            for (const value of values) work.push(value);
        };
        while (work.length > 0) {
            const id = work.pop();
            if (id === null || live.has(id)) continue; // nil carries no heap edge.
            const thread = this.#threads.get(id);
            const edges = this.#heap.get(id);
            const capture = this.#captures.get(id);
            if (!thread && !edges && !capture) this.#abort('dangling root');
            live.add(id);
            if (thread) {
                if (thread.resumer !== null) enqueue([thread.resumer]);
                if (thread.frames.length > 0) this.charge(thread.frames.length);
                for (const frame of thread.frames) {
                    for (const slot of frame.registers.keys()) {
                        this.charge();
                        work.push(frame.registers.get(slot));
                    }
                    for (const field of frameFields) enqueue(frame[field]);
                }
                enqueue(thread.failure);
            } else {
                enqueue(capture ? [capture.owner] : edges);
            }
        }
        return live;
    }
}
