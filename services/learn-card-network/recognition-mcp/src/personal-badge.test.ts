import { createHash, createHmac } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Script } from 'node:vm';

import {
    RecognitionPersonalBadgeProposalValidator,
    RecognitionPersonalEmailBadgeEnvelopeValidator,
} from '@learncard/types';
import { compactDecrypt } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createRecognitionMcpApp } from './app';
import { RECOGNITION_DRAFT_SCOPE, type RecognitionOAuthClaims } from './auth';
import { createPersonalBadgePreview } from './personal-badge';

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
const brokerKey = Buffer.alloc(32, 3);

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
            personalSend: { siteOrigin, brokerKey },
        });
        server = await new Promise<Server>(resolve => {
            const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
        });
        endpoint = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    });

    afterAll(async () => {
        if (server) await new Promise<void>(resolve => server.close(() => resolve()));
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

    it.each(['legacy-personal', 'mixed-personal-session', 'sample-personal'])(
        'does not authorize a personal connection from %s',
        async token => {
            expect((await fetchRpc(token, 'tools/list')).status).toBe(401);
        }
    );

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

    it('puts the recipient email only in the encrypted wallet handoff', async () => {
        const preview = await rpc('personal', 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: emailInput,
        });
        const { proposal, reviewUrl } = preview.result.structuredContent;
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

    it('renders the email card and opens only the LearnCard review link', async () => {
        const { resource } = createPersonalBadgePreview(siteOrigin, brokerKey);
        const script = /<script type="module">([\s\S]*?)<\/script>/u.exec(resource.html)?.[1];
        if (!script) throw new Error('Expected the preview card script');
        class TestNode {
            textContent = '';
            disabled = false;
            onclick?: () => Promise<void>;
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
        });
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
                        structuredContent: { ...preview.result.structuredContent, reviewUrl: url },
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
