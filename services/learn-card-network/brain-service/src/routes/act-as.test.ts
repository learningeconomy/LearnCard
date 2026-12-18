import * as Sentry from '@sentry/serverless';
import type { APIGatewayProxyEventV2, Context as AWSContext } from 'aws-lambda';
import { createOpenApiAwsLambdaHandler } from '@helpers/shim';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveTenantFromRequest } from '@learncard/email-templates';
import { ACT_AS_HEADER, AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX } from '@learncard/types';
import type { ProfileType } from 'types/profile';

const mocks = vi.hoisted(() => ({
    getBoostByUri: vi.fn(),
    canProfileIssueBoost: vi.fn(),
    getProfileByDid: vi.fn(),
    getProfileByProfileId: vi.fn(),
    getProfilesThatManageAProfile: vi.fn(),
    grant: vi.fn(),
    verifyPresentation: vi.fn(),
    isAuthGrantAssociatedWithProfile: vi.fn(),
    getAuthGrantById: vi.fn(),
    createAuthGrant: vi.fn(),
    associateAuthGrantWithProfile: vi.fn(),
    updateAuthGrant: vi.fn(),
    isChallengeValidForDid: vi.fn(),
    invalidateChallengeForDid: vi.fn(),
}));

vi.mock('@accesslayer/boost/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/boost/read')>()),
    getBoostByUri: mocks.getBoostByUri,
}));
vi.mock('@accesslayer/boost/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/boost/relationships/read')>()),
    canProfileIssueBoost: mocks.canProfileIssueBoost,
}));
vi.mock('@accesslayer/profile/read', () => ({
    getProfileByDid: mocks.getProfileByDid,
    getProfileByProfileId: mocks.getProfileByProfileId,
}));
vi.mock('@accesslayer/profile/relationships/read', () => ({
    getProfilesThatManageAProfile: mocks.getProfilesThatManageAProfile,
}));
vi.mock('@accesslayer/auth-grant/read', () => ({
    isAuthGrantChallengeValidForDID: mocks.grant,
    isAuthGrantAssociatedWithProfile: mocks.isAuthGrantAssociatedWithProfile,
    getAuthGrantById: mocks.getAuthGrantById,
}));
vi.mock('@accesslayer/auth-grant/create', () => ({ createAuthGrant: mocks.createAuthGrant }));
vi.mock('@accesslayer/auth-grant/relationships/create', () => ({
    associateAuthGrantWithProfile: mocks.associateAuthGrantWithProfile,
}));
vi.mock('@accesslayer/auth-grant/update', () => ({ updateAuthGrant: mocks.updateAuthGrant }));
vi.mock('@cache/challenges', async importOriginal => ({
    ...(await importOriginal<typeof import('@cache/challenges')>()),
    isChallengeValidForDid: mocks.isChallengeValidForDid,
    invalidateChallengeForDid: mocks.invalidateChallengeForDid,
}));
vi.mock('@helpers/learnCard.helpers', () => ({
    getEmptyLearnCard: async () => ({ invoke: { verifyPresentation: mocks.verifyPresentation } }),
}));

import { createContext, didRoute, profileRoute, t, type Context } from './index';
import { profilesRouter } from './profiles';
import { boostsRouter } from './boosts';
import { authGrantsRouter } from './auth-grants';

const domain = 'network.example.com';
const manager: ProfileType = {
    profileId: 'manager',
    did: 'did:key:manager',
    displayName: 'Manager',
    shortBio: '',
    bio: '',
};
const target: ProfileType = {
    profileId: 'the-id',
    did: `did:web:${domain}:users:the-id`,
    displayName: 'District',
    shortBio: '',
    bio: '',
};
const inspectionRouter = t.router({
    context: didRoute.query(({ ctx }) => ctx.user),
    writeInbox: profileRoute.meta({ requiredScope: 'inbox:write' }).query(() => true),
    writeBoost: profileRoute.meta({ requiredScope: 'boosts:write' }).query(() => true),
});
const context = (overrides: Partial<Context> = {}): Context => ({
    domain,
    tenant: resolveTenantFromRequest({}),
    actAs: target.profileId,
    user: { did: manager.did, isChallengeValid: true, isHolderVerified: true, scope: '*:*' },
    ...overrides,
});

beforeEach(() => {
    vi.resetAllMocks();
    mocks.getProfileByDid.mockResolvedValue(manager);
    mocks.getProfileByProfileId.mockImplementation(async (id: string) =>
        id === target.profileId ? target : null
    );
    mocks.getProfilesThatManageAProfile.mockResolvedValue([manager]);
    mocks.verifyPresentation.mockResolvedValue({ warnings: [], errors: [], checks: ['JWS'] });
});

describe('act as a managed profile', () => {
    it.each([target.profileId, target.did])('accepts seed-auth delegation to %s', async actAs => {
        const ctx = context({ actAs });
        await expect(profilesRouter.createCaller(ctx).getProfile()).resolves.toMatchObject(target);
        await expect(inspectionRouter.createCaller(ctx).context()).resolves.toMatchObject({
            did: target.did,
            profile: target,
            onBehalfOf: manager.profileId,
            scope: '*:*',
        });
        expect(ctx.user?.did).toBe(manager.did);
        expect(mocks.getProfilesThatManageAProfile).toHaveBeenCalledWith(target.profileId);
    });

    it('rejects a profile the caller does not manage', async () => {
        mocks.getProfilesThatManageAProfile.mockResolvedValue([]);
        await expect(inspectionRouter.createCaller(context()).context()).rejects.toMatchObject({
            code: 'FORBIDDEN',
            message: 'You do not manage profile "the-id".',
        });
    });

    it('rejects an unknown profile', async () => {
        await expect(
            inspectionRouter.createCaller(context({ actAs: 'missing' })).context()
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it.each([
        'did:key:other',
        'did:web:elsewhere:users:the-id',
        `did:web:${domain}:manager:the-id`,
        `${target.did}:extra`,
    ])('rejects an unsupported DID: %s', async actAs => {
        await expect(
            inspectionRouter.createCaller(context({ actAs })).context()
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });

    it.each([
        [undefined, false],
        ['', false],
        ['*', true],
        ['other-id', false],
        ['the-id,other', true],
        [' other, the-id ', true],
    ] as const)('enforces token policy %s (allowed: %s)', async (actAs, allowed) => {
        mocks.grant.mockResolvedValue({ isChallengeValid: true, scope: 'inbox:write', actAs });
        const payload = Buffer.from(
            JSON.stringify({
                vp: { holder: manager.did },
                nonce: `${AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX}test`,
            })
        ).toString('base64url');
        const ctx = await createContext({
            req: {
                headers: new Map([
                    ['authorization', `Bearer e30.${payload}.signature`],
                    [ACT_AS_HEADER, target.profileId],
                ]),
            },
        });
        const caller = inspectionRouter.createCaller(ctx);
        if (!allowed) {
            await expect(caller.context()).rejects.toMatchObject({
                code: 'FORBIDDEN',
                message: 'This API token may not act as "the-id". Grant actAs on the token.',
            });
            return;
        }
        await expect(caller.context()).resolves.toMatchObject({
            profile: target,
            did: target.did,
            onBehalfOf: manager.profileId,
            scope: 'inbox:write',
            isAuthGrant: true,
            actAsPolicy: actAs,
        });
        await expect(caller.writeInbox()).resolves.toBe(true);
        await expect(caller.writeBoost()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    });

    it('leaves the authenticated identity unchanged without a header', async () => {
        const result = await inspectionRouter.createCaller(context({ actAs: undefined })).context();
        expect(result).toMatchObject({ profile: manager, did: manager.did, scope: '*:*' });
        expect(result.onBehalfOf).toBeUndefined();
    });

    it.each([ACT_AS_HEADER, ACT_AS_HEADER.toLowerCase(), ACT_AS_HEADER.toUpperCase()])(
        'reads header %s without resolving a profile in createContext',
        async name => {
            const ctx = await createContext({ req: { headers: new Map([[name, target.did]]) } });
            expect(ctx.actAs).toBe(target.did);
            expect(mocks.getProfileByProfileId).not.toHaveBeenCalled();
        }
    );
});

describe('act-as ordering', () => {
    it('does not resolve the target when the challenge is not verified', async () => {
        const ctx = context({ user: { did: manager.did, isChallengeValid: false, scope: '*:*' } });
        await expect(inspectionRouter.createCaller(ctx).context()).resolves.toMatchObject({
            did: manager.did,
        });
        expect(mocks.getProfileByProfileId).not.toHaveBeenCalled();
        expect(mocks.getProfilesThatManageAProfile).not.toHaveBeenCalled();
    });

    it('treats a blank header as no delegation', async () => {
        const ctx = context({ actAs: '   ' });
        await expect(inspectionRouter.createCaller(ctx).context()).resolves.toMatchObject({
            did: manager.did,
        });
        expect(mocks.getProfileByProfileId).not.toHaveBeenCalled();
    });
});

describe('auth grant actAs is immutable', () => {
    const grant = {
        id: 'grant-1',
        name: 'svc',
        challenge: `${AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX}test`,
        status: 'active',
        scope: 'inbox:write',
        createdAt: '2026-01-01T00:00:00.000Z',
        actAs: '*',
    };

    beforeEach(() => {
        mocks.isAuthGrantAssociatedWithProfile.mockResolvedValue(true);
        mocks.getAuthGrantById.mockResolvedValue(grant);
        mocks.updateAuthGrant.mockResolvedValue(true);
    });

    it.each([{ actAs: 'the-id' }, { actAs: '*' }, { scope: '*:*' }, { status: 'revoked' }])(
        'rejects %j with BAD_REQUEST instead of silently dropping it',
        async updates => {
            const caller = authGrantsRouter.createCaller(context({ actAs: undefined }));
            await expect(
                caller.updateAuthGrant({ id: grant.id, updates: updates as never })
            ).rejects.toMatchObject({
                code: 'BAD_REQUEST',
                message: expect.stringContaining('Cannot update id, scope, actAs'),
            });
            expect(mocks.updateAuthGrant).not.toHaveBeenCalled();
        }
    );

    it('rejects unknown keys', async () => {
        const caller = authGrantsRouter.createCaller(context({ actAs: undefined }));
        await expect(
            caller.updateAuthGrant({ id: grant.id, updates: { bogus: true } as never })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        expect(mocks.updateAuthGrant).not.toHaveBeenCalled();
    });

    it('still allows mutable fields', async () => {
        const caller = authGrantsRouter.createCaller(context({ actAs: undefined }));
        await expect(
            caller.updateAuthGrant({ id: grant.id, updates: { description: 'renamed' } })
        ).resolves.toBe(true);
        expect(mocks.updateAuthGrant).toHaveBeenCalledWith(grant, { description: 'renamed' });
    });
});

describe('recognition draft grant provisioning', () => {
    const templateScope = 'recognition:draft:6fef0474-c684-4b44-9f36-7b2ff21f8a8f';
    const otherTemplateScope = 'recognition:draft:f70c8e3a-2b86-4f2f-a06d-6966cd9628e4';
    const grantId = 'draft-grant-1';

    beforeEach(() => {
        mocks.createAuthGrant.mockResolvedValue({ id: grantId });
        mocks.associateAuthGrantWithProfile.mockResolvedValue(true);
    });

    it.each([templateScope, `${templateScope} ${otherTemplateScope}`])(
        'creates a grant for exact template scopes: %s',
        async scope => {
            mocks.isChallengeValidForDid.mockResolvedValue(true);
            const payload = Buffer.from(
                JSON.stringify({
                    iss: manager.did,
                    vp: { holder: manager.did },
                    nonce: 'sign-in-challenge',
                })
            ).toString('base64url');
            const ctx = await createContext({
                req: { headers: new Map([['authorization', `Bearer e30.${payload}.signature`]]) },
            });
            const caller = authGrantsRouter.createCaller(ctx);
            await expect(caller.addAuthGrant({ name: 'Scheduled drafts', scope })).resolves.toBe(
                grantId
            );
            expect(mocks.createAuthGrant).toHaveBeenCalledWith(
                expect.objectContaining({
                    name: 'Scheduled drafts',
                    scope,
                    status: 'active',
                    challenge: expect.stringMatching(/^auth-grant:recognition:draft:.+/),
                })
            );
            expect(mocks.associateAuthGrantWithProfile).toHaveBeenCalledWith(
                grantId,
                manager.profileId
            );
        }
    );

    it('requires the verified signer to match the holder for draft grant provisioning', async () => {
        mocks.isChallengeValidForDid.mockResolvedValue(true);
        const payload = Buffer.from(
            JSON.stringify({
                iss: 'did:key:different-signer',
                vp: { holder: manager.did },
                nonce: 'sign-in-challenge',
            })
        ).toString('base64url');
        const ctx = await createContext({
            req: { headers: new Map([['authorization', `Bearer e30.${payload}.signature`]]) },
        });
        const caller = authGrantsRouter.createCaller(ctx);

        await expect(
            caller.addAuthGrant({ name: 'Scheduled drafts', scope: templateScope })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect(mocks.createAuthGrant).not.toHaveBeenCalled();
    });

    it.each([
        'recognition:*',
        'recognition:draft',
        'recognition:draft:*',
        'recognition:draft:invalid-uuid',
        `${templateScope}:extra`,
        `${templateScope} boosts:write`,
        `*:* ${templateScope}`,
    ])('rejects an invalid or mixed scope: %s', async scope => {
        const caller = authGrantsRouter.createCaller(context({ actAs: undefined }));
        await expect(
            caller.addAuthGrant({ name: 'Scheduled drafts', scope })
        ).rejects.toMatchObject({
            code: 'BAD_REQUEST',
        });
        expect(mocks.createAuthGrant).not.toHaveBeenCalled();
        expect(mocks.associateAuthGrantWithProfile).not.toHaveBeenCalled();
    });

    it.each(['authGrants:write', '*:*'])(
        'allows ordinary grants but rejects draft provisioning from an API grant with %s',
        async scope => {
            const challenge = `${AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX}provisioner`;
            mocks.grant.mockResolvedValue({ isChallengeValid: true, scope });
            const payload = Buffer.from(
                JSON.stringify({ iss: manager.did, vp: { holder: manager.did }, nonce: challenge })
            ).toString('base64url');
            const ctx = await createContext({
                req: { headers: new Map([['authorization', `Bearer e30.${payload}.signature`]]) },
            });

            const caller = authGrantsRouter.createCaller(ctx);
            await expect(
                caller.addAuthGrant({ name: 'Scheduled drafts', scope: templateScope })
            ).rejects.toMatchObject({ code: 'FORBIDDEN' });
            expect(mocks.grant).toHaveBeenCalledWith(challenge, manager.did);
            expect(mocks.createAuthGrant).not.toHaveBeenCalled();

            await expect(
                caller.addAuthGrant({ name: 'Inbox', scope: 'inbox:write' })
            ).resolves.toBe(grantId);
        }
    );

    it('rejects a draft grant with an actAs policy', async () => {
        const caller = authGrantsRouter.createCaller(context({ actAs: undefined }));
        await expect(
            caller.addAuthGrant({ name: 'Scheduled drafts', scope: templateScope, actAs: '*' })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        expect(mocks.createAuthGrant).not.toHaveBeenCalled();
    });

    it('rejects provisioning while acting as a managed profile', async () => {
        const caller = authGrantsRouter.createCaller(context());
        await expect(
            caller.addAuthGrant({ name: 'Scheduled drafts', scope: templateScope })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect(mocks.getProfilesThatManageAProfile).toHaveBeenCalledWith(target.profileId);
        expect(mocks.createAuthGrant).not.toHaveBeenCalled();
    });

    it('still creates an ordinary grant with its standard challenge and actAs policy', async () => {
        const caller = authGrantsRouter.createCaller(context({ actAs: undefined }));
        await expect(
            caller.addAuthGrant({ name: 'Inbox', scope: 'inbox:write', actAs: target.profileId })
        ).resolves.toBe(grantId);
        expect(mocks.createAuthGrant).toHaveBeenCalledWith(
            expect.objectContaining({
                scope: 'inbox:write',
                actAs: target.profileId,
                challenge: expect.stringMatching(/^auth-grant:[0-9a-f-]+$/),
            })
        );
    });
});

describe('send denial diagnostics', () => {
    const router = t.router({
        boost: t.router({
            send: profileRoute.meta({ requiredScope: 'boosts:write' }).mutation(() => true),
        }),
    });

    it('accepts Map headers with a get key when creating context', async () => {
        const ctx = await createContext({
            req: { headers: new Map([['get', 'ordinary-header-value']]) },
        });
        expect(ctx.user).toBeUndefined();
    });

    it('records a scope denial with correlation and verified profile, without credentials', async () => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        try {
            const ctx = context({
                actAs: undefined,
                requestId: 'request-123',
                user: {
                    did: manager.did,
                    isChallengeValid: true,
                    isHolderVerified: true,
                    scope: 'boosts:read',
                },
            });
            await expect(router.createCaller(ctx).boost.send()).rejects.toMatchObject({
                code: 'UNAUTHORIZED',
            });
            expect(JSON.parse(info.mock.calls[0]![0] as string)).toMatchObject({
                event: 'send_denied',
                reason: 'missing_scope',
                requestId: 'request-123',
                profileId: 'manager',
                status: 401,
            });
        } finally {
            info.mockRestore();
        }
    });

    it('records a rejected act-as request once without logging the target', async () => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        try {
            mocks.getProfilesThatManageAProfile.mockResolvedValue([]);
            const ctx = context({ requestId: 'request-789' });
            await expect(router.createCaller(ctx).boost.send()).rejects.toMatchObject({
                code: 'FORBIDDEN',
            });
            expect(info).toHaveBeenCalledTimes(1);
            const event = JSON.parse(info.mock.calls[0]![0] as string);
            expect(event).toMatchObject({
                reason: 'act_as_denied',
                status: 403,
                requestId: 'request-789',
            });
            expect(JSON.stringify(event)).not.toContain(target.profileId);
        } finally {
            info.mockRestore();
        }
    });

    it('records a refused delegate request once without logging token data', async () => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        try {
            const ctx = context({ requestId: 'request-101', delegateRequest: {}, user: undefined });
            await expect(router.createCaller(ctx).boost.send()).rejects.toMatchObject({
                code: 'UNAUTHORIZED',
            });
            expect(info).toHaveBeenCalledTimes(1);
            const event = JSON.parse(info.mock.calls[0]![0] as string);
            expect(event).toMatchObject({
                reason: 'delegate_denied',
                status: 401,
                requestId: 'request-101',
            });
            expect(event).not.toHaveProperty('profileId');
        } finally {
            info.mockRestore();
        }
    });

    it.each([
        ['/trpc/other,boost.send?batch=1', true],
        ['/trpc/boost.send%2Cother?batch=1', true],
        ['/trpc/notboost.send,other?batch=1', false],
    ])(
        'records context failures only when the tRPC batch contains send: %s',
        async (url, logged) => {
            const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
            try {
                mocks.verifyPresentation.mockRejectedValue(new Error('sensitive-token'));
                const req = {
                    headers: new Map([['authorization', 'Bearer e30.e30.signature']]),
                    url,
                    lcRequestId: 'gateway-123',
                };
                await expect(createContext({ req })).rejects.toThrow();
                expect(info).toHaveBeenCalledTimes(logged ? 1 : 0);
                if (logged) {
                    const event = JSON.parse(info.mock.calls[0]![0] as string);
                    expect(event).toMatchObject({
                        reason: 'context_error',
                        requestId: 'gateway-123',
                    });
                    expect(JSON.stringify(event)).not.toContain('sensitive-token');
                    expect(JSON.stringify(event)).not.toContain(url);
                }
            } finally {
                info.mockRestore();
            }
        }
    );

    it('records invalid challenge without disclosing a profile', async () => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        const setUser = vi.spyOn(Sentry, 'setUser').mockImplementation(() => undefined);
        try {
            const ctx = context({
                actAs: undefined,
                requestId: 'request-456',
                user: {
                    did: manager.did,
                    isChallengeValid: false,
                    isHolderVerified: true,
                    scope: '*:*',
                },
            });
            await expect(router.createCaller(ctx).boost.send()).rejects.toMatchObject({
                code: 'UNAUTHORIZED',
            });
            const event = JSON.parse(info.mock.calls[0]![0] as string);
            expect(event).toMatchObject({
                reason: 'invalid_challenge',
                requestId: 'request-456',
                status: 401,
            });
            expect(event).not.toHaveProperty('profileId');
            expect(setUser).not.toHaveBeenCalled();
        } finally {
            setUser.mockRestore();
            info.mockRestore();
        }
    });
});

describe('send denial through OpenAPI Lambda adapter', () => {
    const router = t.router({ boost: boostsRouter });
    const handler = createOpenApiAwsLambdaHandler({ router, createContext });
    const makeEvent = (authorization?: string): APIGatewayProxyEventV2 => ({
        version: '2.0',
        routeKey: 'ANY /api/{trpc+}',
        rawPath: '/api/send',
        rawQueryString: '',
        headers: {
            'content-type': 'application/json',
            ...(authorization && { authorization }),
            'x-request-id': 'spoofed-id',
        },
        requestContext: {
            accountId: 'test',
            apiId: 'test',
            domainName: 'localhost',
            domainPrefix: 'test',
            requestId: 'gateway-123',
            routeKey: 'ANY /api/{trpc+}',
            stage: '$default',
            time: '',
            timeEpoch: 0,
            http: {
                method: 'POST',
                path: '/api/send',
                protocol: 'HTTP/1.1',
                sourceIp: '127.0.0.1',
                userAgent: 'test',
            },
        },
        pathParameters: { trpc: 'send' },
        isBase64Encoded: false,
        body: JSON.stringify({
            type: 'boost',
            recipient: 'recipient@example.test',
            templateUri: 'https://example.test/boost/one',
        }),
    });
    const token = (issuer = manager.did) => {
        const payload = Buffer.from(
            JSON.stringify({
                iss: issuer,
                vp: { holder: manager.did },
                nonce: `${AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX}test`,
            })
        ).toString('base64url');
        return `Bearer e30.${payload}.signature`;
    };

    it.each([
        [false, 'missing_bearer'],
        [true, 'template_permission_denied'],
    ])('handles an HTTP get header with authenticated=%s', async (authenticated, reason) => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        try {
            mocks.grant.mockResolvedValue({ isChallengeValid: true, scope: '*:*' });
            mocks.getBoostByUri.mockResolvedValue({ id: 'one' });
            mocks.canProfileIssueBoost.mockResolvedValue(false);
            const event = makeEvent(authenticated ? token() : undefined);
            event.headers.get = 'ordinary-header-value';
            const response = await handler(event, {} as never);
            expect(response.statusCode).toBe(401);
            expect(info).toHaveBeenCalledTimes(1);
            expect(JSON.parse(info.mock.calls[0]![0] as string)).toMatchObject({
                reason,
                requestId: 'gateway-123',
            });
        } finally {
            info.mockRestore();
        }
    });

    it.each([true, false])(
        'logs a template denial with profile ID only when holder verification is %s',
        async holderVerified => {
            const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
            try {
                mocks.grant.mockResolvedValue({ isChallengeValid: true, scope: '*:*' });
                mocks.getBoostByUri.mockResolvedValue({ id: 'one' });
                mocks.canProfileIssueBoost.mockResolvedValue(false);
                const issuer = holderVerified ? manager.did : 'did:key:another-issuer';
                const response = await handler(makeEvent(token(issuer)), {} as AWSContext);
                expect(response.statusCode, response.body).toBe(401);
                const event = info.mock.calls
                    .map(call => JSON.parse(String(call[0])))
                    .find(entry => entry.event === 'send_denied');
                expect(event).toMatchObject({
                    reason: 'template_permission_denied',
                    requestId: 'gateway-123',
                });
                if (holderVerified) expect(event.profileId).toBe(manager.profileId);
                else expect(event).not.toHaveProperty('profileId');
            } finally {
                info.mockRestore();
            }
        }
    );
    it.each([
        ['missing bearer', undefined, 'missing_bearer'],
        ['invalid bearer', 'invalid', 'invalid_presentation'],
        ['missing scope', 'read', 'missing_scope'],
        ['template permission', 'write', 'template_permission_denied'],
    ] as const)('correlates %s', async (_name, scope, reason) => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        try {
            if (scope === 'invalid')
                mocks.verifyPresentation.mockResolvedValue({
                    warnings: [],
                    errors: ['invalid'],
                    checks: [],
                });
            mocks.grant.mockResolvedValue({
                isChallengeValid: true,
                scope: scope === 'write' ? '*:*' : 'boosts:read',
            });
            mocks.getBoostByUri.mockResolvedValue({ id: 'one' });
            mocks.canProfileIssueBoost.mockResolvedValue(false);
            const response = await handler(
                makeEvent(scope ? token() : undefined),
                {} as AWSContext
            );
            expect(response.statusCode, response.body).toBe(401);
            expect(response.headers?.['X-Request-Id']).toBe('gateway-123');
            const event = info.mock.calls
                .map(call => {
                    try {
                        return JSON.parse(String(call[0]));
                    } catch {
                        return {};
                    }
                })
                .find(entry => entry.event === 'send_denied');
            expect(event).toMatchObject({ reason, requestId: 'gateway-123', status: 401 });
            expect(JSON.stringify(event)).not.toContain('recipient@example.test');
            expect(JSON.stringify(event)).not.toContain('spoofed-id');
            expect(JSON.stringify(event)).not.toContain('signature');
        } finally {
            info.mockRestore();
        }
    });
});
