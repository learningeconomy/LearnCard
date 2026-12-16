import { createHmac } from 'node:crypto';

import { expect, it, vi } from 'vitest';

import { createRecognitionPersonalChatBrain } from './personal-chat-brain';

it('sends a short-lived broker assertion to the configured Brain endpoint', async () => {
    const grantId = '8715d211-77d1-4125-a528-bc0dcb1b9e75';
    const proposalId = 'f280f133-830e-4ba6-93d0-394253a6a98d';
    const confirmationToken = Buffer.alloc(32, 6).toString('base64url');
    const confirmation = { proposalId, confirmationToken };
    const brokerKey = Buffer.alloc(32, 3);
    const caller = {
        grantId,
        clientId: 'https://chatgpt.com/oauth/client',
        subject: 'did:key:z6MkpALice',
        profileId: 'alice',
        expiresAt: Math.floor(Date.now() / 1000) + 300,
    };
    const fetchBrain = vi
        .fn<typeof fetch>()
        .mockResolvedValue(
            Response.json({ result: { data: { status: 'sent', receiptId: proposalId } } })
        );
    vi.stubGlobal('fetch', fetchBrain);
    try {
        const brain = createRecognitionPersonalChatBrain('https://brain.example/trpc', brokerKey);
        await expect(brain.confirm(caller, confirmation)).resolves.toEqual({
            status: 'sent',
            receiptId: proposalId,
        });
        expect(fetchBrain).toHaveBeenCalledTimes(1);
        const [url, request] = fetchBrain.mock.calls[0]!;
        expect(url).toBe('https://brain.example/trpc/recognitionPersonalSend.confirm');
        expect(request?.method).toBe('POST');
        expect(request?.redirect).toBe('error');
        expect(JSON.parse(String(request?.body))).toEqual(confirmation);
        const headers = new Headers(request?.headers);
        expect(headers.has('authorization')).toBe(false);
        const auth = headers.get('x-learncard-recognition-personal-send') ?? '';
        const prefix = 'lc-recognition-personal-v1.';
        expect(auth.startsWith(prefix)).toBe(true);
        const [payload, mac] = auth.slice(prefix.length).split('.');
        expect(mac).toBe(
            createHmac('sha256', brokerKey)
                .update(prefix + payload)
                .digest('base64url')
        );
        const [assertedGrantId, assertedClientId, assertedSubject, expiry] = JSON.parse(
            Buffer.from(payload!, 'base64url').toString('utf8')
        );
        expect([assertedGrantId, assertedClientId, assertedSubject]).toEqual([
            caller.grantId,
            caller.clientId,
            caller.subject,
        ]);
        expect(expiry).toBeGreaterThan(Math.floor(Date.now() / 1000));
        // Brain may be five seconds behind the signing host.
        const brainNow = Math.floor(Date.now() / 1000) - 5;
        expect(expiry).toBeLessThanOrEqual(brainNow + 60);
    } finally {
        vi.unstubAllGlobals();
    }
});

it('maps an unavailable Brain template save to a fresh preview without leaking the upstream message', async () => {
    const caller = {
        grantId: '8715d211-77d1-4125-a528-bc0dcb1b9e75',
        clientId: 'https://chatgpt.com/oauth/client',
        subject: 'did:key:z6MkpALice',
        profileId: 'alice',
        expiresAt: Math.floor(Date.now() / 1000) + 300,
        templatesEnabled: true as const,
    };
    const confirmation = {
        proposalId: 'f280f133-830e-4ba6-93d0-394253a6a98d',
        confirmationToken: Buffer.alloc(32, 6).toString('base64url'),
    };
    const fetchBrain = vi.fn<typeof fetch>().mockResolvedValue(
        Response.json(
            {
                error: {
                    message: 'Internal storage detail',
                    code: -32004,
                    data: { code: 'NOT_FOUND', httpStatus: 404 },
                },
            },
            { status: 404 }
        )
    );
    vi.stubGlobal('fetch', fetchBrain);
    try {
        const brain = createRecognitionPersonalChatBrain(
            'https://brain.example/trpc',
            Buffer.alloc(32, 3)
        );
        await expect(brain.saveTemplate(caller, confirmation)).rejects.toMatchObject({
            code: 'not_found',
            message: 'This template preview has expired or is unavailable. Open a new preview.',
        });
    } finally {
        vi.unstubAllGlobals();
    }
});
