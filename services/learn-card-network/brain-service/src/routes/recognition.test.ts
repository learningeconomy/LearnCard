import { createHash, randomUUID } from 'node:crypto';
import Redis from 'ioredis-mock';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    ACT_AS_HEADER,
    RECOGNITION_AUTHOR_GRANT_HEADER,
    RECOGNITION_DRAFT_GRANT_HEADER,
} from '@learncard/types';

const mocks = vi.hoisted(() => ({
    verifyPresentation: vi.fn(),
    findGrant: vi.fn(),
    findGrantById: vi.fn(),
    ownsGrant: vi.fn(),
    findSigningAuthority: vi.fn(),
    readApproval: vi.fn(),
    saveApproval: vi.fn(),
    findProfileByDid: vi.fn(),
    findProfileById: vi.fn(),
    findBoost: vi.fn(),
    findBoosts: vi.fn(),
    createBoost: vi.fn(),
    findBoostOwner: vi.fn(),
    canIssueBoost: vi.fn(),
    getPrimarySigningAuthority: vi.fn(),
    countDraft: vi.fn(),
    storeDraft: vi.fn(),
}));

vi.mock('@helpers/learnCard.helpers', () => ({
    getEmptyLearnCard: async () => ({ invoke: { verifyPresentation: mocks.verifyPresentation } }),
}));
vi.mock('@accesslayer/auth-grant/read', () => ({
    isAuthGrantChallengeValidForDID: mocks.findGrant,
    getAuthGrantById: mocks.findGrantById,
    isAuthGrantAssociatedWithProfile: mocks.ownsGrant,
}));
vi.mock('@accesslayer/profile/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/profile/read')>()),
    getProfileByDid: mocks.findProfileByDid,
    getProfileByProfileId: mocks.findProfileById,
}));
vi.mock('@accesslayer/boost/create', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/boost/create')>()),
    createBoost: mocks.createBoost,
}));
vi.mock('@accesslayer/boost/read', () => ({
    getBoostById: mocks.findBoost,
    getBoostsByIds: mocks.findBoosts,
}));
vi.mock('@accesslayer/boost/relationships/read', () => ({
    getBoostOwner: mocks.findBoostOwner,
    canProfileIssueBoost: mocks.canIssueBoost,
}));
vi.mock('@accesslayer/recognition-approval-audit', () => ({
    recordAutomaticRecognitionApproval: vi.fn(),
}));
vi.mock('@accesslayer/signing-authority/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/signing-authority/relationships/read')>()),
    getPrimarySigningAuthorityForUser: mocks.getPrimarySigningAuthority,
    getSigningAuthorityForUserByName: mocks.findSigningAuthority,
}));
vi.mock('src/recognition/approvals', async importOriginal => ({
    ...(await importOriginal<typeof import('src/recognition/approvals')>()),
    getRecognitionApproval: mocks.readApproval,
    saveRecognitionApproval: mocks.saveApproval,
}));

import cache from '@cache';
import { setValidChallengeForDid } from '@cache/challenges';
import { environment } from '@environment';
import { recordAutomaticRecognitionApproval } from '@accesslayer/recognition-approval-audit';
import { getRecognitionApproval, getRecognitionTemplateDigest } from 'src/recognition/approvals';
import { readRecognitionBatch } from 'src/recognition/batches';
import { getRecognitionDraft } from 'src/recognition/drafts';
import { readScheduleApprovalPolicy } from 'src/recognition/scheduleApprovalPolicy';
import * as notifications from 'src/recognition/notifications';
import { createContext, didRoute, t, type Context } from './index';
import { recognitionRouter } from './recognition';

const boostId = '5e916240-95e0-418b-a429-a87924caf28a';
const otherBoostId = 'fd978fc6-579e-41ae-98f0-b8fe4db672c7';
const grantId = '6794d681-edb2-4223-befd-e0f067f4cf02';
const challenge = `auth-grant:recognition:draft:${grantId}`;
const scope = `recognition:draft:${boostId}`;
const issuer = { profileId: 'issuer', did: 'did:key:issuer', displayName: 'Issuer' };
const otherIssuer = {
    profileId: 'other-issuer',
    did: 'did:key:other',
    displayName: 'Other issuer',
};
const grant = { id: grantId, profileId: issuer.profileId, isChallengeValid: true, scope };
const input = { boostId, recipientProfileId: 'recipient', evidenceRefs: ['PR-123'] };
const badgeTemplateJson = JSON.stringify({ name: 'Teamwork' });

const legacyRouter = t.router({ getDid: didRoute.query(({ ctx }) => ctx.user.did) });

type RequestOptions = {
    holder?: string;
    signer?: string | null;
    nonce?: string;
    actAs?: string;
    expectedGrantId?: string;
    grantHeaderName?: string;
};
const requestContext = async ({
    holder,
    signer,
    nonce = challenge,
    actAs,
    expectedGrantId,
    grantHeaderName = RECOGNITION_DRAFT_GRANT_HEADER,
}: RequestOptions = {}) => {
    const headers = new Map<string, string>();
    const { domain } = await createContext({ req: { headers } });
    const vp = { holder: holder ?? `did:web:${domain}:users:${issuer.profileId}` };
    const iss = signer === undefined ? vp.holder : signer;
    const payload = Buffer.from(JSON.stringify({ iss, vp, nonce })).toString('base64url');
    headers.set('authorization', `Bearer e30.${payload}.signature`);
    if (actAs !== undefined) headers.set(ACT_AS_HEADER, actAs);
    if (expectedGrantId !== undefined) {
        headers.set(grantHeaderName, expectedGrantId);
    }

    return createContext({ req: { headers } });
};

const draft = async (options?: RequestOptions) =>
    recognitionRouter.createCaller(await requestContext(options)).draftRecognition(input);

beforeEach(() => {
    vi.resetAllMocks();
    mocks.verifyPresentation.mockResolvedValue({ warnings: [], errors: [], checks: ['JWS'] });
    mocks.findGrant.mockResolvedValue(grant);
    mocks.findProfileByDid.mockResolvedValue(issuer);
    mocks.findProfileById.mockImplementation(async (profileId: string) =>
        profileId === issuer.profileId ? issuer : null
    );
    mocks.findBoost.mockResolvedValue({ id: boostId, status: 'LIVE', boost: badgeTemplateJson });
    mocks.findBoostOwner.mockResolvedValue({ type: 'profile', profile: issuer });
    mocks.canIssueBoost.mockResolvedValue(true);
    vi.spyOn(cache, 'incr').mockImplementation(mocks.countDraft.mockResolvedValue(1));
    vi.spyOn(cache.node, 'setex').mockImplementation(mocks.storeDraft.mockResolvedValue('OK'));
});

afterEach(() => vi.restoreAllMocks());

describe('recipient Recognition claim lookup', () => {
    const draftId = 'd359b0a1-a4d5-468d-b92d-247c7ff8152f';
    const recipient = {
        profileId: 'recipient',
        did: 'did:key:recipient',
        displayName: 'Recipient',
    };
    const receipt = {
        boostUri: `lc:network:localhost%3A4000/trpc:boost:${boostId}`,
        challenge: 'recognition-v1.claim',
        expiresAt: '2099-01-01T00:00:00.000Z',
    };
    const approval = {
        ...receipt,
        draftId,
        issuerProfileId: issuer.profileId,
        issuerDid: issuer.did,
        approverProfileId: issuer.profileId,
        recipientProfileId: recipient.profileId,
        recipientDid: recipient.did,
        grantId,
        templateDigest: 'template',
        reviewDigest: 'review',
        evidenceRefs: ['Private nomination evidence'],
        signingAuthority: { endpoint: 'https://signer.example', name: 'issuer', did: issuer.did },
        requestId: 'claim-request',
    };

    const holder = async (overrides: Partial<NonNullable<Context['user']>> = {}) => {
        const ctx = await createContext({ req: { headers: new Map() } });
        mocks.findProfileByDid.mockImplementation(async (did: string) =>
            did === recipient.did ? recipient : issuer
        );
        return recognitionRouter.createCaller({
            ...ctx,
            user: {
                did: recipient.did,
                isChallengeValid: true,
                isHolderVerified: true,
                ...overrides,
            },
        });
    };

    it('releases only the claim material to the approved recipient', async () => {
        mocks.readApproval.mockResolvedValueOnce(approval);
        const caller = await holder();

        await expect(caller.getMyRecognitionClaim({ draftId })).resolves.toEqual(receipt);
        expect(mocks.readApproval).toHaveBeenCalledWith(draftId);
    });

    it('does not distinguish other recipients, missing approvals, and expired links', async () => {
        mocks.readApproval.mockResolvedValueOnce(approval);
        const issuerCaller = await holder({ did: issuer.did });
        await expect(issuerCaller.getMyRecognitionClaim({ draftId })).resolves.toBeNull();

        mocks.readApproval.mockResolvedValueOnce(null);
        mocks.readApproval.mockResolvedValueOnce({
            ...approval,
            expiresAt: '2000-01-01T00:00:00.000Z',
        });
        const recipientCaller = await holder();
        await expect(recipientCaller.getMyRecognitionClaim({ draftId })).resolves.toBeNull();
        await expect(recipientCaller.getMyRecognitionClaim({ draftId })).resolves.toBeNull();
    });

    it.each([
        { recipientDid: 'did:key:previous-recipient' },
        { issuerDid: 'did:key:previous-issuer' },
        { recipientDid: undefined },
    ])(
        'keeps the receipt private when the stored identity binding is invalid (%j)',
        async binding => {
            mocks.readApproval.mockResolvedValueOnce({ ...approval, ...binding });
            const caller = await holder();

            await expect(caller.getMyRecognitionClaim({ draftId })).resolves.toBeNull();
        }
    );

    it.each([{ isHolderVerified: false }, { isAuthGrant: true }, { onBehalfOf: 'manager' }])(
        'rejects a non-direct claim lookup (%j) before reading any receipt',
        async overrides => {
            const caller = await holder(overrides);
            await expect(caller.getMyRecognitionClaim({ draftId })).rejects.toMatchObject({
                code: 'FORBIDDEN',
            });
            expect(mocks.readApproval).not.toHaveBeenCalled();
        }
    );

    it('keeps a dedicated draft grant away from recipient claim material', async () => {
        const caller = recognitionRouter.createCaller(await requestContext());

        await expect(caller.getMyRecognitionClaim({ draftId })).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        expect(mocks.readApproval).not.toHaveBeenCalled();
    });
});

describe('Recognition card approval', () => {
    const batchId = 'b'.repeat(64);
    const verifier = 'c'.repeat(64);
    const cardChallenge = createHash('sha256').update(verifier).digest('hex');
    const firstDraftId = 'd359b0a1-a4d5-468d-b92d-247c7ff8152f';
    const secondDraftId = '53fd7b67-1725-45f1-9c74-36429d2044bb';
    const delegate = { profileId: 'delegate', did: 'did:key:delegate', displayName: 'Delegate' };
    const profiles = [
        issuer,
        otherIssuer,
        delegate,
        { profileId: input.recipientProfileId, did: 'did:key:recipient' },
        { profileId: 'second-recipient', did: 'did:key:second-recipient' },
    ];
    const signer = {
        signingAuthority: { endpoint: 'https://signer.example' },
        relationship: { name: 'organization', did: issuer.did },
    };
    const approveInput = { batchId, verifier, selectedDraftIds: [firstDraftId] };
    const originalDelegates = environment.RECOGNITION_APPROVAL_DELEGATES;
    const originalFridayGrant = environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID;
    const originalSessionGrant = environment.RECOGNITION_SESSION_AWARD_GRANT_ID;
    const originalRedis = cache.redis;

    const holder = async (profile = issuer, signerDid = profile.did) => {
        const nonce = randomUUID();
        await setValidChallengeForDid(profile.did, nonce);
        return recognitionRouter.createCaller(
            await requestContext({ holder: profile.did, nonce, signer: signerDid })
        );
    };

    const scopedCaller = async (options?: RequestOptions, scheduledRun = false) =>
        recognitionRouter.createCaller({
            ...(await requestContext({ expectedGrantId: grantId, ...options })),
            ...(scheduledRun ? { recognitionFridayRunVerified: true } : {}),
        });

    const reviewSelection = async (profile = issuer, ids = [firstDraftId]) => {
        const caller = await holder(profile);
        const review = await caller.reviewBatch({ batchId });
        return review.nominations.flatMap(nomination =>
            nomination.status === 'pending' && ids.includes(nomination.draftId)
                ? [{ draftId: nomination.draftId, reviewDigest: nomination.reviewDigest }]
                : []
        );
    };

    beforeEach(async () => {
        vi.mocked(cache.node.setex).mockRestore();
        await cache.node.flushall();
        environment.RECOGNITION_APPROVAL_DELEGATES = undefined;
        environment.RECOGNITION_SESSION_AWARD_GRANT_ID = undefined;
        const approvalStore = await vi.importActual<typeof import('src/recognition/approvals')>(
            'src/recognition/approvals'
        );
        mocks.readApproval.mockImplementation(approvalStore.getRecognitionApproval);
        mocks.saveApproval.mockImplementation(approvalStore.saveRecognitionApproval);
        mocks.findProfileById.mockImplementation(async (profileId: string) =>
            profiles.find(profile => profile.profileId === profileId)
        );
        mocks.findProfileByDid.mockImplementation(async (did: string) =>
            profiles.find(profile => profile.did === did)
        );
        mocks.findGrantById.mockResolvedValue({ ...grant, status: 'active', challenge });
        mocks.ownsGrant.mockResolvedValue(true);
        mocks.getPrimarySigningAuthority.mockResolvedValue(signer);
        mocks.findSigningAuthority.mockResolvedValue(signer);
        const boost = {
            id: boostId,
            status: 'LIVE',
            name: 'Teamwork',
            boost: badgeTemplateJson,
            findRelationships: async () => [],
        };
        mocks.findBoost.mockResolvedValue(boost);
        mocks.findBoosts.mockResolvedValue([boost]);
        const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
        await cache.node.set(
            `recognitionBatch|${batchId}`,
            JSON.stringify({
                batchId,
                issuerProfileId: issuer.profileId,
                grantId,
                expiresAt,
                drafts: [firstDraftId, secondDraftId].map((draftId, index) => ({
                    draftId,
                    boostId,
                    issuerProfileId: issuer.profileId,
                    grantId,
                    expiresAt,
                    evidenceRefs: ['https://example.test/reference'],
                    recipientProfileId: index === 0 ? 'recipient' : 'second-recipient',
                })),
            })
        );
    });

    afterEach(() => {
        environment.RECOGNITION_APPROVAL_DELEGATES = originalDelegates;
        environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = originalFridayGrant;
        environment.RECOGNITION_SESSION_AWARD_GRANT_ID = originalSessionGrant;
        vi.useRealTimers();
        cache.redis = originalRedis;
    });

    it.each([
        { actor: 'named reviewer', caller: () => holder(delegate) },
        {
            actor: 'legacy auth-grant client',
            caller: async () =>
                recognitionRouter.createCaller(
                    await requestContext({ holder: issuer.did, nonce: `auth-grant:${grantId}` })
                ),
        },
        {
            actor: 'onBehalfOf session',
            caller: async () =>
                recognitionRouter.createCaller({
                    ...(await createContext({ req: { headers: new Map() } })),
                    user: {
                        did: issuer.did,
                        isChallengeValid: true,
                        isHolderVerified: true,
                        onBehalfOf: delegate.profileId,
                    },
                }),
        },
    ])('refuses policy updates from a $actor', async ({ caller }) => {
        environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = grantId;
        environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({
            [issuer.did]: delegate.did,
        });
        cache.redis = new Redis();
        const owner = await holder();
        const target = { batchId, policy: { mode: 'manual' as const } };
        const saved = await owner.setScheduleApprovalPolicy({ ...target, expectedRevision: null });

        const nonOwner = await caller();
        await expect(
            nonOwner.setScheduleApprovalPolicy({ ...target, expectedRevision: saved.revision })
        ).rejects.toMatchObject({
            code: 'FORBIDDEN',
            message: 'The organization owner must manage approval settings.',
        });
        await expect(owner.getScheduleApprovalPolicy({ batchId })).resolves.toMatchObject(saved);
    });

    it('requires the latest policy revision for either mode of settings edit', async () => {
        environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = grantId;
        cache.redis = new Redis();
        mocks.findGrantById.mockResolvedValue({ ...grant, status: 'revoked', challenge });
        const owner = await holder();
        await expect(owner.getScheduleApprovalPolicy()).resolves.toEqual({
            canManage: true,
            policy: null,
            revision: null,
            eligibleTemplates: [],
            eligibleRecipients: [],
            nextTemplateCursor: null,
        });

        const manual = { mode: 'manual' as const };
        const firstSave = await owner.setScheduleApprovalPolicy({
            policy: manual,
            expectedRevision: null,
        });
        expect(firstSave.policy).toEqual(manual);
        await expect(
            owner.setScheduleApprovalPolicy({
                policy: manual,
                expectedRevision: null,
            })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        const current = await owner.setScheduleApprovalPolicy({
            policy: manual,
            expectedRevision: firstSave.revision,
        });
        expect(current.revision).not.toBe(firstSave.revision);
        await expect(
            owner.setScheduleApprovalPolicy({
                expectedRevision: firstSave.revision,
                policy: {
                    mode: 'automatic',
                    templateUris: [`lc:network:localhost%3A4000/trpc:boost:${boostId}`],
                    recipientProfileIds: ['recipient'],
                    weeklyLimit: 1,
                },
            })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        await expect(owner.getScheduleApprovalPolicy()).resolves.toMatchObject(current);
    });

    const startApprovalEnrollment = async (source?: 'session') => {
        if (source === 'session') environment.RECOGNITION_SESSION_AWARD_GRANT_ID = grantId;
        else environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = grantId;
        cache.redis = new Redis();
        const owner = await holder();
        const settings = await owner.getScheduleApprovalPolicy({ batchId });
        const template = settings.eligibleTemplates[0]!;
        const recipient = settings.eligibleRecipients.find(item => item.profileId === 'recipient')!;
        const policy = {
            mode: 'automatic' as const,
            templateUris: [template.uri],
            recipientProfileIds: [recipient.profileId],
            weeklyLimit: 1,
        };
        const selection = {
            batchId,
            ...(source && { source }),
            expectedRevision: settings.revision,
            policy,
            templateReviews: [{ uri: template.uri, reviewDigest: template.reviewDigest }],
            recipientReviews: [
                { profileId: recipient.profileId, reviewDigest: recipient.reviewDigest! },
            ],
        };
        return { owner, template, recipient, policy, selection };
    };

    it('preserves a reviewed badge digest on unrelated edits and requires a fresh receipt to replace it', async () => {
        const { owner, template, policy, selection } = await startApprovalEnrollment();
        const enabled = await owner.setScheduleApprovalPolicy(selection);
        const revisedTemplate = JSON.stringify({
            name: 'Teamwork',
            description: 'Revised criteria',
        });
        mocks.findBoosts.mockResolvedValue([
            {
                id: boostId,
                status: 'LIVE',
                name: 'Teamwork',
                boost: revisedTemplate,
                findRelationships: async () => [],
            },
        ]);
        const updated = await owner.setScheduleApprovalPolicy({
            expectedRevision: enabled.revision,
            policy: { ...policy, weeklyLimit: 2 },
        });
        const policyScope = { grantId, issuerDid: issuer.did };
        expect(
            (await readScheduleApprovalPolicy(policyScope))?.record.templateDigests[boostId]
        ).toBe(getRecognitionTemplateDigest(badgeTemplateJson));
        await expect(
            owner.setScheduleApprovalPolicy({
                expectedRevision: updated.revision,
                policy,
                templateReviews: selection.templateReviews,
            })
        ).rejects.toMatchObject({ code: 'CONFLICT' });

        const current = (await owner.getScheduleApprovalPolicy()).eligibleTemplates[0]!;
        expect(current).toMatchObject({
            uri: template.uri,
            needsReview: true,
            description: 'Revised criteria',
        });
        expect(current.reviewDigest).not.toBe(template.reviewDigest);
        await owner.setScheduleApprovalPolicy({
            expectedRevision: updated.revision,
            policy,
            templateReviews: [{ uri: current.uri, reviewDigest: current.reviewDigest }],
        });
        expect(
            (await readScheduleApprovalPolicy(policyScope))?.record.templateDigests[boostId]
        ).toBe(getRecognitionTemplateDigest(revisedTemplate));
    });

    it('pages the catalog independently of selected templates and can apply a later-page review', async () => {
        const { owner, template, policy, selection } = await startApprovalEnrollment();
        const enabled = await owner.setScheduleApprovalPolicy(selection);
        const otherTemplates = Array.from({ length: 27 }, () => randomUUID());
        mocks.findGrantById.mockResolvedValue({
            ...grant,
            status: 'active',
            challenge,
            scope: [boostId, ...otherTemplates].map(id => `recognition:draft:${id}`).join(' '),
        });
        mocks.findBoosts.mockImplementation(async (ids: string[]) =>
            ids.map(id => ({
                id,
                status: 'LIVE',
                name: 'Teamwork',
                boost: badgeTemplateJson,
                findRelationships: async () => [],
            }))
        );
        const first = await owner.getScheduleApprovalPolicy();
        expect(first.eligibleTemplates).toHaveLength(26);
        expect(first.eligibleTemplates[0]).toMatchObject({ uri: template.uri, needsReview: false });
        const second = await owner.getScheduleApprovalPolicy({
            templateCursor: first.nextTemplateCursor!,
        });
        expect(second.eligibleTemplates).toHaveLength(2);
        expect(second.nextTemplateCursor).toBeNull();
        expect(
            new Set([...first.eligibleTemplates, ...second.eligibleTemplates].map(item => item.uri))
                .size
        ).toBe(28);

        const selected = second.eligibleTemplates[0]!;
        await expect(
            owner.setScheduleApprovalPolicy({
                expectedRevision: enabled.revision,
                policy: { ...policy, templateUris: [template.uri, selected.uri] },
                templateReviews: [{ uri: selected.uri, reviewDigest: selected.reviewDigest }],
            })
        ).resolves.toMatchObject({ policy: { templateUris: [template.uri, selected.uri] } });
    });

    it('requires a receipt for the recipient controller presented in the current review batch', async () => {
        const { owner, recipient, policy, selection } = await startApprovalEnrollment();
        const newDid = 'did:key:replacement-recipient';
        const originalProfiles = [...profiles];
        mocks.findProfileById.mockImplementation(async (profileId: string) =>
            profileId === recipient.profileId
                ? { profileId, did: newDid, displayName: recipient.displayName }
                : originalProfiles.find(profile => profile.profileId === profileId)
        );
        await expect(owner.setScheduleApprovalPolicy(selection)).rejects.toMatchObject({
            code: 'CONFLICT',
        });
        await expect(
            owner.setScheduleApprovalPolicy({ ...selection, recipientReviews: [] })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        const settings = await owner.getScheduleApprovalPolicy({ batchId });
        const review = settings.eligibleRecipients.find(
            item => item.profileId === recipient.profileId
        )!;
        expect(review.reviewDigest).not.toBe(recipient.reviewDigest);
        expect(JSON.stringify(settings)).not.toContain(newDid);
        const enabled = await owner.setScheduleApprovalPolicy({
            ...selection,
            recipientReviews: [
                { profileId: recipient.profileId, reviewDigest: review.reviewDigest! },
            ],
        });
        const stored = await readScheduleApprovalPolicy({ grantId, issuerDid: issuer.did });
        expect(stored?.record.recipients[recipient.profileId]).toBe(newDid);

        mocks.findProfileById.mockImplementation(async (profileId: string) =>
            originalProfiles.find(profile => profile.profileId === profileId)
        );
        await expect(
            owner.setScheduleApprovalPolicy({ expectedRevision: enabled.revision, policy })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
    });

    it('keeps interactive drafts pending on the configured Friday grant with automatic approval on', async () => {
        const { owner, selection } = await startApprovalEnrollment();
        const enabled = await owner.setScheduleApprovalPolicy(selection);
        vi.spyOn(notifications, 'queueRecognitionReviewPending').mockResolvedValue(true);
        const caller = await scopedCaller();
        const draft = await caller.draftRecognition(input);
        const stored = await getRecognitionDraft(
            { issuerProfileId: issuer.profileId, grantId },
            draft.draftId
        );
        expect(stored?.automaticPolicyVersion).toBeUndefined();
        const runner = await scopedCaller(undefined, true);
        await expect(runner.assembleBatch({ draftIds: [draft.draftId] })).resolves.toMatchObject({
            nominations: [{ draftId: draft.draftId, status: 'pending' }],
        });
        await expect(caller.assembleBatch({ draftIds: [draft.draftId] })).resolves.toMatchObject({
            nominations: [{ draftId: draft.draftId, status: 'pending' }],
        });

        const scheduled = await runner.draftRecognition({ ...input, evidenceRefs: ['PR-456'] });
        const scheduledDraft = await getRecognitionDraft(
            { issuerProfileId: issuer.profileId, grantId },
            scheduled.draftId
        );
        expect(scheduledDraft?.automaticPolicyVersion).toBe(enabled.revision);
        const manualBatch = await caller.assembleBatch({ draftIds: [scheduled.draftId] });
        expect(manualBatch.nominations).toMatchObject([
            { draftId: scheduled.draftId, status: 'pending' },
        ]);
        expect(
            (await readRecognitionBatch(manualBatch.batchId))?.automaticPolicyVersion
        ).toBeUndefined();
    });

    it('auto-approves a new idempotent session award for the enrolled recipient once', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { owner, selection } = await startApprovalEnrollment('session');
        const claimNotices = vi
            .spyOn(notifications, 'queueRecognitionClaimReady')
            .mockResolvedValue(true);
        const reviewNotices = vi
            .spyOn(notifications, 'queueRecognitionReviewPending')
            .mockResolvedValue(true);
        const fridayNotices = vi.spyOn(notifications, 'queueRecognitionAutomaticApprovalNotice');
        const agent = await scopedCaller();
        const beforeConsent = await agent.draftRecognition({
            ...input,
            idempotencyKey: 'a'.repeat(64),
        });

        const reviewer = await holder(delegate);
        await expect(reviewer.setScheduleApprovalPolicy(selection)).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        const enabled = await owner.setScheduleApprovalPolicy(selection);
        await expect(owner.getScheduleApprovalPolicy({ batchId })).resolves.toMatchObject({
            source: 'session',
            revision: enabled.revision,
        });
        vi.setSystemTime(Date.now() + 1_000);

        const withoutKey = await agent.draftRecognition(input);
        const outsidePolicy = await agent.draftRecognition({
            ...input,
            recipientProfileId: 'second-recipient',
            idempotencyKey: 'b'.repeat(64),
        });
        const rawContext = await requestContext({ expectedGrantId: grantId });
        const broker = recognitionRouter.createCaller({
            ...rawContext,
            recognitionDraftGrant: {
                ...rawContext.recognitionDraftGrant!,
                subject: issuer.did,
            },
        });
        const brokeredDraft = await broker.draftRecognition({
            ...input,
            idempotencyKey: 'e'.repeat(64),
        });
        const eligible = await agent.draftRecognition({ ...input, idempotencyKey: 'c'.repeat(64) });
        for (const nomination of [beforeConsent, withoutKey, outsidePolicy, brokeredDraft]) {
            await expect(
                agent.assembleBatch({ draftIds: [nomination.draftId] })
            ).resolves.toMatchObject({
                nominations: [{ draftId: nomination.draftId, status: 'pending' }],
            });
        }
        await expect(
            agent.assembleBatch({ draftIds: [eligible.draftId, outsidePolicy.draftId] })
        ).resolves.toMatchObject({
            nominations: expect.arrayContaining([
                {
                    draftId: eligible.draftId,
                    status: 'pending',
                    recipientProfileId: input.recipientProfileId,
                    badgeName: 'Teamwork',
                },
            ]),
        });
        expect(claimNotices).not.toHaveBeenCalled();

        const batch = await agent.assembleBatch({ draftIds: [eligible.draftId] });
        expect(batch.nominations).toMatchObject([
            { draftId: eligible.draftId, status: 'approved', approvalSource: 'session' },
        ]);
        const approval = await getRecognitionApproval(eligible.draftId);
        expect(approval).toMatchObject({
            automaticApproval: {
                batchId: batch.batchId,
                policyVersion: enabled.revision,
                source: 'session',
            },
            approverProfileId: issuer.profileId,
            recipientDid: 'did:key:recipient',
        });
        expect(recordAutomaticRecognitionApproval).toHaveBeenCalledWith(
            expect.objectContaining({
                draftId: eligible.draftId,
                source: 'session',
                policySavedByDid: issuer.did,
            })
        );
        await expect(agent.assembleBatch({ draftIds: [eligible.draftId] })).resolves.toEqual(batch);
        await expect(
            agent.getMyRecognitionClaim({ draftId: eligible.draftId })
        ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
        expect(claimNotices).toHaveBeenCalledWith(
            expect.objectContaining({ batchId: batch.batchId }),
            approval,
            expect.any(String)
        );
        expect(fridayNotices).not.toHaveBeenCalled();

        const currentBadge = await mocks.findBoost(boostId);
        mocks.findBoosts.mockResolvedValue([{ ...currentBadge, boost: '{"name":"Revised"}' }]);
        const revised = await agent.getBatchStatus({ batchId: batch.batchId });
        expect(revised.nominations[0]).toMatchObject({ status: 'approved' });
        expect(revised.nominations[0]).not.toHaveProperty('approvalSource');
        mocks.findBoosts.mockResolvedValue([currentBadge]);
        mocks.findSigningAuthority.mockResolvedValueOnce(null);
        const removedSigner = await agent.getBatchStatus({ batchId: batch.batchId });
        expect(removedSigner.nominations[0]).toMatchObject({ status: 'approved' });
        expect(removedSigner.nominations[0]).not.toHaveProperty('approvalSource');

        const overLimit = await agent.draftRecognition({
            ...input,
            idempotencyKey: 'd'.repeat(64),
        });
        await expect(agent.assembleBatch({ draftIds: [overLimit.draftId] })).resolves.toMatchObject(
            {
                nominations: [{ draftId: overLimit.draftId, status: 'pending' }],
            }
        );
        expect(reviewNotices).toHaveBeenCalled();
    });

    it('leaves an expired session draft in review even if a signer is available later', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { owner, selection } = await startApprovalEnrollment('session');
        await owner.setScheduleApprovalPolicy(selection);
        vi.setSystemTime(Date.now() + 1_000);
        const agent = await scopedCaller();
        const fresh = await agent.draftRecognition({ ...input, idempotencyKey: 'c'.repeat(64) });

        mocks.getPrimarySigningAuthority.mockResolvedValueOnce(null);
        const pending = await agent.assembleBatch({ draftIds: [fresh.draftId] });
        expect(pending.nominations[0]).toMatchObject({ status: 'pending' });
        vi.setSystemTime(Date.parse(fresh.expiresAt) + 1);
        const retried = await agent.assembleBatch({ draftIds: [fresh.draftId] });
        expect(retried.nominations[0]).toMatchObject({ status: 'pending' });
        expect(await getRecognitionApproval(fresh.draftId)).toBeNull();
    });

    it('keeps Friday consent separate from session consent even when a grant is reassigned', async () => {
        const { owner, selection } = await startApprovalEnrollment();
        await owner.setScheduleApprovalPolicy(selection);
        environment.RECOGNITION_SESSION_AWARD_GRANT_ID = grantId;
        await expect(owner.getScheduleApprovalPolicy({ source: 'session' })).resolves.toMatchObject(
            { canManage: false }
        );

        environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = undefined;
        await expect(owner.getScheduleApprovalPolicy({ batchId })).resolves.toMatchObject({
            source: 'session',
            policy: null,
            revision: null,
        });
        vi.spyOn(notifications, 'queueRecognitionReviewPending').mockResolvedValue(true);
        const agent = await scopedCaller();
        const draft = await agent.draftRecognition({ ...input, idempotencyKey: 'a'.repeat(64) });
        await expect(agent.assembleBatch({ draftIds: [draft.draftId] })).resolves.toMatchObject({
            nominations: [{ draftId: draft.draftId, status: 'pending' }],
        });
    });

    it('reports unavailable durable settings while a verified Friday run can still seek review', async () => {
        environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = grantId;
        const owner = await holder();
        await expect(owner.getScheduleApprovalPolicy()).rejects.toMatchObject({
            code: 'SERVICE_UNAVAILABLE',
        });
        vi.spyOn(notifications, 'queueRecognitionReviewPending').mockResolvedValue(true);
        const runner = await scopedCaller(undefined, true);
        const draft = await runner.draftRecognition(input);
        await expect(runner.assembleBatch({ draftIds: [draft.draftId] })).resolves.toMatchObject({
            nominations: [{ draftId: draft.draftId, status: 'pending' }],
        });
    });

    it('queues other claim and reviewer notices before retrying a failed claim notice', async () => {
        environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = grantId;
        const draftIds = [firstDraftId, secondDraftId, randomUUID()].sort();
        const scheduledBatchId = createHash('sha256')
            .update(JSON.stringify([issuer.profileId, grantId, draftIds]))
            .digest('hex');
        const version = randomUUID();
        const expiresAt = new Date(Date.now() + 60_000).toISOString();
        const recipient = profiles[3]!;
        const drafts = draftIds.map(draftId => ({
            draftId,
            issuerProfileId: issuer.profileId,
            grantId,
            boostId,
            recipientProfileId: recipient.profileId,
            evidenceRefs: [],
            expiresAt,
        }));
        const batch = {
            batchId: scheduledBatchId,
            issuerProfileId: issuer.profileId,
            grantId,
            expiresAt,
            automaticPolicyVersion: version,
            drafts,
        };
        await cache.node.set(`recognitionBatch|${scheduledBatchId}`, JSON.stringify(batch));
        mocks.readApproval.mockImplementation(async draftId =>
            draftId === draftIds[2]
                ? null
                : {
                      draftId,
                      grantId,
                      issuerProfileId: issuer.profileId,
                      issuerDid: issuer.did,
                      recipientProfileId: recipient.profileId,
                      recipientDid: recipient.did,
                      automaticApproval: { batchId: scheduledBatchId },
                  }
        );
        const claimNotices = vi
            .spyOn(notifications, 'queueRecognitionClaimReady')
            .mockResolvedValueOnce(false)
            .mockResolvedValue(true);
        const reviewNotices = vi
            .spyOn(notifications, 'queueRecognitionReviewPending')
            .mockResolvedValue(true);
        const ownerNotices = vi
            .spyOn(notifications, 'queueRecognitionAutomaticApprovalNotice')
            .mockResolvedValueOnce(false)
            .mockResolvedValue(true);
        const caller = await scopedCaller(undefined, true);

        await expect(caller.assembleBatch({ draftIds })).rejects.toMatchObject({
            code: 'SERVICE_UNAVAILABLE',
            message: 'Recognition automatic approval notifications are not queued yet.',
        });
        expect(claimNotices.mock.calls.map(([, approval]) => approval.draftId)).toEqual(
            draftIds.slice(0, 2)
        );
        expect(reviewNotices).toHaveBeenCalledWith(batch, expect.any(String));
        expect(ownerNotices.mock.calls[0]?.[1].map(approval => approval.draftId)).toEqual(
            draftIds.slice(0, 2)
        );

        await expect(caller.assembleBatch({ draftIds })).resolves.toMatchObject({
            batchId: scheduledBatchId,
            nominations: [
                { draftId: draftIds[0], status: 'approved' },
                { draftId: draftIds[1], status: 'approved' },
                { draftId: draftIds[2], status: 'pending' },
            ],
        });
    });

    it('requires holder confirmation and the exact scoped proof, then retries without leaking a claim', async () => {
        const selected = await reviewSelection();
        expect(selected).toHaveLength(1);
        const card = await scopedCaller();
        const authorization = { batchId, challenge: cardChallenge, selected };
        await expect(card.approveCardBatch(approveInput)).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        await expect(card.authorizeCardApproval(authorization)).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        const reviewer = await holder();
        const receipt = await reviewer.authorizeCardApproval(authorization);
        expect(receipt).toEqual({ expiresAt: expect.any(String) });
        expect(await getRecognitionApproval(firstDraftId)).toBeNull();

        await expect(
            card.approveCardBatch({ ...approveInput, verifier: 'e'.repeat(64) })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        await expect(
            card.approveCardBatch({
                ...approveInput,
                selectedDraftIds: [firstDraftId, secondDraftId],
            })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        await expect(reviewer.approveCardBatch(approveInput)).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        const alternateGrantId = '47720696-85b1-44fc-973a-67217bff3216';
        mocks.findGrant.mockResolvedValueOnce({ ...grant, id: alternateGrantId });
        const alternate = await scopedCaller({
            expectedGrantId: alternateGrantId,
            nonce: `auth-grant:recognition:draft:${alternateGrantId}`,
        });
        await expect(alternate.approveCardBatch(approveInput)).rejects.toMatchObject({
            code: 'NOT_FOUND',
        });
        expect(await getRecognitionApproval(firstDraftId)).toBeNull();

        const retryReviewer = await holder();
        await expect(retryReviewer.authorizeCardApproval(authorization)).resolves.toEqual(receipt);
        const [status, sameStatus] = await Promise.all([
            card.approveCardBatch(approveInput),
            card.approveCardBatch(approveInput),
        ]);
        expect(sameStatus).toEqual(status);
        expect(status.nominations).toEqual([
            {
                draftId: firstDraftId,
                badgeName: 'Teamwork',
                recipientProfileId: 'recipient',
                status: 'approved',
            },
            {
                draftId: secondDraftId,
                badgeName: 'Teamwork',
                recipientProfileId: 'second-recipient',
                status: 'pending',
            },
        ]);
        expect(await cache.node.keys('claimLink:v2:live|*')).toHaveLength(1);
        expect(await getRecognitionApproval(firstDraftId)).toMatchObject({
            approverProfileId: issuer.profileId,
            reviewDigest: selected[0]?.reviewDigest,
        });
        expect(await getRecognitionApproval(secondDraftId)).toBeNull();
    });

    it('requires a direct verified holder and rechecks the named delegate on completion', async () => {
        const selected = await reviewSelection();
        const authorization = { batchId, challenge: cardChallenge, selected };
        const unsigned = recognitionRouter.createCaller(
            await createContext({ req: { headers: new Map() } })
        );
        await expect(unsigned.authorizeCardApproval(authorization)).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        const unverified = await holder(issuer, otherIssuer.did);
        await expect(unverified.authorizeCardApproval(authorization)).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        const legacyGrant = recognitionRouter.createCaller(
            await requestContext({ holder: issuer.did, nonce: `auth-grant:${grantId}` })
        );
        await expect(legacyGrant.authorizeCardApproval(authorization)).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        const unauthorizedDelegate = await holder(delegate);
        await expect(
            unauthorizedDelegate.authorizeCardApproval(authorization)
        ).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });

        environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({
            [issuer.did]: delegate.did,
        });
        const permittedDelegate = await holder(delegate);
        const card = await scopedCaller();
        await permittedDelegate.authorizeCardApproval(authorization);
        environment.RECOGNITION_APPROVAL_DELEGATES = undefined;
        await expect(card.approveCardBatch(approveInput)).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        expect(await getRecognitionApproval(firstDraftId)).toBeNull();

        environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({
            [issuer.did]: delegate.did,
        });
        await card.approveCardBatch(approveInput);
        expect(await getRecognitionApproval(firstDraftId)).toMatchObject({
            approverProfileId: delegate.profileId,
        });
    });

    it.each(['issuer', 'reviewer'] as const)(
        'requires new confirmation when the %s controller changes',
        async changedController => {
            environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({
                [issuer.did]: delegate.did,
            });
            const selected = await reviewSelection(delegate);
            const reviewer = await holder(delegate);
            await reviewer.authorizeCardApproval({ batchId, challenge: cardChallenge, selected });

            const currentIssuer =
                changedController === 'issuer' ? { ...issuer, did: 'did:key:new-issuer' } : issuer;
            const currentDelegate =
                changedController === 'reviewer'
                    ? { ...delegate, did: 'did:key:new-delegate' }
                    : delegate;
            environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({
                [currentIssuer.did]: currentDelegate.did,
            });
            mocks.findProfileById.mockImplementation(async (profileId: string) =>
                [currentIssuer, currentDelegate].find(profile => profile.profileId === profileId)
            );

            const card = await scopedCaller();
            await expect(card.approveCardBatch(approveInput)).rejects.toMatchObject({
                code: 'FORBIDDEN',
            });
            expect(await getRecognitionApproval(firstDraftId)).toBeNull();
        }
    );

    it('rejects stale reviews, rebinding and expired proofs', async () => {
        const allSelected = await reviewSelection(issuer, [firstDraftId, secondDraftId]);
        const selected = allSelected.filter(item => item.draftId === firstDraftId);
        const authorization = { batchId, challenge: cardChallenge, selected };
        const reviewer = await holder();
        await expect(
            reviewer.authorizeCardApproval({
                ...authorization,
                selected: [{ draftId: firstDraftId, reviewDigest: '0'.repeat(64) }],
            })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        const receipt = await reviewer.authorizeCardApproval(authorization);
        await expect(
            reviewer.authorizeCardApproval({ ...authorization, selected: allSelected })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        const card = await scopedCaller();
        const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(receipt.expiresAt));
        await expect(card.approveCardBatch(approveInput)).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        await expect(reviewer.authorizeCardApproval(authorization)).rejects.toMatchObject({
            code: 'CONFLICT',
        });
        now.mockRestore();
        expect(await getRecognitionApproval(firstDraftId)).toBeNull();
    });

    it('leaves a draft pending if its template changes after confirmation', async () => {
        const selected = await reviewSelection();
        const reviewer = await holder();
        await reviewer.authorizeCardApproval({ batchId, challenge: cardChallenge, selected });
        mocks.findBoost.mockResolvedValue({
            id: boostId,
            status: 'LIVE',
            boost: JSON.stringify({ name: 'Different' }),
            findRelationships: async () => [],
        });

        const card = await scopedCaller();
        await expect(card.approveCardBatch(approveInput)).resolves.toMatchObject({
            nominations: expect.arrayContaining([
                expect.objectContaining({ draftId: firstDraftId, status: 'pending' }),
            ]),
        });
        expect(await getRecognitionApproval(firstDraftId)).toBeNull();
    });
});

describe('recognition draft authorization', () => {
    it('identifies the live draft grant without querying or mutating templates', async () => {
        const caller = recognitionRouter.createCaller(
            await requestContext({ expectedGrantId: grantId })
        );

        await expect(caller.getDraftGrantBinding()).resolves.toEqual({ grantId });
        expect(mocks.findBoost).not.toHaveBeenCalled();
        expect(mocks.findBoosts).not.toHaveBeenCalled();
        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it('accepts a valid direct Brain grant without a binding header', async () => {
        const caller = recognitionRouter.createCaller(await requestContext());

        await expect(caller.getDraftGrantBinding()).resolves.toEqual({ grantId });
    });

    it.each([RECOGNITION_DRAFT_GRANT_HEADER, RECOGNITION_DRAFT_GRANT_HEADER.toUpperCase()])(
        'rejects a different grant before executing the tool with header %s',
        async grantHeaderName => {
            const caller = recognitionRouter.createCaller(
                await requestContext({ expectedGrantId: 'another-grant', grantHeaderName })
            );

            await expect(caller.getDraftGrantBinding()).rejects.toMatchObject({
                code: 'UNAUTHORIZED',
            });
            await expect(caller.listRecognitionTemplates()).rejects.toMatchObject({
                code: 'UNAUTHORIZED',
            });
            await expect(caller.draftRecognition(input)).rejects.toMatchObject({
                code: 'UNAUTHORIZED',
            });
            expect(mocks.findBoosts).not.toHaveBeenCalled();
            expect(mocks.storeDraft).not.toHaveBeenCalled();
        }
    );

    it('withholds the binding from legacy and revoked grant requests', async () => {
        const legacy = recognitionRouter.createCaller(
            await requestContext({ nonce: `auth-grant:${grantId}` })
        );
        await expect(legacy.getDraftGrantBinding()).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });

        mocks.findGrant.mockResolvedValue({ isChallengeValid: false, scope: '' });
        const revoked = recognitionRouter.createCaller(await requestContext());
        await expect(revoked.getDraftGrantBinding()).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
    });

    it.each(['LIVE', 'PROVISIONAL'])('stores an intent for an owned %s template', async status => {
        const boost = { id: boostId, status, boost: badgeTemplateJson };
        mocks.findBoost.mockResolvedValue(boost);

        const result = await draft();

        expect(result).toEqual({ draftId: expect.any(String), expiresAt: expect.any(String) });
        expect(mocks.findBoost).toHaveBeenCalledWith(boostId);
        expect(mocks.findBoostOwner).toHaveBeenCalledWith(boost);
        expect(mocks.canIssueBoost).toHaveBeenCalledWith(issuer, boost);
        expect(mocks.countDraft).toHaveBeenCalledWith(expect.stringContaining(grantId), 86400);
        expect(mocks.storeDraft).toHaveBeenCalledTimes(1);
        const [key, ttl, value] = mocks.storeDraft.mock.calls[0]!;
        expect(key).toBe(`recognitionDraft|${result.draftId}`);
        expect(JSON.parse(value)).toEqual({
            ...input,
            issuerProfileId: issuer.profileId,
            grantId,
            expiresAt: result.expiresAt,
        });
        expect(ttl).toBe(3600);
    });

    it.each([
        '*:*',
        'recognition:*',
        '*:draft',
        'recognition:draft:*',
        `${scope} *:*`,
        `${scope} boosts:read`,
    ])('rejects a grant with scope %s before reading the template', async candidate => {
        mocks.findGrant.mockResolvedValue({ ...grant, scope: candidate });

        await expect(draft()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

        expect(mocks.findBoost).not.toHaveBeenCalled();
        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it('rejects an exact scope for another template before reading the requested template', async () => {
        mocks.findGrant.mockResolvedValue({ ...grant, scope: `recognition:draft:${otherBoostId}` });

        await expect(draft()).rejects.toMatchObject({ code: 'FORBIDDEN' });

        expect(mocks.findBoost).not.toHaveBeenCalled();
        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it('rejects a request with caller-supplied issuer and grant identifiers', async () => {
        const forgedInput = { ...input, issuerProfileId: otherIssuer.profileId, grantId: 'other' };
        const caller = recognitionRouter.createCaller(await requestContext());

        await expect(caller.draftRecognition(forgedInput)).rejects.toMatchObject({
            code: 'BAD_REQUEST',
        });

        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it('rejects a general-purpose API grant even if its scope matches', async () => {
        await expect(draft({ nonce: `auth-grant:${grantId}` })).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });

        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it('rejects a missing or revoked grant', async () => {
        mocks.findGrant.mockResolvedValue({ isChallengeValid: false, scope: '' });

        await expect(draft()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it('rejects an invalid presentation before resolving the grant', async () => {
        mocks.verifyPresentation.mockResolvedValue({
            warnings: [],
            errors: ['Invalid proof'],
            checks: [],
        });

        await expect(draft()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

        expect(mocks.findGrant).not.toHaveBeenCalled();
        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it.each(['did:key:different-signer', null])(
        'rejects a presentation whose signer (%s) does not match the holder',
        async signer => {
            const ctx = await requestContext({ signer });
            const caller = recognitionRouter.createCaller(ctx);

            await expect(caller.listRecognitionTemplates()).rejects.toMatchObject({
                code: 'UNAUTHORIZED',
            });
            await expect(caller.draftRecognition(input)).rejects.toMatchObject({
                code: 'UNAUTHORIZED',
            });
            expect(ctx.user).toBeUndefined();
            expect(mocks.findGrant).not.toHaveBeenCalled();
            expect(mocks.findBoosts).not.toHaveBeenCalled();
            expect(mocks.storeDraft).not.toHaveBeenCalled();
        }
    );

    it.each(['did:key:issuer', 'did:web:elsewhere.example:users:issuer'])(
        'rejects a noncanonical holder %s',
        async holder => {
            await expect(draft({ holder })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

            expect(mocks.storeDraft).not.toHaveBeenCalled();
        }
    );

    it('rejects a grant bound to another issuer', async () => {
        mocks.findGrant.mockResolvedValue({ ...grant, profileId: otherIssuer.profileId });

        await expect(draft()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it('rejects a template belonging to another issuer', async () => {
        mocks.findBoostOwner.mockResolvedValue({ type: 'profile', profile: otherIssuer });

        await expect(draft()).rejects.toMatchObject({ code: 'FORBIDDEN' });

        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it('rejects an issuer whose permission to issue the template was removed', async () => {
        mocks.canIssueBoost.mockResolvedValue(false);

        await expect(draft()).rejects.toMatchObject({ code: 'FORBIDDEN' });

        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it('rejects a template that is not live or provisional', async () => {
        mocks.findBoost.mockResolvedValue({ id: boostId, status: 'DRAFT' });

        await expect(draft()).rejects.toMatchObject({ code: 'FORBIDDEN' });

        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it('rejects a draft grant with delegated profile policy', async () => {
        mocks.findGrant.mockResolvedValue({ ...grant, actAs: '*' });

        await expect(draft()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it('rejects a request that selects an acting profile', async () => {
        await expect(draft({ actAs: otherIssuer.profileId })).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });

        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it('enforces the grant’s daily draft budget before storing another intent', async () => {
        mocks.countDraft.mockResolvedValue(101);

        await expect(draft()).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });

        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it.each([true, false])(
        'keeps a draft bearer off a legacy didRoute (active: %s)',
        async active => {
            if (!active) mocks.findGrant.mockResolvedValue({ isChallengeValid: false, scope: '' });

            const callLegacy = async () =>
                legacyRouter.createCaller(await requestContext()).getDid();
            await expect(callLegacy()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
        }
    );

    it('keeps a general-purpose bearer working on the legacy didRoute', async () => {
        mocks.findGrant.mockResolvedValue({ ...grant, scope: 'profile:read' });
        const context = await requestContext({ nonce: `auth-grant:${grantId}` });

        await expect(legacyRouter.createCaller(context).getDid()).resolves.toBe(
            `did:web:${context.domain}:users:${issuer.profileId}`
        );
    });
});

describe('recognition template authoring', () => {
    it('limits new templates independently for each author grant before writing a Boost', async () => {
        const author = async (id: string) => {
            mocks.findGrant.mockResolvedValue({ ...grant, id, scope: 'recognition:author' });
            return recognitionRouter.createCaller(
                await requestContext({
                    nonce: `auth-grant:recognition:author:${id}`,
                    grantHeaderName: RECOGNITION_AUTHOR_GRANT_HEADER,
                    expectedGrantId: id,
                })
            );
        };
        const firstGrantId = randomUUID();
        const secondGrantId = randomUUID();
        const firstAuthor = await author(firstGrantId);
        const request = {
            template: {
                name: 'Teamwork',
                description: 'Recognizes a shared contribution.',
                criteria: { narrative: 'Help a team complete one milestone.' },
            },
        };
        mocks.createBoost.mockResolvedValue({ id: boostId });
        mocks.countDraft.mockResolvedValueOnce(100).mockResolvedValueOnce(101);

        await expect(firstAuthor.draftRecognitionTemplate(request)).resolves.toMatchObject({
            boostId,
            status: 'DRAFT',
        });
        await expect(firstAuthor.draftRecognitionTemplate(request)).rejects.toMatchObject({
            code: 'TOO_MANY_REQUESTS',
        });
        expect(mocks.createBoost).toHaveBeenCalledTimes(1);

        const secondAuthor = await author(secondGrantId);
        await expect(secondAuthor.draftRecognitionTemplate(request)).resolves.toMatchObject({
            status: 'DRAFT',
        });
        expect(mocks.countDraft.mock.calls).toEqual([
            [`recognitionAuthorTemplateLimit|${firstGrantId}`, 86400],
            [`recognitionAuthorTemplateLimit|${firstGrantId}`, 86400],
            [`recognitionAuthorTemplateLimit|${secondGrantId}`, 86400],
        ]);
        expect(mocks.createBoost).toHaveBeenCalledTimes(2);
    });
});

describe('recognition template eligibility', () => {
    it.each([
        {
            label: 'a display-only anchor',
            status: 'LIVE',
            boost: JSON.stringify({ name: 'Teamwork', displayOnlyAnchor: true }),
        },
        { label: 'a malformed template', status: 'LIVE', boost: '{' },
        {
            label: 'a legacy template without a status',
            status: undefined,
            boost: badgeTemplateJson,
        },
    ])('omits $label from listing and rejects drafting it', async ({ status, boost }) => {
        const template = { id: boostId, status, boost };
        mocks.findBoost.mockResolvedValue(template);
        mocks.findBoosts.mockResolvedValue([template]);

        const caller = recognitionRouter.createCaller(await requestContext());

        await expect(caller.listRecognitionTemplates()).resolves.toEqual({ records: [] });
        await expect(caller.draftRecognition(input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect(mocks.countDraft).not.toHaveBeenCalled();
        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });
});

describe('recognition template listing', () => {
    const firstBoostId = '43a9c7a1-3160-4dca-958a-c1e06c5e0d3a';
    const draftBoostId = '972d01f9-0e1c-48d4-83d7-a2a3ae0f71d0';
    const forbiddenBoostId = 'c810406b-548f-421f-99b7-c87524afca3a';

    it('lists scoped templates the current issuer owns and can issue, with only summary fields', async () => {
        const live = {
            id: boostId,
            name: 'Teamwork',
            status: 'LIVE',
            boost: '{"private":"full badge template"}',
            meta: { private: 'issuer configuration' },
        };
        const provisional = { id: otherBoostId, status: 'PROVISIONAL', boost: badgeTemplateJson };
        const foreign = { id: firstBoostId, status: 'LIVE', boost: badgeTemplateJson };
        const unpublished = { id: draftBoostId, status: 'DRAFT' };
        const noIssuePermission = {
            id: forbiddenBoostId,
            status: 'LIVE',
            boost: badgeTemplateJson,
        };
        const scopedIds = [otherBoostId, forbiddenBoostId, draftBoostId, boostId, firstBoostId];
        mocks.findGrant.mockResolvedValue({
            ...grant,
            scope: scopedIds.map(id => `recognition:draft:${id}`).join(' '),
        });
        mocks.findBoosts.mockResolvedValue([
            provisional,
            noIssuePermission,
            unpublished,
            live,
            foreign,
        ]);
        mocks.findBoostOwner.mockImplementation(async ({ id }: { id: string }) => ({
            type: 'profile',
            profile: id === foreign.id ? otherIssuer : issuer,
        }));
        mocks.canIssueBoost.mockImplementation(
            async (_profile, { id }: { id: string }) => id !== noIssuePermission.id
        );

        const caller = recognitionRouter.createCaller(await requestContext());
        await expect(caller.listRecognitionTemplates()).resolves.toEqual({
            records: [
                { boostId, name: 'Teamwork', status: 'LIVE' },
                { boostId: otherBoostId, status: 'PROVISIONAL' },
            ],
        });
        expect(mocks.findBoosts).toHaveBeenCalledWith([...scopedIds].sort());
        expect(mocks.canIssueBoost).toHaveBeenCalledWith(issuer, noIssuePermission);
        expect(mocks.countDraft).not.toHaveBeenCalled();
        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

    it('advances the scoped cursor even when a page has no eligible results', async () => {
        mocks.findGrant.mockResolvedValue({
            ...grant,
            scope: [otherBoostId, boostId, firstBoostId]
                .map(id => `recognition:draft:${id}`)
                .join(' '),
        });
        mocks.findBoosts
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([
                { id: boostId, name: 'Teamwork', status: 'LIVE', boost: badgeTemplateJson },
            ])
            .mockResolvedValueOnce([
                { id: otherBoostId, status: 'PROVISIONAL', boost: badgeTemplateJson },
            ]);

        const caller = recognitionRouter.createCaller(await requestContext());
        const first = await caller.listRecognitionTemplates({ limit: 1 });
        expect(first).toEqual({ records: [], nextCursor: 1 });

        const second = await caller.listRecognitionTemplates({
            cursor: first.nextCursor,
            limit: 1,
        });
        expect(second).toEqual({
            records: [{ boostId, name: 'Teamwork', status: 'LIVE' }],
            nextCursor: 2,
        });

        await expect(
            caller.listRecognitionTemplates({ cursor: second.nextCursor, limit: 1 })
        ).resolves.toEqual({ records: [{ boostId: otherBoostId, status: 'PROVISIONAL' }] });
        expect(mocks.findBoosts.mock.calls).toEqual([
            [[firstBoostId]],
            [[boostId]],
            [[otherBoostId]],
        ]);
    });

    it('rejects a legacy grant even when it carries an exact draft scope', async () => {
        const caller = recognitionRouter.createCaller(
            await requestContext({ nonce: `auth-grant:${grantId}` })
        );
        await expect(caller.listRecognitionTemplates()).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        expect(mocks.findBoosts).not.toHaveBeenCalled();
    });

    it('rejects a revoked grant before reading templates', async () => {
        mocks.findGrant.mockResolvedValue({ isChallengeValid: false, scope: '' });
        const caller = recognitionRouter.createCaller(await requestContext());
        await expect(caller.listRecognitionTemplates()).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        expect(mocks.findBoosts).not.toHaveBeenCalled();
    });

    it.each(['recognition:draft:*', `${scope} boosts:read`])(
        'rejects a wildcard or mixed scope: %s',
        async candidate => {
            mocks.findGrant.mockResolvedValue({ ...grant, scope: candidate });
            const caller = recognitionRouter.createCaller(await requestContext());
            await expect(caller.listRecognitionTemplates()).rejects.toMatchObject({
                code: 'UNAUTHORIZED',
            });
            expect(mocks.findBoosts).not.toHaveBeenCalled();
        }
    );
});

describe('recognition approval identity', () => {
    const originalDelegates = environment.RECOGNITION_APPROVAL_DELEGATES;
    const recipient = { profileId: input.recipientProfileId, did: 'did:key:recipient' };
    const delegate = { profileId: 'delegate', did: 'did:key:delegate' };
    const reviewInput = {
        issuerProfileId: issuer.profileId,
        grantId,
        draftId: 'b77e5f51-f8c4-487e-b9f0-a89fad93cde4',
        signingAuthority: { endpoint: 'https://signer.example.test', name: 'school' },
    };
    const savedReceipt = {
        boostUri: `lc:network:network.example.test/trpc:boost:${boostId}`,
        challenge: 'recognition-v1.approved',
        expiresAt: '2030-01-01T00:00:00.000Z',
    };

    const signedIn = async (profile = issuer) => {
        const context = await createContext({ req: { headers: new Map() } });
        mocks.findProfileByDid.mockResolvedValue(profile);
        return recognitionRouter.createCaller({
            ...context,
            user: {
                did: profile.did,
                isChallengeValid: true,
                isHolderVerified: true,
                scope: '*:*',
            },
        });
    };

    beforeEach(() => {
        environment.RECOGNITION_APPROVAL_DELEGATES = undefined;
        mocks.findProfileById.mockImplementation(
            async (profileId: string) =>
                [issuer, recipient, delegate].find(profile => profile.profileId === profileId) ??
                null
        );
        mocks.findGrantById.mockResolvedValue({ ...grant, challenge, status: 'active' });
        mocks.ownsGrant.mockResolvedValue(true);
        mocks.findSigningAuthority.mockResolvedValue({ relationship: { did: 'did:key:signer' } });
        mocks.readApproval.mockResolvedValue(null);
        mocks.saveApproval.mockImplementation(async approval => ({ ...approval, ...savedReceipt }));
        mocks.findBoost.mockResolvedValue({
            id: boostId,
            name: 'Teamwork',
            status: 'PROVISIONAL',
            boost: badgeTemplateJson,
            findRelationships: async () => [],
        });
        vi.spyOn(cache.node, 'get').mockResolvedValue(
            JSON.stringify({
                ...input,
                issuerProfileId: issuer.profileId,
                grantId,
                expiresAt: new Date(Date.now() + 60_000).toISOString(),
            })
        );
    });

    afterEach(() => {
        environment.RECOGNITION_APPROVAL_DELEGATES = originalDelegates;
    });

    const setBatchFixture = (
        draftIds = [reviewInput.draftId],
        {
            batchExpiresAt = new Date(Date.now() + 120_000).toISOString(),
            draftExpiresAt = batchExpiresAt,
        }: { batchExpiresAt?: string; draftExpiresAt?: string } = {}
    ) => {
        const batchId = 'a'.repeat(64);
        vi.mocked(cache.node.get).mockResolvedValueOnce(
            JSON.stringify({
                batchId,
                issuerProfileId: issuer.profileId,
                grantId,
                expiresAt: batchExpiresAt,
                drafts: draftIds.map(draftId => ({
                    ...input,
                    draftId,
                    issuerProfileId: issuer.profileId,
                    grantId,
                    expiresAt: draftExpiresAt,
                })),
            })
        );
        return batchId;
    };

    it('denies access before disclosing a batch if the issuer no longer owns its grant', async () => {
        const owner = await signedIn();
        mocks.ownsGrant.mockResolvedValue(false);
        const batchId = setBatchFixture();
        await expect(owner.reviewBatch({ batchId })).rejects.toMatchObject({ code: 'NOT_FOUND' });
        setBatchFixture();
        await expect(
            owner.approveBatch({
                batchId,
                selected: [{ draftId: reviewInput.draftId, reviewDigest: 'd'.repeat(64) }],
            })
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
        expect(mocks.getPrimarySigningAuthority).not.toHaveBeenCalled();
        expect(mocks.readApproval).not.toHaveBeenCalled();
    });

    it('allows the owner to review and approve a live batch after its standalone draft expires', async () => {
        const owner = await signedIn();
        const draftExpiresAt = new Date(Date.now() - 1_000).toISOString();
        mocks.getPrimarySigningAuthority.mockResolvedValue({
            signingAuthority: { endpoint: reviewInput.signingAuthority.endpoint },
            relationship: { name: reviewInput.signingAuthority.name },
        });
        vi.mocked(cache.node.get).mockResolvedValue(
            JSON.stringify({
                ...input,
                issuerProfileId: issuer.profileId,
                grantId,
                expiresAt: draftExpiresAt,
            })
        );
        await expect(owner.reviewDraft(reviewInput)).rejects.toMatchObject({ code: 'NOT_FOUND' });

        const batchId = setBatchFixture(undefined, { draftExpiresAt });
        const { nominations } = await owner.reviewBatch({ batchId });
        const nomination = nominations[0];
        if (nomination?.status !== 'pending') throw new Error('Expected a pending nomination');
        const { draftId, reviewDigest } = nomination;

        setBatchFixture(undefined, { draftExpiresAt });
        await expect(
            owner.approveBatch({ batchId, selected: [{ draftId, reviewDigest }] })
        ).resolves.toEqual({
            results: [{ draftId, status: 'approved', claim: savedReceipt }],
        });
        expect(mocks.saveApproval).toHaveBeenCalledOnce();
    });

    it('rejects review and approval when the batch window has expired', async () => {
        const owner = await signedIn();
        const batchExpiresAt = new Date(Date.now() - 1_000).toISOString();
        const batchId = setBatchFixture(undefined, { batchExpiresAt });
        await expect(owner.reviewBatch({ batchId })).rejects.toMatchObject({ code: 'NOT_FOUND' });
        setBatchFixture(undefined, { batchExpiresAt });
        await expect(
            owner.approveBatch({
                batchId,
                selected: [{ draftId: reviewInput.draftId, reviewDigest: 'd'.repeat(64) }],
            })
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
        expect(mocks.saveApproval).not.toHaveBeenCalled();
    });

    it('preserves approved history without a primary signer or a current template name', async () => {
        const owner = await signedIn();
        mocks.findGrantById.mockResolvedValue({ ...grant, challenge, status: 'revoked' });
        mocks.getPrimarySigningAuthority.mockResolvedValue(null);
        mocks.findBoosts.mockResolvedValue([]);
        mocks.readApproval.mockResolvedValue({
            ...savedReceipt,
            issuerProfileId: issuer.profileId,
            issuerDid: issuer.did,
            recipientProfileId: recipient.profileId,
            recipientDid: recipient.did,
            grantId,
        });
        const batchId = setBatchFixture();
        const review = await owner.reviewBatch({ batchId });
        expect(review.nominations).toMatchObject([{ status: 'approved', claim: savedReceipt }]);
        expect(review.nominations[0]).not.toHaveProperty('badgeName', expect.any(String));
        expect(mocks.ownsGrant).toHaveBeenCalledWith(grantId, issuer.profileId);
        expect(mocks.getPrimarySigningAuthority).not.toHaveBeenCalled();
    });

    it('looks up shared approved badge names once and keeps only unsigned nominations unavailable', async () => {
        const owner = await signedIn();
        const approvedDraftIds = [reviewInput.draftId, randomUUID()];
        const pendingDraftIds = [randomUUID(), randomUUID()];
        mocks.readApproval.mockImplementation(async (draftId: string) =>
            approvedDraftIds.includes(draftId)
                ? {
                      ...savedReceipt,
                      issuerProfileId: issuer.profileId,
                      issuerDid: issuer.did,
                      recipientProfileId: recipient.profileId,
                      recipientDid: recipient.did,
                      grantId,
                  }
                : null
        );
        mocks.getPrimarySigningAuthority.mockResolvedValue(null);
        mocks.findBoosts.mockResolvedValue([
            {
                id: boostId,
                name: 'Teamwork',
                status: 'PROVISIONAL',
                boost: badgeTemplateJson,
            },
        ]);
        const batchId = setBatchFixture([...approvedDraftIds, ...pendingDraftIds]);

        await expect(owner.reviewBatch({ batchId })).resolves.toMatchObject({
            nominations: [
                ...approvedDraftIds.map(draftId => ({
                    draftId,
                    status: 'approved',
                    badgeName: 'Teamwork',
                    claim: savedReceipt,
                })),
                ...pendingDraftIds.map(draftId => ({ draftId, status: 'unavailable' })),
            ],
        });
        expect(mocks.getPrimarySigningAuthority).toHaveBeenCalledTimes(1);
        expect(mocks.findBoosts.mock.calls).toEqual([[[boostId]]]);
        expect(mocks.findBoostOwner).toHaveBeenCalledTimes(1);
        expect(mocks.findBoost).not.toHaveBeenCalled();
    });

    it('approves a provisional template and keeps controller DIDs internal', async () => {
        const owner = await signedIn();
        const review = await owner.reviewDraft(reviewInput);
        expect(review.recipientProfileId).toBe(recipient.profileId);
        expect(review).not.toHaveProperty('recipientDid');
        expect(review).not.toHaveProperty('issuerDid');
        await expect(
            owner.approveDraft({ ...reviewInput, reviewDigest: review.reviewDigest })
        ).resolves.toEqual(savedReceipt);
        expect(mocks.saveApproval).toHaveBeenCalledWith(
            expect.objectContaining({
                issuerDid: issuer.did,
                recipientDid: recipient.did,
                signingAuthority: { ...reviewInput.signingAuthority, did: 'did:key:signer' },
            })
        );
    });

    it('requires a current recipient controller at review and approval', async () => {
        const owner = await signedIn();
        const review = await owner.reviewDraft(reviewInput);
        mocks.findProfileById.mockImplementation(async (profileId: string) =>
            profileId === issuer.profileId ? issuer : { ...recipient, did: 'did:key:other' }
        );
        await expect(
            owner.approveDraft({ ...reviewInput, reviewDigest: review.reviewDigest })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        expect(mocks.saveApproval).not.toHaveBeenCalled();
        mocks.findProfileById.mockImplementation(async (profileId: string) =>
            profileId === issuer.profileId ? issuer : null
        );
        await expect(owner.reviewDraft(reviewInput)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('checks the original issuer controller before returning an earlier approval', async () => {
        const owner = await signedIn();
        const review = await owner.reviewDraft(reviewInput);
        const approvalInput = { ...reviewInput, reviewDigest: review.reviewDigest };
        await owner.approveDraft(approvalInput);
        const [approved] = mocks.saveApproval.mock.calls[0]!;
        mocks.readApproval.mockResolvedValue({ ...approved, ...savedReceipt });
        await expect(owner.approveDraft(approvalInput)).resolves.toEqual(savedReceipt);

        const revisedIssuer = { ...issuer, did: 'did:key:current-owner' };
        mocks.findProfileById.mockResolvedValue(revisedIssuer);
        const caller = await signedIn(revisedIssuer);
        await expect(caller.approveDraft(approvalInput)).rejects.toMatchObject({
            code: 'NOT_FOUND',
        });
        expect(mocks.saveApproval).toHaveBeenCalledTimes(1);
    });

    it('lets the signed-in owner approve even when the delegate configuration is malformed', async () => {
        environment.RECOGNITION_APPROVAL_DELEGATES = '{';
        const owner = await signedIn();
        const review = await owner.reviewDraft(reviewInput);
        await expect(
            owner.approveDraft({ ...reviewInput, reviewDigest: review.reviewDigest })
        ).resolves.toEqual(savedReceipt);
    });

    it('authorizes a named delegate by the stored controller instead of the profile handle', async () => {
        environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({ [issuer.did]: delegate.did });
        const authorized = await signedIn({ ...delegate, displayName: 'Delegate' });
        await expect(authorized.reviewDraft(reviewInput)).resolves.toHaveProperty('draftId');
        const sameHandle = await signedIn({
            ...delegate,
            did: 'did:key:other',
            displayName: 'Other',
        });
        await expect(sameHandle.reviewDraft(reviewInput)).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({
            [issuer.profileId]: delegate.profileId,
        });
        const legacyDelegate = await signedIn({ ...delegate, displayName: 'Delegate' });
        await expect(legacyDelegate.reviewDraft(reviewInput)).rejects.toMatchObject({
            code: 'SERVICE_UNAVAILABLE',
        });
    });
});
