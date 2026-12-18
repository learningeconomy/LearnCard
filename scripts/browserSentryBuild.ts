import { sentryVitePlugin } from '@sentry/vite-plugin';
import path from 'node:path';

/** A preview can bake a production tenant. Gate the bundle independently of runtime config. */
export const browserSentryBuild = (
    app: string,
    version: string,
    root: string,
    productionBuild: boolean,
    env = process.env
) => {
    const production =
        productionBuild &&
        (!env.CONTEXT || env.CONTEXT === 'production') &&
        (!env.NETLIFY_BUILD_TYPE || env.NETLIFY_BUILD_TYPE === 'production') &&
        (!env.STAGE || env.STAGE === 'production') &&
        (!env.VITE_NODE_ENV || env.VITE_NODE_ENV.startsWith('production'));
    const revision = env.GITHUB_SHA || env.COMMIT_REF || env.BUILD_SHA;
    const release = production ? `${app}@${version}${revision ? `+${revision}` : ''}` : '';
    const { SENTRY_AUTH_TOKEN: authToken, SENTRY_ORG: org, SENTRY_PROJECT: project } = env;
    const upload = Boolean(release && authToken && org && project);

    return {
        release,
        sourcemap: upload ? ('hidden' as const) : (false as const),
        plugins: upload
            ? sentryVitePlugin({
                  authToken,
                  org,
                  project,
                  telemetry: false,
                  release: { name: release, inject: false },
                  sourcemaps: { filesToDeleteAfterUpload: path.join(root, 'build/**/*.map') },
              })
            : [],
    };
};
