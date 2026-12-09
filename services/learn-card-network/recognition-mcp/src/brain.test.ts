import type { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import { RegExpTransformer } from '@learncard/helpers';
import {
    RecognitionBatchIdValidator,
    RecognitionBatchInputValidator,
    RecognitionDraftInputValidator,
    RecognitionTemplateListInputValidator,
} from '@learncard/types';
import { initTRPC, TRPCError } from '@trpc/server';
import { createHTTPServer } from '@trpc/server/adapters/standalone';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRecognitionBrain } from './brain';

const templateId = '5e916240-95e0-418b-a429-a87924caf28a';
const binding = { grantId: 'draft-grant', clientId: 'recognition-client' };
const apiToken = 'separate-brain-credential';
const input = {
    boostId: templateId,
    recipientProfileId: 'recipient',
    evidenceRefs: ['PR-42', '/mono/repo/'],
};
const draft = {
    draftId: 'fd978fc6-579e-41ae-98f0-b8fe4db672c7',
    expiresAt: '2027-01-01T01:00:00Z',
};
const page = { records: [{ boostId: templateId, name: 'Mentorship', status: 'LIVE' } as const] };

const onList = vi.fn();
const onDraft = vi.fn();
const onBinding = vi.fn();
const onAssembleBatch = vi.fn();
const onBatchStatus = vi.fn();
const getBrainCredential = vi.fn();
const t = initTRPC.context<{ authorization: string | undefined }>().create({
    transformer: {
        input: RegExpTransformer,
        output: { serialize: value => value, deserialize: value => value },
    },
});
const api = t.procedure.use(({ ctx, next }) => {
    if (ctx.authorization !== `Bearer ${apiToken}`) {
        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Private Brain response' });
    }
    return next();
});
const server = createHTTPServer({
    allowMethodOverride: true,
    createContext: ({ req }) => ({ authorization: req.headers.authorization }),
    router: t.router({
        recognition: t.router({
            getDraftGrantBinding: api.query(() => onBinding()),
            assembleBatch: api
                .input(RecognitionBatchInputValidator)
                .mutation(() => onAssembleBatch()),
            getBatchStatus: api.input(RecognitionBatchIdValidator).query(() => onBatchStatus()),
            listRecognitionTemplates: api
                .input(RecognitionTemplateListInputValidator)
                .query(({ input: options }) => onList(options)),
            draftRecognition: api
                .input(RecognitionDraftInputValidator)
                .mutation(({ input: nomination }) => onDraft(nomination)),
        }),
    }),
});
let brainUrl: string;

beforeAll(async () => {
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    brainUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
        server.close(error => (error ? reject(error) : resolve()))
    );
});

beforeEach(() => {
    vi.resetAllMocks();
    getBrainCredential.mockResolvedValue(apiToken);
    onList.mockReturnValue(page);
    onDraft.mockReturnValue(draft);
    onBinding.mockReturnValue({ grantId: binding.grantId });
});

describe('Recognition Brain client', () => {
    it('checks the returned Brain grant against the authorized binding', async () => {
        const brain = createRecognitionBrain({ brainUrl, getBrainCredential });

        await expect(brain.resolveGrant(binding)).resolves.toBe(binding.grantId);
        onBinding.mockReturnValue({ grantId: 'another-live-grant' });
        await expect(brain.resolveGrant(binding)).resolves.toBeNull();
        expect(onList).not.toHaveBeenCalled();
    });

    it('distinguishes a denied binding from an unavailable Brain service', async () => {
        const brain = createRecognitionBrain({ brainUrl, getBrainCredential });
        onBinding.mockImplementationOnce(() => {
            throw new TRPCError({ code: 'UNAUTHORIZED' });
        });
        await expect(brain.resolveGrant(binding)).resolves.toBeNull();

        onBinding.mockImplementationOnce(() => {
            throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR' });
        });
        await expect(brain.resolveGrant(binding)).rejects.toMatchObject({
            code: 'upstream_unavailable',
        });
    });

    it.each([
        'http://brain.example.test/trpc',
        'https://user@brain.example.test/trpc',
        'https://brain.example.test/trpc?',
        'https://brain.example.test/trpc#',
    ])('rejects an insecure endpoint %s before looking up a credential', invalidEndpoint => {
        expect(() =>
            createRecognitionBrain({ brainUrl: invalidEndpoint, getBrainCredential })
        ).toThrow(TypeError);
        expect(getBrainCredential).not.toHaveBeenCalled();
    });

    it('stops a redirect without resending the draft request', async () => {
        const paths: (string | undefined)[] = [];
        const upstream = createServer((request, response) => {
            paths.push(request.url);
            request.resume();
            if (request.url?.startsWith('/recognition.draftRecognition')) {
                response.writeHead(308, { location: '/unexpected-destination' }).end();
            } else {
                response.writeHead(500).end();
            }
        });
        await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));

        try {
            const { port } = upstream.address() as AddressInfo;
            const brain = createRecognitionBrain({
                brainUrl: `http://127.0.0.1:${port}`,
                getBrainCredential,
            });

            await expect(brain.draftRecognition(binding, input)).rejects.toMatchObject({
                code: 'upstream_unavailable',
            });
            expect(paths).toEqual([expect.stringMatching(/^\/recognition\.draftRecognition\?/)]);
        } finally {
            await new Promise<void>(resolve => upstream.close(() => resolve()));
        }
    });

    it('uses the server-owned credential for the grant on each network call', async () => {
        const brain = createRecognitionBrain({ brainUrl, getBrainCredential });

        await expect(brain.listRecognitionTemplates(binding, { limit: 2 })).resolves.toEqual(page);
        await expect(brain.draftRecognition(binding, input)).resolves.toEqual(draft);

        expect(getBrainCredential).toHaveBeenNthCalledWith(1, binding);
        expect(getBrainCredential).toHaveBeenNthCalledWith(2, binding);
        expect(onList).toHaveBeenCalledWith({ limit: 2 });
        expect(onDraft).toHaveBeenCalledWith(input);
    });

    it('stops before Brain when the server-owned credential has been removed', async () => {
        getBrainCredential.mockResolvedValue(null);
        const brain = createRecognitionBrain({ brainUrl, getBrainCredential });

        await expect(brain.draftRecognition(binding, input)).rejects.toMatchObject({
            code: 'unauthorized',
        });
        expect(onDraft).not.toHaveBeenCalled();
    });

    it('describes an unavailable batch or nomination without leaking upstream errors', async () => {
        const notFound = () => {
            throw new TRPCError({ code: 'NOT_FOUND', message: 'Private Brain response' });
        };
        onAssembleBatch.mockImplementation(notFound);
        onBatchStatus.mockImplementation(notFound);
        const brain = createRecognitionBrain({ brainUrl, getBrainCredential });

        await expect(
            brain.assembleBatch(binding, { draftIds: [draft.draftId] })
        ).rejects.toMatchObject({
            code: 'forbidden',
            message: 'One or more badge nominations in this batch are unavailable.',
        });
        await expect(
            brain.getBatchStatus(binding, { batchId: 'a'.repeat(64) })
        ).rejects.toMatchObject({
            code: 'forbidden',
            message: 'This Recognition batch is unavailable.',
        });
    });

    it.each([
        ['FORBIDDEN', 'forbidden', 'This badge template is unavailable.'],
        ['NOT_FOUND', 'forbidden', 'This badge template is unavailable.'],
        ['TOO_MANY_REQUESTS', 'rate_limited', 'The Recognition draft limit was reached.'],
        [
            'INTERNAL_SERVER_ERROR',
            'upstream_unavailable',
            'The Recognition service is unavailable.',
        ],
    ] as const)('maps %s to a client-safe error', async (code, expected, message) => {
        onDraft.mockImplementation(() => {
            throw new TRPCError({ code, message: 'Private Brain response' });
        });
        const brain = createRecognitionBrain({ brainUrl, getBrainCredential });

        await expect(brain.draftRecognition(binding, input)).rejects.toMatchObject({
            code: expected,
            message,
        });
    });
});
