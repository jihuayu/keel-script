import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from '../../../frontends/lua/parser.mjs';
import { resolve } from '../../../frontends/lua/resolver.mjs';
import { tokenize } from '../../../frontends/lua/lexer.mjs';

const validCorpus = [
    '',
    ';',
    'return',
    'return;',
    'return 1, f(), ...',
    'local x <const>, y <close> = 1, nil',
    'local function f(a, ...) return a, ... end',
    'function a.b.c:m(value) return self, value end',
    'do local x = 1 end',
    'while false do break end',
    'repeat local x = 1 until x',
    'if a then x = 1 elseif b then x = 2 else x = 3 end',
    'for i = 1, 10, 2 do end',
    'for k, v in pairs(t), next(t) do k = v end',
    'goto finish; ::finish::',
    'do goto finish; local x; ::finish:: end',
    'local outer; do local inner; do goto finish end end; ::finish:: return outer',
    'do local inner; goto finish end; local skipped; ::finish::',
    'repeat local x; goto finish; ::finish:: until x',
    'local _ENV = { answer = 42 }; return answer',
    'local _ENV <const> = {}; value = 1',
    'local resource <close> = nil',
    'local x <const> = {}; x.field = 1',
    String.raw`return "\a\b\f\n\r\t\v\\\"\'\255\x41\u{1f600}\z  x"`,
    'return [==[a]=]b]==]',
    'return 0x1.8p1 + .5e2 + 0xffffffffffffffff',
    'return not not true, #"x", ~1, -2^2, 2^-2',
    'return { 1, 2; key = 3, [expr] = 4, f() }',
    'obj:method "argument"; obj:method { value = 1 }',
    'return (f()), f(), ...',
    'local a, b = f(); return a, b',
    'local t = { a = 1 }; t.a, t[1] = 2, 3',
    '::again:: goto again',
    'do ::label:: end ::label::',
    'local function outer() return function() return outer end end',
    'for i = 1, 3 do local function f() return i end end',
    'local x <const> = 1; local function f() return function() return x end end',
    'function t:m() return self end',
    '-- short\n--[=[ long ]=]\nreturn 1',
    'return [[\nnormalized\n]]',
    'local x <close> = setmetatable({}, { __close = function() end })',
];

const invalidCorpus = [
    ['@', 'lexer'],
    ['"unterminated', 'lexer'],
    ['[=[unterminated', 'lexer'],
    ['--[=[unterminated', 'lexer'],
    ['0x', 'lexer'],
    ['1..2', 'lexer'],
    [String.raw`"\q"`, 'lexer'],
    ['return 1;;', 'parser'],
    ['break', 'parser'],
    ['function f() return ... end', 'parser'],
    ['local x <other>', 'parser'],
    ['local x <close>, y <close>', 'parser'],
    ['local x =', 'parser'],
    ['a + b', 'parser'],
    ['f() = 1', 'parser'],
    ['(a) = 1', 'parser'],
    ['a, = 1', 'parser'],
    ['return {a=1 b=2}', 'parser'],
    ['function f(a,) end', 'parser'],
    ['function f(a,...,b) end', 'parser'],
    ['if true then', 'parser'],
    ['::end::', 'parser'],
    ['a:b', 'parser'],
    ['function() end()', 'parser'],
    ['local x <const> <close>', 'parser'],
    ['for i = 1 do end', 'parser'],
    ['for a, in f() do end', 'parser'],
    ['(f())', 'parser'],
    ['local x = {,}', 'parser'],
    ['local function f.g() end', 'parser'],
    ['return 1 x = 2', 'parser'],
    ['goto end', 'parser'],
    ['local x <const> = 1; x = 2', 'resolver'],
    ['local x <close> = nil; x = nil', 'resolver'],
    ['local x <const>; local function f() x = 1 end', 'resolver'],
    ['local x <close>; local function f() local function g() x = 1 end end', 'resolver'],
    ['local x <const>; function x() end', 'resolver'],
    ['goto missing', 'resolver'],
    ['goto forward; do ::forward:: end', 'resolver'],
    ['::label:: ::label::', 'resolver'],
    ['::label:: do ::label:: end', 'resolver'],
    ['do goto label; local x; ::label:: local y end', 'resolver'],
    ['do local inner; goto target end; local outer; ::target:: return outer', 'resolver'],
    ['do local inner; do local deepest; goto target end; local skipped; ::target:: return skipped end', 'resolver'],
    ['repeat goto label; local x; ::label:: until true', 'resolver'],
    ['::label:: local function nested() goto label end', 'resolver'],
    [`local ${Array.from({ length: 201 }, (_, index) => `x${index}`).join(',')}`, 'resolver'],
];

function inspect(source) {
    try {
        tokenize(source);
    } catch (error) {
        return { ok: false, stage: 'lexer', error };
    }
    try {
        parse(source);
    } catch (error) {
        return { ok: false, stage: 'parser', error };
    }
    try {
        resolve(source);
    } catch (error) {
        return { ok: false, stage: 'resolver', error };
    }
    return { ok: true, stage: 'resolved', error: null };
}

function detectLua54() {
    const candidates = [];
    if (process.env.LUA54) candidates.push(process.env.LUA54);
    candidates.push('lua', 'lua5.4');
    for (const executable of candidates) {
        const result = spawnSync(executable, ['-v'], {
            encoding: 'utf8',
            timeout: 2000,
        });
        if (result.status !== 0) continue;
        const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
        if (/Lua 5\.4\.8\b/.test(output)) return executable;
    }
    return null;
}

function luaOutcomes(executable, sources) {
    const directory = mkdtempSync(join(tmpdir(), 'kscript-lua-corpus-'));
    const manifest = join(directory, 'corpus.hex');
    const script = join(directory, 'run.lua');
    try {
        writeFileSync(manifest, sources.map(source =>
            Buffer.from(source, 'utf8').toString('hex')).join('\n'));
        writeFileSync(script, `
            local file = assert(io.open(arg[1], "rb"))
            local results = {}
            for line in file:lines() do
                local source = (line:gsub("%x%x", function(hex)
                    return string.char(tonumber(hex, 16))
                end))
                local chunk = load(source, "=corpus", "t")
                results[#results + 1] = chunk == nil and "0" or "1"
            end
            file:close()
            io.write(table.concat(results, "\\n"))
        `);
        const result = spawnSync(executable, [script, manifest], {
            encoding: 'utf8',
            timeout: 10000,
        });
        assert.equal(result.status, 0, result.stderr);
        const lines = result.stdout.split('\n');
        assert.equal(lines.length, sources.length);
        return lines.map(line => line === '1');
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
}

test('deterministic Lua 5.4.8 corpus has the expected frontend stage', () => {
    for (const source of validCorpus) {
        const outcome = inspect(source);
        assert.equal(outcome.ok, true, `${JSON.stringify(source)}: ${outcome.error?.message}`);
        assert.equal(outcome.stage, 'resolved');
    }
    for (const [source, stage] of invalidCorpus) {
        const outcome = inspect(source);
        assert.equal(outcome.ok, false, source);
        assert.equal(outcome.stage, stage, `${source}: ${outcome.error?.message}`);
    }
});

test('optional stock Lua 5.4.8 oracle matches corpus accept/reject parity', (t) => {
    const executable = detectLua54();
    if (executable === null) {
        t.diagnostic('Lua 5.4.8 oracle not available; deterministic corpus checked');
        for (const source of validCorpus) assert.equal(inspect(source).ok, true);
        for (const [source] of invalidCorpus) assert.equal(inspect(source).ok, false);
        return;
    }
    t.diagnostic(`cross-checking corpus with ${executable}`);
    const sources = [...validCorpus, ...invalidCorpus.map(([source]) => source)];
    const oracle = luaOutcomes(executable, sources);
    const expected = [
        ...validCorpus.map(() => true),
        ...invalidCorpus.map(() => false),
    ];
    for (let index = 0; index < sources.length; index += 1) {
        const outcome = inspect(sources[index]);
        assert.equal(outcome.ok, oracle[index],
            `oracle parity for ${JSON.stringify(sources[index])}: ${outcome.error?.message ?? 'accepted'}`);
        assert.equal(outcome.ok, expected[index]);
    }
});
