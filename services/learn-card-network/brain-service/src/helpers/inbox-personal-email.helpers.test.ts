import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveTenantFromRequest } from '@learncard/email-templates';
import type { UnsignedVC } from '@learncard/types';
import type { ProfileType } from 'types/profile';

import { issueToInbox } from './inbox.helpers';

const mocks = vi.hoisted(() => ({
    getContactProfile: vi.fn(),
    getProfile: vi.fn(),
    getSigner: vi.fn(),
    sign: vi.fn(),
    send: vi.fn(),
    createInbox: vi.fn(),
    sendEmail: vi.fn(),
    getManagers: vi.fn(),
    checkpoint: vi.fn(),
}));

vi.mock('@accesslayer/profile/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/profile/read')>()),
    getProfileByProfileId: mocks.getProfile,
}));
vi.mock('@accesslayer/contact-method/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/contact-method/relationships/read')>()),
    getProfileByVerifiedContactMethod: mocks.getContactProfile,
}));
vi.mock('@accesslayer/profile/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/profile/relationships/read')>()),
    getProfilesThatManageAProfile: mocks.getManagers,
}));
vi.mock('@helpers/connection.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/connection.helpers')>()),
    isRelationshipBlocked: async () => false,
}));
vi.mock('@accesslayer/signing-authority/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/signing-authority/relationships/read')>()),
    getSigningAuthorityForUserByName: mocks.getSigner,
}));
vi.mock('@helpers/signingAuthority.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/signingAuthority.helpers')>()),
    issueCredentialWithSigningAuthority: mocks.sign,
}));
vi.mock('@helpers/credential.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/credential.helpers')>()),
    sendCredential: mocks.send,
}));
vi.mock('@accesslayer/inbox-credential/create', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/inbox-credential/create')>()),
    createInboxCredential: mocks.createInbox,
}));
vi.mock('@accesslayer/inbox-credential/relationships/create', async importOriginal => ({
    ...(await importOriginal<
        typeof import('@accesslayer/inbox-credential/relationships/create')
    >()),
    createEmailSentRelationship: async () => undefined,
}));
vi.mock('@accesslayer/contact-method/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/contact-method/read')>()),
    getContactMethodByValue: async () => ({ id: 'existing-contact' }),
}));
vi.mock('@helpers/contact-method.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/contact-method.helpers')>()),
    generateInboxClaimToken: async () => 'email-proof-token',
    generateClaimUrl: (token: string) => `https://example.test/claim/${token}`,
}));
vi.mock('@services/delivery/delivery.factory', () => ({
    getDeliveryService: () => ({ send: mocks.sendEmail }),
}));

const sender = { profileId: 'sender', did: 'did:key:sender', displayName: 'Sender' } as ProfileType;
const recipient = { profileId: 'learner', did: 'did:key:learner' } as ProfileType;
const email = { type: 'email' as const, value: 'learner@example.test' };
const ctx = { domain: 'example.test', tenant: resolveTenantFromRequest({}) };
const signingAuthority = { endpoint: 'https://signer.example.test', name: 'primary' };

const badge = (): UnsignedVC => ({
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    issuer: 'did:web:example.test:users:sender',
    type: ['VerifiableCredential'],
    credentialSubject: { id: 'did:example:initial' },
});

describe('a confirmed personal email Inbox send', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.getProfile.mockResolvedValue(sender);
        mocks.getContactProfile.mockResolvedValue(recipient);
        mocks.getManagers.mockResolvedValue([]);
        mocks.getSigner.mockResolvedValue({ signingAuthority, relationship: { name: 'primary' } });
        mocks.sign.mockResolvedValue({ kind: 'issued-credential', credential: {} });
        mocks.createInbox.mockResolvedValue({ id: 'inbox-entry' });
    });

    it('does not deliver if the verified address changes wallet while signing', async () => {
        mocks.sign.mockImplementationOnce(async () => {
            mocks.getContactProfile.mockResolvedValue({ ...recipient, did: 'did:key:replaced' });
            return { kind: 'issued-credential', credential: {} };
        });

        await expect(
            issueToInbox(sender, email, badge(), { signingAuthority }, ctx, mocks.checkpoint, {
                senderDid: sender.did,
                recipientEmail: email.value,
                recipient: { type: 'verifiedWallet', did: recipient.did },
            })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });

        expect(mocks.sign).toHaveBeenCalledOnce();
        expect(mocks.checkpoint).not.toHaveBeenCalled();
        expect(mocks.send).not.toHaveBeenCalled();
        expect(mocks.createInbox).not.toHaveBeenCalled();
    });

    it('emails a claim link if the approved address has a verified wallet by processing time', async () => {
        await expect(
            issueToInbox(sender, email, badge(), { signingAuthority }, ctx, mocks.checkpoint, {
                senderDid: sender.did,
                recipientEmail: email.value,
                recipient: { type: 'claimEmail' },
            })
        ).resolves.toMatchObject({ status: 'PENDING' });

        expect(mocks.checkpoint).toHaveBeenCalledOnce();
        expect(mocks.createInbox).toHaveBeenCalledWith(
            expect.objectContaining({ recipient: email, isSigned: false })
        );
        expect(mocks.sendEmail).toHaveBeenCalledWith(
            expect.objectContaining({
                contactMethod: email,
                templateId: 'universal-inbox-claim',
                templateModel: expect.objectContaining({
                    claimUrl: 'https://example.test/claim/email-proof-token',
                }),
            })
        );
        expect(mocks.sign).not.toHaveBeenCalled();
        expect(mocks.send).not.toHaveBeenCalled();
    });
});
