import { basename, resolve } from 'node:path';
import type { Plugin } from 'vite';

import { WALTID_ISSUER_AVAILABLE } from './setup/waltid-issuer-availability';
import { createVitestConfig, serviceIntegrationPreset } from '../../vitest.shared';

/**
 * Resolve the plugin import straight at its TypeScript source so we
 * don't need a prior build step. Mirrors the in-process e2e package.
 */
// Specs that mint credentials from the walt.id issuer. While
// waltid/issuer-api is unpublished, their top-level describe is
// rewritten to describe.skip so they show as skipped instead of
// failing on connection refused. Done here rather than in the spec
// files because the pre-commit lint baseline treats every existing
// any in a touched spec as a new error.
// See setup/waltid-issuer-availability.ts.
const WALTID_ISSUER_SPECS = new Set([
    'auth-code.spec.ts',
    'issue.spec.ts',
    'multi-credential.spec.ts',
    'negative.spec.ts',
    'roundtrip.spec.ts',
    'sd-jwt.spec.ts',
    'sphereon-dcql-roundtrip.spec.ts',
    'sphereon-jarm.spec.ts',
    'sphereon-roundtrip.spec.ts',
    'sphereon-strict-binding-dcql.spec.ts',
    'sphereon-strict-binding.spec.ts',
]);

const skipWaltidIssuerSpecs = (): Plugin => ({
    name: 'skip-waltid-issuer-specs',
    enforce: 'pre',
    transform(code, id) {
        if (WALTID_ISSUER_AVAILABLE) return null;
        const file = id.split('?')[0] ?? id;
        if (!WALTID_ISSUER_SPECS.has(basename(file))) return null;
        return code.replace(/^describe\(/m, 'describe.skip(');
    },
});

const pluginSrc = resolve(__dirname, '../../packages/plugins/openid4vc/src/index.ts');

export default createVitestConfig(serviceIntegrationPreset, {
    plugins: [skipWaltidIssuerSpecs()],
    resolve: {
        alias: {
            '@learncard/openid4vc-plugin': pluginSrc,
        },
    },
    test: {
        // One walt.id stack per run — serialize so the shared docker
        // bring-up is only paid once.
        globalSetup: ['./setup/global-setup.ts'],
        // walt.id is slow to warm up on a cold image pull.
        hookTimeout: 180_000,
        testTimeout: 60_000,
        teardownTimeout: 60_000,
        exclude: ['**/node_modules/**', '**/dist/**', '**/.{idea,git,cache,output,temp}/**'],
    },
});
