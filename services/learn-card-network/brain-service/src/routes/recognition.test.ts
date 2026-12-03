import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACT_AS_HEADER } from '@learncard/types';

const mocks = vi.hoisted(() => ({
    verifyPresentation: vi.fn(),
    findGrant: vi.fn(),
    findProfileByDid: vi.fn(),
    findProfileById: vi.fn(),
    findBoost: vi.fn(),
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
vi.mock('@accesslayer/boost/read', () => ({ getBoostById: mocks.findBoost }));
vi.mock('@accesslayer/boost/relationships/read', () => ({
    getBoostOwner: mocks.findBoostOwner,
    canProfileIssueBoost: mocks.canIssueBoost,
}));

import cache from '@cache';
import { createContext, didRoute, t } from './index';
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

const legacyRouter = t.router({ getDid: didRoute.query(({ ctx }) => ctx.user.did) });

type RequestOptions = { holder?: string; signer?: string | null; nonce?: string; actAs?: string };
const requestContext = async ({
    holder,
    signer,
    nonce = challenge,
    actAs,
}: RequestOptions = {}) => {
    const headers = new Map<string, string>();
    const { domain } = await createContext({ req: { headers } });
    const vp = { holder: holder ?? `did:web:${domain}:users:${issuer.profileId}` };
    const iss = signer === undefined ? vp.holder : signer;
    const payload = Buffer.from(JSON.stringify({ iss, vp, nonce })).toString('base64url');
    headers.set('authorization', `Bearer e30.${payload}.signature`);
    if (actAs !== undefined) headers.set(ACT_AS_HEADER, actAs);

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
    mocks.findBoost.mockResolvedValue({ id: boostId, status: 'LIVE', boost: '{}' });
    mocks.findBoostOwner.mockResolvedValue({ type: 'profile', profile: issuer });
    mocks.canIssueBoost.mockResolvedValue(true);
    vi.spyOn(cache, 'incr').mockImplementation(mocks.countDraft.mockResolvedValue(1));
    vi.spyOn(cache.node, 'setex').mockImplementation(mocks.storeDraft.mockResolvedValue('OK'));
});

afterEach(() => vi.restoreAllMocks());

describe('recognition draft authorization', () => {
    it.each(['LIVE', 'PROVISIONAL'])('stores an intent for an owned %s template', async status => {
        const boost = { id: boostId, status, boost: '{}' };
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

            await expect(caller.draftRecognition(input)).rejects.toMatchObject({
                code: 'UNAUTHORIZED',
            });
            expect(ctx.user).toBeUndefined();
            expect(mocks.findGrant).not.toHaveBeenCalled();
            expect(mocks.findBoost).not.toHaveBeenCalled();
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

    it.each(['{"displayOnlyAnchor":true}', 'invalid JSON'])(
        'rejects a published Boost without a usable template body (%s)',
        async boost => {
            mocks.findBoost.mockResolvedValue({ id: boostId, status: 'LIVE', boost });

            await expect(draft()).rejects.toMatchObject({ code: 'FORBIDDEN' });
            expect(mocks.findBoostOwner).not.toHaveBeenCalled();
            expect(mocks.storeDraft).not.toHaveBeenCalled();
        }
    );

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
