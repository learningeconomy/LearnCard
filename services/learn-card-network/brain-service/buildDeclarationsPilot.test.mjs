import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
    copyFileSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const pilot = fileURLToPath(new URL('./buildDeclarationsPilot.mjs', import.meta.url));
const replacer = fileURLToPath(new URL('./tsc-alias-replacer.cjs', import.meta.url));
const env = { ...process.env, NODE_OPTIONS: '', NODE_PATH: '' };
const run = (script, cwd, args = [], overrides = {}) =>
    spawnSync(process.execPath, [script, ...args], {
        cwd,
        env: { ...env, ...overrides },
        encoding: 'utf8',
    });
const fixture = () => {
    const root = mkdtempSync(join(tmpdir(), 'brain-declarations-test-'));
    copyFileSync(pilot, join(root, 'buildDeclarationsPilot.mjs'));
    return root;
};

test('the diagnostic target is isolated from the normal build and test graph', () => {
    const project = JSON.parse(readFileSync(new URL('./project.json', import.meta.url), 'utf8'));
    const target = project.targets['build-cache-declarations-pilot'];
    assert.equal(target.cache, true);
    assert.deepEqual(target.outputs, ['{projectRoot}/dist-declarations-pilot']);
    assert.deepEqual(target.dependsOn, ['^build']);
    for (const pilotTarget of [target, project.targets['build-cache-pilot']]) {
        assert.ok(pilotTarget.inputs.includes('!{projectRoot}/dist-declarations-pilot/**/*'));
        assert.ok(pilotTarget.inputs.includes('!{projectRoot}/tsconfig.declarations-pilot.*.json'));
    }
    for (const [name, definition] of Object.entries(project.targets)) {
        if (name !== 'build-cache-declarations-pilot') {
            assert.ok(
                !(definition.dependsOn ?? []).includes('build-cache-declarations-pilot'),
                name
            );
        }
    }
    assert.equal(project.targets.build.options.script, 'build');
});

test('rejects unsupported Node resolution and preload options before resolving tools', () => {
    const root = fixture();
    try {
        for (const [name, value] of [
            ['NODE_PATH', '/tmp/external'],
            ['NODE_OPTIONS', '--no-warnings'],
        ]) {
            const child = run(join(root, 'buildDeclarationsPilot.mjs'), root, [], {
                [name]: value,
            });
            assert.equal(child.status, 1, child.stderr);
            assert.match(
                child.stderr,
                new RegExp(`Brain declarations pilot requires ${name} to be unset or empty`)
            );
            assert.doesNotMatch(child.stderr, /Cannot find module/);
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('writes only isolated declarations and removes temporary config after success or failure', () => {
    const root = fixture();
    try {
        const tsc = join(root, 'node_modules/typescript/bin/tsc');
        const alias = join(root, 'node_modules/tsc-alias/dist/bin/index.js');
        mkdirSync(dirname(tsc), { recursive: true });
        mkdirSync(dirname(alias), { recursive: true });
        mkdirSync(join(root, 'dist'));
        writeFileSync(join(root, 'dist/index.js'), 'original bundle');
        writeFileSync(
            tsc,
            `const fs = require('node:fs');
            if (process.argv.includes('--showConfig')) console.log(JSON.stringify({compilerOptions: {outDir: 'dist-declarations-pilot'}}));
            else { fs.mkdirSync('dist-declarations-pilot', {recursive: true}); fs.writeFileSync('dist-declarations-pilot/index.d.ts', 'declarations'); }`
        );
        writeFileSync(
            alias,
            `const fs = require('node:fs');
            const config = JSON.parse(fs.readFileSync(process.argv[process.argv.indexOf('-p') + 1], 'utf8'));
            if (config.compilerOptions.outDir !== 'dist-declarations-pilot') process.exit(2);
            if (process.env.FAIL_ALIAS) process.exit(3);
            fs.appendFileSync('dist-declarations-pilot/index.d.ts', ' rewritten');`
        );
        let child = run(join(root, 'buildDeclarationsPilot.mjs'), root);
        assert.equal(child.status, 0, child.stderr);
        assert.equal(
            readFileSync(join(root, 'dist-declarations-pilot/index.d.ts'), 'utf8'),
            'declarations rewritten'
        );
        assert.equal(readFileSync(join(root, 'dist/index.js'), 'utf8'), 'original bundle');
        assert.ok(!readdirSync(root).some(name => name.startsWith('tsconfig.declarations-pilot.')));
        child = run(join(root, 'buildDeclarationsPilot.mjs'), root, [], { FAIL_ALIAS: '1' });
        assert.notEqual(child.status, 0);
        assert.ok(!readdirSync(root).some(name => name.startsWith('tsconfig.declarations-pilot.')));
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

const require = process.env.BRAIN_PILOT_TEST_NODE_MODULES
    ? createRequire(join(process.env.BRAIN_PILOT_TEST_NODE_MODULES, '../fixture-entry.js'))
    : createRequire(import.meta.url);
let tsc;
let alias;
try {
    tsc = require.resolve('typescript/bin/tsc');
    alias = require.resolve('tsc-alias/dist/bin/index.js');
} catch {
    // The worktree need not have the workspace installed for the other tests.
}

test(
    'real TypeScript declaration and map bytes match the normal output directory',
    { skip: !tsc || !alias },
    () => {
        const root = fixture();
        try {
            mkdirSync(join(root, 'node_modules'));
            symlinkSync(dirname(dirname(tsc)), join(root, 'node_modules/typescript'), 'dir');
            symlinkSync(
                dirname(dirname(dirname(alias))),
                join(root, 'node_modules/tsc-alias'),
                'dir'
            );
            mkdirSync(join(root, 'src/helpers'), { recursive: true });
            copyFileSync(replacer, join(root, 'tsc-alias-replacer.cjs'));
            const config = {
                compilerOptions: {
                    baseUrl: '.',
                    paths: { '@helpers/*': ['./src/helpers/*'] },
                    outDir: 'dist',
                    rootDir: 'src',
                    declaration: true,
                    declarationMap: true,
                    emitDeclarationOnly: true,
                    skipLibCheck: true,
                },
                include: ['src'],
            };
            writeFileSync(join(root, 'tsconfig.json'), JSON.stringify(config));
            writeFileSync(
                join(root, 'tsconfig.build.json'),
                JSON.stringify({ extends: './tsconfig.json' })
            );
            writeFileSync(
                join(root, 'src/index.ts'),
                "export type { Example } from '@helpers/example';\n"
            );
            writeFileSync(
                join(root, 'src/helpers/example.ts'),
                'export type Example = { value: string };\n'
            );
            let child = run(tsc, root, ['-p', 'tsconfig.build.json']);
            assert.equal(child.status, 0, child.stderr || child.stdout);
            child = run(tsc, root, ['--showConfig', '-p', 'tsconfig.build.json']);
            assert.equal(child.status, 0, child.stderr);
            writeFileSync(join(root, 'tsconfig.temp.json'), child.stdout);
            child = run(alias, root, [
                '--replacer',
                './tsc-alias-replacer.cjs',
                '-p',
                'tsconfig.temp.json',
            ]);
            assert.equal(child.status, 0, child.stderr);
            child = run(join(root, 'buildDeclarationsPilot.mjs'), root);
            assert.equal(child.status, 0, child.stderr);
            for (const file of [
                'index.d.ts',
                'index.d.ts.map',
                'helpers/example.d.ts',
                'helpers/example.d.ts.map',
            ]) {
                assert.deepEqual(
                    readFileSync(join(root, 'dist', file)),
                    readFileSync(join(root, 'dist-declarations-pilot', file)),
                    file
                );
            }
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    }
);
