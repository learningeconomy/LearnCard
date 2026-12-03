import path from 'path';

import esbuild from 'esbuild';
import { NodeResolvePlugin } from '@esbuild-plugins/node-resolve';
import fs from 'fs/promises';

const nodeResolveExternal = NodeResolvePlugin({
    extensions: ['.ts', '.js', '.tsx', '.jsx', '.cjs', '.mjs'],
    onResolved: resolved => {
        if (resolved.includes('node_modules')) {
            return {
                external: true,
            };
        }
        return resolved;
    },
});

const configurations = [
    {
        keepNames: true,
        bundle: true,
        sourcemap: 'external',
        tsconfig: 'tsconfig.json',
        plugins: [nodeResolveExternal],
        entryPoints: ['src/index.ts'],
        format: 'cjs',
        target: 'node24',
        outfile: 'dist/lca-api-client.cjs.development.cjs',
    },
    {
        keepNames: true,
        bundle: true,
        sourcemap: 'external',
        tsconfig: 'tsconfig.json',
        plugins: [nodeResolveExternal],
        entryPoints: ['src/index.ts'],
        minify: true,
        format: 'cjs',
        target: 'node24',
        outfile: 'dist/lca-api-client.cjs.production.min.cjs',
    },
    {
        keepNames: true,
        bundle: true,
        sourcemap: 'external',
        tsconfig: 'tsconfig.json',
        plugins: [nodeResolveExternal],
        entryPoints: ['src/index.ts'],
        format: 'esm',
        outfile: 'dist/lca-api-client.esm.js',
    },
];

function asyncRimraf(path) {
    return fs.rm(path, { recursive: true, force: true });
}

function main() {
    Promise.all(
        configurations.map(config => {
            var dir = config.outdir || path.dirname(config.outfile);
            asyncRimraf(dir).catch(() => {
                console.log('Unable to delete directory', dir);
            });
        })
    ).then(() => {
        Promise.all(configurations.map(config => esbuild.build(config)))
            .then(() => {
                console.log('✔ Build successful');
                process.exit(0);
            })
            .catch(err => {
                console.error('❌ Build failed');
                process.exit(1);
            });
    });
}

main();
