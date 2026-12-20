import assert from 'node:assert/strict';
import { copyFile, lstat, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { digest } from '../nx-artifact-cache/transport.mjs';

const declaration = /\.d\.[cm]?ts(?:\.map)?$/;

// Compare the complete declaration tree, including source maps, without
// conflating the normal build's JavaScript bundle with declaration output.
export async function declarationManifest(directory, strict = false) {
    const entries = [];
    async function visit(relative = '') {
        for (const name of (await readdir(path.join(directory, relative))).sort()) {
            const entry = path.join(relative, name);
            const file = path.join(directory, entry);
            const stat = await lstat(file);
            assert.ok(!stat.isSymbolicLink(), `Unexpected symlink ${entry}`);
            if (stat.isDirectory()) await visit(entry);
            else {
                assert.ok(stat.isFile(), `Unexpected file type ${entry}`);
                if (!declaration.test(entry)) {
                    assert.ok(!strict, `Unexpected pilot output ${entry}`);
                    continue;
                }
                const bytes = await readFile(file);
                entries.push({
                    path: entry.split(path.sep).join('/'),
                    bytes: bytes.length,
                    sha256: digest(bytes),
                });
            }
        }
    }
    await visit();
    assert.ok(entries.length, 'Missing declaration output');
    assert.ok(
        entries.some(entry => entry.path === 'index.d.ts'),
        'Missing Brain declaration entrypoint'
    );
    assert.ok(
        entries.some(entry => entry.path.endsWith('.d.ts.map')),
        'Missing declaration maps'
    );
    return entries;
}

export async function overlayDeclarations(pilot, normal, expected) {
    const old = await declarationManifest(normal);
    const restored = await declarationManifest(pilot, true);
    assert.deepEqual(restored, expected, 'Restored declarations do not match expected output');
    assert.deepEqual(old, expected, 'Restored declarations differ from normal Brain build');
    for (const entry of old) await rm(path.join(normal, entry.path));
    for (const entry of restored) {
        const destination = path.join(normal, entry.path);
        await mkdir(path.dirname(destination), { recursive: true });
        await copyFile(path.join(pilot, entry.path), destination);
    }
    assert.deepEqual(await declarationManifest(normal), expected, 'Overlay declarations differ');
}

// A successful shell exit alone is insufficient: Bun can print usage and exit
// zero for an invalid invocation. Require the actual client build products.
export async function validateClientOutputs(directory) {
    const files = [
        'index.cjs',
        'brain-client.esm.js',
        'brain-client.cjs.development.cjs',
        'brain-client.cjs.production.min.cjs',
        'index.d.ts',
        'index.d.cts',
    ];
    for (const name of files) {
        const stat = await lstat(path.join(directory, name));
        assert.ok(
            stat.isFile() && !stat.isSymbolicLink() && stat.size > 0,
            `Missing or empty client output ${name}`
        );
    }
}
