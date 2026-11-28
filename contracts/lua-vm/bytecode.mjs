// Executable schema and dataflow verifier for the logical instruction records.
import { types } from 'node:util';

const layouts = {
    load: ['reg', 'constant'],
    move: ['reg', 'reg'],
    getup: ['reg', 'upvalue'],
    setup: ['upvalue', 'reg'],
    closure: ['reg', 'prototype'],
    call: ['reg', 'base', 'count', 'flag', 'base', 'results'],
    tail: ['reg', 'base', 'count', 'flag'],
    vararg: ['base', 'results'],
    yield: ['base', 'count', 'flag', 'base', 'results'],
    append: ['reg', 'count'],
    jump: ['pc'],
    branch: ['reg', 'pc'],
    return: ['base', 'count', 'flag'],
};

const MAX_REGISTERS = 256;
const MAX_ITEMS = 4096;
const MAX_INSTRUCTION_ITEMS = 1 + Math.max(...Object.values(layouts).map(layout => layout.length));
const MAX_CONSTANT_CHARS = 2 * MAX_ITEMS;
const MAX_ANALYSIS_SIZE = 1_000_000;
const I64_LIMIT = 1n << 63n;
const moduleFields = ['format', 'constants', 'functions'];
const prototypeFields = ['parent', 'regs', 'params', 'vararg', 'upvalues', 'locals', 'code'];
const localFields = ['reg', 'start', 'end', 'kind'];

function requireRule(condition, code) {
    if (!condition) throw new Error(code);
}

function fields(value, keys) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        && Object.keys(value).length === keys.length
        && keys.every(key => Object.hasOwn(value, key));
}

function index(value, limit) {
    return Number.isInteger(value) && value >= 0 && value < limit;
}

function list(value) {
    if (!Array.isArray(value) || value.length > MAX_ITEMS) return false;
    for (let i = 0; i < value.length; i += 1) {
        if (!Object.hasOwn(value, i)) return false;
    }
    return true;
}

function verifyConstant(constant) {
    requireRule(Array.isArray(constant), 'constant');
    const [kind, value] = constant;
    const valid = {
        nil: () => constant.length === 1,
        bool: () => typeof value === 'boolean',
        i64: () => typeof value === 'string' && value.length <= 20
            && /^(?:0|-?[1-9][0-9]*)$/.test(value)
            && BigInt(value) >= -I64_LIMIT && BigInt(value) < I64_LIMIT,
        f64: () => typeof value === 'string' && /^[0-9a-f]{16}$/.test(value),
        bytes: () => typeof value === 'string' && value.length <= MAX_CONSTANT_CHARS
            && /^(?:[0-9a-f]{2})*$/.test(value),
    };
    requireRule(typeof kind === 'string' && Object.hasOwn(valid, kind) && (kind === 'nil' || constant.length === 2)
        && valid[kind](), 'constant');
}

function verifyFrameWidth(fn) {
    requireRule(index(fn.regs, MAX_REGISTERS + 1) && index(fn.params, fn.regs + 1)
        && typeof fn.vararg === 'boolean', 'frame width');
}

function verifyPrototype(fn, id, functions) {
    requireRule(fields(fn, prototypeFields), 'prototype schema');
    requireRule(id === 0 ? fn.parent === null : index(fn.parent, id), 'prototype parent');
    verifyFrameWidth(fn);
    requireRule(list(fn.locals) && list(fn.upvalues) && list(fn.code) && fn.code.length > 0,
        'prototype lists');
    const parent = functions[fn.parent];
    requireRule(id !== 0 || fn.upvalues.length === 1, 'entry environment');
    for (const capture of fn.upvalues) {
        requireRule(Array.isArray(capture) && capture.length === 2, 'capture schema');
        const [kind, slot] = capture;
        if (id === 0) {
            requireRule(kind === 'environment' && slot === 0, 'entry environment');
        } else {
            requireRule((kind === 'local' && index(slot, parent.locals.length))
                || (kind === 'upvalue' && index(slot, parent.upvalues.length)), 'capture index');
        }
    }
}

function scopeMaps(fn) {
    const scopes = fn.code.map(() => new Map());
    for (const local of fn.locals) {
        requireRule(fields(local, localFields)
            && index(local.reg, fn.regs) && index(local.start, fn.code.length)
            && index(local.end, fn.code.length + 1) && local.end > local.start
            && ['local', 'const', 'close'].includes(local.kind), 'local schema');
        for (let pc = local.start; pc < local.end; pc += 1) {
            requireRule(!scopes[pc].has(local.reg), 'overlapping locals');
            scopes[pc].set(local.reg, local);
        }
    }
    return scopes;
}

function readonlyCapture(id, slot, functions) {
    while (id !== 0) {
        const fn = functions[id];
        const [kind, indexInParent] = fn.upvalues[slot];
        id = fn.parent;
        if (kind === 'local') return functions[id].locals[indexInParent].kind !== 'local';
        slot = indexInParent;
    }
    return false;
}

function verifyFunction(module, fn, id) {
    const { functions, constants } = module;
    const scopes = scopeMaps(fn);
    const operands = {
        reg: value => index(value, fn.regs),
        base: value => index(value, fn.regs + 1),
        count: value => index(value, MAX_REGISTERS + 1),
        flag: value => typeof value === 'boolean',
        results: value => value === 'all' || operands.count(value),
        constant: value => index(value, constants.length),
        upvalue: value => index(value, fn.upvalues.length),
        prototype: value => index(value, functions.length) && functions[value].parent === id,
        pc: value => index(value, fn.code.length),
    };
    const effects = fn.code.map((instruction, pc) => {
        requireRule(Array.isArray(instruction), 'instruction schema');
        const [op, a, b, c, d, e, f] = instruction;
        requireRule(typeof op === 'string' && Object.hasOwn(layouts, op), 'opcode');
        const layout = layouts[op];
        requireRule(instruction.length === layout.length + 1
            && layout.every((type, i) => operands[type](instruction[i + 1])), 'operand');
        const active = scopes[pc];
        const reads = [];
        const writes = [];
        let takesPack = false;
        let makesPack = false;
        let next = [pc + 1];

        function window(target, base, count) {
            requireRule(base + count <= fn.regs, 'window bounds');
            for (let i = 0; i < count; i += 1) target.push(base + i);
        }

        function results(base, count) {
            makesPack = count === 'all';
            if (makesPack || count === 0) requireRule(base === 0, 'unused result base');
            else window(writes, base, count);
        }

        switch (op) {
            case 'load':
            case 'getup':
                writes.push(a);
                break;
            case 'move':
                reads.push(b);
                writes.push(a);
                break;
            case 'setup':
                requireRule(!readonlyCapture(id, a, functions), 'read-only capture');
                reads.push(b);
                break;
            case 'closure':
                for (const [kind, slot] of functions[b].upvalues) {
                    if (kind !== 'local') continue;
                    const local = fn.locals[slot];
                    requireRule(active.get(local.reg) === local, 'capture out of scope');
                    reads.push(local.reg);
                }
                writes.push(a);
                break;
            case 'call':
            case 'tail':
                reads.push(a);
                window(reads, b, c);
                takesPack = d;
                if (op === 'call') results(e, f);
                else {
                    requireRule([...active.values()].every(local => local.kind !== 'close'),
                        'tail with pending close');
                    next = [];
                }
                break;
            case 'vararg':
                requireRule(fn.vararg, 'non-variadic');
                results(a, b);
                break;
            case 'yield':
            case 'return':
                window(reads, a, b);
                takesPack = c;
                if (op === 'yield') results(d, e);
                else next = [];
                break;
            case 'append':
                requireRule(b >= 1, 'table index');
                reads.push(a);
                takesPack = true;
                break;
            case 'jump':
                next = [a];
                break;
            case 'branch':
                reads.push(a);
                next = [pc + 1, b];
                break;
        }
        for (const register of writes) {
            const local = active.get(register);
            requireRule(!local || local.kind === 'local', 'read-only local');
        }
        for (const target of next) {
            requireRule(index(target, fn.code.length), 'fallthrough');
            if (op === 'jump' || (op === 'branch' && target === b)) {
                for (const [reg, local] of scopes[target]) {
                    requireRule(active.get(reg) === local, 'jump into local scope');
                }
            }
        }
        return { reads, writes, takesPack, makesPack, next };
    });

    const entry = new Set(Array.from({ length: fn.params }, (_, register) => register));
    const states = new Map([[0, { initialized: entry, pack: false }]]);
    const pending = new Set([0]);
    while (pending.size > 0) {
        const pc = pending.values().next().value;
        pending.delete(pc);
        const { initialized, pack } = states.get(pc);
        const effect = effects[pc];
        const active = scopes[pc];
        requireRule(effect.takesPack === pack, 'open pack flow');
        for (const register of [...effect.reads, ...active.keys()]) {
            requireRule(initialized.has(register), 'uninitialized register');
        }
        for (const target of effect.next) {
            const incoming = scopes[target];
            const after = new Set(initialized);
            for (const [reg, local] of active) {
                if (incoming.get(reg) !== local) after.delete(reg);
            }
            for (const register of effect.writes) {
                if (!active.has(register) || incoming.has(register)) after.add(register);
            }
            for (const [reg, local] of incoming) {
                if (active.get(reg) !== local) {
                    requireRule(effect.writes.includes(reg), 'local needs initializer');
                }
            }
            const previous = states.get(target);
            if (!previous) {
                states.set(target, { initialized: after, pack: effect.makesPack });
                pending.add(target);
            } else {
                requireRule(previous.pack === effect.makesPack, 'open pack join');
                for (const register of previous.initialized) {
                    if (!after.has(register)) {
                        previous.initialized.delete(register);
                        pending.add(target);
                    }
                }
            }
        }
    }
    requireRule(states.size === fn.code.length, 'unreachable code');
}

function analysisSize(regs, instructions, locals, upvalues) {
    return instructions * (1 + regs + locals + upvalues);
}

function verifySnapshot(module) {
    requireRule(fields(module, moduleFields) && module.format === 'lua-vm/0.5.0',
        'module schema');
    requireRule(list(module.constants) && list(module.functions) && module.functions.length > 0,
        'module lists');
    module.constants.forEach(verifyConstant);
    module.functions.forEach((fn, id) => verifyPrototype(fn, id, module.functions));
    const size = module.functions.reduce((total, fn) =>
        total + analysisSize(fn.regs, fn.code.length, fn.locals.length, fn.upvalues.length), 0);
    requireRule(size <= MAX_ANALYSIS_SIZE, 'module analysis budget');
    module.functions.forEach((fn, id) => verifyFunction(module, fn, id));
}

function ownData(source, key, error) {
    const property = Object.getOwnPropertyDescriptor(source, key);
    requireRule(property?.enumerable && Object.hasOwn(property, 'value'), error);
    return property.value;
}

function copyRecord(source, keys, error, strictRecords) {
    requireRule(source !== null && typeof source === 'object' && !types.isProxy(source)
        && !Array.isArray(source), error);
    if (strictRecords) {
        for (const key of Reflect.ownKeys(source)) {
            requireRule(keys.includes(key) || !Object.prototype.propertyIsEnumerable.call(source, key), error);
        }
    }
    return Object.fromEntries(keys.map(key => [key, ownData(source, key, error)]));
}

function boundedLength(source, limit, error) {
    requireRule(!types.isProxy(source) && Array.isArray(source) && source.length <= limit, error);
    return source.length;
}

function copyList(source, length, error, copyItem) {
    return Array.from({ length }, (_, index) => copyItem(ownData(source, index, error)));
}

function copyTuple(source, limit, error) {
    return copyList(source, boundedLength(source, limit, error), error, value => {
        requireRule(typeof value === 'number' || typeof value === 'boolean'
            || (typeof value === 'string' && value.length <= MAX_CONSTANT_CHARS), error);
        return value;
    });
}

function copyModule(input, strictRecords) {
    const module = copyRecord(input, moduleFields, 'module schema', strictRecords);
    requireRule(module.format === 'lua-vm/0.5.0', 'module schema');
    const constants = boundedLength(module.constants, MAX_ITEMS, 'module lists');
    const functions = boundedLength(module.functions, MAX_ITEMS, 'module lists');
    requireRule(functions > 0, 'module lists');
    module.constants = copyList(module.constants, constants, 'module lists', value =>
        copyTuple(value, 2, 'constant'));

    let remaining = MAX_ANALYSIS_SIZE;
    module.functions = copyList(module.functions, functions, 'module lists', source => {
        const fn = copyRecord(source, prototypeFields, 'prototype schema', strictRecords);
        verifyFrameWidth(fn);
        const instructions = boundedLength(fn.code, MAX_ITEMS, 'prototype lists');
        const locals = boundedLength(fn.locals, MAX_ITEMS, 'prototype lists');
        const upvalues = boundedLength(fn.upvalues, MAX_ITEMS, 'prototype lists');
        requireRule(instructions > 0, 'prototype lists');
        remaining -= analysisSize(fn.regs, instructions, locals, upvalues);
        requireRule(remaining >= 0, 'module analysis budget');

        fn.code = copyList(fn.code, instructions, 'prototype lists', value =>
            copyTuple(value, MAX_INSTRUCTION_ITEMS, 'instruction schema'));
        fn.locals = copyList(fn.locals, locals, 'prototype lists', value =>
            copyRecord(value, localFields, 'local schema', strictRecords));
        fn.upvalues = copyList(fn.upvalues, upvalues, 'prototype lists', value =>
            copyTuple(value, 2, 'capture schema'));
        return fn;
    });

    verifySnapshot(module);
    return module;
}

export function copyVerifiedModule(input) {
    return copyModule(input, false);
}

export function verifyModule(module) {
    copyModule(module, true);
}

export function receiveResults(values, count) {
    requireRule(list(values) && values.length <= MAX_REGISTERS, 'result pack');
    requireRule(count === 'all' || index(count, MAX_REGISTERS + 1), 'result count');
    if (count === 'all') return [...values];
    return Array.from({ length: count }, (_, index) => index < values.length ? values[index] : null);
}
