import express, { type Express } from 'express';

import { logSafeEvent } from '../logging';

const FLY_STAGING_APP = 'mcp-learncard-staging';

/** On Fly staging each MCP owns its hostname, discovery endpoints, and verifier. */
export const createStagingMcpApp = async (
    passportApp: Express,
    passportResourceUrl: string,
    env: NodeJS.ProcessEnv
): Promise<Express> => {
    if (env.FLY_APP_NAME !== FLY_STAGING_APP) return passportApp;

    const passportUrl = new URL(passportResourceUrl);
    if (passportUrl.protocol !== 'https:') {
        throw new TypeError('Set an HTTPS MCP_SERVER_URL for Passport staging');
    }

    const appsByHost = new Map<string, Express>();
    const registerHost = (url: URL, app: Express): void => {
        appsByHost.set(url.host, app);
        if (!url.port) appsByHost.set(url.hostname + ':443', app);
    };
    registerHost(passportUrl, passportApp);

    const selfServe = env.RECOGNITION_SELF_SERVE === 'true';
    const openSessionPilot = env.RECOGNITION_SESSION_DESIGN_SELF_SERVE === 'true';
    if (env.RECOGNITION_RESOURCE_URL || selfServe || openSessionPilot) {
        const registerRecognitionHost = (resourceUrl: string, createApp: () => Express): void => {
            const recognitionUrl = new URL(resourceUrl);
            if (recognitionUrl.hostname === passportUrl.hostname) {
                throw new TypeError('Recognition and Passport staging require distinct hostnames');
            }
            registerHost(recognitionUrl, createApp());
        };

        try {
            if (openSessionPilot && !selfServe) {
                throw new TypeError('Open Recognition enrollment requires RECOGNITION_SELF_SERVE');
            }
            if (selfServe) {
                const { createRecognitionSelfServeApp, readRecognitionSelfServeConfig } =
                    await import('@learncard/recognition-mcp/self-serve');
                const config = readRecognitionSelfServeConfig(env);
                registerRecognitionHost(config.resourceUrl, () =>
                    createRecognitionSelfServeApp(config)
                );
            } else {
                const { createRecognitionStagingApp, readRecognitionStagingConfig } =
                    await import('@learncard/recognition-mcp/staging');
                const config = readRecognitionStagingConfig(env);
                registerRecognitionHost(config.resourceUrl, () =>
                    createRecognitionStagingApp(config)
                );
            }
        } catch {
            // Keep Passport serving if the Recognition module fails to load or configure.
            logSafeEvent('warn', 'recognition_staging_disabled');
        }
    }

    const app = express();
    app.disable('x-powered-by');
    app.use((req, res, next) => {
        // Read the wire Host values directly so duplicates and forwarded hosts cannot route a request.
        const [host, duplicateHost] = req.headersDistinct.host ?? [];
        const selectedApp =
            host && duplicateHost === undefined ? appsByHost.get(host.toLowerCase()) : undefined;
        if (!selectedApp) {
            res.status(404).end();
            return;
        }
        selectedApp(req, res, next);
    });
    return app;
};
