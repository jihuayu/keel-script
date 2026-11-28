import assert from 'node:assert/strict';
import test from 'node:test';
import {
    Resolver,
    analyze,
    resolve,
    resolveAst,
    resolveChunk,
} from '../../../frontends/lua/resolver.mjs';
import { parse } from '../../../frontends/lua/parser.mjs';
import { LuaResolveError } from '../../../frontends/lua/errors.mjs';

function nameBinding(expression) {
    assert.equal(expression.type, 'NameExpression');
    return expression.binding;
}

function context(expression) {
    return expression.valueContext;
}

test('lexical scopes shadow lexically and initializers see the previous binding', () => {
    const ast = resolve(`
        local x = 1
        local x = x + 1
        do
            local x = x + 1
            y = x
        end
        return x
    `);
    const first = ast.body[0].declared[0];
    const second = ast.body[1].declared[0];
    const inner = ast.body[2].body.body[0].declared[0];
    const y = ast.body[2].body.body[1].targets[0];
    const returned = ast.body[3].values[0];
    assert.equal(nameBinding(ast.body[1].values[0].left), first);
    assert.equal(nameBinding(ast.body[2].body.body[0].values[0].left), second);
    assert.equal(nameBinding(y), null);
    assert.equal(y.isGlobal, true);
    assert.equal(nameBinding(returned), second);
    assert.notEqual(first, second);
    assert.notEqual(second, inner);
    assert.equal(ast.scope.locals.length, 2);
    assert.equal(ast.locals.length, 3);
    assert.equal(ast.scope.children[0].locals.length, 1);
});

test('local functions bind before their bodies; local initializers do not', () => {
    const ast = resolve(`
        local f = function() return f end
        local function g() return g end
        local before = function() return later end
        local later = 1
    `);
    const fFunction = ast.body[0].values[0];
    const gFunction = ast.body[1].function;
    const beforeFunction = ast.body[2].values[0];
    const fReference = fFunction.body.body[0].values[0];
    const gReference = gFunction.body.body[0].values[0];
    const laterReference = beforeFunction.body.body[0].values[0];
    assert.equal(fReference.isGlobal, true);
    assert.equal(gReference.isUpvalue, true);
    assert.equal(gReference.binding, ast.body[1].binding);
    assert.equal(laterReference.isGlobal, true);
    assert.equal(ast.body[3].declared[0].captured, false);
});

test('captures carry indices, slots and by-reference binding identity', () => {
    const ast = resolve(`
        local a, b = 1, 2
        local function f()
            local function g()
                return b, a
            end
            return g
        end
    `);
    const a = ast.body[0].declared[0];
    const b = ast.body[0].declared[1];
    const f = ast.body[1].function;
    const g = f.body.body[0].function;
    assert.deepEqual(f.upvalues.map(upvalue => upvalue.name), ['b', 'a']);
    assert.deepEqual(f.upvalues.map(upvalue => [upvalue.kind, upvalue.index, upvalue.slot]),
        [['local', 0, 1], ['local', 1, 0]]);
    assert.equal(f.upvalues[0].binding, b);
    assert.equal(f.upvalues[1].binding, a);
    assert.deepEqual(g.upvalues.map(upvalue => [upvalue.name, upvalue.kind, upvalue.slot]),
        [['b', 'upvalue', 0], ['a', 'upvalue', 1]]);
    assert.equal(g.upvalues[0].source, f.upvalues[0]);
    assert.equal(a.captured, true);
    assert.equal(b.captured, true);
    assert.ok(a.capturedBy.includes(f.functionId));
});

test('recursive local functions and intermediate closures share lexical cells', () => {
    const ast = resolve(`
        local function f()
            return f
        end
        local x = 1
        local function outer()
            return function()
                return function() return x end
            end
        end
    `);
    const f = ast.body[0].function;
    assert.equal(f.upvalues[0].name, 'f');
    assert.equal(f.upvalues[0].binding, ast.body[0].binding);
    assert.equal(ast.body[0].binding.captured, true);
    const middle = ast.body[2].function.body.body[0].values[0];
    const inner = middle.body.body[0].values[0];
    assert.equal(middle.upvalues[0].kind, 'upvalue');
    assert.equal(inner.upvalues[0].kind, 'upvalue');
    assert.equal(middle.upvalues[0].binding, inner.upvalues[0].binding);
    assert.equal(inner.upvalues[0].binding, ast.body[1].declared[0]);
});

test('root environment is an environment upvalue and globals use it', () => {
    const ast = resolve('return _ENV, missing, _G');
    const [environmentName, missing, g] = ast.body[0].values;
    assert.equal(ast.upvalues.length, 1);
    assert.deepEqual({
        name: ast.upvalues[0].name,
        kind: ast.upvalues[0].kind,
        index: ast.upvalues[0].index,
        slot: ast.upvalues[0].slot,
    }, { name: '_ENV', kind: 'environment', index: 0, slot: 0 });
    assert.equal(environmentName.isUpvalue, true);
    assert.equal(environmentName.resolution.upvalue, ast.upvalues[0]);
    assert.equal(missing.isGlobal, true);
    assert.equal(missing.resolution.environment.kind, 'upvalue');
    assert.equal(missing.resolution.environment.upvalue, ast.upvalues[0]);
    const nested = resolve('local function f() return missing end');
    assert.deepEqual({
        kind: nested.body[0].function.upvalues[0].kind,
        slot: nested.body[0].function.upvalues[0].slot,
    }, { kind: 'upvalue', slot: 0 });
    assert.equal(nested.body[0].function.upvalues[0].source, nested.upvalues[0]);
    assert.equal(g.isGlobal, true);
    assert.deepEqual(ast.globals.map(global => global.name), ['missing', '_G']);
    assert.equal(ast.analysis, ast.semantics);
    assert.equal(ast.analysis.root, ast.functions[0]);
});

test('local _ENV shadows globals and is captured lexically by nested functions', () => {
    const ast = resolve(`
        local first = x
        local _ENV = { y = 1 }
        local z = y
        local function f() return y, _ENV end
        do
            local _ENV = { w = 2 }
            w = 3
        end
        return z
    `);
    const environment = ast.body[1].declared[0];
    const first = ast.body[0].declared[0];
    const z = ast.body[2].declared[0];
    const f = ast.body[3].function;
    const innerEnvironment = ast.body[4].body.body[0].declared[0];
    const w = ast.body[4].body.body[1].targets[0];
    assert.equal(ast.body[0].values[0].resolution.environment.upvalue, ast.upvalues[0]);
    assert.equal(ast.body[2].values[0].resolution.environment.binding, environment);
    assert.equal(z.initializerCount, 1);
    assert.equal(f.upvalues.length, 1);
    assert.equal(f.upvalues[0].kind, 'local');
    assert.equal(f.upvalues[0].binding, environment);
    assert.equal(f.body.body[0].values[0].resolution.environment.upvalue, f.upvalues[0]);
    assert.equal(f.body.body[0].values[1].resolution.upvalue, f.upvalues[0]);
    assert.equal(w.resolution.environment.binding, innerEnvironment);
    assert.equal(first.initialised, true);
    assert.equal(first.hasInitializer, true);
    assert.deepEqual(new Set(ast.globals.map(global => global.name)), new Set(['x', 'y', 'w']));
});

test('_ENV updates are ordinary writable upvalues unless shadowed as const', () => {
    const ast = resolve('_ENV = {}; return _ENV');
    assert.equal(ast.body[0].targets[0].isUpvalue, true);
    assert.equal(ast.body[0].targets[0].readonly, false);
    assert.throws(() => resolve('local _ENV <const> = {}; _ENV = nil'), {
        code: 'assign-to-const',
    });
    assert.doesNotThrow(() => resolve('local _ENV <const> = {}; value = 1'));
    const restored = resolve('local _ENV = {}; do local _ENV = {} end; value = 1');
    assert.equal(restored.body[2].targets[0].resolution.environment.binding,
        restored.body[0].declared[0]);
});

test('const and close bindings are read-only, including through captures', () => {
    const ast = resolve(`
        local immutable <const> = 1
        local resource <close> = nil
        do
            local first <close> = nil
            local second <close> = nil
        end
    `);
    const immutable = ast.body[0].declared[0];
    const resource = ast.body[1].declared[0];
    const closeBlock = ast.body[2].body.scope;
    assert.equal(immutable.kind, 'const');
    assert.equal(immutable.readonly, true);
    assert.equal(resource.kind, 'close');
    assert.equal(resource.readonly, true);
    assert.deepEqual(closeBlock.closeVariables.map(binding => binding.name),
        ['second', 'first']);
    assert.deepEqual(ast.scope.closeVariables.map(binding => binding.name), ['resource']);
});

test('const and close assignment failures cover direct, nested and function targets', () => {
    const invalid = [
        'local x <const> = 1; x = 2',
        'local x <close> = nil; x = 2',
        'local x <const>; local function f() x = 2 end',
        'local x <close>; local function f() local function g() x = 2 end end',
        'local x <const>; function x() end',
        'local x <close>; function x() end',
    ];
    for (const source of invalid) {
        assert.throws(() => resolve(source), { code: 'assign-to-const' }, source);
    }
    assert.doesNotThrow(() => resolve('local x <const> = {}; x.field = 1; x[1] = 2'));
    assert.doesNotThrow(() => resolve('local x <close> = {}; x.field = 1'));
    assert.doesNotThrow(() => resolve('for i = 1, 2 do i = 3 end'));
    assert.doesNotThrow(() => resolve('for k, v in pairs({}) do k = 1; v = 2 end'));
    const captured = resolve('local x <const> = 1; local function f() return x end');
    assert.equal(captured.body[1].function.upvalues[0].readonly, true);
});

test('repeat conditions see body locals but not closed nested scopes', () => {
    const ast = resolve(`
        repeat
            local x = 1
            local function f() return x end
        until f(x)
        return x
    `);
    const repeat = ast.body[0];
    const x = repeat.body.body[0].declared[0];
    const f = repeat.body.body[1].binding;
    const condition = repeat.test;
    assert.equal(condition.callee.binding, f);
    assert.equal(condition.arguments[0].binding, x);
    assert.equal(repeat.body.body[1].function.upvalues[0].binding, x);
    assert.equal(context(condition).mode, 'single');
    assert.equal(ast.body[1].values[0].isGlobal, true);

    const nested = resolve('repeat do local y = 1 end until y');
    assert.equal(nested.body[0].test.isGlobal, true);
});

test('goto resolution follows visible labels and legal scope exits', () => {
    const ast = resolve(`
        goto forward
        do
            local inside = 1
            goto forward
            ::forward::
            local blocked
            goto backward
        end
        ::forward::
        ::backward::
        goto backward
    `);
    const gotos = ast.analysis.gotos;
    assert.equal(gotos.length, 4);
    assert.ok(gotos.every(goto => goto.resolved && goto.target !== null));
    assert.equal(gotos[0].target.name, 'forward');
    assert.equal(gotos[1].target.name, 'forward');
    assert.equal(gotos[2].target.name, 'backward');
    assert.equal(ast.labels.length, 3);
    assert.equal(ast.labels[0].endLabel, false);
});

test('goto diagnostics cover undefined labels, active duplicates and local scopes', () => {
    assert.throws(() => resolve('goto missing'), { code: 'undefined-label' });
    assert.throws(() => resolve('goto missing; do ::missing:: end'),
        { code: 'undefined-label' });
    assert.throws(() => resolve('::label:: ::label::'), { code: 'duplicate-label' });
    assert.throws(() => resolve('::label:: do ::label:: end'),
        { code: 'duplicate-label' });
    assert.throws(() => resolve('do goto label; local x; ::label:: local y end'),
        { code: 'goto-into-local-scope' });
    assert.throws(() => resolve('::label:: local function f() goto label end'),
        { code: 'undefined-label' });
    assert.doesNotThrow(() => resolve('do ::label:: end ::label::'));
    assert.doesNotThrow(() => resolve('do ::label:: end; do ::label:: end'));
});

test('goto counts only locals still active when it reaches each enclosing block', () => {
    const invalid = [
        'do local inner; goto target end; local outer; ::target:: return outer',
        'do local inner; do local deepest; goto target end; local skipped; ::target:: return skipped end',
    ];
    for (const source of invalid) {
        assert.throws(() => resolve(source), { code: 'goto-into-local-scope' }, source);
    }

    const ast = resolve('local outer; do local inner; do goto target end end; ::target:: return outer');
    const [jump] = ast.analysis.gotos;
    const [label] = ast.analysis.labels;
    assert.equal(jump.activeCount, 2);
    assert.equal(jump.target, label);
    assert.equal(label.effectiveActiveCount, 1);
    assert.doesNotThrow(() => resolve('do local inner; goto target end; local skipped; ::target::'));
});

test('final-block labels ignore block locals except repeat conditions', () => {
    assert.doesNotThrow(() => resolve('do goto label; local x; ::label:: end'));
    assert.doesNotThrow(() => resolve('goto label; local x; ::label::'));
    assert.doesNotThrow(() => resolve('do goto label; local x; ::label:: ; ::other:: end'));
    assert.doesNotThrow(() => resolve('while true do goto label; local x; ::label:: end'));
    assert.doesNotThrow(() => resolve('for i = 1, 1 do goto label; local x; ::label:: end'));
    assert.throws(() => resolve('do goto label; local x; ::label:: local y end'),
        { code: 'goto-into-local-scope' });
    assert.throws(() => resolve('repeat goto label; local x; ::label:: until true'),
        { code: 'goto-into-local-scope' });
    assert.doesNotThrow(() => resolve('repeat local x; goto label; ::label:: until x'));
});

test('assignment, declaration and return annotate fixed and open result contexts', () => {
    const ast = resolve(`
        local a, b = f(), g(), (h()), i()
        x, y = j(), k()
        return l(), (m()), n()
    `);
    const localValues = ast.body[0].values;
    assert.deepEqual(localValues.map(value => context(value).mode),
        ['single', 'single', 'single', 'multi']);
    assert.equal(context(localValues[3]).limit, 2);
    assert.equal(context(localValues[3]).remaining, 0);
    assert.equal(localValues[2].type, 'ParenthesizedExpression');
    assert.equal(context(localValues[2].expression).mode, 'single');
    const assignmentValues = ast.body[1].values;
    assert.deepEqual(assignmentValues.map(value => context(value).mode), ['single', 'multi']);
    assert.equal(context(assignmentValues[1]).remaining, 1);
    assert.equal(ast.body[1].adjust.openLast, true);
    const returnValues = ast.body[2].values;
    assert.deepEqual(returnValues.map(value => context(value).mode),
        ['single', 'single', 'multi']);
    assert.equal(ast.body[2].results.open, true);
    assert.equal(context(returnValues[0]).resultMode ?? returnValues[0].resultMode, 1);
});

test('call, table and generic-for sites expand only final unparenthesized values', () => {
    const ast = resolve(`
        consume(f(), (g()), h())
        local t = { f(), g(), (h()), key = i(), [j()] = k(), l() }
        local u = { m(), key = n() }
        for a, b, c in p(), (q()), r() do end
    `);
    const args = ast.body[0].expression.arguments;
    assert.deepEqual(args.map(value => context(value).mode), ['single', 'single', 'multi']);
    assert.equal(context(ast.body[0].expression).mode, 'discard');
    const fields = ast.body[1].values[0].fields;
    assert.deepEqual(fields.map(field => context(field.value).mode),
        ['single', 'single', 'single', 'single', 'single', 'multi']);
    assert.equal(context(fields[5].value).site, 'table-constructor');
    const keyedLast = ast.body[2].values[0].fields;
    assert.equal(context(keyedLast[0].value).mode, 'single');
    assert.equal(context(keyedLast[1].value).mode, 'single');
    const generic = ast.body[3].expressions;
    assert.deepEqual(generic.map(value => context(value).mode),
        ['single', 'single', 'multi']);
    assert.equal(context(generic[2]).limit, 4);
    assert.equal(ast.body[3].closeProtocol, true);
});

test('conditions, operands, indices and callees are single-valued contexts', () => {
    const ast = resolve(`
        if f() and g() then end
        local x = h() + (i())
        return object[j()][k], call()()
    `);
    const condition = ast.body[0].branches[0].test;
    assert.equal(context(condition.left).mode, 'single');
    assert.equal(context(condition.right).mode, 'single');
    const binary = ast.body[1].values[0];
    assert.equal(context(binary.left).mode, 'single');
    assert.equal(context(binary.right).mode, 'single');
    assert.equal(context(binary.right.expression).mode, 'single');
    const member = ast.body[2].values[0];
    assert.equal(context(member.object).site, 'member-object');
    assert.equal(context(member.object.property).site, 'member-key');
    assert.equal(context(member.object.property).mode, 'single');
    const chainedCall = ast.body[2].values[1];
    assert.equal(context(chainedCall.callee).site, 'call-callee');
    assert.equal(context(chainedCall.callee).mode, 'single');
});

test('expression resolution visits receivers, keys, arguments and operands left to right', () => {
    const ast = resolve(`
        local a, b, c
        return function()
            return receiver[key()]:method({ [b] = a, named = namedValue(), c() }, argument())
                + right
        end
    `);
    const [closure] = ast.body[1].values;
    assert.deepEqual(closure.upvalues.map(upvalue => upvalue.name), ['_ENV', 'b', 'a', 'c']);
    assert.deepEqual(ast.globals.map(global => global.name),
        ['receiver', 'key', 'namedValue', 'argument', 'right']);
    const [sum] = closure.body.body[0].values;
    const [table, argument] = sum.left.arguments;
    assert.equal(context(sum.left.callee).site, 'method-callee');
    assert.equal(context(sum.left.callee.object).site, 'method-object');
    assert.equal(context(table.fields[2].value).mode, 'multi');
    assert.equal(context(argument).mode, 'multi');
});

test('long method-call chains resolve their shared receiver syntax once', () => {
    const calls = 12_000;
    const ast = resolve(`return receiver${':step()'.repeat(calls)}`);
    assert.deepEqual(ast.globals.map(global => global.name), ['receiver']);
    let [expression] = ast.body[0].values;
    assert.equal(context(expression).mode, 'multi');
    for (let index = 0; index < calls; index += 1) {
        assert.equal(expression.resolution.kind, 'call');
        assert.equal(expression.callee.resolution.kind, 'method');
        expression = expression.callee.object;
        assert.equal(context(expression).site, 'method-object');
    }
    assert.equal(expression.name, 'receiver');
});

test('table keys and static member names are fields, not global references', () => {
    const ast = resolve('local t = { field = 1, [computed] = 2 }; return t.field, t[other]');
    const table = ast.body[0].values[0];
    const staticKey = table.fields[0].key;
    const computedKey = table.fields[1].key;
    const staticMember = ast.body[1].values[0].property;
    assert.equal(staticKey.resolution.kind, 'field');
    assert.equal(computedKey.isGlobal, true);
    assert.equal(staticMember.resolution.kind, 'field');
    assert.deepEqual(ast.globals.map(global => global.name), ['computed', 'other']);
});

test('method declarations bind self before explicit parameters', () => {
    const ast = resolve('function t:m(value) return self, value end');
    const info = ast.body[0].function.analysis;
    const selfName = ast.body[0].function.body.body[0].values[0];
    const valueName = ast.body[0].function.body.body[0].values[1];
    assert.equal(ast.body[0].method, true);
    assert.equal(info.isMethod, true);
    assert.deepEqual(info.parameters.map(binding => [binding.name, binding.kind]),
        [['self', 'self'], ['value', 'parameter']]);
    assert.equal(info.selfParameter, info.parameters[0]);
    assert.equal(selfName.binding, info.parameters[0]);
    assert.equal(valueName.binding, info.parameters[1]);
    assert.equal(selfName.binding.readonly, false);
    assert.equal(ast.body[0].function.parameters.length, 1);
});

test('function and block records expose lexical lifetimes and analysis aliases', () => {
    const ast = resolve(`
        local top = 1
        local function f(a)
            local inner = a
            do local nested end
            return inner, top
        end
    `);
    const f = ast.body[1].function;
    const info = f.analysis;
    assert.equal(info.kind, 'function');
    assert.equal(info.parentFunctionId, ast.functionId);
    assert.equal(info.children.length, 0);
    assert.equal(info.blocks.length, 2);
    assert.equal(info.blocks[0].node, f.body);
    assert.equal(info.blocks[0].parent, null);
    assert.equal(info.blocks[1].parent, info.blocks[0]);
    assert.equal(info.blocks[0].endActiveCount, 0);
    assert.equal(f.upvalues[0].binding, ast.body[0].declared[0]);
    assert.equal(f.locals.length, 3);
    assert.equal(ast.functions.length, 2);
    assert.ok(ast.analysis.upvalues.length >= 2);
});

test('active local and upvalue limits match Lua 5.4.8', () => {
    const names = Array.from({ length: 201 }, (_, index) => `x${index}`);
    assert.doesNotThrow(() => resolve(`local ${names.slice(0, 200).join(',')}`));
    assert.throws(() => resolve(`local ${names.join(',')}`), { code: 'too-many-locals' });
    const rootNames = Array.from({ length: 57 }, (_, index) => `g${index}`);
    const parentNames = Array.from({ length: 199 }, (_, index) => `p${index}`);
    const references = [...rootNames, ...parentNames, 'g0'].join(',');
    const source = `local ${rootNames.join(',')}
        local function f()
            local ${parentNames.join(',')}
            return function() return ${references} end
        end`;
    assert.throws(() => resolve(source), { code: 'too-many-upvalues' });
    const within = `local ${rootNames.slice(0, 56).join(',')}
        local function f()
            local ${parentNames.join(',')}
            return function() return ${[...rootNames.slice(0, 56), ...parentNames].join(',')} end
        end`;
    assert.doesNotThrow(() => resolve(within));
});

test('resolution is idempotent and exposes one AST-returning API', () => {
    const chunk = parse('local x = 1; return x');
    const first = resolve(chunk);
    const second = resolve(first);
    assert.equal(first, second);
    assert.equal(first.functions.length, 1);
    assert.equal(resolveChunk('return 1').resolved, true);
    assert.equal(analyze('return 1').resolved, true);
    assert.equal(resolveAst, resolve);
    assert.ok(new Resolver(parse('return 1')).resolve().resolved);
    assert.throws(() => resolve(null), TypeError);
});

test('resolver failures expose phase, span and source context', () => {
    try {
        resolve('local x <const> = 1\nx = 2', { filename: 'resolve.lua' });
        assert.fail('expected resolution failure');
    } catch (error) {
        assert.ok(error instanceof LuaResolveError);
        assert.equal(error.phase, 'resolver');
        assert.equal(error.code, 'assign-to-const');
        assert.equal(error.filename, 'resolve.lua');
        assert.equal(error.line, 2);
        assert.equal(error.column, 1);
        assert.equal(error.sourceLine, 'x = 2');
        assert.match(error.message, /^resolve\.lua:2:1:/);
    }
});
