import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import plugins from './esbuildPlugins.cjs';
import { bundleOptions } from './bundleOptions.mjs';

const startTime = Date.now();

console.log('🎁 Building main bundle...');

const finalBuildObj = bundleOptions(plugins, 'dist');

build(finalBuildObj).then(result => {
    // Publish preparation verifies private helpers are not external runtime imports.
    writeFileSync(
        join(finalBuildObj.outdir, 'publish-metafile.json'),
        JSON.stringify(result.metafile)
    );
    console.log(`🎁 Done building main bundle! (${Date.now() - startTime}ms)`);
});
