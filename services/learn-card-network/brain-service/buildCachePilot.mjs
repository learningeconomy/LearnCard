import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// These can load files outside the workspace and lockfile. Hashing their string
// values alone would not account for changes to those files.
for (const name of ['NODE_PATH', 'NODE_OPTIONS']) {
    if (process.env[name]) {
        throw new Error(`Brain cache pilot requires ${name} to be unset or empty`);
    }
}

const { build } = await import('esbuild');
const { default: purePlugins } = await import('./pureEsbuildPlugins.cjs');
const { bundleOptions } = await import('./bundleOptions.mjs');

// Diagnostic only: this output excludes Sentry and is not a deployment artifact.
// Normal builds and deployment paths continue using esbuildPlugins.cjs.
const serviceDir = fileURLToPath(new URL('.', import.meta.url));
const outputDir = 'dist-cache-pilot';
const temporaryConfig = `tsconfig.cache-pilot.${process.pid}.${randomBytes(6).toString('hex')}.json`;
const require = createRequire(import.meta.url);
const tsc = require.resolve('typescript/bin/tsc');
const tscAlias = require.resolve('tsc-alias/dist/bin/index.js');
const run = (script, args, options = {}) =>
    execFileSync(process.execPath, [script, ...args], { cwd: serviceDir, ...options });

try {
    await rm(join(serviceDir, outputDir), { recursive: true, force: true });
    const options = bundleOptions(purePlugins, outputDir);
    const result = await build(options);
    await writeFile(
        join(serviceDir, outputDir, 'publish-metafile.json'),
        JSON.stringify(result.metafile)
    );

    const args = ['-p', 'tsconfig.build.json', '--outDir', outputDir];
    run(tsc, args, { stdio: 'inherit' });
    const config = run(tsc, ['--showConfig', ...args], { encoding: 'utf8' });
    await writeFile(join(serviceDir, temporaryConfig), config, { flag: 'wx' });
    run(tscAlias, ['--replacer', './tsc-alias-replacer.cjs', '-p', temporaryConfig], {
        stdio: 'inherit',
    });
} finally {
    await rm(join(serviceDir, temporaryConfig), { force: true });
}
