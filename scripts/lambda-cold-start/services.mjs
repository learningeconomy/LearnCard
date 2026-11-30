// Per-service build + runtime settings, mirrored from each serverless.yml.
// memoryMb is the deployed provider.memorySize; Lambda gives 1 vCPU per 1769 MB.
export const SERVICES = {
    brain: {
        dir: 'services/learn-card-network/brain-service',
        entryPoints: ['lambda.ts'],
        minify: true,
        alias: undefined,
        external: ['@learncard/didkit-plugin/dist/didkit_wasm_bg.wasm', '*.node', 'p-limit'],
        exclude: ['aws-sdk', '@learncard/didkit-plugin-node'],
        packagedExternals: ['p-limit', 'yocto-queue'],
        handler: 'lambda.trpcHandler',
        memoryMb: 2048,
    },
    'lca-api': {
        dir: 'services/learn-card-network/lca-api',
        entryPoints: ['lambda.ts'],
        minify: true,
        alias: { '@learncard/init': '@learncard/init/dist/init.esm.js' },
        external: [
            'snappy',
            '@learncard/didkit-plugin/dist/didkit_wasm_bg.wasm',
            '@learncard/didkit-plugin-node/*.node',
        ],
        exclude: ['aws-sdk', '@learncard/didkit-plugin-node'],
        packagedExternals: [],
        handler: 'lambda.trpcHandler',
        memoryMb: 2048,
    },
    'learn-cloud': {
        dir: 'services/learn-card-network/learn-cloud-service',
        entryPoints: ['lambda.ts'],
        minify: false,
        alias: undefined,
        external: ['@learncard/didkit-plugin/dist/didkit_wasm_bg.wasm', '*.node'],
        exclude: ['aws-sdk', '@learncard/didkit-plugin-node'],
        packagedExternals: [],
        handler: 'lambda.trpcHandler',
        memoryMb: 4096,
    },
};
