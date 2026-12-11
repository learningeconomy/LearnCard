import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { builds } from './transport.mjs';

// This is a conservative check of declared inputs and implicit dependencies,
// not an Nx graph computation or proof about inferred dependencies. Unknown
// project names or new input forms must be audited before this check expands.
const projectFiles = {
    core: 'packages/learn-card-core/project.json',
    helpers: 'packages/learn-card-helpers/project.json',
    types: 'packages/learn-card-types/project.json',
    'nx-run-command': 'tools/executors/workspace/run-command/project.json',
};
const json = async file => JSON.parse(await readFile(file, 'utf8'));

const pushPaths = workflow => {
    const push = workflow.match(/^    push:\s*\n((?:(?: {8,}.*)?\n)*)/m)?.[1];
    assert.ok(push, 'Expected a main push trigger in the producer workflow');
    assert.match(push, /^        branches: \[main\]\s*$/m);
    const block = push.match(/^        paths:\s*\n((?: {12}- .*\n)+)/m)?.[1];
    assert.ok(block, 'Expected a push paths list in the producer workflow');
    const patterns = block
        .trim()
        .split('\n')
        .map(line => {
            const item = line.trim().match(/^-\s+(?:'([^']+)'|"([^"]+)"|([^\s#]+))\s*$/);
            assert.ok(item, `Unsupported push path: ${line.trim()}`);
            const pattern = item[1] ?? item[2] ?? item[3];
            assert.ok(
                !pattern.startsWith('!'),
                `Negative path needs explicit auditing: ${pattern}`
            );
            return pattern;
        });
    return patterns;
};

// Exact glob equality and literal ancestor/** coverage are deliberately the
// only forms accepted: this does not attempt to prove arbitrary glob inclusion.
const covers = (patterns, input) =>
    patterns.some(pattern => {
        if (pattern === input) return true;
        if (!pattern.endsWith('/**')) return false;
        const parent = pattern.slice(0, -3);
        return !/[*?\[\]{}!]/.test(parent) && input.startsWith(`${parent}/`);
    });

test('producer push paths cover declared SDK inputs and audited project roots', async () => {
    const config = await json('nx.json');
    const patterns = pushPaths(
        await readFile('.github/workflows/nx-artifact-producer.yml', 'utf8')
    );
    for (const input of config.namedInputs.sdkBuild) {
        if (typeof input === 'string') {
            assert.ok(
                input.startsWith('{workspaceRoot}/') || input.startsWith('{projectRoot}/'),
                `Audit new SDK input form ${input}`
            );
        } else {
            assert.ok(
                input && Object.keys(input).length === 1 && ('runtime' in input || 'env' in input),
                `Audit new SDK input form ${JSON.stringify(input)}`
            );
        }
    }
    const workspaceInputs = config.namedInputs.sdkBuild
        .filter(input => typeof input === 'string' && input.startsWith('{workspaceRoot}/'))
        .map(input => input.slice('{workspaceRoot}/'.length));
    assert.ok(workspaceInputs.length, 'Expected declared workspace inputs');
    for (const input of workspaceInputs) {
        assert.ok(
            covers(patterns, input),
            `Producer push paths do not cover workspace input ${input}`
        );
    }

    const seen = new Set();
    const pending = [...builds];
    while (pending.length) {
        const name = pending.pop();
        if (seen.has(name)) continue;
        seen.add(name);
        assert.ok(projectFiles[name], `Audit new SDK build dependency ${name}`);
        const project = await json(projectFiles[name]);
        assert.equal(project.name, name);
        assert.ok(project.root, `Expected a root for ${name}`);
        assert.ok(
            covers(patterns, `${project.root}/**`),
            `Producer push paths do not cover ${project.root}`
        );
        if (builds.includes(name)) {
            assert.deepEqual(
                project.targets.build.inputs,
                ['sdkBuild', '^sdkBuild'],
                `Audit new build inputs for ${name}`
            );
        }
        for (const dependency of project.implicitDependencies ?? []) {
            assert.ok(
                typeof dependency === 'string' && !dependency.startsWith('!'),
                `Audit dependency ${dependency}`
            );
            pending.push(dependency);
        }
    }
    assert.ok(seen.has('nx-run-command'), 'Audit the shared executor dependency');
});
