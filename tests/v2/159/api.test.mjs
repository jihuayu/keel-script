import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import frontend, {
    FRONTEND_VERSION,
    LuaLexError,
    LuaParseError,
    LuaResolveError,
    analyze,
    check,
    compile,
    isLuaNode,
    parse,
    resolve,
    tokenize,
    walk,
} from '../../../frontends/lua/index.mjs';

test('public entry point exposes the complete lex-parse-resolve pipeline', () => {
    assert.equal(FRONTEND_VERSION, 'lua-5.4.8/0.1.0');
    assert.equal(typeof tokenize, 'function');
    assert.equal(typeof parse, 'function');
    assert.equal(typeof resolve, 'function');
    assert.equal(typeof analyze, 'function');
    assert.equal(typeof compile, 'function');
    assert.equal(typeof check, 'function');
    assert.equal(frontend.version, FRONTEND_VERSION);
    assert.equal(frontend.tokenize, tokenize);
    assert.equal(frontend.parse, parse);
    assert.equal(frontend.resolve, resolve);
    assert.equal(frontend.analyze, resolve);
    assert.equal(frontend.compile, compile);
    assert.ok(Object.isFrozen(frontend));
});

test('compile resolves source and check reports failures without throwing', () => {
    const ast = compile(`
        local x <const> = 1
        local function f() return x end
        return f()
    `);
    assert.equal(ast.resolved, true);
    assert.equal(ast.functions.length, 2);
    assert.equal(ast.body[1].function.upvalues[0].binding, ast.body[0].declared[0]);
    assert.deepEqual(check('return 1'), { ok: true, error: null });
    const failed = check('local x <const> = 1; x = 2');
    assert.equal(failed.ok, false);
    assert.ok(failed.error instanceof LuaResolveError);
    assert.equal(failed.error.code, 'assign-to-const');
    assert.throws(() => tokenize('"'), LuaLexError);
    assert.throws(() => parse('return 1;;'), LuaParseError);
});

test('all checked-in Lua VM fixtures lex, parse and resolve', () => {
    const fixtures = [
        'lowering.lua',
        'reference.lua',
        'compatibility.lua',
        'coroutines.lua',
    ];
    for (const fixture of fixtures) {
        const path = fileURLToPath(new URL(`../../../contracts/lua-vm/fixtures/${fixture}`,
            import.meta.url));
        const source = readFileSync(path, 'utf8');
        const tokens = tokenize(source, { filename: path });
        assert.ok(tokens.length > 1);
        const ast = resolve(source, { filename: path });
        assert.equal(ast.resolved, true);
        assert.ok(ast.functions.length >= 1);
        assert.ok(ast.globals.length >= 0);
    }
});

test('walk traverses resolved AST nodes without entering analysis graphs', () => {
    const ast = resolve('local x = 1; local function f() return x + 1 end');
    const types = [];
    walk(ast, node => {
        assert.equal(isLuaNode(node), true);
        types.push(node.type);
    });
    assert.ok(types.includes('LocalStatement'));
    assert.ok(types.includes('FunctionExpression'));
    assert.ok(types.includes('BinaryExpression'));
    assert.ok(!types.includes('Scope'));
    assert.ok(types.length < 30);
});

test('walk visits structural children once in preorder before and after resolution', () => {
    const ast = parse('goto done; ::done:: return object:method(argument)');
    const [jump, label, returned] = ast.body;
    const [call] = returned.values;
    const { callee } = call;
    const expected = [
        ast, jump, jump.name, label, label.name, returned, call,
        callee, callee.object, callee.property, call.arguments[0],
    ];

    const parsedNodes = [];
    walk(ast, node => parsedNodes.push(node));
    assert.deepEqual(parsedNodes, expected);

    resolve(ast);
    assert.equal(jump.target, label);
    assert.equal(call.methodName, callee.property);
    const resolvedNodes = [];
    walk(ast, node => resolvedNodes.push(node));
    assert.deepEqual(resolvedNodes, expected);
});

test('check and walk handle a 15,000-term flat expression', () => {
    const terms = 15_000;
    const source = `return ${Array(terms).fill('1').join(' + ')}`;
    assert.deepEqual(check(source), { ok: true, error: null });

    const [expression] = compile(source).body[0].values;
    assert.equal(expression.valueContext.site, 'return');
    let operators = 0;
    let literals = 0;
    walk(expression, node => {
        if (node.type === 'BinaryExpression') {
            assert.equal(node.resolution.operator, '+');
            operators += 1;
        } else {
            assert.equal(node.type, 'IntegerLiteral');
            assert.equal(node.valueContext.site, 'operand');
            literals += 1;
        }
    });
    assert.equal(operators, terms - 1);
    assert.equal(literals, terms);
});
