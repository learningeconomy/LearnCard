import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolution/preload paths can read files not represented in the Nx input hash.
for (const name of ['NODE_PATH', 'NODE_OPTIONS']) {
    if (process.env[name]) {
        throw new Error(`Brain declarations pilot requires ${name} to be unset or empty`);
    }
}

// Experimental output only: normal Brain builds still run their full bundle,
// Sentry plugin and declarations in the original dist directory.
const serviceDir = fileURLToPath(new URL('.', import.meta.url));
const outputDir = 'dist-declarations-pilot';
const temporaryConfig = `tsconfig.declarations-pilot.${process.pid}.${randomBytes(6).toString('hex')}.json`;
const require = createRequire(import.meta.url);
const tsc = require.resolve('typescript/bin/tsc');
const tscAlias = require.resolve('tsc-alias/dist/bin/index.js');
const run = (script, args, options = {}) =>
    execFileSync(process.execPath, [script, ...args], { cwd: serviceDir, ...options });

try {
    await rm(join(serviceDir, outputDir), { recursive: true, force: true });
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
