const path = require('node:path');
const fs = require('node:fs');

// These plugins are shared by the normal build and the isolated cache pilot.
// Neither plugin publishes artifacts or talks to an external service.
const forceCjsSodiumWrapperPlugin = {
    name: 'force-cjs-sodium-wrapper',
    setup(build) {
        build.onResolve({ filter: /^libsodium-wrappers$/ }, () => ({
            path: require.resolve('libsodium-wrappers'),
        }));
    },
};

// The DIDKit WASM binary is external to esbuild. Serverless's service-relative
// node_modules globs cannot see the hoisted Bun workspace package; relying on
// them caused MODULE_NOT_FOUND for DIDKit paths in Lambda. Copy the binary into
// esbuild's output dir, which serverless-esbuild packages next to the handler
// (see src/helpers/learnCard.helpers.ts). The isolated readable-delivery
// verifier also needs the matching wrapper, not the native plugin's unrestricted
// HTTP transport.
const copyDidkitWasmPlugin = {
    name: 'copy-didkit-wasm',
    setup(build) {
        build.onEnd(() => {
            const { outdir, outfile } = build.initialOptions;
            const outDir = outdir || (outfile && path.dirname(outfile));
            if (!outDir) return;

            const src = require.resolve('@learncard/didkit-plugin/dist/didkit_wasm_bg.wasm');
            fs.mkdirSync(outDir, { recursive: true });
            fs.copyFileSync(src, path.join(outDir, 'didkit_wasm_bg.wasm'));
            fs.copyFileSync(
                path.join(path.dirname(src), 'didkit_wasm.js'),
                path.join(outDir, 'readable-delivery-didkit.mjs')
            );
        });
    },
};

module.exports = [forceCjsSodiumWrapperPlugin, copyDidkitWasmPlugin];
