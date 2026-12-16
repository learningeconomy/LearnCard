import { createHmac } from 'node:crypto';

import { resolveTenantFromRequest } from '@learncard/email-templates';
import { CompactEncrypt } from 'jose';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createMemoryKv } from '../oauth/kv';
import { readPersonalSendGrant } from '../recognition/oauth/personalSendGrant';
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
    readRecognitionBrokerKey: vi.fn(),
    getRecognitionOAuthKv: vi.fn(),
    createPersonalEmailInboxBinding: vi.fn(),
    issueKeyedInboxCredential: vi.fn(),
    enforceRateLimitOnce: vi.fn(),
    isPersonalChatPilot: vi.fn(),
    getPrimarySigningAuthorityForUser: vi.fn(),
}));

vi.mock('@accesslayer/profile/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/profile/read')>()),
    getProfileByDid: mocks.getProfileByDid,
}));
vi.mock('@accesslayer/profile/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/profile/relationships/read')>()),
    getManagedServiceProfiles: mocks.getManagedServiceProfiles,
}));
vi.mock('@accesslayer/signing-authority/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/signing-authority/relationships/read')>()),
    getPrimarySigningAuthorityForUser: mocks.getPrimarySigningAuthorityForUser,
}));
vi.mock('@helpers/rateLimit.helpers', () => ({
    enforceRateLimits: vi.fn(),
    enforceRateLimitOnce: mocks.enforceRateLimitOnce,
}));
vi.mock('@helpers/inbox.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/inbox.helpers')>()),
    createPersonalEmailInboxBinding: mocks.createPersonalEmailInboxBinding,
}));
vi.mock('@helpers/inbox-queue.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/inbox-queue.helpers')>()),
    issueKeyedInboxCredential: mocks.issueKeyedInboxCredential,
}));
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
    readRecognitionBrokerKey: mocks.readRecognitionBrokerKey,
    getRecognitionOAuthKv: mocks.getRecognitionOAuthKv,
    isPersonalChatPilot: mocks.isPersonalChatPilot,
}));

const request = 'a'.repeat(43);
const redirectUrl = 'https://chatgpt.com/connector_platform_oauth_redirect';
const person = { profileId: 'taylor', did: 'did:key:z6MkTay1R', displayName: 'Taylor' };
const pending = { clientId: 'https://chatgpt.com/oauth/client.json', clientName: 'ChatGPT' };
const brokerKey = Buffer.alloc(32, 6);
const proposal = {
    proposalId: 'c52c54f3-aa67-4fe5-8cc9-b94b1fb97cde',
    senderProfileId: person.profileId,
    recipientEmail: 'recipient@example.test',
    name: 'Patient Teacher',
    description: 'For explaining a hard topic.',
};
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

const sealEmailProposal = (
    fields: Partial<typeof proposal & { expiresAt: number; senderDid: string }> = {},
    type = 'learncard-recognition-email+jwe'
): Promise<string> => {
    const key = createHmac('sha256', brokerKey)
        .update('learncard:recognition-personal-email:v1', 'utf8')
        .digest();
    const bytes = new TextEncoder().encode(
        JSON.stringify({
            ...proposal,
            senderDid: person.did,
            expiresAt: Math.floor(Date.now() / 1000) + 60,
            ...fields,
        })
    );
    return new CompactEncrypt(bytes)
        .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: type })
        .encrypt(key);
};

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

    it('creates a personal chat grant only for the pilot wallet with a registered signer', async () => {
        const kv = createMemoryKv();
        mocks.getRecognitionOAuthKv.mockReturnValue(kv);
        const client = caller();
        await expect(client.getConsent({ request })).resolves.not.toHaveProperty(
            'personalSendInChatAvailable'
        );
        await expect(client.decide({ request, personalSendInChat: true })).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });

        mocks.isPersonalChatPilot.mockReturnValue(true);
        await expect(client.getConsent({ request })).resolves.toMatchObject({
            personalSendInChatAvailable: true,
        });
        await expect(client.decide({ request, personalSendInChat: true })).rejects.toMatchObject({
            code: 'PRECONDITION_FAILED',
        });
        expect(mocks.recordApproval).not.toHaveBeenCalled();

        mocks.getPrimarySigningAuthorityForUser.mockResolvedValue({});
        await expect(client.decide({ request, personalSendInChat: true })).resolves.toEqual({
            redirectUrl,
        });
        const [approval] = mocks.recordApproval.mock.lastCall!;
        expect(approval).toMatchObject({
            subject: person.did,
            personalProfileId: person.profileId,
            personalSendInChat: true,
        });
        await expect(readPersonalSendGrant(kv, approval.grantId)).resolves.toMatchObject({
            clientId: pending.clientId,
            subject: person.did,
            profileId: person.profileId,
        });
        await expect(readPersonalSendGrant(kv, approval.grantId)).resolves.not.toHaveProperty(
            'templatesEnabled'
        );
        expect(mocks.createRecognitionConnection).not.toHaveBeenCalled();
    });

    it('requires explicit chat consent to enable personal templates', async () => {
        const kv = createMemoryKv();
        mocks.getRecognitionOAuthKv.mockReturnValue(kv);
        mocks.isPersonalChatPilot.mockReturnValue(true);
        mocks.getPrimarySigningAuthorityForUser.mockResolvedValue({});
        const client = caller();

        await expect(client.decide({ request, personalTemplates: true })).rejects.toMatchObject({
            code: 'BAD_REQUEST',
        });
        expect(mocks.recordApproval).not.toHaveBeenCalled();
        await expect(
            client.decide({ request, personalSendInChat: true, personalTemplates: true })
        ).resolves.toEqual({ redirectUrl });
        const [approval] = mocks.recordApproval.mock.lastCall!;
        await expect(readPersonalSendGrant(kv, approval.grantId)).resolves.toMatchObject({
            templatesEnabled: true,
        });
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

describe('Recognition personal email proposal', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.getProfileByDid.mockResolvedValue(person);
        mocks.readRecognitionBrokerKey.mockReturnValue(brokerKey);
        mocks.getRecognitionOAuthKv.mockReturnValue(createMemoryKv());
    });

    it('opens the sealed proposal for the authenticated sender without authorizing a send', async () => {
        const envelope = await sealEmailProposal();

        await expect(caller().openPersonalEmailProposal({ envelope })).resolves.toEqual({
            ...proposal,
            expiresAt: expect.any(Number),
        });
        expect(mocks.completeConsent).not.toHaveBeenCalled();
        expect(mocks.createRecognitionConnection).not.toHaveBeenCalled();
        expect(mocks.issueKeyedInboxCredential).not.toHaveBeenCalled();
    });

    it('confirms the same sealed email with a stable issuance body and no private receipt data', async () => {
        const destination = {
            senderDid: person.did,
            recipientEmail: proposal.recipientEmail,
            recipient: { type: 'claimEmail' },
        };
        mocks.createPersonalEmailInboxBinding.mockResolvedValue(destination);
        const inboxReceipt = { status: 'PENDING', claimUrl: 'https://example.test/private-claim' };
        mocks.issueKeyedInboxCredential
            .mockImplementationOnce(async (_profile, _input, _ctx, _binding, takeQuota) => {
                await takeQuota();
                return inboxReceipt;
            })
            .mockResolvedValueOnce(inboxReceipt);
        const envelope = await sealEmailProposal({ recipientEmail: 'RECIPIENT@example.test' });
        const client = caller();

        await expect(client.openPersonalEmailProposal({ envelope })).resolves.toMatchObject({
            recipientEmail: proposal.recipientEmail,
        });
        expect(mocks.issueKeyedInboxCredential).not.toHaveBeenCalled();
        await expect(client.confirmPersonalEmailProposal({ envelope })).resolves.toEqual({
            status: 'emailPending',
        });
        mocks.createPersonalEmailInboxBinding.mockResolvedValue({
            ...destination,
            recipient: { type: 'verifiedWallet', did: 'did:key:lateAccount' },
        });
        await expect(client.confirmPersonalEmailProposal({ envelope })).resolves.toEqual({
            status: 'emailPending',
        });
        expect(mocks.createPersonalEmailInboxBinding).toHaveBeenCalledExactlyOnceWith(
            person,
            proposal.recipientEmail
        );
        expect(mocks.issueKeyedInboxCredential.mock.calls[0]?.[1]).toEqual(
            mocks.issueKeyedInboxCredential.mock.calls[1]?.[1]
        );
        expect(mocks.issueKeyedInboxCredential).toHaveBeenLastCalledWith(
            person,
            expect.objectContaining({
                recipient: { type: 'email', value: proposal.recipientEmail },
                idempotencyKey: `recognition-personal-email:${proposal.proposalId}`,
            }),
            expect.anything(),
            destination,
            expect.any(Function)
        );
        expect(mocks.enforceRateLimitOnce).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                key: `recognitionPersonalEmailSend|${person.profileId}`,
                limit: 10,
            }),
            proposal.proposalId,
            expect.any(Number)
        );
    });

    it('rejects a proposal for a different wallet even when it now has the same username', async () => {
        const replacement = { ...person, did: 'did:key:z6MkTay2R' };
        mocks.getProfileByDid.mockResolvedValue(replacement);

        await expect(
            caller({ did: replacement.did }).openPersonalEmailProposal({
                envelope: await sealEmailProposal(),
            })
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('keeps the recipient private from another signed-in profile', async () => {
        const other = { profileId: 'someone-else', did: 'did:key:z6MkTay3R' };
        mocks.getProfileByDid.mockResolvedValue(other);

        await expect(
            caller({ did: other.did }).openPersonalEmailProposal({
                envelope: await sealEmailProposal(),
            })
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('rejects an expired proposal and one sealed for a different purpose', async () => {
        const client = caller();
        const expired = await sealEmailProposal({ expiresAt: Math.floor(Date.now() / 1000) });
        const wrongType = await sealEmailProposal({}, 'another-purpose+jwe');

        for (const envelope of [expired, wrongType]) {
            await expect(client.openPersonalEmailProposal({ envelope })).rejects.toMatchObject({
                code: 'NOT_FOUND',
            });
        }
    });

    it('rejects an altered envelope and requires a verified personal holder', async () => {
        const envelope = await sealEmailProposal();
        const tagStart = envelope.lastIndexOf('.') + 1;
        const altered = `${envelope.slice(0, tagStart)}${envelope[tagStart] === 'A' ? 'B' : 'A'}${envelope.slice(tagStart + 1)}`;

        await expect(
            caller().openPersonalEmailProposal({ envelope: altered })
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(
            caller({ isHolderVerified: false }).openPersonalEmailProposal({ envelope })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });
});
