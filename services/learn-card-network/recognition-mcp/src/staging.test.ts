import { describe, expect, it } from 'vitest';

import { readRecognitionStagingConfig } from './staging';

const pilot = {
    RECOGNITION_RESOURCE_URL: 'https://recognition.example.test',
    RECOGNITION_OAUTH_ISSUER_URL: 'https://issuer.example.test',
    RECOGNITION_OAUTH_JWKS_URL: 'https://issuer.example.test/.well-known/jwks.json',
    RECOGNITION_PILOT_SUBJECT: 'did:key:pilot',
    RECOGNITION_PILOT_CLIENT_ID: 'pilot-client',
    RECOGNITION_PILOT_REDIRECT_URI: 'http://127.0.0.1:6274/oauth/callback',
    RECOGNITION_PILOT_GRANT_ID: 'pilot-grant',
    RECOGNITION_PILOT_BRAIN_TOKEN: 'synthetic-token',
    RECOGNITION_PILOT_BOOST_ID: 'dcc89c78-2c63-45ad-b005-5bc3201aa26d',
};

describe('Recognition staging settings', () => {
    it('pins Brain and review links to staging and preserves the exact issuer', () => {
        const config = readRecognitionStagingConfig({
            ...pilot,
            RECOGNITION_BRAIN_URL: 'https://network.learncard.com/trpc',
            RECOGNITION_SITE_ORIGIN: 'https://learncard.app',
        });

        expect(config).toEqual({
            brainUrl: 'https://staging.network.learncard.com/trpc',
            siteOrigin: 'https://staging.learncard.ai',
            resourceUrl: 'https://recognition.example.test/',
            issuerUrl: pilot.RECOGNITION_OAUTH_ISSUER_URL,
            jwksUrl: pilot.RECOGNITION_OAUTH_JWKS_URL,
            subject: pilot.RECOGNITION_PILOT_SUBJECT,
            clientId: pilot.RECOGNITION_PILOT_CLIENT_ID,
            redirectUri: pilot.RECOGNITION_PILOT_REDIRECT_URI,
            grantId: pilot.RECOGNITION_PILOT_GRANT_ID,
            brainToken: pilot.RECOGNITION_PILOT_BRAIN_TOKEN,
            boostId: pilot.RECOGNITION_PILOT_BOOST_ID,
            port: 8080,
        });
    });

    it.each([
        { RECOGNITION_RESOURCE_URL: 'https://recognition.example.test/mcp' },
        { RECOGNITION_RESOURCE_URL: 'http://127.0.0.1:8080/' },
        { RECOGNITION_OAUTH_ISSUER_URL: pilot.RECOGNITION_RESOURCE_URL },
        { RECOGNITION_OAUTH_JWKS_URL: 'https://elsewhere.example.test/jwks' },
        { RECOGNITION_PILOT_REDIRECT_URI: 'http://client.example.test/callback' },
        { RECOGNITION_PILOT_SUBJECT: 'pilot@example.test' },
        { RECOGNITION_PILOT_BRAIN_TOKEN: undefined },
        { RECOGNITION_PILOT_BOOST_ID: 'a badge name' },
        { PORT: '65536' },
    ])('refuses an invalid staging combination %j', changes => {
        expect(() => readRecognitionStagingConfig({ ...pilot, ...changes })).toThrow();
    });
});
