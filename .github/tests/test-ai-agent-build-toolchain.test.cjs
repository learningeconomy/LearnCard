const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const dockerfile = readFileSync(
    path.resolve(__dirname, '../../services/learn-card-network/ai-agent/Dockerfile'),
    'utf8'
);

// This is a Dockerfile contract, not a substitute for the real ARM64 image build.
const checkToolchain = source => {
    const stages = source
        .replace(/\\\r?\n/g, ' ')
        .split(/^FROM /m)
        .slice(1);
    assert.ok(stages.length === 2 || stages.length === 3, 'Keep build and runtime stages separate');
    const build = stages[0];
    const runtime = stages[stages.length - 1];
    const busyboxBuild = stages.length === 3 ? stages[1] : undefined;
    assert.match(
        build,
        /^--platform=\$BUILDPLATFORM \S+ AS build\s/i,
        'Build the arch-independent bundle natively, not under QEMU'
    );
    const install = build.indexOf('bun install --frozen-lockfile');
    assert.ok(install >= 0, 'Keep the frozen dependency install');
    const setup = build.slice(0, install);
    const packages = setup
        .match(/apt-get install\s+([^&\n]+)/)?.[1]
        .trim()
        .split(/\s+/);
    assert.ok(packages, 'Install the native toolchain before Bun dependencies');
    for (const name of ['python3', 'make', 'g++']) {
        assert.ok(packages.includes(name), `Build stage needs ${name} for node-gyp`);
    }
    assert.match(setup, /rm -rf \/var\/lib\/apt\/lists\/\*/);
    if (busyboxBuild) assert.match(busyboxBuild, /^oven\/bun:\S+-alpine AS busybox-build\s/i);
    assert.match(runtime, /^oven\/bun:\S+-alpine\s/, 'Use Alpine Bun for the final runtime stage');
    assert.doesNotMatch(
        runtime,
        /apt-get|apk add[^\n]*(?:python3|make|g\+\+|alpine-sdk|build-base)/
    );
    assert.match(runtime, /^USER bun$/m, 'Keep the runtime unprivileged');
};

test('AI image installs native build tools before dependencies, outside the runtime', () => {
    checkToolchain(dockerfile);
});

test('rejects each missing native build dependency', () => {
    for (const name of ['python3', 'make', 'g++']) {
        assert.throws(() => checkToolchain(dockerfile.replace(` ${name}`, '')));
    }
});

test('rejects toolchain installation after the frozen install', () => {
    const toolchain = dockerfile.match(/^RUN apt-get update[\s\S]*?\n\n/m)[0];
    const misplaced = dockerfile
        .replace(toolchain, '')
        .replace('RUN bun run --cwd', `${toolchain}RUN bun run --cwd`);
    assert.throws(() => checkToolchain(misplaced));
});

test('rejects installing the build toolchain in the runtime image', () => {
    assert.throws(() => checkToolchain(`${dockerfile}\nRUN apk add python3 make g++\n`));
    assert.throws(() => checkToolchain(`${dockerfile}\nRUN apk add alpine-sdk\n`));
    assert.throws(() => checkToolchain(`${dockerfile}\nRUN apk add build-base\n`));
});

test('rejects a final stage that is not the runtime', () => {
    const wrongRuntime = dockerfile.replace(
        /\nFROM oven\/bun:\S+-alpine\n/,
        '\nFROM alpine:3.24\n'
    );
    assert.notEqual(wrongRuntime, dockerfile);
    assert.throws(() => checkToolchain(wrongRuntime), /Use Alpine Bun for the final runtime stage/);
});

test('accepts removal of the temporary BusyBox build stage', () => {
    const withoutBusyboxBuild = dockerfile.replace(
        /\nFROM oven\/bun:\S+-alpine AS busybox-build\n[\s\S]*?(?=\nFROM oven\/bun:\S+-alpine\n)/,
        ''
    );
    assert.notEqual(withoutBusyboxBuild, dockerfile);
    assert.doesNotThrow(() => checkToolchain(withoutBusyboxBuild));
});
