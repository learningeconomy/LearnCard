import { afterEach, describe, expect, it, vi } from 'vitest';
import { initTRPC } from '@trpc/server';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import { RegExpTransformer } from '@learncard/helpers';
import { RecognitionDraftInputValidator, RecognitionDraftReceiptValidator } from '@learncard/types';

import { getApiTokenClient } from '../src';

describe('Recognition drafts over tRPC', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('preserves slash-delimited evidence references through the Brain input transformer', async () => {
        const receipt = {
            draftId: '684f62c0-ed5b-441f-b049-8f0396303fdd',
            expiresAt: '2030-01-01T00:00:00.000Z',
        };
        const received = vi.fn();
        const t = initTRPC.create({
            transformer: {
                input: RegExpTransformer,
                output: { serialize: value => value, deserialize: value => value },
            },
        });
        const router = t.router({
            recognition: t.router({
                draftRecognition: t.procedure
                    .input(RecognitionDraftInputValidator)
                    .output(RecognitionDraftReceiptValidator)
                    .mutation(({ input }) => {
                        received(input);
                        return receipt;
                    }),
            }),
        });

        vi.stubGlobal('fetch', (url: string | URL, init?: RequestInit) =>
            fetchRequestHandler({
                endpoint: '/trpc',
                req: new Request(url, init),
                router,
                createContext: () => ({}),
                allowMethodOverride: true,
            })
        );

        const client = await getApiTokenClient('https://example.com/trpc', 'test-draft-token');
        const input = {
            boostId: 'd17bd3bd-9c22-4d84-8a7a-c5403253674c',
            recipientProfileId: 'recipient',
            evidenceRefs: ['/a/b/', '/docs/x/i', 'https://example.com/evidence'],
        };

        await expect(client.recognition.draftRecognition.mutate(input)).resolves.toEqual(receipt);
        expect(received).toHaveBeenCalledExactlyOnceWith(input);
    });
});
