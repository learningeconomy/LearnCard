#!/usr/bin/env node
// Build a Lambda artifact the way serverless-esbuild does for `serverless deploy`
// (same entry, esbuild options, plugins and externals as the service's serverless.yml),
// plus the didkitNative layer, so the cold-start bench runs what Lambda runs.
//
// Usage: node scripts/lambda-cold-start/build.mjs <brain|lca-api|learn-cloud> <outDir>
// Output: <outDir>/task (mounted at /var/task) and <outDir>/opt (mounted at /opt).
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SERVICES } from './services.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');
const [serviceName, outArg] = process.argv.slice(2);
const service = SERVICES[serviceName];
if (!service || !outArg) {
    console.error(`usage: build.mjs <${Object.keys(SERVICES).join('|')}> <outDir>`);
    process.exit(2);
}

const serviceDir = join(repoRoot, service.dir);
const outDir = resolve(outArg);
const taskDir = join(outDir, 'task');
const optDir = join(outDir, 'opt');
rmSync(outDir, { recursive: true, force: true });
mkdirSync(taskDir, { recursive: true });

const requireFromService = createRequire(join(serviceDir, 'package.json'));
const { build } = requireFromService('esbuild');
process.env.SENTRY_BUILD_TELEMETRY = 'false';
const plugins = requireFromService(join(serviceDir, 'esbuildPlugins.cjs'));

const started = Date.now();
const result = await build({
    absWorkingDir: serviceDir,
    entryPoints: service.entryPoints.map(entry => join(serviceDir, entry)),
    outdir: taskDir,
    platform: 'node',
    format: 'cjs',
    bundle: true,
    target: 'node24',
    minify: service.minify,
    sourcemap: 'external',
    // BENCH_ALIAS='{"pkg":"/abs/stub.cjs"}' swaps a package for a stub, for upper-bound experiments only.
    alias: { ...service.alias, ...JSON.parse(process.env.BENCH_ALIAS || '{}') },
    external: [...service.external, ...service.exclude],
    plugins,
    metafile: true,
    logLevel: 'warning',
});
writeFileSync(join(outDir, 'metafile.json'), JSON.stringify(result.metafile));

// serverless-esbuild's packager installs non-excluded externals into the zip's node_modules.
for (const name of service.packagedExternals) {
    const pkgDir = requireFromService.resolve
        .paths(name)
        .map(base => join(base, name))
        .find(dir => existsSync(join(dir, 'package.json')));
    if (!pkgDir) throw new Error(`cannot find packaged external ${name}`);
    cpSync(pkgDir, join(taskDir, 'node_modules', name), { recursive: true, dereference: true });
}

// didkitNative layer, assembled by the same script deploy uses.
execFileSync('node', [join(repoRoot, 'scripts/prepare-didkit-native-layer.cjs')], {
    cwd: serviceDir,
    stdio: 'inherit',
});
cpSync(join(serviceDir, 'didkit-native-layer'), optDir, { recursive: true, dereference: true });

const sizes = Object.fromEntries(
    service.entryPoints.map(entry => {
        const file = join(taskDir, entry.replace(/\.ts$/, '.js'));
        return [entry, existsSync(file) ? statSync(file).size : null];
    })
);
console.log(JSON.stringify({ service: serviceName, outDir, ms: Date.now() - started, sizes }));
