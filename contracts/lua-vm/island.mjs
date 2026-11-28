import { types } from 'node:util';
import { copyVerifiedModule } from './bytecode.mjs';

const I64_MIN = -(1n << 63n);
const I64_END = 1n << 63n;

function requireRule(condition, code) {
    if (!condition) throw new Error(code);
}

function shape(value, ...keys) {
    return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function arrayLength(value, error) {
    requireRule(!types.isProxy(value), 'snapshot proxy');
    requireRule(Array.isArray(value), error);
    return value.length;
}

function copyScalar(node) {
    if (shape(node, 'tag') && node.tag === 'nil') return { tag: 'nil' };
    requireRule(shape(node, 'tag', 'value'), 'denied value');
    const { tag, value } = node;
    switch (tag) {
        case 'bool':
            requireRule(typeof value === 'boolean', 'scalar schema');
            break;
        case 'i64': {
            requireRule(typeof value === 'string' && value.length <= 20
                && /^(?:0|-?[1-9][0-9]*)$/.test(value), 'scalar schema');
            const integer = BigInt(value);
            requireRule(integer >= I64_MIN && integer < I64_END, 'integer range');
            break;
        }
        case 'f64':
            requireRule(typeof value === 'string' && /^[0-9a-f]{16}$/.test(value), 'scalar schema');
            break;
        case 'bytes':
            requireRule(typeof value === 'string' && /^(?:[0-9a-f]{2})*$/.test(value), 'scalar schema');
            break;
        default:
            throw new Error('denied value');
    }
    return { tag, value };
}

function tableKey(key) {
    if (key.tag === 'nil' || key.tag === 'table') throw new Error('denied key');
    if (key.tag === 'f64') {
        const asNumber = Buffer.from(key.value, 'hex').readDoubleBE();
        requireRule(!Number.isNaN(asNumber), 'denied key');
        if (Number.isInteger(asNumber)) {
            const integer = BigInt(asNumber);
            if (integer >= I64_MIN && integer < I64_END) return { tag: 'i64', value: String(integer) };
        }
    }
    return key;
}

// Input is a decoded wire graph. The copy and all memo entries stay private
// until the entire graph has passed schema, bounds and authority checks.
export function copySnapshot(input, budget = 4096) {
    requireRule(Number.isSafeInteger(budget) && budget >= 0, 'invalid copy budget');
    const copies = new Map();
    const active = new Set();

    function charge(cost) {
        requireRule(cost <= budget, 'copy budget');
        budget -= cost;
    }

    function requireDataProperties(value) {
        const keys = Reflect.ownKeys(value);
        charge(keys.length);
        for (const key of keys) {
            const property = Object.getOwnPropertyDescriptor(value, key);
            requireRule(Object.hasOwn(property, 'value'), 'snapshot accessor');
        }
    }

    function copy(node, depth, isKey = false) {
        requireRule(depth <= 32, 'snapshot depth');
        charge(1);
        requireRule(!types.isProxy(node), 'snapshot proxy');
        requireRule(node !== null && typeof node === 'object' && !Array.isArray(node), 'denied value');
        requireDataProperties(node);
        const tag = Object.hasOwn(node, 'tag') ? node.tag : undefined;
        if (tag === 'bytes' && Object.hasOwn(node, 'value') && typeof node.value === 'string') {
            charge(Math.ceil(node.value.length / 2));
        }
        if (tag !== 'table') return copyScalar(node);
        requireRule(!isKey, 'denied key');
        requireRule(shape(node, 'tag', 'entries'), 'table schema');
        const entries = node.entries;
        const length = arrayLength(entries, 'table schema');
        requireRule(!active.has(node), 'cyclic table');
        const cached = copies.get(node);
        if (cached) {
            requireRule(depth + cached.height <= 32, 'snapshot depth');
            return cached.result;
        }
        charge(length);
        requireDataProperties(entries);
        const result = { tag: 'table', entries: [] };
        const keys = new Set();
        let height = 0;
        active.add(node);
        for (let index = 0; index < length; index += 1) {
            requireRule(Object.hasOwn(entries, index), 'entry schema');
            const entry = entries[index];
            requireRule(arrayLength(entry, 'entry schema') === 2, 'entry schema');
            requireDataProperties(entry);
            requireRule(Object.hasOwn(entry, 0) && Object.hasOwn(entry, 1), 'entry schema');
            const canonical = tableKey(copy(entry[0], depth + 1, true));
            const signature = JSON.stringify(canonical);
            requireRule(!keys.has(signature), 'duplicate key');
            const value = entry[1];
            const item = copy(value, depth + 1);
            requireRule(item.tag !== 'nil', 'nil table entry');
            keys.add(signature);
            result.entries.push([canonical, item]);
            height = Math.max(height, 1 + (copies.get(value)?.height ?? 0));
        }
        active.delete(node);
        copies.set(node, { result, height });
        return result;
    }

    return copy(input, 0);
}

export class Islands {
    #mutable = new WeakMap();
    #frozen = new WeakMap();

    #owned(token, owner) {
        const record = this.#mutable.get(token);
        requireRule(record && record.owner === owner, 'mutable ownership');
        return record;
    }

    #publish(kind, payload) {
        const share = Object.freeze({});
        this.#frozen.set(share, { kind, payload });
        return share;
    }

    createMutable(owner, value, budget) {
        const token = Object.freeze({});
        this.#mutable.set(token, { owner, value: copySnapshot(value, budget) });
        return token;
    }

    readMutable(token, owner, budget) {
        return copySnapshot(this.#owned(token, owner).value, budget);
    }

    writeMutable(token, owner, value, budget) {
        this.#owned(token, owner);
        const next = copySnapshot(value, budget);
        this.#owned(token, owner).value = next;
    }

    moveMutable(token, owner, recipient) {
        const current = this.#owned(token, owner);
        const next = Object.freeze({});
        this.#mutable.set(next, { owner: recipient, value: current.value });
        this.#mutable.delete(token);
        return next;
    }

    freezeMutable(token, owner) {
        const current = this.#owned(token, owner);
        const share = this.#publish('data', current.value);
        this.#mutable.delete(token);
        return share;
    }

    freezeModule(module) {
        return this.#publish('module', copyVerifiedModule(module));
    }

    readFrozen(share, kind, budget) {
        const record = this.#frozen.get(share);
        requireRule(record && record.kind === kind, 'frozen share');
        return kind === 'data' ? copySnapshot(record.payload, budget) : structuredClone(record.payload);
    }
}

export class CapabilityBroker {
    #resources = new Map();
    #tokenStates = new WeakMap();
    #realms = new Map();

    register(slot, kind, operations) {
        const generation = (this.#resources.get(slot)?.generation ?? 0n) + 1n;
        this.#resources.set(slot, { kind, generation, operations: new Set(operations), live: true });
    }

    revokeResource(slot) {
        const resource = this.#resources.get(slot);
        if (resource) resource.live = false;
    }

    setGrant(realm, kind, operations) {
        if (!this.#realms.has(realm)) {
            this.#realms.set(realm, { grants: new Map(), bindings: new WeakMap() });
        }
        this.#realms.get(realm).grants.set(kind, new Set(operations));
    }

    teardownRealm(realm) {
        const state = this.#realms.get(realm);
        if (!state) return;
        this.#realms.delete(realm);
        // The revocation index can outlive this Realm through surviving tokens.
        state.grants = null;
        state.bindings = null;
    }

    #authorization(state, resource, operation) {
        if (!resource?.live || !resource.operations.has(operation)) return undefined;
        const grant = state?.grants.get(resource.kind);
        return grant?.has(operation) ? grant : undefined;
    }

    issue(realm, slot, operation) {
        const state = this.#realms.get(realm);
        const resource = this.#resources.get(slot);
        const grant = this.#authorization(state, resource, operation);
        requireRule(grant, 'capability denied');
        const token = Object.freeze({});
        state.bindings.set(token, { slot, generation: resource.generation, operation, grant });
        this.#tokenStates.set(token, state);
        return token;
    }

    use(token, realm, kind, operation) {
        const state = this.#realms.get(realm);
        const binding = state?.bindings.get(token);
        requireRule(binding && binding.operation === operation, 'capability denied');
        const resource = this.#resources.get(binding.slot);
        requireRule(resource?.kind === kind && resource.generation === binding.generation
            && this.#authorization(state, resource, operation) === binding.grant, 'capability denied');
        // Represents dispatch to the pre-registered operation in the fixture.
        return operation;
    }

    revokeToken(token) {
        this.#tokenStates.get(token)?.bindings?.delete(token);
        this.#tokenStates.delete(token);
    }
}
