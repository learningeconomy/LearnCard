// Bundles entry.ts twice from lca-api (plain, and with the dedupe plugin) into $OUT.
const fs = require('node:fs');
const path = require('node:path');
const repoRoot = path.resolve(__dirname, '../../..');
const svc = path.join(repoRoot, 'services/learn-card-network/lca-api');
const { build } = require(require.resolve('esbuild', { paths: [svc] }));
const { dedupeNodeModulesPlugin } = require(
    path.join(repoRoot, 'scripts/esbuild-dedupe-node-modules.cjs')
);
const out = process.env.OUT;
(async () => {
    for (const [name, plugins] of [
        ['plain', []],
        ['dedupe', [dedupeNodeModulesPlugin]],
    ]) {
        const result = await build({
            absWorkingDir: svc,
            stdin: {
                contents: fs.readFileSync(path.join(__dirname, 'entry.ts'), 'utf8'),
                resolveDir: path.join(svc, 'src'),
                sourcefile: 'entry.ts',
                loader: 'ts',
            },
            outfile: path.join(out, `${name}.js`),
            bundle: true,
            platform: 'node',
            format: 'cjs',
            target: 'node24',
            minify: true,
            plugins,
            logLevel: 'error',
            metafile: true,
        });
        const copies = new Set(
            Object.keys(result.metafile.inputs)
                .filter(k => k.includes('@smithy/core/'))
                .map(k => k.slice(0, k.lastIndexOf('@smithy/core/')))
        );
        console.error(
            `${name}: ${fs.statSync(path.join(out, `${name}.js`)).size} bytes, ${copies.size} copies of @smithy/core`
        );
    }
})();
