import { resolveTenantFromRequest } from '@learncard/email-templates';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RecognitionOAuthServer } from '../recognition/oauth/server';
import type { Context } from './index';
import { recognitionOAuthRouter } from './recognition-oauth';

const mocks = vi.hoisted(() => ({
    getProfileByDid: vi.fn(),
    getManagedServiceProfiles: vi.fn(),
    getPendingRequest: vi.fn(),
    completeConsent: vi.fn(),
    recordApproval: vi.fn(),
    createRecognitionConnection: vi.fn(),
}));

vi.mock('@accesslayer/profile/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/profile/read')>()),
    getProfileByDid: mocks.getProfileByDid,
}));
vi.mock('@accesslayer/profile/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/profile/relationships/read')>()),
    getManagedServiceProfiles: mocks.getManagedServiceProfiles,
}));
vi.mock('@helpers/rateLimit.helpers', () => ({ enforceRateLimits: vi.fn() }));
vi.mock('../recognition/oauth/bindings', async importOriginal => ({
    ...(await importOriginal<typeof import('../recognition/oauth/bindings')>()),
    createRecognitionConnection: mocks.createRecognitionConnection,
}));
vi.mock('../recognition/oauth/runtime', async importOriginal => ({
    ...(await importOriginal<typeof import('../recognition/oauth/runtime')>()),
    getRecognitionOAuthServer: () => ({
        getPendingRequest: mocks.getPendingRequest,
        completeConsent: mocks.completeConsent,
    }),
}));

const request = 'a'.repeat(43);
const redirectUrl = 'https://chatgpt.com/connector_platform_oauth_redirect';
const person = { profileId: 'taylor', did: 'did:key:z6MkTay1R', displayName: 'Taylor' };
const pending = { clientId: 'https://chatgpt.com/oauth/client.json', clientName: 'ChatGPT' };
type PrepareDecision = Parameters<RecognitionOAuthServer['completeConsent']>[1];

const caller = (overrides: Partial<NonNullable<Context['user']>> = {}) =>
    recognitionOAuthRouter.createCaller({
        domain: 'example.com',
        tenant: resolveTenantFromRequest({}),
        user: {
            did: person.did,
            isChallengeValid: true,
            isHolderVerified: true,
            scope: '*:*',
            ...overrides,
        },
    });

describe('Recognition personal send consent', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.getProfileByDid.mockResolvedValue(person);
        mocks.getManagedServiceProfiles.mockResolvedValue([]);
        mocks.getPendingRequest.mockResolvedValue(pending);
        mocks.completeConsent.mockImplementation(async (_request, prepare: PrepareDecision) => {
            const decision = await prepare(await mocks.getPendingRequest());
            if (decision) mocks.recordApproval(await decision.approve());
            return { redirectUrl };
        });
    });

    it('authorizes a personal preview tied to the holder without creating an organization grant', async () => {
        const client = caller();
        expect(await client.getConsent({ request })).toMatchObject({
            actorProfileId: person.profileId,
            personalSendAvailable: true,
        });
        await expect(client.decide({ request })).resolves.toEqual({ redirectUrl });
        expect(mocks.recordApproval).not.toHaveBeenCalled();

        await expect(client.decide({ request, personalSend: true })).resolves.toEqual({
            redirectUrl,
        });
        expect(mocks.recordApproval).toHaveBeenCalledExactlyOnceWith({
            subject: person.did,
            grantId: expect.stringMatching(
                /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
            ),
            personalProfileId: person.profileId,
        });
        expect(mocks.createRecognitionConnection).not.toHaveBeenCalled();
    });

    it.each([
        {
            selection: {
                organizationId: 'engineering',
                boostId: '4f7d4d07-951e-4348-8d99-c487f44cd357',
            },
        },
        { sessionAward: 'b'.repeat(64) },
        { sessionDesign: 'c'.repeat(64) },
    ])('requires an exclusive personal sending choice (%j)', async other => {
        await expect(
            caller().decide({
                request,
                personalSend: true,
                ...other,
            })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        expect(mocks.completeConsent).not.toHaveBeenCalled();
    });

    it.each([
        { isServiceProfile: true },
        { type: 'organization' },
        { type: 'child' },
        { profileId: 'sample-taylor' },
        { profileId: 'taylor@example.com' },
        { did: 'did:key:another-controller' },
    ])('neither offers nor authorizes personal sending for %j', async changes => {
        mocks.getProfileByDid.mockResolvedValue({ ...person, ...changes });
        const client = caller();
        expect(await client.getConsent({ request })).not.toHaveProperty('personalSendAvailable');
        await expect(client.decide({ request, personalSend: true })).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        expect(mocks.completeConsent).not.toHaveBeenCalled();
    });

    it.each([{ isHolderVerified: false }, { isAuthGrant: true }, { onBehalfOf: 'engineering' }])(
        'requires a directly authenticated, verified holder (%j)',
        async overrides => {
            await expect(
                caller(overrides).decide({ request, personalSend: true })
            ).rejects.toMatchObject({ code: 'FORBIDDEN' });
            expect(mocks.completeConsent).not.toHaveBeenCalled();
        }
    );
});
