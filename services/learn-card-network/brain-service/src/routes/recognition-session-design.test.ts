import { resolveTenantFromRequest } from '@learncard/email-templates';
import Redis from 'ioredis-mock';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '@environment';
import { t } from '@routes';
import { getRecognitionTemplateDigest } from '../recognition/approvals';
import {
    getRecognitionSessionDesignScope,
    getStagingOptInSessionDesignScope,
    RECOGNITION_SESSION_DESIGN_GRANT_PREFIX,
    RECOGNITION_STAGING_OPT_IN_SESSION_DESIGN_GRANT_PREFIX,
} from '../recognition/grants';
import type { Context } from './index';
import { recognitionSessionDesignProcedures } from './recognition-session-design';

const mocks = vi.hoisted(() => ({
    getAuthGrantById: vi.fn(),
    isAuthGrantAssociatedWithProfile: vi.fn(),
    getProfileByProfileId: vi.fn(),
    getProfileByDid: vi.fn(),
    getPrimarySigningAuthorityForUser: vi.fn(),
    getSigningAuthorityForUserByName: vi.fn(),
    getBoostById: vi.fn(),
    isBoostViewableByClaimLink: vi.fn(),
    createSessionDesignBoost: vi.fn(),
    getRecognitionApproval: vi.fn(),
    saveRecognitionApproval: vi.fn(),
    evalReservation: vi.fn(),
}));

vi.mock('@accesslayer/auth-grant/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/auth-grant/read')>()),
    getAuthGrantById: mocks.getAuthGrantById,
    isAuthGrantAssociatedWithProfile: mocks.isAuthGrantAssociatedWithProfile,
}));
vi.mock('@accesslayer/profile/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/profile/read')>()),
    getProfileByProfileId: mocks.getProfileByProfileId,
    getProfileByDid: mocks.getProfileByDid,
}));
vi.mock('@accesslayer/signing-authority/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/signing-authority/relationships/read')>()),
    getPrimarySigningAuthorityForUser: mocks.getPrimarySigningAuthorityForUser,
    getSigningAuthorityForUserByName: mocks.getSigningAuthorityForUserByName,
}));
vi.mock('@accesslayer/boost/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/boost/read')>()),
    getBoostById: mocks.getBoostById,
}));
vi.mock('@helpers/boost.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/boost.helpers')>()),
    isBoostViewableByClaimLink: mocks.isBoostViewableByClaimLink,
}));
vi.mock('@accesslayer/boost/recognition-session', () => ({
    createSessionDesignBoost: mocks.createSessionDesignBoost,
}));
vi.mock('../recognition/approvals', async importOriginal => ({
    ...(await importOriginal<typeof import('../recognition/approvals')>()),
    getRecognitionApproval: mocks.getRecognitionApproval,
    saveRecognitionApproval: mocks.saveRecognitionApproval,
}));
vi.mock('@cache', async importOriginal => ({
    ...(await importOriginal<typeof import('@cache')>()),
    default: { redis: { eval: mocks.evalReservation } },
}));

const provider = {
    profileId: 'museum',
    did: 'did:key:provider',
    type: 'organization',
    isServiceProfile: true,
};
const learner = { profileId: 'learner', did: 'did:key:learner' };
const grantId = 'd50f550e-88eb-43ee-b95b-56972ddac8ba';
const draftGrantId = '34d690bd-4646-40d5-beee-6111bd02de82';
const activeGrant = {
    id: grantId,
    challenge: RECOGNITION_SESSION_DESIGN_GRANT_PREFIX + 'nonce',
    scope: 'recognition:session:design:learner:2',
    status: 'active',
};
const optInGrant = {
    ...activeGrant,
    challenge: RECOGNITION_STAGING_OPT_IN_SESSION_DESIGN_GRANT_PREFIX + 'nonce',
    scope: 'recognition:session:design:staging-opt-in:1:2',
};
const input = {
    assessmentId: '94ccd619-75ae-412f-a68e-eaa937c2a83e',
    assessmentEvidence:
        'The learner proposed two explanations and identified a clue that could resolve them.',
    template: {
        name: 'Sky Sleuth',
        description: 'Compare evidence for different explanations of a surprising sight.',
        criteria: {
            narrative: 'Explain competing explanations and identify a useful new observation.',
        },
    },
};
const storedBoost = { status: 'LIVE', boost: '{"name":"Sky Sleuth"}' };
const signer = {
    signingAuthority: { endpoint: 'https://signer.example' },
    relationship: { name: 'provider', did: 'did:key:signer' },
};

const router = t.router(recognitionSessionDesignProcedures);
const caller = (overrides: Partial<Context> = {}) =>
    router.createCaller({
        domain: 'localhost%3A3000',
        tenant: resolveTenantFromRequest({}),
        recognitionSessionDesignGrant: { id: grantId, profileId: provider.profileId },
        ...overrides,
    });

describe('session badge design', () => {
    let savedReservation: string | undefined;
    const original = {
        DOMAIN_NAME: environment.DOMAIN_NAME,
        LAMBDA_STAGE: environment.LAMBDA_STAGE,
        RECOGNITION_SESSION_DESIGN_GRANT_ID: environment.RECOGNITION_SESSION_DESIGN_GRANT_ID,
        RECOGNITION_SESSION_DESIGN_RECIPIENT_DID:
            environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID,
    };

    beforeEach(() => {
        vi.resetAllMocks();
        savedReservation = undefined;
        environment.DOMAIN_NAME = 'localhost%3A3000';
        environment.LAMBDA_STAGE = undefined;
        environment.RECOGNITION_SESSION_DESIGN_GRANT_ID = grantId;
        environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID = learner.did;
        vi.stubEnv('RECOGNITION_PILOT_SESSION_ORGANIZATION_PROFILE_ID', provider.profileId);
        vi.stubEnv('RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID', learner.profileId);
        mocks.getAuthGrantById.mockResolvedValue(activeGrant);
        mocks.isAuthGrantAssociatedWithProfile.mockResolvedValue(true);
        mocks.getProfileByProfileId.mockImplementation(async id =>
            [provider, learner].find(profile => profile.profileId === id)
        );
        mocks.getPrimarySigningAuthorityForUser.mockResolvedValue(signer);
        mocks.getSigningAuthorityForUserByName.mockResolvedValue(signer);
        mocks.getBoostById.mockResolvedValue(storedBoost);
        mocks.isBoostViewableByClaimLink.mockResolvedValue(true);
        mocks.getRecognitionApproval.mockResolvedValue(null);
        mocks.createSessionDesignBoost.mockResolvedValue({
            digest: getRecognitionTemplateDigest(storedBoost.boost),
            name: 'Sky Sleuth',
        });
        mocks.evalReservation.mockImplementation(async (...args) => {
            if (savedReservation === undefined && args[8] === 0) return 0;
            savedReservation ??= args[6];
            return savedReservation;
        });
        mocks.saveRecognitionApproval.mockImplementation(async approval => ({
            ...approval,
            challenge: 'recognition-v1.secret',
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }));
    });

    afterEach(() => {
        Object.assign(environment, original);
        vi.unstubAllEnvs();
    });

    it.each([
        'recognition:session:design:learner:0',
        'recognition:session:design:learner:6',
        'recognition:session:design:learner:02',
        'recognition:session:design:learner:2 recognition:author',
        'recognition:session:design:learner:2\n',
    ])('rejects a malformed or broadened scope %j', scope => {
        expect(getRecognitionSessionDesignScope(scope)).toBeUndefined();
    });

    it.each([
        'recognition:session:design:staging-opt-in:0:1',
        'recognition:session:design:staging-opt-in:6:50',
        'recognition:session:design:staging-opt-in:1:51',
        'recognition:session:design:staging-opt-in:1:02',
        'recognition:session:design:staging-opt-in:1:2 recognition:author',
        'recognition:session:design:staging-opt-in:1:2\n',
    ])('rejects invalid staging opt-in limits or mixed scopes %j', scope => {
        expect(getStagingOptInSessionDesignScope(scope)).toBeUndefined();
    });

    it('binds staging opt-in offers and retries to each signed-in learner and enforces both caps', async () => {
        vi.stubEnv('RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID', '');
        environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID = undefined;
        mocks.getAuthGrantById.mockResolvedValue(optInGrant);
        const secondLearner = { profileId: 'second', did: 'did:key:second' };
        const thirdLearner = { profileId: 'third', did: 'did:key:third' };
        mocks.getProfileByDid.mockImplementation(async did =>
            [learner, secondLearner, thirdLearner].find(profile => profile.did === did)
        );

        const redis = new Redis({ host: 'recognition-session-design-test' });
        try {
            mocks.evalReservation.mockImplementation((script, numKeys, ...args) =>
                redis.eval(script, numKeys, ...args)
            );
            mocks.getRecognitionApproval.mockImplementation(async draftId => {
                const approvals = await Promise.all(
                    mocks.saveRecognitionApproval.mock.results.map(result => result.value)
                );
                return approvals.find(approval => approval.draftId === draftId);
            });
            const onBehalfOfLearner = (learnerDid: string) =>
                caller({
                    recognitionSessionDesignGrant: {
                        id: grantId,
                        profileId: provider.profileId,
                        learnerDid,
                    },
                });

            await expect(caller().getSessionDesignGrantBinding()).rejects.toMatchObject({
                code: 'UNAUTHORIZED',
            });
            await expect(
                onBehalfOfLearner(learner.did).getSessionDesignGrantBinding()
            ).resolves.toEqual({ grantId, subject: learner.did });
            const [first, second] = await Promise.all([
                onBehalfOfLearner(learner.did).createAndOfferSessionBadge(input),
                onBehalfOfLearner(secondLearner.did).createAndOfferSessionBadge(input),
            ]);
            expect(first.draftId).not.toBe(second.draftId);

            await expect(
                onBehalfOfLearner(learner.did).createAndOfferSessionBadge({
                    ...input,
                    assessmentId: '93b87ec3-4fdc-4108-b2f8-adde86349498',
                })
            ).rejects.toMatchObject({
                code: 'TOO_MANY_REQUESTS',
                message: 'This account has reached its weekly session badge limit.',
            });
            await expect(
                onBehalfOfLearner(thirdLearner.did).createAndOfferSessionBadge(input)
            ).rejects.toMatchObject({
                code: 'TOO_MANY_REQUESTS',
                message: 'This provider has reached its weekly session badge limit.',
            });
            await expect(
                onBehalfOfLearner(learner.did).createAndOfferSessionBadge(input)
            ).resolves.toEqual(first);
            expect(mocks.saveRecognitionApproval).toHaveBeenCalledTimes(2);
            expect(mocks.saveRecognitionApproval).toHaveBeenCalledWith(
                expect.objectContaining({ draftId: first.draftId, recipientDid: learner.did })
            );
            expect(mocks.saveRecognitionApproval).toHaveBeenCalledWith(
                expect.objectContaining({
                    draftId: second.draftId,
                    recipientDid: secondLearner.did,
                })
            );
        } finally {
            await redis.flushdb();
            redis.disconnect();
        }
    });

    it('starts the open learner limit independently of usage under the fixed pilot', async () => {
        const redis = new Redis({ host: 'recognition-session-design-open-limit-test' });
        try {
            mocks.evalReservation.mockImplementation((script, numKeys, ...args) =>
                redis.eval(script, numKeys, ...args)
            );
            const fixedOffer = await caller().createAndOfferSessionBadge(input);
            const openGrantId = '50aa63c9-a357-488e-bfa4-d0de30500027';
            environment.RECOGNITION_SESSION_DESIGN_GRANT_ID = openGrantId;
            mocks.getAuthGrantById.mockResolvedValue({ ...optInGrant, id: openGrantId });
            mocks.getProfileByDid.mockResolvedValue(learner);
            const openConnection = caller({
                recognitionSessionDesignGrant: {
                    id: openGrantId,
                    profileId: provider.profileId,
                    learnerDid: learner.did,
                },
            });

            const openOffer = await openConnection.createAndOfferSessionBadge(input);
            expect(openOffer.draftId).not.toBe(fixedOffer.draftId);
            await expect(
                openConnection.createAndOfferSessionBadge({
                    ...input,
                    assessmentId: '93b87ec3-4fdc-4108-b2f8-adde86349498',
                })
            ).rejects.toMatchObject({
                code: 'TOO_MANY_REQUESTS',
                message: 'This account has reached its weekly session badge limit.',
            });
        } finally {
            await redis.flushdb();
            redis.disconnect();
        }
    });

    it('keeps opt-in grants scoped to a live provider authorization and a verified staging learner', async () => {
        const connection = caller({
            recognitionSessionDesignGrant: {
                id: grantId,
                profileId: provider.profileId,
                learnerDid: learner.did,
            },
        });
        mocks.getProfileByDid.mockResolvedValue(learner);
        await expect(connection.getSessionDesignGrantBinding()).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        mocks.getAuthGrantById.mockResolvedValue(optInGrant);
        await expect(caller().getSessionDesignGrantBinding()).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        mocks.getProfileByDid.mockResolvedValue(null);
        await expect(connection.getSessionDesignGrantBinding()).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        mocks.getProfileByDid.mockResolvedValue({ ...learner, isServiceProfile: true });
        await expect(connection.getSessionDesignGrantBinding()).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        mocks.getProfileByDid.mockResolvedValue(learner);
        mocks.getAuthGrantById.mockResolvedValue({ ...optInGrant, status: 'revoked' });
        await expect(connection.getSessionDesignGrantBinding()).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        mocks.getAuthGrantById.mockResolvedValue(optInGrant);
        environment.LAMBDA_STAGE = 'production';
        await expect(connection.getSessionDesignGrantBinding()).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        expect(mocks.evalReservation).not.toHaveBeenCalled();
    });

    it('creates one claim for the exact verified recipient without exposing the claim secret', async () => {
        const receipt = await caller().createAndOfferSessionBadge(input);

        expect(receipt).toEqual({
            draftId: expect.stringMatching(/^[a-f0-9-]{36}$/u),
            badgeName: 'Sky Sleuth',
            expiresAt: expect.any(String),
        });
        expect(mocks.createSessionDesignBoost).toHaveBeenCalledWith(
            expect.objectContaining({ provider, recipient: learner, weeklyLimit: 2 }),
            expect.objectContaining({ draftId: receipt.draftId }),
            'localhost%3A3000',
            expect.objectContaining({
                description: expect.stringContaining('Assessed by an AI agent'),
            }),
            'Sky Sleuth'
        );
        expect(mocks.saveRecognitionApproval).toHaveBeenCalledWith(
            expect.objectContaining({
                issuerDid: provider.did,
                recipientDid: learner.did,
                evidenceRefs: [input.assessmentEvidence],
                assessmentSource: 'ai-session-design',
            })
        );

        const existing = await mocks.saveRecognitionApproval.mock.results[0]?.value;
        mocks.getRecognitionApproval.mockResolvedValue(existing);
        await expect(caller().createAndOfferSessionBadge(input)).resolves.toEqual(receipt);
        expect(mocks.createSessionDesignBoost).toHaveBeenCalledTimes(1);
    });

    it('does not report an older offer as ready when its signer or template is no longer valid', async () => {
        await caller().createAndOfferSessionBadge(input);
        const existing = await mocks.saveRecognitionApproval.mock.results[0]?.value;
        mocks.getRecognitionApproval.mockResolvedValue(existing);
        mocks.getSigningAuthorityForUserByName.mockResolvedValue(null);
        await expect(caller().createAndOfferSessionBadge(input)).rejects.toMatchObject({
            code: 'CONFLICT',
        });

        mocks.getSigningAuthorityForUserByName.mockResolvedValue(signer);
        mocks.getBoostById.mockResolvedValue({ ...storedBoost, boost: '{"name":"Changed badge"}' });
        await expect(caller().createAndOfferSessionBadge(input)).rejects.toMatchObject({
            code: 'CONFLICT',
        });
        expect(mocks.saveRecognitionApproval).toHaveBeenCalledTimes(1);
    });

    it('returns the saved offer using its registered signer when no signer is currently primary', async () => {
        const receipt = await caller().createAndOfferSessionBadge(input);
        const existing = await mocks.saveRecognitionApproval.mock.results[0]?.value;
        mocks.getRecognitionApproval.mockResolvedValue(existing);
        mocks.getPrimarySigningAuthorityForUser.mockResolvedValue(undefined);

        await expect(caller().createAndOfferSessionBadge(input)).resolves.toEqual(receipt);
        expect(mocks.evalReservation.mock.lastCall?.[8]).toBe(0);
        expect(mocks.createSessionDesignBoost).toHaveBeenCalledTimes(1);
        expect(mocks.saveRecognitionApproval).toHaveBeenCalledTimes(1);
    });

    it('does not allocate a new offer or spend quota when no signer is primary', async () => {
        mocks.getPrimarySigningAuthorityForUser.mockResolvedValue(undefined);

        await expect(caller().createAndOfferSessionBadge(input)).rejects.toMatchObject({
            code: 'NOT_FOUND',
        });
        expect(mocks.evalReservation.mock.lastCall?.[8]).toBe(0);
        expect(savedReservation).toBeUndefined();
        expect(mocks.createSessionDesignBoost).not.toHaveBeenCalled();
        expect(mocks.saveRecognitionApproval).not.toHaveBeenCalled();
    });

    it.each([
        ['evidence', { assessmentEvidence: 'Different evidence for the same assessment.' }],
        ['badge title', { template: { ...input.template, name: 'Observation Explorer' } }],
        [
            'badge description',
            { template: { ...input.template, description: 'Compare observations.' } },
        ],
        [
            'criteria narrative',
            {
                template: {
                    ...input.template,
                    criteria: { narrative: 'Name one follow-up observation.' },
                },
            },
        ],
    ])('rejects changed %s for a saved assessment', async (_field, changes) => {
        await caller().createAndOfferSessionBadge(input);
        mocks.getRecognitionApproval.mockResolvedValue(
            await mocks.saveRecognitionApproval.mock.results[0]?.value
        );

        await expect(
            caller().createAndOfferSessionBadge({ ...input, ...changes })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        expect(mocks.createSessionDesignBoost).toHaveBeenCalledTimes(1);
        expect(mocks.saveRecognitionApproval).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['artwork', { image: 'https://badges.example/sky-sleuth.png' }],
        [
            'criteria reference',
            { criteria: { ...input.template.criteria, id: 'urn:criteria:sky-sleuth' } },
        ],
        [
            'alignment',
            { alignment: [{ targetName: 'Evidence reasoning', targetUrl: 'urn:skill:evidence' }] },
        ],
        ['CTID', { ctid: 'ce-01234567-89ab-cdef-0123-456789abcdef' }],
    ])(
        'rejects unsupported %s on a retry before reading the reservation',
        async (_field, changes) => {
            await caller().createAndOfferSessionBadge(input);
            mocks.getRecognitionApproval.mockResolvedValue(
                await mocks.saveRecognitionApproval.mock.results[0]?.value
            );

            await expect(
                caller().createAndOfferSessionBadge({
                    ...input,
                    template: { ...input.template, ...changes },
                })
            ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
            expect(mocks.evalReservation).toHaveBeenCalledTimes(1);
            expect(mocks.createSessionDesignBoost).toHaveBeenCalledTimes(1);
            expect(mocks.saveRecognitionApproval).toHaveBeenCalledTimes(1);
        }
    );

    it('stops before graph writes when the provider has spent its weekly quota', async () => {
        mocks.evalReservation.mockResolvedValue(-1);
        await expect(caller().createAndOfferSessionBadge(input)).rejects.toMatchObject({
            code: 'TOO_MANY_REQUESTS',
        });
        expect(mocks.createSessionDesignBoost).not.toHaveBeenCalled();
        expect(mocks.saveRecognitionApproval).not.toHaveBeenCalled();
    });

    it('denies ordinary draft and author contexts even when a design pilot is configured', async () => {
        const ordinary = caller({
            recognitionSessionDesignGrant: undefined,
            recognitionDraftGrant: {
                id: draftGrantId,
                profileId: provider.profileId,
                templateIds: new Set(),
            },
            recognitionAuthorGrant: { id: draftGrantId, profileId: provider.profileId },
        });
        await expect(ordinary.createAndOfferSessionBadge(input)).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        expect(mocks.evalReservation).not.toHaveBeenCalled();
    });

    it('denies a rotated learner DID or a revoked provider grant', async () => {
        await expect(caller().getSessionDesignGrantBinding()).resolves.toEqual({
            grantId: activeGrant.id,
            subject: learner.did,
        });
        environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID = 'did:key:other';
        await expect(caller().getSessionDesignGrantBinding()).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID = learner.did;
        mocks.getAuthGrantById.mockResolvedValue({ ...activeGrant, status: 'revoked' });
        await expect(caller().getSessionDesignGrantBinding()).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
    });
});
