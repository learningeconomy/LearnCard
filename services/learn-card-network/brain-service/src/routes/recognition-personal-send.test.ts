import { createHmac, randomBytes } from 'node:crypto';
import { resolveTenantFromRequest } from '@learncard/email-templates';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createMemoryKv, type OAuthKv } from '../oauth/kv';
import { createContext, type Context } from './index';
import { recognitionPersonalSendRouter } from './recognition-personal-send';

const deps = vi.hoisted(() => ({
    getProfileByProfileId: vi.fn(),
    getProfilesThatManageAProfile: vi.fn(),
    getPrimarySigningAuthorityForUser: vi.fn(),
    isRelationshipBlocked: vi.fn(),
    createBoost: vi.fn(),
    sendBoost: vi.fn(),
    issueCredentialWithSigningAuthority: vi.fn(),
    readPersonalSendGrant: vi.fn(),
    isPersonalChatPilot: vi.fn(),
    getRecognitionOAuthKv: vi.fn<() => OAuthKv>(),
    readRecognitionBrokerKey: vi.fn<() => Buffer>(),
}));

vi.mock('@accesslayer/profile/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/profile/read')>()),
    getProfileByProfileId: deps.getProfileByProfileId,
}));
vi.mock('@accesslayer/profile/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/profile/relationships/read')>()),
    getProfilesThatManageAProfile: deps.getProfilesThatManageAProfile,
}));
vi.mock('@accesslayer/signing-authority/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/signing-authority/relationships/read')>()),
    getPrimarySigningAuthorityForUser: deps.getPrimarySigningAuthorityForUser,
}));
vi.mock('@helpers/connection.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/connection.helpers')>()),
    isRelationshipBlocked: deps.isRelationshipBlocked,
}));
vi.mock('@accesslayer/boost/create', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/boost/create')>()),
    createBoost: deps.createBoost,
}));
vi.mock('@helpers/boost.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/boost.helpers')>()),
    sendBoost: deps.sendBoost,
}));
vi.mock('@helpers/signingAuthority.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/signingAuthority.helpers')>()),
    issueCredentialWithSigningAuthority: deps.issueCredentialWithSigningAuthority,
}));
vi.mock('@helpers/rateLimit.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/rateLimit.helpers')>()),
    enforceRateLimits: vi.fn(),
}));
vi.mock('../recognition/oauth/personalSendGrant', async importOriginal => ({
    ...(await importOriginal<typeof import('../recognition/oauth/personalSendGrant')>()),
    readPersonalSendGrant: deps.readPersonalSendGrant,
}));
vi.mock('../recognition/oauth/runtime', async importOriginal => ({
    ...(await importOriginal<typeof import('../recognition/oauth/runtime')>()),
    getRecognitionOAuthKv: deps.getRecognitionOAuthKv,
    isPersonalChatPilot: deps.isPersonalChatPilot,
    readRecognitionBrokerKey: deps.readRecognitionBrokerKey,
}));

const grantId = '29cb50f1-7b3f-4bfd-9089-9934909ea024';
const sender = { did: 'did:key:z6MkBaseSender', profileId: 'alice', displayName: 'Alice' };
const recipient = { did: 'did:key:z6MkBaseReceiver', profileId: 'taylor', displayName: 'Taylor' };
const clientId = 'https://chatgpt.com/oauth/client.json';
const brokerKey = Buffer.alloc(32, 7);
const expiresAt = () => Math.floor(Date.now() / 1000) + 30;
const input = {
    recipientProfileId: 'taylor',
    name: 'Post-Quantum Cryptography Guide',
    description: 'Thank you for explaining post-quantum cryptography.',
};

const context = (): Context => ({
    recognitionPersonalSend: { grantId, clientId, subject: sender.did, expiresAt: expiresAt() },
    domain: 'example.test',
    tenant: resolveTenantFromRequest({}),
});
const caller = () => recognitionPersonalSendRouter.createCaller(context());
const confirmation = ({
    proposalId,
    confirmationToken,
}: {
    proposalId: string;
    confirmationToken: string;
}) => ({
    proposalId,
    confirmationToken,
});

describe('confirmed personal badge delivery', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        deps.getRecognitionOAuthKv.mockReturnValue(createMemoryKv());
        deps.readRecognitionBrokerKey.mockReturnValue(brokerKey);
        deps.isPersonalChatPilot.mockReturnValue(true);
        deps.readPersonalSendGrant.mockResolvedValue({
            grantId,
            clientId,
            subject: sender.did,
            profileId: sender.profileId,
        });
        deps.getProfileByProfileId.mockImplementation(async id =>
            id === sender.profileId ? sender : id === recipient.profileId ? recipient : null
        );
        deps.getProfilesThatManageAProfile.mockResolvedValue([]);
        deps.getPrimarySigningAuthorityForUser.mockResolvedValue({
            signingAuthority: { endpoint: 'https://signer.example.test' },
            relationship: { name: 'primary', did: 'did:key:signer' },
        });
        deps.isRelationshipBlocked.mockResolvedValue(false);
        deps.createBoost.mockResolvedValue({ dataValues: { id: 'personal-boost' } });
        deps.issueCredentialWithSigningAuthority.mockResolvedValue('test-signed-credential');
        deps.sendBoost.mockResolvedValue('test-credential-uri');
    });

    it('previews the exact person without sending, then replays a receipt for the approved send', async () => {
        const api = caller();
        const proposal = await api.prepare(input);
        expect(proposal).toMatchObject({
            recipientProfileId: 'taylor',
            recipientDisplayName: 'Taylor',
            senderProfileId: 'alice',
        });
        expect(deps.createBoost).not.toHaveBeenCalled();
        expect(deps.sendBoost).not.toHaveBeenCalled();
        const request = confirmation(proposal);
        await expect(
            api.confirm({ ...request, confirmationToken: randomBytes(32).toString('base64url') })
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
        const sent = await api.confirm(request);
        expect(sent).toEqual({ status: 'sent', receiptId: proposal.proposalId });
        await expect(api.confirm(request)).resolves.toEqual(sent);
        expect(deps.sendBoost).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                from: { type: 'profile', profile: sender },
                to: recipient,
            })
        );
        expect(deps.issueCredentialWithSigningAuthority.mock.calls[0]?.[1]).toMatchObject({
            issuer: 'did:web:example.test:users:alice',
            credentialSubject: { id: recipient.did },
        });
    });

    it('checks the recipient’s stable account and current block status before send', async () => {
        const api = caller();
        const proposal = await api.prepare(input);
        deps.isRelationshipBlocked.mockResolvedValueOnce(true);
        await expect(api.confirm(confirmation(proposal))).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        deps.getProfileByProfileId.mockResolvedValueOnce(sender).mockResolvedValueOnce({
            ...recipient,
            did: 'did:key:differentRecipient',
        });
        await expect(api.confirm(confirmation(proposal))).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        expect(deps.createBoost).not.toHaveBeenCalled();
    });

    it('requires the live personal grant even after preparing a proposal', async () => {
        const api = caller();
        const proposal = await api.prepare(input);
        deps.readPersonalSendGrant.mockResolvedValue(undefined);
        await expect(api.confirm(confirmation(proposal))).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        expect(deps.createBoost).not.toHaveBeenCalled();
    });

    it('does not hand off a badge when the recipient handle moves during signing', async () => {
        const api = caller();
        const proposal = await api.prepare(input);
        deps.issueCredentialWithSigningAuthority.mockImplementationOnce(async () => {
            deps.getProfileByProfileId.mockResolvedValueOnce({ ...recipient, did: 'did:key:new' });
            return 'test-signed-credential';
        });
        await expect(api.confirm(confirmation(proposal))).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        expect(deps.sendBoost).not.toHaveBeenCalled();
    });

    it('does not retry a send when the first delivery outcome is uncertain', async () => {
        const api = caller();
        const proposal = await api.prepare(input);
        deps.sendBoost.mockRejectedValueOnce(new Error('unacknowledged delivery'));
        await expect(api.confirm(confirmation(proposal))).rejects.toMatchObject({
            code: 'INTERNAL_SERVER_ERROR',
        });
        await expect(api.confirm(confirmation(proposal))).rejects.toMatchObject({
            code: 'CONFLICT',
        });
        expect(deps.sendBoost).toHaveBeenCalledTimes(1);
    });

    it('rejects email addresses in the private handle-only route', async () => {
        const request = { ...input, recipientEmail: 'Taylor@example.test' };
        await expect(caller().prepare(request)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        expect(deps.createBoost).not.toHaveBeenCalled();
    });

    it.each(['grant', 'pilot'] as const)(
        'does not deliver if the personal %s disappears while Brain signs',
        async disabled => {
            const api = caller();
            const proposal = await api.prepare(input);
            deps.issueCredentialWithSigningAuthority.mockImplementationOnce(async () => {
                if (disabled === 'grant') deps.readPersonalSendGrant.mockResolvedValue(undefined);
                else deps.isPersonalChatPilot.mockReturnValue(false);
                return 'test-signed-credential';
            });
            await expect(api.confirm(confirmation(proposal))).rejects.toMatchObject({
                code: 'UNAUTHORIZED',
            });
            expect(deps.sendBoost).not.toHaveBeenCalled();
        }
    );

    it('uses the private signed broker header without establishing a normal Brain user', async () => {
        const body = Buffer.from(
            JSON.stringify([grantId, clientId, sender.did, expiresAt()])
        ).toString('base64url');
        const assertion = `lc-recognition-personal-v1.${body}`;
        const mac = createHmac('sha256', brokerKey).update(assertion).digest('base64url');
        const req = {
            headers: new Map([['x-learncard-recognition-personal-send', `${assertion}.${mac}`]]),
        };
        const scoped = await createContext({ req });
        expect(scoped.user).toBeUndefined();
        await expect(
            recognitionPersonalSendRouter.createCaller(scoped).prepare(input)
        ).resolves.toMatchObject({
            senderProfileId: 'alice',
        });
    });
});
