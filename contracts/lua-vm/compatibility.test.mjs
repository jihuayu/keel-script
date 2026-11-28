import assert from 'node:assert/strict';
import test from 'node:test';
import { profile, runLuaFixture } from './reference.mjs';

test('profile pins the language, representation, and host policy', () => {
    assert.equal(profile.contractVersion, '0.5.0');
    assert.deepEqual(profile.lua, {
        implementation: 'PUC-Rio',
        release: '5.4.8',
        versionGlobal: 'Lua 5.4',
        source: 'https://www.lua.org/ftp/lua-5.4.8.tar.gz',
        sha256: '4f18ddae154e793e46eeab727c59ef1c0c0c2b744e7b94219710d76f530629ae',
        chunkMode: 'text',
        integer: 'i64',
        float: 'binary64',
        strings: 'bytes',
        locale: 'C',
        tableWeakness: false,
        gcFinalizers: false,
    });
    assert.equal(profile.hostAuthority, 'explicit-operation');
    assert.deepEqual(profile.excludedGlobals, [
        'collectgarbage', 'debug', 'dofile', 'io', 'load', 'loadfile', 'os', 'package',
        'print', 'require', 'warn',
    ]);
    assert.deepEqual(profile.excludedMembers, { math: ['random', 'randomseed'], string: ['dump'] });
    for (const [lib, members] of Object.entries(profile.libraries)) {
        assert.equal(new Set(members).size, members.length, lib);
        const excluded = lib === 'base'
            ? [...profile.excludedGlobals, ...Object.keys(profile.libraries)]
            : (profile.excludedMembers[lib] ?? []);
        assert.ok(excluded.every(member => !members.includes(member)), lib);
    }
});

test('Lua 5.4.8 reference matches the projected libraries and compatibility fixtures', () => {
    runLuaFixture('compatibility');
});
