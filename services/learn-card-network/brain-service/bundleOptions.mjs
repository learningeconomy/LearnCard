// The pilot and normal build use the same compilation settings. The pilot has
// a separate output directory and deliberately omits publication plugins.
export const bundleOptions = (plugins, outdir, nodeEnv = process.env.NODE_ENV) => {
    const options = {
        entryPoints: ['src/index.ts'],
        platform: 'node',
        bundle: true,
        metafile: true,
        format: 'cjs',
        outdir,
        target: 'node20',
        external: ['@learncard/didkit-plugin/dist/didkit_wasm_bg.wasm', 'p-limit'],
        plugins,
        minify: true,
    };
    if (nodeEnv !== 'production') {
        options.sourcemap = 'inline';
        options.minify = false;
    }
    return options;
};
