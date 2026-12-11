import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRecognitionBrain, type RecognitionBrainClient } from './brain';
import { createRecognitionStagingApp, readRecognitionStagingConfig } from './staging';

vi.mock('./brain', () => ({ createRecognitionBrain: vi.fn() }));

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
    ])('refuses an invalid staging combination %j', changes => {
        expect(() => readRecognitionStagingConfig({ ...pilot, ...changes })).toThrow();
    });
});

describe('Recognition staging enrollment over HTTP', () => {
    const config = readRecognitionStagingConfig(pilot);
    const enrolled = { boostId: config.boostId, name: 'Pilot badge', status: 'LIVE' as const };
    const other = {
        boostId: 'bc411e75-8183-4ff9-98c2-c82546611990',
        name: 'Other badge',
        status: 'LIVE' as const,
    };
    const brain = {
        resolveGrant: vi.fn<RecognitionBrainClient['resolveGrant']>(),
        listRecognitionTemplates: vi.fn<RecognitionBrainClient['listRecognitionTemplates']>(),
        draftRecognition: vi.fn<RecognitionBrainClient['draftRecognition']>(),
        assembleBatch: vi.fn<RecognitionBrainClient['assembleBatch']>(),
        getBatchStatus: vi.fn<RecognitionBrainClient['getBatchStatus']>(),
        approveCardBatch: vi.fn<RecognitionBrainClient['approveCardBatch']>(),
    };

    let app: Server;
    let jwks: Server;
    let loopback: string;
    let keys: Awaited<ReturnType<typeof generateKeyPair>>;

    const listen = async (server: Server): Promise<string> => {
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        return 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    };

    beforeAll(async () => {
        keys = await generateKeyPair('ES256');
        const key = { ...(await exportJWK(keys.publicKey)), kid: 'issuer-key' };
        jwks = createServer((_request, response) => {
            response.setHeader('content-type', 'application/json');
            response.end(JSON.stringify({ keys: [key] }));
        });
        const jwksOrigin = await listen(jwks);
        vi.mocked(createRecognitionBrain).mockReturnValue(brain);
        app = createServer(
            createRecognitionStagingApp({ ...config, jwksUrl: jwksOrigin + '/jwks' })
        );
        loopback = await listen(app);
    });

    afterAll(async () => {
        await Promise.all(
            [app, jwks].map(
                server =>
                    new Promise<void>(resolve =>
                        server ? server.close(() => resolve()) : resolve()
                    )
            )
        );
    });

    beforeEach(() => {
        vi.clearAllMocks();
        brain.resolveGrant.mockResolvedValue(config.grantId);
        brain.listRecognitionTemplates.mockResolvedValue({ records: [enrolled] });
    });

    const issueToken = (subject = config.subject) => {
        const now = Math.floor(Date.now() / 1000);
        return new SignJWT({
            sub: subject,
            iss: config.issuerUrl,
            aud: config.resourceUrl,
            client_id: config.clientId,
            grant_id: config.grantId,
            scope: 'recognition:draft',
            jti: 'pilot-token',
            iat: now,
            exp: now + 300,
        })
            .setProtectedHeader({ alg: 'ES256', kid: 'issuer-key', typ: 'at+jwt' })
            .sign(keys.privateKey);
    };

    const call = async (name: string, args: Record<string, unknown>, token?: string) => {
        return fetch(loopback + '/', {
            method: 'POST',
            headers: {
                authorization: 'Bearer ' + (token ?? (await issueToken())),
                accept: 'application/json, text/event-stream',
                'content-type': 'application/json',
            },
            body: JSON.stringify({
                jsonrpc: '2.0',
                id: 'pilot-call',
                method: 'tools/call',
                params: { name, arguments: args },
            }),
        });
    };

    const list = (cursor?: number, token?: string) =>
        call('list_recognition_templates', cursor === undefined ? {} : { cursor }, token);

    it('refuses a validly signed token for a different subject before querying Brain', async () => {
        const response = await list(undefined, await issueToken('did:key:other-pilot'));

        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({ error: 'invalid_token' });
        expect(brain.resolveGrant).not.toHaveBeenCalled();
        expect(brain.listRecognitionTemplates).not.toHaveBeenCalled();
    });

    it.each([
        ['a next page after the enrolled badge', { records: [enrolled], nextCursor: 1 }],
        ['multiple available badges', { records: [enrolled, other] }],
        ['the wrong available badge', { records: [other] }],
    ])('refuses a live grant with %s', async (_description, page) => {
        brain.listRecognitionTemplates.mockResolvedValue(page);

        const response = await list();

        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({ error: 'invalid_token' });
        expect(brain.resolveGrant).toHaveBeenCalledExactlyOnceWith({
            grantId: config.grantId,
            clientId: config.clientId,
            subject: config.subject,
        });
        expect(brain.listRecognitionTemplates).toHaveBeenCalledTimes(1);
    });

    it('does not draft from a template outside the staging enrollment', async () => {
        const response = await call('draft_recognition', {
            boostId: other.boostId,
            recipientProfileId: 'learner',
            evidenceRefs: ['Lesson check'],
        });

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
            result: {
                isError: true,
                structuredContent: {
                    error: {
                        code: 'forbidden',
                        message: 'Only the enrolled badge can be drafted.',
                    },
                },
            },
        });
        expect(brain.draftRecognition).not.toHaveBeenCalled();
    });

    it('returns only the enrolled badge at the start and rechecks the scope once per request', async () => {
        const token = await issueToken();
        const firstPage = await list(0, token);
        expect(firstPage.status).toBe(200);
        const firstResult = await firstPage.json();
        expect(firstResult.result.structuredContent).toEqual({ records: [enrolled] });
        expect(brain.listRecognitionTemplates).toHaveBeenCalledTimes(1);

        const laterPage = await list(1, token);
        expect(laterPage.status).toBe(200);
        const laterResult = await laterPage.json();
        expect(laterResult.result.structuredContent).toEqual({ records: [] });
        expect(brain.listRecognitionTemplates).toHaveBeenCalledTimes(2);

        brain.listRecognitionTemplates.mockResolvedValue({ records: [other] });
        const changed = await list(undefined, token);
        expect(changed.status).toBe(401);
        expect(await changed.json()).toMatchObject({ error: 'invalid_token' });
        expect(brain.listRecognitionTemplates.mock.calls.map(([, input]) => input)).toEqual([
            { limit: 1 },
            { limit: 1 },
            { limit: 1 },
        ]);
    });
});
