#!/usr/bin/env node
// Cold-start bench: every run is a fresh AWS Lambda Node 24 container (the official
// public.ecr.aws/lambda/nodejs:24 image with its built-in Runtime Interface Emulator),
// CPU-capped to the vCPU share the deployed memorySize gets (memoryMb / 1769).
// Each container gets exactly two invocations: options-first = OPTIONS preflight then the
// real call; real-first = the real call then OPTIONS. Variant order alternates per run so
// drift on the host doesn't favor one variant. Init and invoke times come from the RIE's
// `INIT REPORT` / `INVOKE RTDONE` log lines (its REPORT "Init Duration" is not meaningful).
//
// Usage: node run.mjs --service brain --variants base=/path/base,lazy=/path/lazy --n 5
//            [--mode options-first|real-first] [--env-file env/brain.env] [--out results.jsonl]
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { SERVICES } from './services.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({
    options: {
        service: { type: 'string' },
        variants: { type: 'string' },
        n: { type: 'string', default: '5' },
        mode: { type: 'string', default: 'options-first' },
        'env-file': { type: 'string' },
        network: { type: 'string', default: 'anvil-cs-net' },
        out: { type: 'string' },
        jwt: { type: 'string' },
        image: { type: 'string', default: 'public.ecr.aws/lambda/nodejs:24' },
    },
});
const service = SERVICES[values.service];
const variants = values.variants.split(',').map(pair => {
    const [label, dir] = pair.split('=');
    return { label, dir: resolve(dir) };
});
const n = Number(values.n);
const cpus = (service.memoryMb / 1769).toFixed(2);
const jwt = values.jwt ? JSON.parse(readFileSync(values.jwt, 'utf8')).jwt : undefined;

const freePort = () =>
    new Promise(res => {
        const srv = createServer().listen(0, '127.0.0.1', () => {
            const { port } = srv.address();
            srv.close(() => res(port));
        });
    });

const event = method => ({
    version: '2.0',
    routeKey: 'ANY /trpc/{trpc+}',
    rawPath: '/trpc/utilities.getChallenges',
    rawQueryString: method === 'GET' ? 'input=%7B%22amount%22%3A1%7D' : '',
    queryStringParameters: method === 'GET' ? { input: '{"amount":1}' } : undefined,
    pathParameters: { trpc: 'utilities.getChallenges' },
    headers: {
        origin: 'https://staging.learncard.ai',
        ...(method === 'OPTIONS'
            ? {
                  'access-control-request-method': 'GET',
                  'access-control-request-headers': 'authorization',
              }
            : { authorization: `Bearer ${jwt}` }),
    },
    requestContext: {
        domainName: 'bench.local',
        http: { method, path: '/trpc/utilities.getChallenges', sourceIp: '127.0.0.1' },
        requestId: `bench-${Date.now()}`,
        routeKey: 'ANY /trpc/{trpc+}',
        stage: '$default',
    },
    isBase64Encoded: false,
});

const invoke = async (port, method) => {
    const started = performance.now();
    for (;;) {
        try {
            const res = await fetch(
                `http://127.0.0.1:${port}/2015-03-31/functions/function/invocations`,
                {
                    method: 'POST',
                    body: JSON.stringify(event(method)),
                }
            );
            const body = await res.json();
            return { ms: Math.round(performance.now() - started), status: body?.statusCode, body };
        } catch (error) {
            if (performance.now() - started > 60_000) throw error;
            await new Promise(r => setTimeout(r, 5));
        }
    }
};

const parseLogs = logs => {
    const phases = [];
    const reports = [];
    for (const line of logs.split('\n')) {
        const cs = line.indexOf('[cs] ');
        if (cs >= 0) {
            try {
                phases.push(JSON.parse(line.slice(cs + 5)));
            } catch {}
        }
        // RIE's own "(rapid)" lines carry the real init and invoke durations; the REPORT
        // line's "Init Duration" is not meaningful under the emulator.
        const init = line.match(/INIT REPORT\(durationMs: ([\d.]+)\)/);
        if (init) reports.push({ phase: 'init', ms: Math.round(Number(init[1])) });
        const inv = line.match(
            /INVOKE RTDONE\(status: (\w+), produced bytes: \d+, duration: ([\d.]+)ms\)/
        );
        if (inv) reports.push({ phase: 'invoke', status: inv[1], ms: Math.round(Number(inv[2])) });
    }
    return { phases, reports };
};

const order = values.mode === 'real-first' ? ['GET', 'OPTIONS'] : ['OPTIONS', 'GET'];
for (let i = 0; i < n; i++) {
    for (const variant of i % 2 ? [...variants].reverse() : variants) {
        const port = await freePort();
        const name = `anvil-cs-run-${values.service}-${variant.label}-${i}-${process.pid}`;
        const args = [
            'run',
            '-d',
            '--rm',
            '--name',
            name,
            '--network',
            values.network,
            `--cpus=${cpus}`,
            `--memory=${service.memoryMb}m`,
            '-p',
            `127.0.0.1:${port}:8080`,
            '-v',
            `${variant.dir}/task:/var/task:ro`,
            '-v',
            `${variant.dir}/opt:/opt:ro`,
            '-v',
            `${here}:/bench:ro`,
            '-e',
            'NODE_OPTIONS=--require=/bench/phase.cjs',
            '-e',
            `AWS_LAMBDA_FUNCTION_MEMORY_SIZE=${service.memoryMb}`,
            ...(values['env-file'] ? ['--env-file', values['env-file']] : []),
            // Per-variant extra docker args: <variantDir>/docker-args (one per line), e.g. a
            // compile-cache mount for an experiment.
            ...(existsSync(join(variant.dir, 'docker-args'))
                ? readFileSync(join(variant.dir, 'docker-args'), 'utf8').split('\n').filter(Boolean)
                : []),
            values.image,
            existsSync(join(variant.dir, 'handler'))
                ? readFileSync(join(variant.dir, 'handler'), 'utf8').trim()
                : service.handler,
        ];
        execFileSync('docker', args, { stdio: ['ignore', 'pipe', 'inherit'] });
        const results = {};
        try {
            for (const method of order) results[method] = await invoke(port, method);
        } finally {
            await new Promise(r => setTimeout(r, 300));
            const logs = spawnSync('docker', ['logs', name], { encoding: 'utf8' });
            spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
            const { phases, reports } = parseLogs(`${logs.stdout}\n${logs.stderr}`);
            const row = {
                service: values.service,
                variant: variant.label,
                run: i,
                mode: values.mode,
                cpus,
                first: {
                    method: order[0],
                    ms: results[order[0]]?.ms,
                    status: results[order[0]]?.status,
                },
                second: {
                    method: order[1],
                    ms: results[order[1]]?.ms,
                    status: results[order[1]]?.status,
                },
                reports,
                phases,
                errorBody: [results.GET, results.OPTIONS]
                    .find(r => r && r.status >= 400)
                    ?.body?.body?.slice?.(0, 300),
            };
            console.log(
                JSON.stringify({
                    variant: row.variant,
                    run: i,
                    first: row.first,
                    second: row.second,
                    reports,
                    err: row.errorBody,
                })
            );
            if (values.out) appendFileSync(values.out, `${JSON.stringify(row)}\n`);
        }
    }
}
