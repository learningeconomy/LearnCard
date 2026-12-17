import { createHash, createHmac } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Script } from 'node:vm';

import {
    RecognitionPersonalBadgeProposalValidator,
    RecognitionPersonalEmailBadgeEnvelopeValidator,
} from '@learncard/types';
import { McpToolError } from '@learncard/mcp';
import { compactDecrypt } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRecognitionMcpApp } from './app';
import {
    createRecognitionMcpAuth,
    RECOGNITION_DRAFT_SCOPE,
    type RecognitionOAuthClaims,
} from './auth';
import { createPersonalBadgePreview } from './personal-badge';
import type { PersonalChatBrain } from './personal-chat-brain';

const siteOrigin = 'https://wallet.example.test';
const issuerUrl = 'https://issuer.example.test';
const resourceUrl = 'https://recognition.example.test/';
const scope = RECOGNITION_DRAFT_SCOPE;
const brain = { listRecognitionTemplates: vi.fn(), draftRecognition: vi.fn() };
const senderProfileId = 'alex-rivera';
const personalProfileId = senderProfileId;
const personalSenderDid = 'did:key:z6MkhhyhPhToqi7zD24dPzMPyvmAL83tVgvE5YQetC68oPvU';
const claims: RecognitionOAuthClaims = {
    issuer: issuerUrl,
    audience: resourceUrl,
    subject: 'learncard-user',
    clientId: 'mcp-host',
    scopes: [scope],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
};
const input = {
    recipientProfileId: 'test-taylor',
    name: 'Cryptography Guide',
    description: 'Thanks for walking me through post-quantum cryptography. 🌟',
};
const emailInput = {
    recipientEmail: 'Test-Taylor@example.com',
    name: input.name,
    description: input.description,
};
const cardReceipts = [
    {
        arguments_: input,
        status: 'sent',
        receiptCopy: 'Badge sent.',
        buttonCopy: 'Sent',
    },
    {
        arguments_: emailInput,
        status: 'emailPending',
        receiptCopy: 'LearnCard accepted your badge offer.',
        buttonCopy: 'Email requested',
    },
] as const;
const brokerKey = Buffer.alloc(32, 3);
const chatGrantId = '7483f279-dc18-4d17-8a12-c324fdcf1e26';
const chatProposalId = 'fe842fcf-d362-4d99-a87e-5ad0b3d8c37c';
const confirmationToken = Buffer.alloc(32, 4).toString('base64url');
const breadTemplateId = 'fdf78a00-2829-40b4-817e-c6e03dae8b2d';
const breadTemplate = {
    name: 'Bread Mentor',
    description: 'Thanks for helping someone learn to proof a loaf.',
    criteria: 'Explain how to assess dough readiness with a poke test.',
    image: resourceUrl + 'demo/bread-mentor.png',
};
const breadRecord = { templateId: breadTemplateId, template: breadTemplate };
const chatBrain = {
    prepare: vi.fn<PersonalChatBrain['prepare']>(async (_authorization, args) => ({
        proposalId: chatProposalId,
        confirmationToken,
        senderProfileId,
        ...('templateId' in args
            ? breadTemplate
            : { name: args.name, description: args.description }),
        ...('recipientEmail' in args
            ? { recipientAddressedByEmail: true, recipientEmail: args.recipientEmail.toLowerCase() }
            : { recipientProfileId: args.recipientProfileId, recipientDisplayName: 'Taylor' }),
    })),
    confirm: vi.fn<PersonalChatBrain['confirm']>(async () => ({
        status: 'sent',
        receiptId: 'receipt-1',
    })),
    prepareTemplate: vi.fn<PersonalChatBrain['prepareTemplate']>(async () => ({
        proposalId: chatProposalId,
        confirmationToken,
        template: breadTemplate,
    })),
    saveTemplate: vi.fn<PersonalChatBrain['saveTemplate']>(async () => breadRecord),
    listTemplates: vi.fn<PersonalChatBrain['listTemplates']>(async () => [breadRecord]),
};

const startCard = (html: string) => {
    const script = /<script type="module">([\s\S]*?)<\/script>/u.exec(html)?.[1];
    if (!script) throw new Error('Expected the preview card script');
    class TestNode {
        textContent = '';
        src = '';
        disabled = false;
        onclick?: (event?: { isTrusted: boolean }) => Promise<void>;
        onload?: () => void;
        onerror?: () => void;
        children: TestNode[] = [];
        setAttribute = vi.fn();
        append = (...children: TestNode[]) => this.children.push(...children);
        replaceChildren = (...children: TestNode[]) => {
            this.children = children;
        };
    }
    const card = new TestNode();
    const parent = { postMessage: vi.fn() };
    const openExternal = vi.fn();
    let onMessage: (event: unknown) => void = () => undefined;
    new Script(script).runInNewContext({
        document: { createElement: () => new TestNode(), getElementById: () => card },
        window: {
            parent,
            openai: { openExternal },
            addEventListener: (_type: string, listener: typeof onMessage) => {
                onMessage = listener;
            },
        },
        URL,
        setTimeout: vi.fn(),
        clearTimeout: vi.fn(),
    });
    return { card, parent, openExternal, onMessage: (event: unknown) => onMessage(event) };
};

describe('Personal Recognition MCP', () => {
    let server: Server;
    let endpoint: string;

    beforeAll(async () => {
        const app = createRecognitionMcpApp({
            auth: {
                issuerUrl,
                resourceUrl,
                allowPersonalSend: true,
                getClient: async () => undefined,
                resolveGrant: async ({ grantId }) => grantId,
                verifyOAuthAccessToken: async token => {
                    if (token === 'personal') {
                        return { ...claims, subject: personalSenderDid, personalProfileId };
                    }
                    if (token === 'sample-personal') {
                        return {
                            ...claims,
                            subject: personalSenderDid,
                            personalProfileId: 'sample-alex',
                        };
                    }
                    if (token === 'personal-in-chat' || token === 'personal-with-templates') {
                        return {
                            ...claims,
                            subject: personalSenderDid,
                            personalProfileId,
                            grantId: chatGrantId,
                            personalSendInChat: true,
                            ...(token === 'personal-with-templates' && { templatesEnabled: true }),
                        };
                    }
                    if (token === 'chat-claim-without-personal-identity') {
                        return { ...claims, grantId: chatGrantId, personalSendInChat: true };
                    }
                    if (token === 'legacy-personal') {
                        return {
                            ...claims,
                            subject: 'did:web:wallet.example.test:users:alex-rivera',
                            personalProfileId,
                        };
                    }
                    if (token === 'mixed-personal-session') {
                        return {
                            ...claims,
                            subject: personalSenderDid,
                            personalProfileId,
                            sessionDesignOptIn: true as const,
                        };
                    }
                    if (token === 'organization') return { ...claims, grantId: 'org-grant' };
                    return null;
                },
            },
            brain,
            personalSend: { siteOrigin, brokerKey, chatBrain },
        });
        server = await new Promise<Server>(resolve => {
            const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
        });
        endpoint = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    });

    it('shows the exact email only in the private chat confirmation and accepts a pending invitation', async () => {
        const preview = await rpc('personal-in-chat', 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: emailInput,
        });
        const canonicalEmail = emailInput.recipientEmail.toLowerCase();
        expect(preview.result.structuredContent).toEqual({
            confirmInChat: true,
            proposal: {
                proposalId: chatProposalId,
                senderProfileId,
                name: emailInput.name,
                description: emailInput.description,
                recipientAddressedByEmail: true,
            },
        });
        for (const publicResult of [preview.result.structuredContent, preview.result.content]) {
            expect(JSON.stringify(publicResult).toLowerCase()).not.toContain(canonicalEmail);
            expect(JSON.stringify(publicResult)).not.toContain(confirmationToken);
        }
        expect(preview.result._meta).toEqual({
            'learncard/personalBadgeConfirmation': {
                proposalId: chatProposalId,
                confirmationToken,
                recipientEmail: canonicalEmail,
            },
        });
        chatBrain.confirm.mockResolvedValueOnce({ status: 'emailPending', receiptId: 'receipt-2' });
        const sent = await rpc('personal-in-chat', 'tools/call', {
            name: 'send_personal_badge',
            arguments: { proposalId: chatProposalId, confirmationToken },
        });
        expect(sent.result.structuredContent).toEqual({
            status: 'emailPending',
            receiptId: 'receipt-2',
        });
        expect(JSON.stringify(sent.result)).not.toContain(canonicalEmail);
    });

    it('refuses an email preview for a different address than the sender supplied', async () => {
        chatBrain.prepare.mockResolvedValueOnce({
            proposalId: chatProposalId,
            confirmationToken,
            senderProfileId,
            name: emailInput.name,
            description: emailInput.description,
            recipientAddressedByEmail: true,
            recipientEmail: 'other@example.com',
        });
        const preview = await rpc('personal-in-chat', 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: emailInput,
        });
        expect(preview.result.isError).toBe(true);
        expect(JSON.stringify(preview.result)).not.toContain('other@example.com');
        expect(JSON.stringify(preview.result)).not.toContain(confirmationToken);
    });

    afterAll(async () => {
        if (server) await new Promise<void>(resolve => server.close(() => resolve()));
    });

    beforeEach(() => {
        vi.clearAllMocks();
    });

    const fetchRpc = (token: string, method: string, params: object = {}) =>
        fetch(endpoint, {
            method: 'POST',
            headers: {
                authorization: `Bearer ${token}`,
                'content-type': 'application/json',
                accept: 'application/json, text/event-stream',
            },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        });

    const rpc = async (token: string, method: string, params: object = {}) => {
        const response = await fetchRpc(token, method, params);
        expect(response.ok).toBe(true);
        return response.json();
    };

    it('exposes only the wallet preview on a personal token and keeps organization nominations separate', async () => {
        const personal = await rpc('personal', 'tools/list');
        expect(personal.result.tools).toEqual([
            expect.objectContaining({
                name: 'prepare_personal_badge',
                annotations: expect.objectContaining({ readOnlyHint: true }),
                _meta: {
                    ui: { resourceUri: 'ui://learncard-recognition/personal-badge.html' },
                    securitySchemes: [{ type: 'oauth2', scopes: [scope] }],
                },
            }),
        ]);

        const org = await rpc('organization', 'tools/list');
        expect(org.result.tools.map((tool: { name: string }) => tool.name)).toEqual([
            'list_recognition_templates',
            'draft_recognition',
        ]);
        const forbidden = await rpc('organization', 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: input,
        });
        expect(forbidden.result?.isError ?? Boolean(forbidden.error)).toBe(true);
    });

    it.each([
        'legacy-personal',
        'mixed-personal-session',
        'sample-personal',
        'chat-claim-without-personal-identity',
    ])('does not authorize a personal connection from %s', async token => {
        expect((await fetchRpc(token, 'tools/list')).status).toBe(401);
    });

    it('allows the separate chat grant to confirm the exact proposal through an app-only write tool', async () => {
        const { result } = await rpc('personal-in-chat', 'tools/list');
        expect(result.tools).toEqual([
            expect.objectContaining({ name: 'prepare_personal_badge' }),
            expect.objectContaining({
                name: 'send_personal_badge',
                annotations: expect.objectContaining({
                    readOnlyHint: false,
                    destructiveHint: true,
                }),
                _meta: expect.objectContaining({ ui: { visibility: ['app'] } }),
            }),
        ]);
        const preview = await rpc('personal-in-chat', 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: input,
        });
        expect(preview.result.structuredContent).toMatchObject({
            confirmInChat: true,
            proposal: { proposalId: chatProposalId, recipientProfileId: input.recipientProfileId },
        });
        expect(preview.result.structuredContent).not.toHaveProperty('reviewUrl');
        for (const publicResult of [preview.result.structuredContent, preview.result.content]) {
            expect(JSON.stringify(publicResult)).not.toContain(confirmationToken);
        }
        expect(preview.result._meta).toEqual({
            'learncard/personalBadgeConfirmation': {
                proposalId: chatProposalId,
                confirmationToken,
            },
        });
        expect(chatBrain.prepare).toHaveBeenCalledWith(
            {
                grantId: chatGrantId,
                clientId: claims.clientId,
                subject: personalSenderDid,
                profileId: senderProfileId,
                expiresAt: claims.expiresAt,
            },
            input,
            expect.any(AbortSignal)
        );
        const request = {
            name: 'send_personal_badge',
            arguments: { proposalId: chatProposalId, confirmationToken },
        };
        const previewOnly = await rpc('personal', 'tools/call', request);
        expect(previewOnly.result?.isError ?? Boolean(previewOnly.error)).toBe(true);
        expect(chatBrain.confirm).not.toHaveBeenCalled();
        const sent = await rpc('personal-in-chat', 'tools/call', request);
        expect(sent.result.structuredContent).toEqual({ status: 'sent', receiptId: 'receipt-1' });
        expect(chatBrain.confirm).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ grantId: chatGrantId, subject: personalSenderDid }),
            request.arguments,
            expect.any(AbortSignal)
        );
    });

    it('gates personal templates and reuses the saved design with the existing send receipt', async () => {
        const previewCall = {
            name: 'preview_personal_badge_template',
            arguments: { template: breadTemplate },
        };
        const oneOffConnection = await rpc('personal-in-chat', 'tools/call', previewCall);
        expect(oneOffConnection.result?.isError ?? Boolean(oneOffConnection.error)).toBe(true);
        expect(chatBrain.prepareTemplate).not.toHaveBeenCalled();

        const token = 'personal-with-templates';
        const { result: catalog } = await rpc(token, 'tools/list');
        expect(catalog.tools.map(({ name }: { name: string }) => name)).toEqual([
            'prepare_personal_badge',
            'send_personal_badge',
            'preview_personal_badge_template',
            'list_personal_badge_templates',
            'save_personal_badge_template',
        ]);
        expect(catalog.tools[4]._meta.ui.visibility).toEqual(['app']);

        const { result: design } = await rpc(token, 'tools/call', previewCall);
        expect(design.structuredContent).toEqual({
            proposalId: chatProposalId,
            template: breadTemplate,
        });
        expect(JSON.stringify(design.content)).not.toContain(confirmationToken);
        expect(design._meta['learncard/personalTemplateConfirmation']).toEqual({
            proposalId: chatProposalId,
            confirmationToken,
        });
        expect(chatBrain.saveTemplate).not.toHaveBeenCalled();
        expect(chatBrain.confirm).not.toHaveBeenCalled();

        const { result: saved } = await rpc(token, 'tools/call', {
            name: 'save_personal_badge_template',
            arguments: design._meta['learncard/personalTemplateConfirmation'],
        });
        expect(saved.structuredContent).toEqual(breadRecord);
        expect(chatBrain.saveTemplate).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ templatesEnabled: true, grantId: chatGrantId }),
            { proposalId: chatProposalId, confirmationToken },
            expect.any(AbortSignal)
        );
        expect(chatBrain.confirm).not.toHaveBeenCalled();

        const { result: list } = await rpc(token, 'tools/call', {
            name: 'list_personal_badge_templates',
            arguments: { query: 'Bread Mentor' },
        });
        expect(list.structuredContent).toEqual({ templates: [breadRecord] });
        const recipient = { recipientProfileId: input.recipientProfileId };
        const reuse = {
            name: 'prepare_personal_badge',
            arguments: { templateId: list.structuredContent.templates[0].templateId, ...recipient },
        };
        const unauthorizedSend = await rpc('personal-in-chat', 'tools/call', reuse);
        expect(unauthorizedSend.result?.isError ?? Boolean(unauthorizedSend.error)).toBe(true);
        expect(chatBrain.prepare).not.toHaveBeenCalled();

        const { result: prepared } = await rpc(token, 'tools/call', reuse);
        expect(prepared.structuredContent).toMatchObject({
            confirmInChat: true,
            proposal: { ...breadTemplate, ...recipient, senderProfileId },
        });
        expect(prepared.structuredContent.reviewUrl).toBeUndefined();
        const { result: sent } = await rpc(token, 'tools/call', {
            name: 'send_personal_badge',
            arguments: prepared._meta['learncard/personalBadgeConfirmation'],
        });
        expect(sent.structuredContent).toEqual({ status: 'sent', receiptId: 'receipt-1' });
    });

    it('saves the preview only from a trusted card click and loads only approved artwork', async () => {
        const token = 'personal-with-templates';
        const { result: cardResource } = await rpc(token, 'resources/read', {
            uri: 'ui://learncard-recognition/personal-template.html',
        });
        const [resource] = cardResource.contents;
        expect(resource._meta.ui.csp.resourceDomains).toEqual([new URL(resourceUrl).origin]);
        expect(resource._meta['openai/widgetCSP'].resource_domains).toEqual([
            new URL(resourceUrl).origin,
        ]);
        const { card, parent, onMessage } = startCard(resource.text);
        const { result: preview } = await rpc(token, 'tools/call', {
            name: 'preview_personal_badge_template',
            arguments: { template: breadTemplate },
        });
        const renderTemplate = (image: string, includePrivateMetadata = true) =>
            onMessage({
                source: parent,
                data: {
                    jsonrpc: '2.0',
                    method: 'ui/notifications/tool-result',
                    params: {
                        structuredContent: {
                            ...preview.structuredContent,
                            template: { ...breadTemplate, image },
                        },
                        ...(includePrivateMetadata ? { _meta: preview._meta } : {}),
                    },
                },
            });

        renderTemplate(breadTemplate.image, false);
        expect(card.textContent).toContain('template preview is unavailable');
        renderTemplate('https://unknown.example/bread.png');
        expect(card.textContent).toContain('template artwork cannot be previewed');
        expect(card.children).toHaveLength(0);
        renderTemplate(breadTemplate.image);
        const unavailableArtwork = card.children[0]?.children[0]?.children[0];
        const disabledSave = card.children.find(node => node.textContent === 'Save template');
        expect(unavailableArtwork?.src).toBe(breadTemplate.image);
        expect(disabledSave?.disabled).toBe(true);
        expect(card.children.at(-1)?.textContent).toBe('Loading badge artwork…');
        const callsBeforeConfirmation = parent.postMessage.mock.calls.length;
        await disabledSave?.onclick?.({ isTrusted: true });
        unavailableArtwork?.onerror?.();
        expect(disabledSave?.disabled).toBe(true);
        expect(card.children.at(-1)?.textContent).toContain('artwork didn’t load');
        await disabledSave?.onclick?.({ isTrusted: true });
        expect(parent.postMessage).toHaveBeenCalledTimes(callsBeforeConfirmation);

        renderTemplate(breadTemplate.image);
        expect(card.children.some(node => node.textContent === breadTemplate.criteria)).toBe(true);
        const save = card.children.find(node => node.textContent === 'Save template');
        expect(save?.disabled).toBe(true);
        card.children[0]?.children[0]?.children[0]?.onload?.();
        expect(save?.disabled).toBe(false);
        await save?.onclick?.({ isTrusted: false });
        expect(parent.postMessage).toHaveBeenCalledTimes(callsBeforeConfirmation);

        const saving = save?.onclick?.({ isTrusted: true });
        const [request] = parent.postMessage.mock.lastCall ?? [];
        expect(request.params).toEqual({
            name: 'save_personal_badge_template',
            arguments: { proposalId: chatProposalId, confirmationToken },
        });
        const { result: saved } = await rpc(token, request.method, request.params);
        onMessage({ source: parent, data: { jsonrpc: '2.0', id: request.id, result: saved } });
        await saving;
        expect(save?.textContent).toBe('Template saved');
        expect(save?.disabled).toBe(true);
    });

    it('waits for saved artwork before enabling the Send badge action', async () => {
        const token = 'personal-with-templates';
        const {
            result: {
                contents: [resource],
            },
        } = await rpc(token, 'resources/read', {
            uri: 'ui://learncard-recognition/personal-badge.html',
        });
        const { result: preview } = await rpc(token, 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: {
                templateId: breadTemplateId,
                recipientProfileId: input.recipientProfileId,
            },
        });
        const { card, parent, onMessage } = startCard(resource.text);
        onMessage({
            source: parent,
            data: { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: preview },
        });
        const send = card.children.find(node => node.textContent === 'Send badge');
        expect(send?.disabled).toBe(true);
        const beforeClick = parent.postMessage.mock.calls.length;
        await send?.onclick?.({ isTrusted: true });
        expect(parent.postMessage).toHaveBeenCalledTimes(beforeClick);
        card.children[0]?.children[0]?.children[0]?.onload?.();
        expect(send?.disabled).toBe(false);
    });

    it.each([
        ['not_found', 'Preview unavailable', 'Open a new preview', true],
        ['upstream_unavailable', 'Try again', 'Try again from this preview', false],
    ] as const)(
        'shows different save guidance for %s',
        async (code, buttonText, guidance, disabled) => {
            const token = 'personal-with-templates';
            const {
                result: {
                    contents: [resource],
                },
            } = await rpc(token, 'resources/read', {
                uri: 'ui://learncard-recognition/personal-template.html',
            });
            const { result: preview } = await rpc(token, 'tools/call', {
                name: 'preview_personal_badge_template',
                arguments: { template: breadTemplate },
            });
            const { card, parent, onMessage } = startCard(resource.text);
            onMessage({
                source: parent,
                data: { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: preview },
            });
            card.children[0]?.children[0]?.children[0]?.onload?.();
            const save = card.children.find(node => node.textContent === 'Save template');
            const saving = save?.onclick?.({ isTrusted: true });
            const [request] = parent.postMessage.mock.lastCall ?? [];
            chatBrain.saveTemplate.mockRejectedValueOnce(new McpToolError(code, 'Save failed'));
            const { result } = await rpc(token, request.method, request.params);
            onMessage({ source: parent, data: { jsonrpc: '2.0', id: request.id, result } });
            await saving;

            expect(save?.textContent).toBe(buttonText);
            expect(save?.disabled).toBe(disabled);
            expect(card.children.at(-1)?.textContent).toContain(guidance);
        }
    );

    it('rejects template artwork from an external origin before opening a save preview', async () => {
        const { result } = await rpc('personal-with-templates', 'tools/call', {
            name: 'preview_personal_badge_template',
            arguments: {
                template: { ...breadTemplate, image: 'https://unknown.example/bread.png' },
            },
        });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain(
            'HTTPS URL from the approved LearnCard artwork host'
        );
        expect(chatBrain.prepareTemplate).not.toHaveBeenCalled();
        expect(result._meta).toBeUndefined();
    });

    it('withholds save and send confirmations if Brain returns unpreviewable artwork', async () => {
        const template = { ...breadTemplate, image: 'https://unknown.example/bread.png' };
        chatBrain.prepareTemplate.mockResolvedValueOnce({
            proposalId: chatProposalId,
            confirmationToken,
            template,
        });
        chatBrain.prepare.mockResolvedValueOnce({
            proposalId: chatProposalId,
            confirmationToken,
            senderProfileId,
            recipientProfileId: input.recipientProfileId,
            ...template,
        });
        const token = 'personal-with-templates';
        const { result: preview } = await rpc(token, 'tools/call', {
            name: 'preview_personal_badge_template',
            arguments: { template: breadTemplate },
        });
        const { result: send } = await rpc(token, 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: {
                templateId: breadTemplateId,
                recipientProfileId: input.recipientProfileId,
            },
        });
        for (const result of [preview, send]) {
            expect(result.isError).toBe(true);
            expect(result.content[0].text).toContain('artwork cannot be previewed');
            expect(JSON.stringify(result)).not.toContain(confirmationToken);
        }
    });

    it('preserves the saved artwork and criteria while keeping an email destination private', async () => {
        const { result } = await rpc('personal-with-templates', 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: { templateId: breadTemplateId, recipientEmail: emailInput.recipientEmail },
        });
        expect(result.structuredContent).toMatchObject({ proposal: breadTemplate });
        expect(JSON.stringify(result.structuredContent)).not.toContain(
            emailInput.recipientEmail.toLowerCase()
        );
        expect(result._meta['learncard/personalBadgeConfirmation'].recipientEmail).toBe(
            emailInput.recipientEmail.toLowerCase()
        );
    });

    it('opens the same preview in the LearnCard wallet and does not call Brain', async () => {
        const preview = await rpc('personal', 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: input,
        });
        const { proposal, reviewUrl } = preview.result.structuredContent;
        expect(proposal).toEqual({
            proposalId: expect.any(String),
            senderProfileId,
            expiresAt: claims.expiresAt,
            ...input,
        });
        const url = new URL(reviewUrl);
        expect(url.origin).toBe(siteOrigin);
        expect(url.pathname).toBe('/recognition/send');
        expect(url.search).toBe('');
        const encoded = new URLSearchParams(url.hash.slice(1)).get('proposal');
        if (!encoded) throw new Error('Expected the wallet review link to include a proposal');
        const walletProposal = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
        expect(RecognitionPersonalBadgeProposalValidator.parse(walletProposal)).toEqual({
            ...proposal,
            senderFingerprint: createHash('sha256')
                .update(JSON.stringify([proposal.proposalId, personalSenderDid]))
                .digest('hex'),
        });
        expect(JSON.stringify(walletProposal)).not.toContain(personalSenderDid);
        expect(brain.listRecognitionTemplates).not.toHaveBeenCalled();
        expect(brain.draftRecognition).not.toHaveBeenCalled();

        const card = await rpc('personal', 'resources/read', {
            uri: 'ui://learncard-recognition/personal-badge.html',
        });
        const [resource] = card.result.contents;
        expect(resource.mimeType).toBe('text/html;profile=mcp-app');
        expect(resource.text).toContain('Sends from you');
        expect(resource.text).toContain('Review in LearnCard');
        expect(resource._meta['openai/widgetCSP'].redirect_domains).toEqual([siteOrigin]);
    });

    it('uses the encrypted wallet handoff for email on a preview-only connection', async () => {
        const prepareCalls = chatBrain.prepare.mock.calls.length;
        const preview = await rpc('personal', 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: emailInput,
        });
        const { proposal, reviewUrl } = preview.result.structuredContent;
        expect(preview.result.structuredContent).not.toHaveProperty('confirmInChat');
        expect(preview.result._meta).toBeUndefined();
        expect(chatBrain.prepare).toHaveBeenCalledTimes(prepareCalls);
        expect(JSON.stringify(preview)).not.toContain(emailInput.recipientEmail);
        expect(JSON.stringify(preview)).not.toContain(personalSenderDid);
        expect(proposal).toEqual({
            proposalId: expect.any(String),
            senderProfileId,
            name: emailInput.name,
            description: emailInput.description,
            expiresAt: claims.expiresAt,
            recipientAddressedByEmail: true,
        });
        const url = new URL(reviewUrl);
        expect(url.origin).toBe(siteOrigin);
        expect(url.pathname).toBe('/recognition/send');
        expect(url.search).toBe('');
        const encrypted = new URLSearchParams(url.hash.slice(1)).get('emailProposal');
        if (!encrypted) throw new Error('Expected an encrypted email proposal');
        const key = createHmac('sha256', brokerKey)
            .update('learncard:recognition-personal-email:v1', 'utf8')
            .digest();
        const { plaintext, protectedHeader } = await compactDecrypt(encrypted, key);
        expect(protectedHeader).toEqual({
            alg: 'dir',
            enc: 'A256GCM',
            typ: 'learncard-recognition-email+jwe',
        });
        expect(
            RecognitionPersonalEmailBadgeEnvelopeValidator.parse(
                JSON.parse(Buffer.from(plaintext).toString('utf8'))
            )
        ).toEqual({
            proposalId: proposal.proposalId,
            senderProfileId,
            senderDid: personalSenderDid,
            expiresAt: claims.expiresAt,
            ...emailInput,
        });
        expect(brain.listRecognitionTemplates).not.toHaveBeenCalled();
        expect(brain.draftRecognition).not.toHaveBeenCalled();
    });

    it.each(cardReceipts)('renders the review card and $status receipt', async receipt => {
        const { arguments_, status, receiptCopy, buttonCopy } = receipt;
        const { resource } = createPersonalBadgePreview(siteOrigin, brokerKey);
        const { card, parent, openExternal, onMessage } = startCard(resource.html);
        const preview = await rpc('personal', 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: emailInput,
        });
        const { reviewUrl } = preview.result.structuredContent;
        const load = (url: string) => {
            onMessage({
                source: parent,
                data: {
                    jsonrpc: '2.0',
                    method: 'ui/notifications/tool-result',
                    params: {
                        structuredContent: {
                            ...preview.result.structuredContent,
                            reviewUrl: url,
                        },
                    },
                },
            });
        };

        load(reviewUrl.replace(siteOrigin, 'https://wrong.example'));
        expect(card.textContent).toBe('The badge preview is unavailable.');
        expect(card.children).toHaveLength(0);

        load(reviewUrl);
        const button = card.children.find(node => node.textContent === 'Review in LearnCard');
        expect(button).toBeDefined();
        await button?.onclick?.();
        expect(openExternal).toHaveBeenCalledExactlyOnceWith({
            href: reviewUrl,
            redirectUrl: false,
        });

        const chatPreview = await rpc('personal-in-chat', 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: arguments_,
        });
        const loadChat = (includePrivateMetadata = true) =>
            onMessage({
                source: parent,
                data: {
                    jsonrpc: '2.0',
                    method: 'ui/notifications/tool-result',
                    params: {
                        structuredContent: chatPreview.result.structuredContent,
                        ...(includePrivateMetadata ? { _meta: chatPreview.result._meta } : {}),
                    },
                },
            });

        loadChat(false);
        expect(card.textContent).toContain('send control is unavailable');
        loadChat();
        if ('recipientEmail' in arguments_) {
            const people = card.children[1];
            expect(people?.children.at(-1)?.textContent).toBe(
                arguments_.recipientEmail.toLowerCase()
            );
            expect(card.children[3]?.textContent).toContain(
                'The recipient will find it in LearnCard or receive a claim email.'
            );
        }
        const send = card.children.find(node => node.textContent === 'Send badge');
        expect(send).toBeDefined();
        const callsBeforeConfirmation = parent.postMessage.mock.calls.length;
        await send?.onclick?.({ isTrusted: false });
        expect(parent.postMessage).toHaveBeenCalledTimes(callsBeforeConfirmation);
        const sending = send?.onclick?.({ isTrusted: true });
        const [sendRequest] = parent.postMessage.mock.lastCall ?? [];
        expect(sendRequest.method).toBe('tools/call');
        expect(sendRequest.params).toEqual({
            name: 'send_personal_badge',
            arguments: { proposalId: chatProposalId, confirmationToken },
        });
        expect(send?.disabled).toBe(true);
        expect(send?.textContent).toBe('Sending…');
        chatBrain.confirm.mockResolvedValueOnce({ status, receiptId: 'receipt-2' });
        const confirmed = await rpc('personal-in-chat', sendRequest.method, sendRequest.params);
        onMessage({
            source: parent,
            data: {
                jsonrpc: '2.0',
                id: sendRequest.id,
                result: confirmed.result,
            },
        });
        await sending;
        expect(send?.disabled).toBe(true);
        expect(send?.textContent).toBe(buttonCopy);
        expect(card.children.at(-1)?.textContent).toContain(receiptCopy);
        expect(openExternal).toHaveBeenCalledTimes(1);
    });

    it.each([
        { ...input, recipientEmail: emailInput.recipientEmail },
        { name: input.name, description: input.description },
        { ...emailInput, recipientEmail: 'not’an-email' },
        { ...emailInput, description: `Thanks, ${emailInput.recipientEmail.toUpperCase()}` },
    ])('requires one valid recipient and leaves the email out of badge copy', async arguments_ => {
        const result = await rpc('personal', 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: arguments_,
        });
        expect(result.result?.isError ?? Boolean(result.error)).toBe(true);
    });

    it.each(['name', 'description'] as const)(
        'rejects the email in the badge %s on a chat-enabled connection',
        async field => {
            const result = await rpc('personal-in-chat', 'tools/call', {
                name: 'prepare_personal_badge',
                arguments: { ...emailInput, [field]: emailInput.recipientEmail.toUpperCase() },
            });
            expect(result.result.isError).toBe(true);
            expect(JSON.stringify(result.result).toLowerCase()).not.toContain(
                emailInput.recipientEmail.toLowerCase()
            );
            expect(chatBrain.prepare).not.toHaveBeenCalled();
        }
    );

    it('keeps chat-authorized sends on the live grant path if their Brain client is unavailable', async () => {
        const { provider } = createRecognitionMcpAuth({
            issuerUrl,
            resourceUrl,
            allowPersonalSend: true,
            getClient: async () => undefined,
            resolveGrant: async ({ grantId }) => grantId,
            verifyOAuthAccessToken: async () => ({
                ...claims,
                subject: personalSenderDid,
                personalProfileId,
                grantId: chatGrantId,
                personalSendInChat: true,
            }),
        });
        const authInfo = await provider.verifyAccessToken('personal-in-chat');
        const { tool } = createPersonalBadgePreview(siteOrigin, brokerKey);

        await expect(tool.handler(input, { authInfo })).rejects.toMatchObject({
            code: 'upstream_unavailable',
        });
        await expect(tool.handler(emailInput, { authInfo })).rejects.toMatchObject({
            code: 'upstream_unavailable',
        });
    });

    it('does not prepare an email handoff without a broker key', async () => {
        const { tool } = createPersonalBadgePreview(siteOrigin);
        await expect(
            tool.handler(emailInput, {
                authInfo: {
                    token: 'verified',
                    clientId: claims.clientId,
                    scopes: [scope],
                    expiresAt: claims.expiresAt,
                    extra: { personalProfileId, personalSenderDid },
                },
            })
        ).rejects.toMatchObject({ code: 'forbidden' });
    });

    it('requires a verified stable sender before preparing an email handoff', async () => {
        const { tool } = createPersonalBadgePreview(siteOrigin, brokerKey);
        await expect(
            tool.handler(emailInput, {
                authInfo: {
                    token: 'verified',
                    clientId: claims.clientId,
                    scopes: [scope],
                    expiresAt: claims.expiresAt,
                    extra: { personalProfileId },
                },
            })
        ).rejects.toMatchObject({ code: 'forbidden' });
    });

    it('requires a personal wallet binding and will not prepare a self-send or a forged sender', async () => {
        const { tool } = createPersonalBadgePreview(siteOrigin);
        const authInfo = {
            token: 'verified',
            clientId: claims.clientId,
            scopes: [scope],
            expiresAt: claims.expiresAt,
        };

        await expect(tool.handler(input, { authInfo })).rejects.toMatchObject({
            code: 'forbidden',
        });
        await expect(
            tool.handler(input, { authInfo: { ...authInfo, extra: { personalProfileId } } })
        ).rejects.toMatchObject({ code: 'forbidden' });
        const personalAuth = { ...authInfo, extra: { personalProfileId, personalSenderDid } };
        await expect(
            tool.handler(
                { ...input, recipientProfileId: senderProfileId },
                { authInfo: personalAuth }
            )
        ).rejects.toMatchObject({ code: 'invalid_request' });
        await expect(
            tool.handler(
                { ...input, recipientProfileId: 'sample-taylor' },
                { authInfo: personalAuth }
            )
        ).rejects.toMatchObject({ code: 'invalid_request' });
        await expect(
            tool.handler({ ...input, senderProfileId: 'forged-sender' }, { authInfo: personalAuth })
        ).rejects.toMatchObject({ code: 'invalid_request' });
    });

    it('caps the preview lifetime at ten minutes even for a long-lived personal connection', async () => {
        const { tool } = createPersonalBadgePreview(siteOrigin);
        const now = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
        try {
            const preview = await tool.handler(input, {
                authInfo: {
                    token: 'verified',
                    clientId: claims.clientId,
                    scopes: [scope],
                    expiresAt: 1_800_004_000,
                    extra: { personalProfileId, personalSenderDid },
                },
            });
            expect(preview.structuredContent?.proposal).toMatchObject({ expiresAt: 1_800_000_600 });
        } finally {
            now.mockRestore();
        }
    });
});
