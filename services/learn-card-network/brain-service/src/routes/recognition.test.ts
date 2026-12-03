import { randomUUID } from 'node:crypto';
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
    findPrimarySigningAuthority: vi.fn(),
    readApproval: vi.fn(),
    saveApproval: vi.fn(),
    findProfileByDid: vi.fn(),
    findProfileById: vi.fn(),
    findBoost: vi.fn(),
    findBoosts: vi.fn(),
    createBoost: vi.fn(),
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

vi.mock('@accesslayer/signing-authority/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/signing-authority/relationships/read')>()),
    getSigningAuthorityForUserByName: mocks.findSigningAuthority,
    getPrimarySigningAuthorityForUser: mocks.findPrimarySigningAuthority,
}));
vi.mock('src/recognition/approvals', async importOriginal => ({
    ...(await importOriginal<typeof import('src/recognition/approvals')>()),
    getRecognitionApproval: mocks.readApproval,
    saveRecognitionApproval: mocks.saveApproval,
}));

import cache from '@cache';
import { environment } from '@environment';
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
        expect(mocks.findPrimarySigningAuthority).not.toHaveBeenCalled();
        expect(mocks.readApproval).not.toHaveBeenCalled();
    });

    it('allows the owner to review and approve a live batch after its standalone draft expires', async () => {
        const owner = await signedIn();
        const draftExpiresAt = new Date(Date.now() - 1_000).toISOString();
        mocks.findPrimarySigningAuthority.mockResolvedValue({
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
        mocks.findPrimarySigningAuthority.mockResolvedValue(null);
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
        expect(mocks.findPrimarySigningAuthority).not.toHaveBeenCalled();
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
        mocks.findPrimarySigningAuthority.mockResolvedValue(null);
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
        expect(mocks.findPrimarySigningAuthority).toHaveBeenCalledTimes(1);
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
