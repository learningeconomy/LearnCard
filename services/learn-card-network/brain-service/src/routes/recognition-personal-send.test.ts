import { createHmac, randomBytes } from 'node:crypto';
import { resolveTenantFromRequest } from '@learncard/email-templates';
import { TRPCError } from '@trpc/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMemoryKv, type OAuthKv } from '../oauth/kv';
import { createContext, type Context } from './index';
import { recognitionPersonalSendRouter } from './recognition-personal-send';

const deps = vi.hoisted(() => ({
    getProfileByVerifiedContactMethod: vi.fn(),
    getProfileByProfileId: vi.fn(),
    getProfilesThatManageAProfile: vi.fn(),
    getPrimarySigningAuthorityForUser: vi.fn(),
    isRelationshipBlocked: vi.fn(),
    createBoost: vi.fn(),
    listOwnedPersonalRecognitionTemplates: vi.fn(),
    saveOwnedPersonalRecognitionTemplate: vi.fn(),
    sendBoost: vi.fn(),
    issueKeyedInboxCredential: vi.fn(),
    enforceRateLimitOnce: vi.fn(),
    issueCredentialWithSigningAuthority: vi.fn(),
    enforceRateLimits: vi.fn(),
    readPersonalSendGrant: vi.fn(),
    isPersonalChatPilot: vi.fn(),
    getRecognitionOAuthKv: vi.fn<() => OAuthKv>(),
    readRecognitionBrokerKey: vi.fn<() => Buffer>(),
}));

vi.mock('@accesslayer/contact-method/relationships/read', async importOriginal => ({
    ...(await importOriginal<typeof import('@accesslayer/contact-method/relationships/read')>()),
    getProfileByVerifiedContactMethod: deps.getProfileByVerifiedContactMethod,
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
vi.mock('@accesslayer/recognition/personal-template', () => ({
    listOwnedPersonalRecognitionTemplates: deps.listOwnedPersonalRecognitionTemplates,
    saveOwnedPersonalRecognitionTemplate: deps.saveOwnedPersonalRecognitionTemplate,
}));
vi.mock('@helpers/boost.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/boost.helpers')>()),
    sendBoost: deps.sendBoost,
}));
vi.mock('@helpers/inbox-queue.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/inbox-queue.helpers')>()),
    issueKeyedInboxCredential: deps.issueKeyedInboxCredential,
}));
vi.mock('@helpers/signingAuthority.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/signingAuthority.helpers')>()),
    issueCredentialWithSigningAuthority: deps.issueCredentialWithSigningAuthority,
}));
vi.mock('@helpers/rateLimit.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('@helpers/rateLimit.helpers')>()),
    enforceRateLimits: deps.enforceRateLimits,
    enforceRateLimitOnce: deps.enforceRateLimitOnce,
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
const emailInput = {
    recipientEmail: ' Taylor@Example.test ',
    name: input.name,
    description: input.description,
};
const canonicalEmail = 'taylor@example.test';
const templateId = 'b49a539d-c00d-498e-97d5-c4428237b171';
const template = {
    name: 'Bread Mentor',
    description: 'For helping someone understand when bread dough is ready to bake.',
    criteria: 'Explain how the poke test tells you whether dough has proofed.',
    image: 'https://assets.example.test/bread-mentor.png',
};
const savedTemplate = { templateId, template };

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
        vi.stubEnv('RECOGNITION_RESOURCE_URL', 'https://assets.example.test/');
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
        deps.getProfileByVerifiedContactMethod.mockResolvedValue(null);
        deps.getProfilesThatManageAProfile.mockResolvedValue([]);
        deps.getPrimarySigningAuthorityForUser.mockResolvedValue({
            signingAuthority: { endpoint: 'https://signer.example.test' },
            relationship: { name: 'primary', did: 'did:key:signer' },
        });
        deps.isRelationshipBlocked.mockResolvedValue(false);
        deps.createBoost.mockResolvedValue({ id: templateId, dataValues: { id: templateId } });
        deps.listOwnedPersonalRecognitionTemplates.mockResolvedValue([]);
        deps.saveOwnedPersonalRecognitionTemplate.mockImplementation(
            async (_sender, id, design) => ({ templateId: id, template: design })
        );
        deps.issueCredentialWithSigningAuthority.mockResolvedValue('test-signed-credential');
        deps.sendBoost.mockResolvedValue('test-credential-uri');
        deps.issueKeyedInboxCredential.mockResolvedValue({ status: 'PENDING' });
    });

    afterEach(() => vi.unstubAllEnvs());

    const enableTemplates = () =>
        deps.readPersonalSendGrant.mockResolvedValue({
            grantId,
            clientId,
            subject: sender.did,
            profileId: sender.profileId,
            templatesEnabled: true,
        });

    it('keeps all template operations behind a current personal template grant', async () => {
        const api = caller();
        await expect(api.prepareTemplate({ template })).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        await expect(api.listTemplates({})).rejects.toMatchObject({ code: 'FORBIDDEN' });
        await expect(
            api.prepare({ templateId, recipientProfileId: recipient.profileId })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect(deps.listOwnedPersonalRecognitionTemplates).not.toHaveBeenCalled();
        enableTemplates();
        const preview = await api.prepareTemplate({ template });
        deps.readPersonalSendGrant.mockResolvedValue({
            grantId,
            clientId,
            subject: sender.did,
            profileId: sender.profileId,
        });
        await expect(api.saveTemplate(confirmation(preview))).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        expect(deps.createBoost).not.toHaveBeenCalled();
    });

    it('saves only the confirmed proposal, without issuing or delivering a badge', async () => {
        enableTemplates();
        const api = caller();
        await expect(
            api.prepareTemplate({
                template: { ...template, image: 'http://assets.example.test/bread.png' },
            })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        await expect(
            api.prepareTemplate({
                template: { ...template, image: 'https://another-host.example.test/bread.png' },
            })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        const proposal = await api.prepareTemplate({ template });
        expect(deps.createBoost).not.toHaveBeenCalled();
        await expect(
            api.saveTemplate({
                ...confirmation(proposal),
                confirmationToken: randomBytes(32).toString('base64url'),
            })
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
        const result = await api.saveTemplate(confirmation(proposal));
        expect(result).toEqual({ templateId: proposal.proposalId, template });
        await expect(api.saveTemplate(confirmation(proposal))).resolves.toEqual(result);
        expect(deps.saveOwnedPersonalRecognitionTemplate).toHaveBeenCalledExactlyOnceWith(
            sender,
            proposal.proposalId,
            template
        );
        expect(deps.createBoost).not.toHaveBeenCalled();
        expect(deps.issueCredentialWithSigningAuthority).not.toHaveBeenCalled();
        expect(deps.sendBoost).not.toHaveBeenCalled();
    });

    it('retries the same template save after a graph write failure', async () => {
        enableTemplates();
        const api = caller();
        const proposal = await api.prepareTemplate({ template });
        deps.saveOwnedPersonalRecognitionTemplate.mockRejectedValueOnce(
            new Error('interrupted template write')
        );

        await expect(api.saveTemplate(confirmation(proposal))).rejects.toMatchObject({
            code: 'INTERNAL_SERVER_ERROR',
        });
        await expect(api.saveTemplate(confirmation(proposal))).resolves.toEqual({
            templateId: proposal.proposalId,
            template,
        });
        expect(deps.saveOwnedPersonalRecognitionTemplate.mock.calls).toEqual([
            [sender, proposal.proposalId, template],
            [sender, proposal.proposalId, template],
        ]);
        expect(deps.enforceRateLimitOnce).toHaveBeenCalledTimes(2);
        expect(deps.enforceRateLimitOnce).toHaveBeenNthCalledWith(
            1,
            {
                key: `recognitionPersonalTemplateSave|${sender.profileId}`,
                limit: 10,
                windowSeconds: 24 * 60 * 60,
                description: 'personal badge template saves for this account',
            },
            proposal.proposalId,
            24 * 60 * 60
        );
        expect(deps.enforceRateLimitOnce.mock.calls[1]).toEqual(
            deps.enforceRateLimitOnce.mock.calls[0]
        );
    });

    it('recovers the same saved template when the confirmation receipt write was interrupted', async () => {
        enableTemplates();
        const api = caller();
        const proposal = await api.prepareTemplate({ template });
        const kv = deps.getRecognitionOAuthKv();
        vi.spyOn(kv, 'set').mockRejectedValueOnce(new Error('interrupted receipt write'));

        await expect(api.saveTemplate(confirmation(proposal))).rejects.toMatchObject({
            code: 'INTERNAL_SERVER_ERROR',
        });
        const result = { templateId: proposal.proposalId, template };
        await expect(api.saveTemplate(confirmation(proposal))).resolves.toEqual(result);
        await expect(api.saveTemplate(confirmation(proposal))).resolves.toEqual(result);
        expect(deps.saveOwnedPersonalRecognitionTemplate.mock.calls).toEqual([
            [sender, proposal.proposalId, template],
            [sender, proposal.proposalId, template],
        ]);
        expect(deps.enforceRateLimitOnce.mock.calls).toHaveLength(2);
        expect(deps.enforceRateLimitOnce.mock.calls[1]).toEqual(
            deps.enforceRateLimitOnce.mock.calls[0]
        );
    });

    it('allows retrying the same confirmed save after a pre-write quota rejection', async () => {
        enableTemplates();
        const api = caller();
        const proposal = await api.prepareTemplate({ template });
        deps.enforceRateLimitOnce.mockRejectedValueOnce(
            new TRPCError({ code: 'TOO_MANY_REQUESTS' })
        );
        await expect(api.saveTemplate(confirmation(proposal))).rejects.toMatchObject({
            code: 'TOO_MANY_REQUESTS',
        });
        expect(deps.saveOwnedPersonalRecognitionTemplate).not.toHaveBeenCalled();
        await expect(api.saveTemplate(confirmation(proposal))).resolves.toEqual({
            templateId: proposal.proposalId,
            template,
        });
        expect(deps.saveOwnedPersonalRecognitionTemplate).toHaveBeenCalledTimes(1);
    });

    it('looks up only the sender’s templates and sends the exact previewed design', async () => {
        enableTemplates();
        const api = caller();
        deps.listOwnedPersonalRecognitionTemplates.mockResolvedValueOnce([savedTemplate]);
        await expect(api.listTemplates({ query: 'bread' })).resolves.toEqual([
            { templateId, template },
        ]);
        expect(deps.listOwnedPersonalRecognitionTemplates).toHaveBeenLastCalledWith(sender, {
            query: 'bread',
            limit: 25,
        });
        const send = { templateId, recipientProfileId: recipient.profileId };
        await expect(api.prepare(send)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        deps.listOwnedPersonalRecognitionTemplates.mockResolvedValueOnce([savedTemplate]);
        const proposal = await api.prepare(send);
        expect(proposal).toMatchObject(template);
        expect(deps.listOwnedPersonalRecognitionTemplates).toHaveBeenLastCalledWith(sender, {
            templateId,
            limit: 1,
        });
        await expect(api.confirm(confirmation(proposal))).resolves.toMatchObject({
            status: 'sent',
        });
        expect(deps.issueCredentialWithSigningAuthority.mock.calls[0]?.[1]).toMatchObject({
            issuer: 'did:web:example.test:users:alice',
            credentialSubject: {
                id: recipient.did,
                achievement: {
                    achievementType: 'Badge',
                    criteria: { narrative: template.criteria },
                    image: { id: template.image },
                },
            },
        });
        expect(deps.sendBoost).toHaveBeenCalledTimes(1);
    });

    it('cannot send an already previewed template when template authorization is withdrawn', async () => {
        enableTemplates();
        deps.listOwnedPersonalRecognitionTemplates.mockResolvedValueOnce([savedTemplate]);
        const api = caller();
        const proposal = await api.prepare({ templateId, recipientProfileId: recipient.profileId });
        deps.readPersonalSendGrant.mockResolvedValue({
            grantId,
            clientId,
            subject: sender.did,
            profileId: sender.profileId,
        });
        await expect(api.confirm(confirmation(proposal))).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        expect(deps.sendBoost).not.toHaveBeenCalled();
    });

    it('does not expose older artwork after its host is removed from the pilot configuration', async () => {
        enableTemplates();
        const api = caller();
        const send = { templateId, recipientProfileId: recipient.profileId };
        deps.listOwnedPersonalRecognitionTemplates.mockResolvedValue([savedTemplate]);
        const proposal = await api.prepare(send);
        vi.stubEnv('RECOGNITION_RESOURCE_URL', 'https://replacement.example.test/');
        await expect(api.listTemplates({})).resolves.toEqual([]);
        await expect(api.prepare(send)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(api.confirm(confirmation(proposal))).rejects.toMatchObject({
            code: 'BAD_REQUEST',
        });
        expect(deps.sendBoost).not.toHaveBeenCalled();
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

    it('charges one quota slot across concurrent confirmations and a lost reply', async () => {
        const api = caller();
        const request = confirmation(await api.prepare(input));

        let finishDelivery: (() => void) | undefined;
        const deliveryStarted = new Promise<void>(started => {
            deps.sendBoost.mockImplementationOnce(
                () =>
                    new Promise<string>(resolve => {
                        finishDelivery = () => resolve('test-credential-uri');
                        started();
                    })
            );
        });

        const sending = api.confirm(request);
        await deliveryStarted;
        try {
            await expect(api.confirm(request)).rejects.toMatchObject({ code: 'CONFLICT' });
        } finally {
            finishDelivery?.();
        }
        const sent = await sending;
        await expect(api.confirm(request)).resolves.toEqual(sent);
        expect(deps.enforceRateLimitOnce).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ key: 'recognitionPersonalSend|alice', limit: 10 }),
            request.proposalId,
            24 * 60 * 60
        );
        expect(deps.sendBoost).toHaveBeenCalledTimes(1);
    });

    it('lets the sender retry when the quota check stopped delivery before it started', async () => {
        const api = caller();
        const request = confirmation(await api.prepare(input));
        deps.enforceRateLimitOnce.mockRejectedValueOnce(
            new TRPCError({ code: 'TOO_MANY_REQUESTS' })
        );

        await expect(api.confirm(request)).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
        expect(deps.createBoost).not.toHaveBeenCalled();

        await expect(api.confirm(request)).resolves.toEqual({
            status: 'sent',
            receiptId: request.proposalId,
        });
        expect(deps.sendBoost).toHaveBeenCalledTimes(1);
    });

    it('retries preparation with the same quota admission and delivers only once', async () => {
        const api = caller();
        const request = confirmation(await api.prepare(input));
        deps.issueCredentialWithSigningAuthority.mockRejectedValueOnce(new Error('Signer offline'));

        await expect(api.confirm(request)).rejects.toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
        expect(deps.createBoost).not.toHaveBeenCalled();
        expect(deps.sendBoost).not.toHaveBeenCalled();

        await expect(api.confirm(request)).resolves.toEqual({
            status: 'sent',
            receiptId: request.proposalId,
        });
        expect(deps.enforceRateLimitOnce).toHaveBeenCalledTimes(2);
        expect(deps.enforceRateLimitOnce.mock.calls[0]).toEqual(
            deps.enforceRateLimitOnce.mock.calls[1]
        );
        expect(deps.enforceRateLimitOnce.mock.calls[1]?.[1]).toBe(request.proposalId);
        expect(deps.sendBoost).toHaveBeenCalledTimes(1);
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

    it('requires one address and keeps the private email out of badge text', async () => {
        const api = caller();
        await expect(
            api.prepare({ ...input, recipientEmail: emailInput.recipientEmail })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        await expect(
            api.prepare({ ...emailInput, description: 'Thank you, TAYLOR@example.test.' })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        expect(deps.createBoost).not.toHaveBeenCalled();
        expect(deps.issueKeyedInboxCredential).not.toHaveBeenCalled();
    });

    it('keeps an email preview on the claim path if a wallet verifies the address before confirmation', async () => {
        const api = caller();
        const proposal = await api.prepare(emailInput);
        expect(proposal).toMatchObject({
            senderProfileId: sender.profileId,
            recipientAddressedByEmail: true,
            recipientEmail: canonicalEmail,
        });
        expect(proposal).not.toHaveProperty('recipientProfileId');
        expect(deps.issueKeyedInboxCredential).not.toHaveBeenCalled();
        deps.getProfileByVerifiedContactMethod.mockResolvedValue(recipient);
        const request = confirmation(proposal);
        const sent = await api.confirm(request);
        expect(sent).toEqual({ status: 'emailPending', receiptId: proposal.proposalId });
        await expect(api.confirm(request)).resolves.toEqual(sent);
        expect(deps.issueKeyedInboxCredential).toHaveBeenCalledExactlyOnceWith(
            sender,
            expect.objectContaining({
                recipient: { type: 'email', value: canonicalEmail },
                credential: expect.objectContaining({
                    issuer: 'did:web:example.test:users:alice',
                    name: input.name,
                    credentialSubject: expect.objectContaining({
                        achievement: expect.objectContaining({ achievementType: 'Badge' }),
                    }),
                }),
                idempotencyKey: `recognition-personal:${proposal.proposalId}`,
            }),
            expect.any(Object),
            {
                senderDid: sender.did,
                recipientEmail: canonicalEmail,
                recipient: { type: 'claimEmail' },
            }
        );
        expect(deps.sendBoost).not.toHaveBeenCalled();
    });

    it('pins the wallet that verified an email and distinguishes a completed wallet send', async () => {
        const api = caller();
        deps.getProfileByVerifiedContactMethod.mockResolvedValue(recipient);
        deps.issueKeyedInboxCredential.mockResolvedValue({ status: 'ISSUED' });
        const proposal = await api.prepare(emailInput);
        expect(proposal).not.toHaveProperty('recipientDisplayName');
        deps.getProfileByVerifiedContactMethod.mockResolvedValueOnce({
            ...recipient,
            did: 'did:key:differentWallet',
        });
        await expect(api.confirm(confirmation(proposal))).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        expect(deps.issueKeyedInboxCredential).not.toHaveBeenCalled();
        await expect(api.confirm(confirmation(proposal))).resolves.toEqual({
            status: 'sent',
            receiptId: proposal.proposalId,
        });
        expect(deps.issueKeyedInboxCredential).toHaveBeenCalledExactlyOnceWith(
            sender,
            expect.any(Object),
            expect.any(Object),
            {
                senderDid: sender.did,
                recipientEmail: canonicalEmail,
                recipient: { type: 'verifiedWallet', did: recipient.did },
            }
        );
    });

    it('treats a legacy delivered email as a claim and does not retry an uncertain admission', async () => {
        const api = caller();
        const legacy = await api.prepare(emailInput);
        const uncertain = await api.prepare(emailInput);
        deps.issueKeyedInboxCredential
            .mockResolvedValueOnce({ status: 'DELIVERED' })
            .mockRejectedValueOnce(new Error('unacknowledged email admission'));
        await expect(api.confirm(confirmation(legacy))).resolves.toEqual({
            status: 'emailPending',
            receiptId: legacy.proposalId,
        });
        await expect(api.confirm(confirmation(uncertain))).rejects.toMatchObject({
            code: 'INTERNAL_SERVER_ERROR',
        });
        await expect(api.confirm(confirmation(uncertain))).rejects.toMatchObject({
            code: 'CONFLICT',
        });
        expect(deps.issueKeyedInboxCredential).toHaveBeenCalledTimes(2);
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
