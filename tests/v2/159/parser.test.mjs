import assert from 'node:assert/strict';
import test from 'node:test';
import { parse, parseTokens } from '../../../frontends/lua/parser.mjs';
import { tokenize } from '../../../frontends/lua/lexer.mjs';
import { LuaParseError } from '../../../frontends/lua/errors.mjs';
import { isLuaNode } from '../../../frontends/lua/ast.mjs';

function expressionShape(node) {
    if (node.type === 'BinaryExpression' || node.type === 'LogicalExpression') {
        return [node.operator, expressionShape(node.left), expressionShape(node.right)];
    }
    if (node.type === 'UnaryExpression') {
        return [node.operator, expressionShape(node.argument)];
    }
    if (node.type === 'ParenthesizedExpression') {
        return ['()', expressionShape(node.expression)];
    }
    if (node.type === 'VarargExpression') return ['...'];
    if (node.type === 'NameExpression') return node.name;
    if (node.type === 'IntegerLiteral') return Number(node.value);
    if (node.type === 'FloatLiteral') return node.value;
    if (node.type === 'StringLiteral') return node.value;
    return node.type;
}

function parseExpression(source) {
    const ast = parse(`return ${source}`);
    return ast.body[0].values[0];
}

test('parses all Lua statement forms into typed AST nodes', () => {
    const source = `
        ;
        local x <const>, y <close> = 1, 2
        local function helper(a, ...) return a, ... end
        function module.part:method(value, ...) return self, value, ... end
        do local inner = helper(1) end
        while x do break end
        repeat x = x - 1 until x <= 0
        if x then x = 1 elseif y then x = 2 else x = 3 end
        for i = 1, 10, 2 do x = i end
        for key, value in pairs(t), extra() do x = key end
        goto done
        ::done::
        target, obj.field, obj[key] = helper(), 2, 3
        module.part:method { answer = 42 }
        return x, ...
    `;
    const chunk = parse(source);
    assert.ok(isLuaNode(chunk));
    assert.equal(chunk.type, 'Chunk');
    assert.equal(chunk.kind, 'Chunk');
    assert.deepEqual(chunk.body.map(statement => statement.type), [
        'LocalStatement',
        'LocalFunctionDeclaration',
        'FunctionDeclaration',
        'DoStatement',
        'WhileStatement',
        'RepeatStatement',
        'IfStatement',
        'NumericForStatement',
        'GenericForStatement',
        'GotoStatement',
        'LabelStatement',
        'AssignmentStatement',
        'CallStatement',
        'ReturnStatement',
    ]);
    assert.deepEqual(chunk.body[0].names.map(name => [name.name, name.attribute]),
        [['x', 'const'], ['y', 'close']]);
    assert.equal(chunk.body[3].body.type, 'Block');
    assert.equal(chunk.body[6].branches.length, 2);
    assert.equal(chunk.body[6].branches[0].type, 'IfBranch');
    assert.equal(chunk.body[6].elseBody.type, 'Block');
    assert.equal(chunk.body[7].variable.name, 'i');
    assert.equal(chunk.body[8].names.length, 2);
    assert.equal(chunk.body[12].expression.isMethod, true);
});

test('method declarations preserve the receiver path and implicit self', () => {
    const chunk = parse('function a.b.c:m(x, ...) return self, x, ... end');
    const declaration = chunk.body[0];
    assert.equal(declaration.type, 'FunctionDeclaration');
    assert.equal(declaration.method, true);
    assert.equal(declaration.target.type, 'MemberExpression');
    assert.equal(declaration.target.property.name, 'm');
    assert.equal(declaration.target.methodAccess, true);
    assert.equal(declaration.function.isMethod, true);
    assert.equal(declaration.function.implicitSelf, true);
    assert.deepEqual(declaration.function.parameters.map(parameter => parameter.name), ['x']);
    assert.equal(declaration.function.vararg, true);
});

test('Pratt parsing implements Lua 5.4.8 precedence and associativity', () => {
    assert.deepEqual(expressionShape(parseExpression('1 + 2 * 3 ^ -4')), [
        '+', 1, ['*', 2, ['^', 3, ['-', 4]]],
    ]);
    assert.deepEqual(expressionShape(parseExpression('-2^2')), [
        '-', ['^', 2, 2],
    ]);
    assert.deepEqual(expressionShape(parseExpression('2^-2')), [
        '^', 2, ['-', 2],
    ]);
    assert.deepEqual(expressionShape(parseExpression('not a == b')), [
        '==', ['not', 'a'], 'b',
    ]);
    assert.deepEqual(expressionShape(parseExpression('a < b < c')), [
        '<', ['<', 'a', 'b'], 'c',
    ]);
    assert.deepEqual(expressionShape(parseExpression('a .. b .. c')), [
        '..', 'a', ['..', 'b', 'c'],
    ]);
    assert.deepEqual(expressionShape(parseExpression('a or b and c')), [
        'or', 'a', ['and', 'b', 'c'],
    ]);
    assert.deepEqual(expressionShape(parseExpression('a | b ~ c & d << e + f')), [
        '|', 'a', ['~', 'b', ['&', 'c', ['<<', 'd', ['+', 'e', 'f']]]],
    ]);
    assert.deepEqual(expressionShape(parseExpression('(a + b) * c')), [
        '*', ['()', ['+', 'a', 'b']], 'c',
    ]);
});

test('literal nodes retain numeral kinds, byte strings and parentheses', () => {
    const values = parse('return nil, false, true, 0x8000000000000000, 1.5, "A\\x42", [[C]]')
        .body[0].values;
    assert.deepEqual(values.map(value => value.type), [
        'NilLiteral', 'BooleanLiteral', 'BooleanLiteral', 'IntegerLiteral',
        'FloatLiteral', 'StringLiteral', 'StringLiteral',
    ]);
    assert.equal(values[0].value, null);
    assert.equal(values[1].value, false);
    assert.equal(values[2].value, true);
    assert.equal(values[3].value, -9223372036854775808n);
    assert.equal(values[4].value, 1.5);
    assert.equal(values[5].hex, '4142');
    assert.equal(values[5].value, 'AB');
    assert.equal(values[6].long, true);
    assert.equal(values[6].value, 'C');
    const parenthesized = parse('return (f())').body[0].values[0];
    assert.equal(parenthesized.type, 'ParenthesizedExpression');
    assert.equal(parenthesized.expression.type, 'CallExpression');
    assert.equal(parenthesized.parenthesized, true);
});

test('calls support chaining, methods, and string/table argument sugar', () => {
    const calls = parse('return f()() .x:m { a = 1, g"x", [k] = [[v]] }').body[0].values[0];
    assert.equal(calls.type, 'CallExpression');
    assert.equal(calls.isMethod, true);
    assert.equal(calls.method, 'm');
    assert.equal(calls.arguments.length, 1);
    assert.equal(calls.arguments[0].type, 'TableExpression');
    assert.deepEqual(calls.arguments[0].fields.map(field => field.kind),
        ['record', 'list', 'index']);
    const receiver = calls.callee.object;
    assert.equal(receiver.type, 'MemberExpression');
    assert.equal(receiver.property.name, 'x');
    assert.equal(receiver.object.type, 'CallExpression');
    assert.equal(receiver.object.callee.type, 'CallExpression');
});

test('table constructors distinguish record, index and list fields', () => {
    const table = parse('return { a = 1; [key] = value, 2, f(), }').body[0].values[0];
    assert.equal(table.type, 'TableExpression');
    assert.deepEqual(table.fields.map(field => field.kind), ['record', 'index', 'list', 'list']);
    assert.equal(table.fields[0].name, 'a');
    assert.equal(table.fields[0].key.fieldKey, true);
    assert.equal(table.fields[1].key.name, 'key');
    assert.equal(table.fields[2].value.type, 'IntegerLiteral');
    assert.equal(table.fields[3].value.type, 'CallExpression');
});

test('blocks and spans retain terminating and nested source locations', () => {
    const source = 'local x\r\nif x then\r\n  return x\r\nend';
    const chunk = parse(source);
    assert.equal(chunk.body[1].type, 'IfStatement');
    assert.equal(chunk.body[1].span.start.line, 2);
    assert.equal(chunk.body[1].span.end.line, 4);
    assert.equal(chunk.body[1].branches[0].body.body[0].span.start.line, 3);
    assert.equal(chunk.body[0].names[0].line, undefined);
    assert.deepEqual(chunk.body[0].names[0].loc.start, { line: 1, column: 7 });
    assert.match(source.slice(chunk.body[1].span.start.offset, chunk.body[1].span.end.offset),
        /^if x then/);
});

test('local attributes validate names and permit at most one close variable', () => {
    assert.doesNotThrow(() => parse('local x <const>, y, z <close> = 1, 2, 3'));
    assert.throws(() => parse('local x <constant>'), {
        code: 'unknown-attribute',
    });
    assert.throws(() => parse('local x <close>, y <close>'), {
        code: 'multiple-close-attributes',
    });
    assert.throws(() => parse('local x <const'), { name: 'LuaParseError' });
    assert.throws(() => parse('local x <const> <close>'), { name: 'LuaParseError' });
});

test('return must be the final statement in its block', () => {
    for (const source of [
        'return 1 x = 2',
        'return 1;;',
        'do return 1 x = 2 end',
        'if x then return 1 x = 2 end',
        'repeat return 1 x = 2 until true',
        'function f() return 1 x = 2 end',
    ]) {
        assert.throws(() => parse(source), LuaParseError, source);
    }
    for (const source of [
        'return',
        'return;',
        'return 1, 2;',
        'do return; end',
        'if x then return 1; else return 2; end',
        'repeat return 1; until true',
        'function f() return 1 end',
    ]) {
        assert.doesNotThrow(() => parse(source), source);
    }
});

test('break is limited to the current function loop body', () => {
    for (const source of [
        'break',
        'do break end',
        'function f() break end',
        'while true do function f() break end end',
        'repeat function f() break end until true',
    ]) {
        assert.throws(() => parse(source), { code: 'break-outside-loop' }, source);
    }
    for (const source of [
        'while true do break end',
        'repeat break until true',
        'for i = 1, 2 do if x then break end end',
        'for k in pairs(t) do function f() while true do break end end end',
    ]) {
        assert.doesNotThrow(() => parse(source), source);
    }
});

test('varargs are accepted in the chunk and only in vararg functions', () => {
    assert.doesNotThrow(() => parse('return ...'));
    assert.doesNotThrow(() => parse('function f(...) return ... end'));
    for (const source of [
        'function f() return ... end',
        'function f(a) return function() return ... end end',
        'local function f() return ... end',
    ]) {
        assert.throws(() => parse(source), { code: 'vararg-outside-function' }, source);
    }
});

test('assignment targets must be unparenthesized names or members', () => {
    for (const source of [
        '1 = 2',
        '"x" = 2',
        'f() = 2',
        '(a) = 2',
        '(f()) = 2',
        'a + b = 2',
        'a, f() = 1, 2',
        'a, = 1',
        'a =',
        'a',
        'a + b',
    ]) {
        assert.throws(() => parse(source), LuaParseError, source);
    }
    for (const source of [
        'a = 1',
        'a, b = 1, 2',
        '(a).b = 1',
        'f().x = 1',
        'a[b].c = 2',
        'function f() end',
    ]) {
        assert.doesNotThrow(() => parse(source), source);
    }
});

test('function bodies enforce parameter lists, depth and nesting syntax', () => {
    assert.doesNotThrow(() => parse('function f(a, b, ...) end'));
    assert.doesNotThrow(() => parse('function f(...) end'));
    for (const source of [
        'function f(a,...,b) end',
        'function f(...,a) end',
        'function f(a,) end',
        'function f(,a) end',
        'function f(a b) end',
        'function f(a) return end x',
        'function() end()',
    ]) {
        assert.throws(() => parse(source), LuaParseError, source);
    }
    const many = Array.from({ length: 201 }, (_, index) => `a${index}`).join(',');
    assert.throws(() => parse(`function f(${many}) end`), { code: 'too-many-parameters' });
    let nested = 'function f() ';
    for (let index = 0; index < 200; index += 1) nested += 'function g() ';
    nested += 'end '.repeat(201);
    assert.throws(() => parse(nested), { code: 'function-depth' });
});

test('table constructors require valid field separators and closing braces', () => {
    for (const source of [
        'return {a=1 b=2}',
        'return {,}',
        'return {;1}',
        'return {[x] 1}',
        'return {[x]=}',
        'return {a=1',
        'return {a=1,,}',
    ]) {
        assert.throws(() => parse(source), LuaParseError, source);
    }
    assert.doesNotThrow(() => parse('return {}'));
    assert.doesNotThrow(() => parse('return {1,2;3,}'));
    assert.doesNotThrow(() => parse('return {[x]=1; y=2, 3}'));
});

test('labels and gotos are syntactically parsed for later resolution', () => {
    const chunk = parse('::start:: goto start goto finish ::finish::');
    assert.deepEqual(chunk.body.map(statement => statement.type),
        ['LabelStatement', 'GotoStatement', 'GotoStatement', 'LabelStatement']);
    assert.equal(chunk.body[0].label, 'start');
    assert.equal(chunk.body[1].label, 'start');
    assert.throws(() => parse('::1::'), LuaParseError);
    assert.throws(() => parse('::end::'), LuaParseError);
    assert.throws(() => parse('goto end'), LuaParseError);
    assert.doesNotThrow(() => parse('goto undefined'));
    assert.doesNotThrow(() => parse('::same:: ::same::'));
});

test('parser errors expose phase, source location and near token', () => {
    try {
        parse('local x = 1\nreturn )', { filename: 'chunk.lua' });
        assert.fail('expected parse failure');
    } catch (error) {
        assert.ok(error instanceof LuaParseError);
        assert.equal(error.phase, 'parser');
        assert.equal(error.filename, 'chunk.lua');
        assert.equal(error.line, 2);
        assert.equal(error.column, 8);
        assert.equal(error.near, ')');
        assert.match(error.message, /^chunk\.lua:2:8:/);
    }
});

test('invalid assignment errors point at the offending target span', () => {
    try {
        parse('(a)\n=\n1');
        assert.fail('expected parse failure');
    } catch (error) {
        assert.equal(error.code, 'invalid-lvalue');
        assert.equal(error.line, 1);
        assert.equal(error.column, 1);
    }
});

test('parseTokens accepts an existing lexer stream and rejects unterminated streams', () => {
    const tokens = tokenize('return 0x10');
    const chunk = parseTokens(tokens);
    assert.equal(chunk.body[0].values[0].value, 16n);
    assert.throws(() => parseTokens(tokens.slice(0, -1)), TypeError);
    assert.throws(() => parse(null), TypeError);
});
