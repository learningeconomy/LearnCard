import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACT_AS_HEADER, RECOGNITION_DRAFT_GRANT_HEADER } from '@learncard/types';

const mocks = vi.hoisted(() => ({
    verifyPresentation: vi.fn(),
    findGrant: vi.fn(),
    findProfileByDid: vi.fn(),
    findProfileById: vi.fn(),
    findBoost: vi.fn(),
    findBoosts: vi.fn(),
    findBoostOwner: vi.fn(),
    canIssueBoost: vi.fn(),
    countDraft: vi.fn(),
    storeDraft: vi.fn(),
}));

vi.mock('@helpers/learnCard.helpers', () => ({
    getEmptyLearnCard: async () => ({ invoke: { verifyPresentation: mocks.verifyPresentation } }),
}));
vi.mock('@accesslayer/auth-grant/read', () => ({
    isAuthGrantChallengeValidForDID: mocks.findGrant,
}));
vi.mock('@accesslayer/profile/read', () => ({
    getProfileByDid: mocks.findProfileByDid,
    getProfileByProfileId: mocks.findProfileById,
}));
vi.mock('@accesslayer/boost/read', () => ({
    getBoostById: mocks.findBoost,
    getBoostsByIds: mocks.findBoosts,
}));
vi.mock('@accesslayer/boost/relationships/read', () => ({
    getBoostOwner: mocks.findBoostOwner,
    canProfileIssueBoost: mocks.canIssueBoost,
}));

import cache from '@cache';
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
};
const requestContext = async ({
    holder,
    signer,
    nonce = challenge,
    actAs,
    expectedGrantId,
}: RequestOptions = {}) => {
    const headers = new Map<string, string>();
    const { domain } = await createContext({ req: { headers } });
    const vp = { holder: holder ?? `did:web:${domain}:users:${issuer.profileId}` };
    const iss = signer === undefined ? vp.holder : signer;
    const payload = Buffer.from(JSON.stringify({ iss, vp, nonce })).toString('base64url');
    headers.set('authorization', `Bearer e30.${payload}.signature`);
    if (actAs !== undefined) headers.set(ACT_AS_HEADER, actAs);
    if (expectedGrantId !== undefined) {
        headers.set(RECOGNITION_DRAFT_GRANT_HEADER, expectedGrantId);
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
        approverProfileId: issuer.profileId,
        recipientProfileId: recipient.profileId,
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
        const read = vi.spyOn(cache.node, 'get').mockResolvedValueOnce(JSON.stringify(approval));
        const caller = await holder();

        await expect(caller.getMyRecognitionClaim({ draftId })).resolves.toEqual(receipt);
        expect(read).toHaveBeenCalledWith(`recognitionApproval:v1:draft|${draftId}`);
    });

    it('does not distinguish other recipients, missing approvals, and expired links', async () => {
        const read = vi.spyOn(cache.node, 'get');
        read.mockResolvedValueOnce(JSON.stringify(approval));
        const issuerCaller = await holder({ did: issuer.did });
        await expect(issuerCaller.getMyRecognitionClaim({ draftId })).resolves.toBeNull();

        read.mockResolvedValueOnce(null);
        read.mockResolvedValueOnce(
            JSON.stringify({ ...approval, expiresAt: '2000-01-01T00:00:00.000Z' })
        );
        const recipientCaller = await holder();
        await expect(recipientCaller.getMyRecognitionClaim({ draftId })).resolves.toBeNull();
        await expect(recipientCaller.getMyRecognitionClaim({ draftId })).resolves.toBeNull();
    });

    it.each([{ isHolderVerified: false }, { isAuthGrant: true }, { onBehalfOf: 'manager' }])(
        'rejects a non-direct claim lookup (%j) before reading any receipt',
        async overrides => {
            const read = vi.spyOn(cache.node, 'get');
            const caller = await holder(overrides);
            await expect(caller.getMyRecognitionClaim({ draftId })).rejects.toMatchObject({
                code: 'FORBIDDEN',
            });
            expect(read).not.toHaveBeenCalled();
        }
    );

    it('keeps a dedicated draft grant away from recipient claim material', async () => {
        const read = vi.spyOn(cache.node, 'get');
        const caller = recognitionRouter.createCaller(await requestContext());

        await expect(caller.getMyRecognitionClaim({ draftId })).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        expect(read).not.toHaveBeenCalled();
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

    it('rejects a credential for a different grant before executing the tool', async () => {
        const caller = recognitionRouter.createCaller(
            await requestContext({ expectedGrantId: 'another-grant' })
        );

        await expect(caller.getDraftGrantBinding()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
        await expect(caller.listRecognitionTemplates()).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        await expect(caller.draftRecognition(input)).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        expect(mocks.findBoosts).not.toHaveBeenCalled();
        expect(mocks.storeDraft).not.toHaveBeenCalled();
    });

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
