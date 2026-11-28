import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

export const profile = JSON.parse(readFileSync(new URL('./profile.json', import.meta.url)));

export function runLuaFixture(name) {
    const lua = process.env.LUA54 || 'lua';
    const env = { ...process.env, LC_ALL: profile.lua.locale };
    const options = { encoding: 'utf8', env, timeout: 10_000 };
    const release = spawnSync(lua, ['-E', '-v'], options);
    assert.ifError(release.error);
    assert.equal(release.status, 0, release.stderr);
    assert.equal((release.stdout + release.stderr).trim().split(/\s+/).slice(0, 2).join(' '),
        `Lua ${profile.lua.release}`, 'LUA54 must point to the pinned PUC-Rio release');
    const driver = fileURLToPath(new URL('./fixtures/reference.lua', import.meta.url));
    const fixture = fileURLToPath(new URL(`./fixtures/${name}.lua`, import.meta.url));
    const libraries = Object.entries(profile.libraries).map(([lib, members]) => `${lib}:${members.join(',')}`);
    const result = spawnSync(lua, ['-E', driver, fixture, profile.lua.versionGlobal, ...libraries], options);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
}
