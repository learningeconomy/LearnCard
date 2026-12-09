import { once } from 'node:events';

import type { LCNClient } from '@learncard/network-brain-client';
import express from 'express';
import { expect, it, vi } from 'vitest';

import { createChatGptPilotBrowser } from './chatgpt-pilot-browser';

it('signs in on the requested page, preserves claim parameters, and refreshes after approval', async () => {
    const app = express();
    const server = app.listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected a TCP address');
        const origin = new URL(`http://127.0.0.1:${address.port}`);
        const approveBatch = vi.fn().mockResolvedValue(undefined);
        const resolveBadge = vi.fn().mockResolvedValue({ name: 'Engineering L4' });
        const claimBadge = vi.fn().mockResolvedValue('urn:learncard:badge:pilot-badge');
        const { router, access } = createChatGptPilotBrowser({
            origin,
            reviewer: {
                recognition: {
                    reviewBatch: { query: vi.fn().mockResolvedValue({ nominations: [] }) },
                    approveBatch: { mutate: approveBatch },
                },
            } as unknown as LCNClient,
            recipient: {
                storage: { resolve: { query: resolveBadge } },
                boost: { claimBoostWithLink: { mutate: claimBadge } },
            } as unknown as LCNClient,
            recipientName: 'Pilot recipient',
            displayCredential: vi
                .fn()
                .mockResolvedValue({ name: 'Engineering L4', verified: true }),
        });
        app.use(router);

        const batchId = 'a'.repeat(64);
        const review = new URL(`/recognition/review/${batchId}`, origin);
        const boostUri = 'urn:learncard:boost:pilot-badge';
        const challenge = 'recognition-v1.pilot-claim';
        const claim = new URL('/claim/boost', origin);
        claim.search = new URLSearchParams({ boostUri, challenge }).toString();

        for (const [actor, page, heading] of [
            ['reviewer', review, 'Review Friday nominations'],
            ['recipient', claim, 'Claim your badge'],
        ] as const) {
            const signedOut = await fetch(page);
            const signInForm = await signedOut.text();
            expect(signInForm).toContain('<form method="post">');
            expect(signInForm).not.toContain(page.pathname + page.search);

            const signIn = await fetch(page, {
                method: 'POST',
                body: new URLSearchParams({ key: access[actor] }),
                headers: { origin: origin.origin },
                redirect: 'manual',
            });
            expect(signIn.status).toBe(303);
            expect(signIn.headers.get('location')).toBe('#');
            const cookie = signIn.headers.get('set-cookie')?.split(';', 1)[0] ?? '';
            const signInPage = await fetch(new URL('#', page), { headers: { cookie } });
            expect(await signInPage.text()).toContain(`<h1>${heading}</h1>`);

            if (actor === 'reviewer') {
                const approval = await fetch(page, {
                    method: 'POST',
                    body: new URLSearchParams({ nominee: 'pilot-nomination:review-digest' }),
                    headers: { cookie, origin: origin.origin },
                    redirect: 'manual',
                });
                expect(approval.status).toBe(303);
                expect(approval.headers.get('location')).toBe('#');
            } else {
                const repeatedSignIn = await fetch(page, {
                    method: 'POST',
                    body: new URLSearchParams({ key: access[actor] }),
                    headers: { cookie, origin: origin.origin },
                    redirect: 'manual',
                });
                expect(repeatedSignIn.status).toBe(303);
                expect(claimBadge).not.toHaveBeenCalled();

                const accepted = await fetch(page, {
                    method: 'POST',
                    headers: { cookie, origin: origin.origin },
                });
                expect(await accepted.text()).toContain('<h1>Your badge is in your wallet</h1>');
            }
        }

        expect(approveBatch).toHaveBeenCalledWith({
            batchId,
            selected: [{ draftId: 'pilot-nomination', reviewDigest: 'review-digest' }],
        });
        expect(resolveBadge).toHaveBeenCalledWith({ uri: boostUri, challenge });
        expect(claimBadge).toHaveBeenCalledExactlyOnceWith({ boostUri, challenge });
    } finally {
        await new Promise<void>((resolve, reject) => {
            server.close(error => (error ? reject(error) : resolve()));
        });
    }
});
