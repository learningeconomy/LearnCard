import { resolveTenantFromRequest } from '@learncard/email-templates';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '@environment';
import {
    RECOGNITION_DRAFT_GRANT_PREFIX,
    RECOGNITION_SESSION_DESIGN_GRANT_PREFIX,
} from '../recognition/grants';
import type { RecognitionOAuthServer } from '../recognition/oauth/server';
import type { Context } from './index';
import { recognitionOAuthRouter } from './recognition-oauth';

const mocks = vi.hoisted(() => ({
    getAuthGrantById: vi.fn(),
    isAuthGrantAssociatedWithProfile: vi.fn(),
    getProfileByDid: vi.fn(),
    getProfileByProfileId: vi.fn(),
    getBoostById: vi.fn(),
    getClaimableRecognitionTemplate: vi.fn(),
    getPendingRequest: vi.fn(),
    completeConsent: vi.fn(),
    recordApproval: vi.fn(),
    getManagedServiceProfiles: vi.fn(),
}));

vi.mock('@accesslayer/auth-grant/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/auth-grant/read')>()),
    getAuthGrantById: mocks.getAuthGrantById,
    isAuthGrantAssociatedWithProfile: mocks.isAuthGrantAssociatedWithProfile,
}));
vi.mock('@accesslayer/profile/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/profile/read')>()),
    getProfileByDid: mocks.getProfileByDid,
    getProfileByProfileId: mocks.getProfileByProfileId,
}));
vi.mock('@accesslayer/profile/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/profile/relationships/read')>()),
    getManagedServiceProfiles: mocks.getManagedServiceProfiles,
}));
vi.mock('@accesslayer/boost/read', () => ({ getBoostById: mocks.getBoostById }));
vi.mock('@routes/recognition', () => ({
    getClaimableRecognitionTemplate: mocks.getClaimableRecognitionTemplate,
}));
vi.mock('@helpers/rateLimit.helpers', () => ({ enforceRateLimits: vi.fn() }));
vi.mock('../recognition/oauth/runtime', async importOriginal => ({
    ...(await importOriginal<typeof import('../recognition/oauth/runtime')>()),
    getRecognitionOAuthServer: () => ({
        getPendingRequest: mocks.getPendingRequest,
        completeConsent: mocks.completeConsent,
    }),
}));

const request = 'a'.repeat(43);
const clientId = 'https://chatgpt.com/oauth/client.json';
const redirectUrl = 'https://chatgpt.com/connector_platform_oauth_redirect';
const boostId = 'cf0e9db7-22e1-4f17-a933-3d4a031d61cd';
const otherBoostId = 'fd978fc6-579e-41ae-98f0-b8fe4db672c7';
const grantId = 'a576dde7-b6d1-46c5-879f-2639db2eefa3';
const grant = {
    id: grantId,
    status: 'active',
    scope: 'recognition:draft:' + boostId,
    challenge: RECOGNITION_DRAFT_GRANT_PREFIX + grantId,
};
const designGrantId = '2673dbf8-765f-4769-a287-67f6bd455c92';
const designGrant = {
    id: designGrantId,
    status: 'active',
    scope: 'recognition:session:design:learner:2',
    challenge: RECOGNITION_SESSION_DESIGN_GRANT_PREFIX + designGrantId,
};
const learner = { profileId: 'learner', did: 'did:key:z6MkAbc123' };
const unrelatedLearner = { profileId: 'another-learner', did: 'did:key:another-learner' };
const organization = {
    profileId: 'organization',
    did: 'did:key:organization',
    displayName: 'Dinosaur Museum',
    type: 'organization',
    isServiceProfile: true,
};
const pending = { clientId, clientName: 'ChatGPT' };
type PrepareDecision = Parameters<RecognitionOAuthServer['completeConsent']>[1];

const caller = (actor = learner, overrides: Partial<NonNullable<Context['user']>> = {}) =>
    recognitionOAuthRouter.createCaller({
        domain: 'example.com',
        tenant: resolveTenantFromRequest({}),
        user: {
            did: actor.did,
            isChallengeValid: true,
            isHolderVerified: true,
            scope: '*:*',
            ...overrides,
        },
    });

const getEnrollmentId = async (): Promise<string> => {
    const { sessionAward } = await caller().getConsent({ request });
    if (!sessionAward) throw new Error('Expected a session award enrollment');
    return sessionAward.enrollmentId;
};

describe('pilot session badge consent', () => {
    const originalSessionGrant = environment.RECOGNITION_SESSION_AWARD_GRANT_ID;

    beforeEach(() => {
        vi.resetAllMocks();
        vi.stubEnv('RECOGNITION_PILOT_SESSION_ORGANIZATION_PROFILE_ID', organization.profileId);
        vi.stubEnv('RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID', learner.profileId);
        vi.stubEnv('RECOGNITION_PILOT_SESSION_RECIPIENT_DID', learner.did);
        vi.stubEnv('RECOGNITION_PILOT_CLIENT_ID', clientId);
        vi.stubEnv('RECOGNITION_PILOT_BOOST_ID', boostId);
        environment.RECOGNITION_SESSION_AWARD_GRANT_ID = grantId;
        mocks.getProfileByDid.mockImplementation(async did =>
            [learner, unrelatedLearner].find(profile => profile.did === did)
        );
        mocks.getProfileByProfileId.mockResolvedValue(organization);
        mocks.getManagedServiceProfiles.mockResolvedValue([]);
        mocks.getAuthGrantById.mockResolvedValue(grant);
        mocks.isAuthGrantAssociatedWithProfile.mockResolvedValue(true);
        mocks.getBoostById.mockResolvedValue({ id: boostId });
        mocks.getClaimableRecognitionTemplate.mockResolvedValue({ name: 'Fossil Detective' });
        mocks.getPendingRequest.mockResolvedValue(pending);
        mocks.completeConsent.mockImplementation(async (_request, prepare: PrepareDecision) => {
            const decision = await prepare(await mocks.getPendingRequest());
            if (decision) {
                expect(decision.revoke).toBeUndefined();
                mocks.recordApproval(await decision.approve());
            }
            return { redirectUrl };
        });
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        environment.RECOGNITION_SESSION_AWARD_GRANT_ID = originalSessionGrant;
    });

    it('lets the enrolled learner authorize the existing provider grant explicitly', async () => {
        const enrolled = caller();
        const consent = await enrolled.getConsent({ request });
        expect(consent).toEqual({
            clientName: 'ChatGPT',
            actorProfileId: learner.profileId,
            personalSendAvailable: true,
            organizations: [],
            sessionAward: {
                enrollmentId: expect.stringMatching(/^[a-f0-9]{64}$/u),
                organizationName: 'Dinosaur Museum',
                badgeName: 'Fossil Detective',
            },
        });
        await expect(enrolled.decide({ request })).resolves.toEqual({ redirectUrl });
        expect(mocks.recordApproval).not.toHaveBeenCalled();
        await expect(
            enrolled.decide({ request, sessionAward: consent.sessionAward!.enrollmentId })
        ).resolves.toEqual({ redirectUrl });
        expect(mocks.recordApproval).toHaveBeenCalledExactlyOnceWith({
            subject: 'did:web:example.com:users:learner',
            grantId,
        });
        expect(mocks.isAuthGrantAssociatedWithProfile).toHaveBeenCalledWith(
            grantId,
            organization.profileId
        );
    });

    it('does not reveal or approve enrollment for another learner or client', async () => {
        const sessionAward = await getEnrollmentId();
        mocks.getAuthGrantById.mockClear();
        const unrelated = caller(unrelatedLearner);
        expect(await unrelated.getConsent({ request })).not.toHaveProperty('sessionAward');
        await expect(unrelated.decide({ request, sessionAward })).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        mocks.getPendingRequest.mockResolvedValue({
            ...pending,
            clientId: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
        });
        const wrongClient = caller();
        expect(await wrongClient.getConsent({ request })).not.toHaveProperty('sessionAward');
        await expect(wrongClient.decide({ request, sessionAward })).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        expect(mocks.getAuthGrantById).not.toHaveBeenCalled();
        expect(mocks.recordApproval).not.toHaveBeenCalled();
    });

    it('requires a verified holder and a distinct session consent choice', async () => {
        await expect(
            caller(learner, { isHolderVerified: false }).getConsent({ request })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        await expect(
            caller().decide({
                request,
                sessionAward: 'a'.repeat(64),
                selection: { organizationId: organization.profileId, boostId },
            })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        expect(mocks.recordApproval).not.toHaveBeenCalled();
    });

    it('denies session consent when the configured handle now has a different controller', async () => {
        const sessionAward = await getEnrollmentId();
        mocks.getProfileByDid.mockResolvedValue({
            ...unrelatedLearner,
            profileId: learner.profileId,
        });
        const reassigned = caller(unrelatedLearner);
        expect(await reassigned.getConsent({ request })).not.toHaveProperty('sessionAward');
        await expect(reassigned.decide({ request, sessionAward })).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        expect(mocks.recordApproval).not.toHaveBeenCalled();
    });

    it.each([
        { status: 'revoked' },
        { challenge: 'auth-grant:recognition-oauth-draft:example' },
        { expiresAt: '2001-01-01T00:00:00.000Z' },
        { scope: grant.scope + ' recognition:draft:' + otherBoostId },
    ])('rechecks grant eligibility when the learner consents (%j)', async invalidGrant => {
        const enrolled = caller();
        const sessionAward = await getEnrollmentId();
        mocks.getAuthGrantById.mockResolvedValue({ ...grant, ...invalidGrant });
        await expect(enrolled.decide({ request, sessionAward })).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        expect(mocks.recordApproval).not.toHaveBeenCalled();
    });

    it('requires a fresh consent choice after the displayed enrollment changes', async () => {
        const enrolled = caller();
        const staleEnrollmentId = await getEnrollmentId();
        mocks.getClaimableRecognitionTemplate.mockResolvedValue({ name: 'Track Detective' });

        await expect(
            enrolled.decide({ request, sessionAward: staleEnrollmentId })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect(mocks.recordApproval).not.toHaveBeenCalled();

        const sessionAward = await getEnrollmentId();
        expect(sessionAward).not.toBe(staleEnrollmentId);
        await expect(enrolled.decide({ request, sessionAward })).resolves.toEqual({
            redirectUrl,
        });
        expect(mocks.recordApproval).toHaveBeenCalledOnce();
    });

    describe('session badge design consent', () => {
        let currentDesignGrant: typeof designGrant;
        const originalDesignEnvironment = {
            DOMAIN_NAME: environment.DOMAIN_NAME,
            LAMBDA_STAGE: environment.LAMBDA_STAGE,
            RECOGNITION_SESSION_DESIGN_GRANT_ID: environment.RECOGNITION_SESSION_DESIGN_GRANT_ID,
            RECOGNITION_SESSION_DESIGN_RECIPIENT_DID:
                environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID,
        };

        beforeEach(() => {
            currentDesignGrant = designGrant;
            environment.DOMAIN_NAME = 'localhost%3A3000';
            environment.LAMBDA_STAGE = undefined;
            environment.RECOGNITION_SESSION_DESIGN_GRANT_ID = designGrantId;
            environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID = learner.did;
            mocks.getAuthGrantById.mockImplementation(async id => {
                if (id === designGrantId) return currentDesignGrant;
                if (id === grantId) return grant;
                return undefined;
            });
            mocks.getProfileByProfileId.mockImplementation(async profileId =>
                [organization, learner].find(profile => profile.profileId === profileId)
            );
        });

        afterEach(() => {
            Object.assign(environment, originalDesignEnvironment);
        });

        it('requires explicit consent and binds the design grant to the learner controller', async () => {
            const enrolled = caller();
            const { sessionDesign } = await enrolled.getConsent({ request });
            expect(sessionDesign).toEqual({
                enrollmentId: expect.stringMatching(/^[a-f0-9]{64}$/u),
                organizationName: organization.displayName,
                weeklyLimit: 2,
            });

            await expect(enrolled.decide({ request })).resolves.toEqual({ redirectUrl });
            expect(mocks.recordApproval).not.toHaveBeenCalled();
            await expect(
                enrolled.decide({ request, sessionDesign: sessionDesign!.enrollmentId })
            ).resolves.toEqual({ redirectUrl });
            expect(mocks.recordApproval).toHaveBeenCalledExactlyOnceWith({
                subject: learner.did,
                grantId: designGrantId,
            });
        });

        it('rejects the consent choice after the provider changes the displayed weekly limit', async () => {
            const enrolled = caller();
            const { sessionDesign } = await enrolled.getConsent({ request });
            currentDesignGrant = {
                ...designGrant,
                scope: 'recognition:session:design:learner:1',
            };

            await expect(
                enrolled.decide({ request, sessionDesign: sessionDesign!.enrollmentId })
            ).rejects.toMatchObject({ code: 'FORBIDDEN' });
            expect(mocks.recordApproval).not.toHaveBeenCalled();
        });
    });
});
