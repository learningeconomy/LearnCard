import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { RecognitionPersonalBadgeProposalValidator } from '@learncard/types';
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
                    if (token === 'personal') return { ...claims, personalProfileId };
                    if (token === 'organization') return { ...claims, grantId: 'org-grant' };
                    return null;
                },
            },
            brain,
            personalSend: { siteOrigin },
        });
        server = await new Promise<Server>(resolve => {
            const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
        });
        endpoint = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    });

    afterAll(async () => {
        if (server) await new Promise<void>(resolve => server.close(() => resolve()));
    });

    const rpc = async (token: string, method: string, params: object = {}) => {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                authorization: `Bearer ${token}`,
                'content-type': 'application/json',
                accept: 'application/json, text/event-stream',
            },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        });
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

    it('opens the same preview in the LearnCard wallet and does not call Brain', async () => {
        const preview = await rpc('personal', 'tools/call', {
            name: 'prepare_personal_badge',
            arguments: input,
        });
        const { proposal, reviewUrl } = preview.result.structuredContent;
        expect(RecognitionPersonalBadgeProposalValidator.parse(proposal)).toEqual({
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
        expect(JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))).toEqual(proposal);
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
        const personalAuth = { ...authInfo, extra: { personalProfileId } };
        await expect(
            tool.handler(
                { ...input, recipientProfileId: senderProfileId },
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
                    extra: { personalProfileId },
                },
            });
            expect(preview.structuredContent?.proposal).toMatchObject({ expiresAt: 1_800_000_600 });
        } finally {
            now.mockRestore();
        }
    });
});
