import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    createRecognitionBrain,
    createRecognitionSessionDesignBrain,
    type RecognitionBrainClient,
    type RecognitionSessionDesignBrain,
} from './brain';
import { createRecognitionSelfServeApp, readRecognitionSelfServeConfig } from './self-serve';
import { createRecognitionStagingApp, readRecognitionStagingConfig } from './staging';

vi.mock('./brain', () => ({
    createRecognitionBrain: vi.fn(),
    createRecognitionSessionDesignBrain: vi.fn(),
}));

const pilot = {
    NODE_ENV: 'test' as const,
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

const sessionRecipientProfileId = 'session-learner';
const selfServePilot = {
    subject: 'did:web:staging.network.learncard.com:users:session-learner',
    clientId: 'https://chatgpt.com/oauth/client.json',
    grantId: 'd410d58e-781f-42a6-8d6e-6e8322817f31',
    brainToken: 'session-test-token',
    boostId: pilot.RECOGNITION_PILOT_BOOST_ID,
    recipientProfileId: sessionRecipientProfileId,
};
const sessionDesignPilot = {
    subject: 'did:key:autonomous-learner',
    clientId: selfServePilot.clientId,
    recipientProfileId: selfServePilot.recipientProfileId,
    grantId: 'a7e1beb7-d25c-4dc5-ad88-80ea6f7a6113',
    brainToken: 'session-design-test-token',
};

describe('Recognition staging settings', () => {
    it('takes a separate canonical HTTPS artwork origin for personal previews', () => {
        const issuer = 'https://staging.network.learncard.com/recognition/oauth';
        const env = {
            NODE_ENV: 'test' as const,
            RECOGNITION_RESOURCE_URL: pilot.RECOGNITION_RESOURCE_URL,
            RECOGNITION_OAUTH_ISSUER_URL: issuer,
            RECOGNITION_OAUTH_JWKS_URL: issuer + '/jwks.json',
            RECOGNITION_OAUTH_BROKER_KEY: Buffer.alloc(32).toString('base64url'),
        };
        expect(readRecognitionSelfServeConfig(env).personalArtworkOrigin).toBeUndefined();
        expect(
            readRecognitionSelfServeConfig({
                ...env,
                RECOGNITION_PERSONAL_ARTWORK_ORIGIN: 'https://artwork.example/',
            }).personalArtworkOrigin
        ).toBe('https://artwork.example');
        for (const invalid of [
            'http://artwork.example/',
            'https://user@artwork.example/',
            'https://artwork.example/path',
            'https://artwork.example/?token=value',
        ]) {
            expect(() =>
                readRecognitionSelfServeConfig({
                    ...env,
                    RECOGNITION_PERSONAL_ARTWORK_ORIGIN: invalid,
                })
            ).toThrow();
        }
    });

    it('enables the self-serve pilot only with a complete learner enrollment', () => {
        const issuer = 'https://staging.network.learncard.com/recognition/oauth';
        const env = {
            NODE_ENV: 'test' as const,
            RECOGNITION_RESOURCE_URL: pilot.RECOGNITION_RESOURCE_URL,
            RECOGNITION_OAUTH_ISSUER_URL: issuer,
            RECOGNITION_OAUTH_JWKS_URL: issuer + '/jwks.json',
            RECOGNITION_OAUTH_BROKER_KEY: Buffer.alloc(32).toString('base64url'),
            RECOGNITION_PILOT_CLIENT_ID: selfServePilot.clientId,
            RECOGNITION_PILOT_GRANT_ID: selfServePilot.grantId,
            RECOGNITION_PILOT_BRAIN_TOKEN: selfServePilot.brainToken,
            RECOGNITION_PILOT_BOOST_ID: selfServePilot.boostId,
            RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID: selfServePilot.recipientProfileId,
        };
        expect(readRecognitionSelfServeConfig(env).sessionPilot).toEqual(selfServePilot);
        expect(
            readRecognitionSelfServeConfig({ ...env, RECOGNITION_PILOT_BRAIN_TOKEN: undefined })
                .sessionPilot
        ).toBeUndefined();
    });

    it('requires explicit open enrollment and an exact grant and client', () => {
        const issuer = 'https://staging.network.learncard.com/recognition/oauth';
        const env = {
            NODE_ENV: 'test' as const,
            RECOGNITION_RESOURCE_URL: pilot.RECOGNITION_RESOURCE_URL,
            RECOGNITION_OAUTH_ISSUER_URL: issuer,
            RECOGNITION_OAUTH_JWKS_URL: issuer + '/jwks.json',
            RECOGNITION_OAUTH_BROKER_KEY: Buffer.alloc(32).toString('base64url'),
            RECOGNITION_PILOT_CLIENT_ID: sessionDesignPilot.clientId,
            RECOGNITION_SESSION_DESIGN_GRANT_ID: sessionDesignPilot.grantId,
        };
        expect(readRecognitionSelfServeConfig(env).sessionDesignPilot).toBeUndefined();
        const openEnv = { ...env, RECOGNITION_SESSION_DESIGN_SELF_SERVE: 'true' };
        expect(readRecognitionSelfServeConfig(openEnv).sessionDesignPilot).toEqual({
            grantId: sessionDesignPilot.grantId,
            clientId: sessionDesignPilot.clientId,
            selfServe: true,
        });
        for (const clientId of [
            undefined,
            'pilot-client',
            'https://chatgpt.com/',
            'http://localhost/client',
        ]) {
            expect(() =>
                readRecognitionSelfServeConfig({
                    ...openEnv,
                    RECOGNITION_PILOT_CLIENT_ID: clientId,
                })
            ).toThrow('RECOGNITION_PILOT_CLIENT_ID');
        }
        for (const grantId of [undefined, 'not-a-uuid']) {
            expect(() =>
                readRecognitionSelfServeConfig({
                    ...openEnv,
                    RECOGNITION_SESSION_DESIGN_GRANT_ID: grantId,
                })
            ).toThrow('RECOGNITION_SESSION_DESIGN_GRANT_ID');
        }
        expect(() =>
            readRecognitionSelfServeConfig({
                ...openEnv,
                RECOGNITION_PILOT_GRANT_ID: sessionDesignPilot.grantId,
            })
        ).toThrow('distinct RECOGNITION_SESSION_DESIGN_GRANT_ID');
    });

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

    it('reads the pinned recipient for a session award only when configured', () => {
        expect(readRecognitionStagingConfig(pilot).sessionRecipientProfileId).toBeUndefined();
        expect(
            readRecognitionStagingConfig({
                ...pilot,
                RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID: sessionRecipientProfileId,
            }).sessionRecipientProfileId
        ).toBe(sessionRecipientProfileId);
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
        { RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID: 'a profile name' },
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
    const designBrain = {
        resolveGrant: vi.fn<RecognitionSessionDesignBrain['resolveGrant']>(),
        createAndOfferSessionBadge:
            vi.fn<RecognitionSessionDesignBrain['createAndOfferSessionBadge']>(),
    };

    let app: Server;
    let sessionApp: Server;
    let selfServeApp: Server;
    let jwks: Server;
    let loopback: string;
    let sessionLoopback: string;
    let selfServeLoopback: string;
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
        vi.mocked(createRecognitionSessionDesignBrain).mockReturnValue(designBrain);
        app = createServer(
            createRecognitionStagingApp({ ...config, jwksUrl: jwksOrigin + '/jwks' })
        );
        sessionApp = createServer(
            createRecognitionStagingApp({
                ...config,
                jwksUrl: jwksOrigin + '/jwks',
                sessionRecipientProfileId,
            })
        );
        selfServeApp = createServer(
            createRecognitionSelfServeApp({
                ...config,
                jwksUrl: jwksOrigin + '/jwks',
                brokerKey: Buffer.alloc(32),
                sessionPilot: selfServePilot,
                sessionDesignPilot,
            })
        );
        [loopback, sessionLoopback, selfServeLoopback] = await Promise.all([
            listen(app),
            listen(sessionApp),
            listen(selfServeApp),
        ]);
    });

    afterAll(async () => {
        await Promise.all(
            [app, sessionApp, selfServeApp, jwks].map(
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
        designBrain.resolveGrant.mockImplementation(async (_binding, subject) =>
            subject === sessionDesignPilot.subject ? sessionDesignPilot.grantId : null
        );
    });

    const issueToken = (
        subject = config.subject,
        clientId = config.clientId,
        grantId = config.grantId
    ) => {
        const now = Math.floor(Date.now() / 1000);
        return new SignJWT({
            sub: subject,
            iss: config.issuerUrl,
            aud: config.resourceUrl,
            client_id: clientId,
            grant_id: grantId,
            scope: 'recognition:draft',
            jti: 'pilot-token',
            iat: now,
            exp: now + 300,
        })
            .setProtectedHeader({ alg: 'ES256', kid: 'issuer-key', typ: 'at+jwt' })
            .sign(keys.privateKey);
    };

    const request = async (
        origin: string,
        method: string,
        params?: Record<string, unknown>,
        token?: string
    ) => {
        return fetch(origin + '/', {
            method: 'POST',
            headers: {
                authorization: 'Bearer ' + (token ?? (await issueToken())),
                accept: 'application/json, text/event-stream',
                'content-type': 'application/json',
            },
            body: JSON.stringify({
                jsonrpc: '2.0',
                id: 'pilot-call',
                method,
                params,
            }),
        });
    };

    const call = (name: string, args: Record<string, unknown>, token?: string) =>
        request(loopback, 'tools/call', { name, arguments: args }, token);

    const list = (cursor?: number, token?: string) =>
        call('list_recognition_templates', cursor === undefined ? {} : { cursor }, token);

    it('restricts the learner grant to discovering and offering the enrolled badge', async () => {
        const token = await issueToken(
            selfServePilot.subject,
            selfServePilot.clientId,
            selfServePilot.grantId
        );
        brain.resolveGrant.mockResolvedValue(selfServePilot.grantId);
        const learnerTools = await request(selfServeLoopback, 'tools/list', {}, token);
        expect(
            (await learnerTools.json()).result.tools.map(({ name }: { name: string }) => name)
        ).toEqual(['list_recognition_templates', 'award_session_badge']);
        const draft = await request(
            selfServeLoopback,
            'tools/call',
            {
                name: 'draft_recognition',
                arguments: {
                    boostId: selfServePilot.boostId,
                    recipientProfileId: 'another-learner',
                    evidenceRefs: ['Assessment'],
                },
            },
            token
        );
        expect((await draft.json()).result.isError).toBe(true);
        expect(brain.draftRecognition).not.toHaveBeenCalled();
    });

    it('does not expose the session award to an ordinary self-serve connection', async () => {
        const response = await request(selfServeLoopback, 'tools/list', {}, await issueToken());
        const tools = (await response.json()).result.tools.map(
            ({ name }: { name: string }) => name
        );
        expect(tools).toContain('draft_recognition');
        expect(tools).not.toContain('award_session_badge');
        expect(tools).not.toContain('create_and_offer_session_badge');
        expect(brain.resolveGrant).toHaveBeenCalledWith(
            { grantId: config.grantId, clientId: config.clientId },
            config.subject
        );
    });

    it('limits a session design connection to one tool and returns a recipient claim URL', async () => {
        const token = await issueToken(
            sessionDesignPilot.subject,
            sessionDesignPilot.clientId,
            sessionDesignPilot.grantId
        );
        const listed = await request(selfServeLoopback, 'tools/list', {}, token);
        expect(
            (await listed.json()).result.tools.map(({ name }: { name: string }) => name)
        ).toEqual(['create_and_offer_session_badge']);

        const draftId = '9bd6aba3-4d22-4cac-a642-3b990cd2a9d1';
        const expiresAt = '2030-01-01T00:00:00.000Z';
        designBrain.createAndOfferSessionBadge.mockResolvedValue({
            draftId,
            badgeName: 'Sky Sleuth',
            expiresAt,
        });
        const input = {
            assessmentId: 'f04346f6-c71e-4543-814a-082ba9b88818',
            assessmentEvidence: 'Compared a reflection with a distant light.',
            template: {
                name: 'Sky Sleuth',
                description: 'Compare explanations for an observation.',
                criteria: { narrative: 'Compare two plausible explanations.' },
            },
        };
        const call = (arguments_: object) =>
            request(
                selfServeLoopback,
                'tools/call',
                {
                    name: 'create_and_offer_session_badge',
                    arguments: arguments_,
                },
                token
            );
        const offered = await call({ ...input, recipientProfileId: 'different-learner' });
        expect((await offered.json()).result.structuredContent).toEqual({
            badgeName: 'Sky Sleuth',
            expiresAt,
            claimUrl: new URL('/recognition/claim/' + draftId, config.siteOrigin).href,
        });
        expect(designBrain.createAndOfferSessionBadge).toHaveBeenCalledExactlyOnceWith(
            { grantId: sessionDesignPilot.grantId, clientId: sessionDesignPilot.clientId },
            input,
            expect.any(AbortSignal)
        );
    });

    it('denies the design grant when the authenticated learner differs', async () => {
        const token = await issueToken(
            'did:key:other',
            sessionDesignPilot.clientId,
            sessionDesignPilot.grantId
        );
        const response = await request(selfServeLoopback, 'tools/list', {}, token);
        expect(response.status).toBe(401);
        expect(designBrain.resolveGrant).toHaveBeenCalledWith(
            { grantId: sessionDesignPilot.grantId, clientId: sessionDesignPilot.clientId },
            'did:key:other'
        );
    });

    it.each([
        ['different learner', 'did:key:other', selfServePilot.clientId],
        ['different OAuth client', selfServePilot.subject, 'https://claude.ai/demo'],
    ])('does not resolve the pilot grant for a %s', async (_reason, subject, clientId) => {
        const token = await issueToken(subject, clientId, selfServePilot.grantId);
        const response = await request(selfServeLoopback, 'tools/list', {}, token);
        expect(response.status).toBe(401);
        expect(brain.resolveGrant).not.toHaveBeenCalled();
    });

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

    it('advertises session awards only on the host with a pinned recipient', async () => {
        const [standardTools, sessionTools] = await Promise.all(
            [loopback, sessionLoopback].map(async origin => {
                const response = await request(origin, 'tools/list');
                expect(response.status).toBe(200);
                return (await response.json()).result.tools;
            })
        );

        expect(standardTools).not.toContainEqual(
            expect.objectContaining({ name: 'award_session_badge' })
        );
        expect(sessionTools).toContainEqual(
            expect.objectContaining({
                name: 'award_session_badge',
                inputSchema: expect.objectContaining({
                    type: 'object',
                    properties: {
                        assessmentId: expect.any(Object),
                        assessmentEvidence: expect.any(Object),
                    },
                    required: ['assessmentId', 'assessmentEvidence'],
                }),
            })
        );
    });

    it('keeps the staged badge and recipient pinned and reuses the assessment key on retry', async () => {
        const draftId = 'f74c3479-34d3-4b7d-be25-72daa6be9d50';
        const expiresAt = '2026-12-15T15:00:00.000Z';
        brain.draftRecognition.mockResolvedValue({ draftId, expiresAt });
        brain.assembleBatch.mockResolvedValue({
            batchId: 'b'.repeat(64),
            draftCount: 1,
            expiresAt,
            nominations: [
                {
                    draftId,
                    recipientProfileId: sessionRecipientProfileId,
                    badgeName: enrolled.name,
                    status: 'pending',
                },
            ],
        });

        const assessmentEvidence = 'Used a new example to explain a fraction.';
        const assessmentId = '63709cfb-32c4-4797-a341-496021d11449';
        for (const args of [
            { assessmentId, assessmentEvidence },
            {
                assessmentId: assessmentId.toUpperCase(),
                assessmentEvidence: '  ' + assessmentEvidence + '  ',
            },
            { assessmentId: 'ac14c630-69e7-426e-9ac6-25c023867fb2', assessmentEvidence },
        ]) {
            const response = await request(sessionLoopback, 'tools/call', {
                name: 'award_session_badge',
                arguments: args,
            });

            expect(response.status).toBe(200);
            const { result } = await response.json();
            expect(result.structuredContent).toMatchObject({
                nominations: [{ status: 'pending' }],
            });
            expect(result.structuredContent).not.toHaveProperty('claimUrl');
            expect(result.structuredContent).not.toHaveProperty('reviewUrl');
        }

        const binding = { grantId: config.grantId, clientId: config.clientId };
        const drafts = brain.draftRecognition.mock.calls.map(([actualBinding, input]) => [
            actualBinding,
            input,
        ]);
        expect(drafts).toHaveLength(3);
        expect(drafts[0]).toEqual([
            binding,
            {
                boostId: enrolled.boostId,
                recipientProfileId: sessionRecipientProfileId,
                evidenceRefs: [assessmentEvidence],
                idempotencyKey: expect.stringMatching(/^[a-f0-9]{64}$/),
            },
        ]);
        expect(drafts[1]).toEqual(drafts[0]);
        expect(drafts[2]).toEqual([
            binding,
            expect.objectContaining({ evidenceRefs: [assessmentEvidence] }),
        ]);
        expect(drafts[2]?.[1]).not.toEqual(drafts[0]?.[1]);
        const batches = brain.assembleBatch.mock.calls.map(([actualBinding, input]) => [
            actualBinding,
            input,
        ]);
        expect(batches).toEqual([
            [binding, { draftIds: [draftId] }],
            [binding, { draftIds: [draftId] }],
            [binding, { draftIds: [draftId] }],
        ]);
    });

    it.each([' ', 'a'.repeat(501)])(
        'does not award a badge without usable evidence',
        async assessmentEvidence => {
            const response = await request(sessionLoopback, 'tools/call', {
                name: 'award_session_badge',
                arguments: {
                    assessmentId: '63709cfb-32c4-4797-a341-496021d11449',
                    assessmentEvidence,
                },
            });

            expect(response.status).toBe(200);
            expect(await response.json()).toMatchObject({ result: { isError: true } });
            expect(brain.draftRecognition).not.toHaveBeenCalled();
            expect(brain.assembleBatch).not.toHaveBeenCalled();
        }
    );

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
