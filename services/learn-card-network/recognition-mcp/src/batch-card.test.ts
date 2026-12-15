import { createHash, webcrypto } from 'node:crypto';
import { Script } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import type { RecognitionBatchStatus } from '@learncard/types';

import { RECOGNITION_DRAFT_SCOPE } from './auth';
import { createRecognitionBatchTools, recognitionBatchCardResource } from './batch-card';

const draftId = 'ae3a153f-c001-412f-abf8-cb42d560e0b3';
const secondDraftId = '924f3eb8-b10a-4dc9-a47f-ddd222637f10';
const batchId = 'a'.repeat(64);
const siteOrigin = 'https://learncard.example.test';
const reviewUrl = siteOrigin + '/recognition/review/' + batchId;
const claimUrl = siteOrigin + '/recognition/claim/' + draftId;
const binding = { grantId: 'draft-grant', clientId: 'client' };
const context = {
    authInfo: {
        token: 'unused-by-batch-tool',
        clientId: binding.clientId,
        scopes: [RECOGNITION_DRAFT_SCOPE],
        extra: binding,
    },
};
const batch: RecognitionBatchStatus = {
    batchId,
    expiresAt: '2026-12-04T17:00:00.000Z',
    draftCount: 1,
    nominations: [{ draftId, recipientProfileId: 'engineer', status: 'pending' }],
};

const approvedBatch: RecognitionBatchStatus = {
    ...batch,
    nominations: [
        {
            ...batch.nominations[0]!,
            badgeName: 'Session Badge',
            status: 'approved',
            approvalSource: 'session',
        },
    ],
};

const script = /<script type="module">([\s\S]*?)<\/script>/u.exec(
    recognitionBatchCardResource.html
)?.[1];

class CardNode {
    children: CardNode[] = [];
    events = new Map<string, () => void>();
    textContent = '';
    checked = false;
    disabled = false;
    hidden = false;
    style = {};

    constructor(readonly name: string) {}

    setAttribute = vi.fn();
    append = (...children: CardNode[]) => void this.children.push(...children);
    replaceChildren = (...children: CardNode[]) => {
        this.children = children;
    };
    addEventListener = (name: string, callback: () => void) => this.events.set(name, callback);
    descendants = (): CardNode[] => this.children.flatMap(child => [child, ...child.descendants()]);
}

const mountCard = ({ chatGptBridge = true } = {}) => {
    const root = new CardNode('main');
    const documentElement = { style: {} as Record<string, string> };
    let lastDelay: number | undefined;
    const replyDelays = new Map<string, number | undefined>();
    const openExternal = vi.fn().mockResolvedValue(undefined);
    const postMessage = vi.fn();
    const parent = {
        postMessage: (message: { id?: number; method: string }, targetOrigin: string) => {
            // Each request starts its reply timer right before it is sent.
            if (message.id) replyDelays.set(message.method, lastDelay);
            postMessage(message, targetOrigin);
        },
    };
    let receive: (event: unknown) => void = () => {};
    new Script(script!).runInNewContext({
        document: {
            createElement: (name: string) => new CardNode(name),
            getElementById: () => root,
            documentElement,
        },
        window: {
            parent,
            ...(chatGptBridge ? { openai: { openExternal } } : {}),
            addEventListener: (_name: string, listener: typeof receive) => {
                receive = listener;
            },
        },
        crypto: webcrypto,
        URL,
        URLSearchParams,
        TextEncoder,
        ResizeObserver: class {
            observe = () => undefined;
        },
        setTimeout: (_callback: () => void, delay: number) => {
            lastDelay = delay;
            return 1;
        },
        clearTimeout: () => undefined,
    });
    const receiveMessage = (message: Record<string, unknown>) =>
        receive({ source: parent, data: { jsonrpc: '2.0', ...message } });
    const load = (status: RecognitionBatchStatus & { claimUrl?: string }) =>
        receiveMessage({
            method: 'ui/notifications/tool-result',
            params: { structuredContent: { ...status, reviewUrl } },
        });
    const find = (name: string, text?: string) =>
        root
            .descendants()
            .find(node => node.name === name && (text === undefined || node.textContent === text))!;
    const select = (index: number, checked = true) => {
        const choice = root.descendants().filter(node => node.name === 'input')[index]!;
        choice.checked = checked;
        choice.events.get('change')!();
    };

    const findRequest = (method: string) =>
        postMessage.mock.calls.map(([message]) => message).find(item => item.method === method);

    return {
        documentElement,
        find,
        findRequest,
        load,
        openExternal,
        postMessage,
        receiveMessage,
        replyDelays,
        select,
    };
};

describe('Recognition batch card', () => {
    it('exposes assembly and status through the draft boundary and strips private response fields', async () => {
        const assembleBatch = vi.fn().mockResolvedValue({
            ...batch,
            challenge: 'never-disclose-this-challenge',
        });
        const getBatchStatus = vi.fn().mockResolvedValue(batch);
        const [prepare, approve, status] = createRecognitionBatchTools(
            { assembleBatch, getBatchStatus, approveCardBatch: vi.fn() },
            siteOrigin
        );

        expect(prepare?.name).toBe('prepare_recognition_batch');
        expect(prepare?.uiResourceUri).toBe(recognitionBatchCardResource.uri);
        expect(status?.name).toBe('get_recognition_batch_status');
        expect(approve?.uiVisibility).toEqual(['app']);
        const approvedStatus = await status!.handler({ batchId }, context);
        const response = await prepare!.handler({ draftIds: [draftId] }, context);
        expect(assembleBatch).toHaveBeenCalledWith(binding, { draftIds: [draftId] }, undefined);
        expect(getBatchStatus).toHaveBeenCalledWith(binding, { batchId }, undefined);
        expect(response.structuredContent).toEqual({
            ...batch,
            reviewUrl: siteOrigin + '/recognition/review/' + batchId,
        });
        expect(approvedStatus.structuredContent).toEqual(response.structuredContent);
        expect(JSON.stringify(response)).not.toContain('never-disclose-this-challenge');

        await expect(prepare!.handler({ draftIds: [draftId] }, {})).rejects.toMatchObject({
            code: 'unauthorized',
        });
        expect(assembleBatch).toHaveBeenCalledTimes(1);
    });

    it('adds a recipient claim link for one session award in prepare and status responses', async () => {
        const upstream = {
            ...approvedBatch,
            claimUrl: 'https://other.example.test/private',
            nominations: [{ ...approvedBatch.nominations[0], challenge: 'private-claim' }],
        };
        const [prepare, , status] = createRecognitionBatchTools(
            {
                assembleBatch: vi.fn().mockResolvedValue(upstream),
                getBatchStatus: vi.fn().mockResolvedValue(upstream),
                approveCardBatch: vi.fn(),
            },
            siteOrigin
        );
        const prepared = await prepare!.handler({ draftIds: [draftId] }, context);
        const refreshed = await status!.handler({ batchId }, context);
        expect(prepared.structuredContent).toEqual({ ...approvedBatch, reviewUrl, claimUrl });
        expect(refreshed.structuredContent).toEqual(prepared.structuredContent);
        expect(JSON.stringify([prepared, refreshed])).not.toMatch(/other\.example|private-claim/);
    });

    it('keeps the review response for a single approval outside a session', async () => {
        const regular: RecognitionBatchStatus = {
            ...batch,
            nominations: [{ ...batch.nominations[0]!, status: 'approved' }],
        };
        const [, , status] = createRecognitionBatchTools(
            {
                assembleBatch: vi.fn(),
                getBatchStatus: vi.fn().mockResolvedValue(regular),
                approveCardBatch: vi.fn(),
            },
            siteOrigin
        );
        const response = await status!.handler({ batchId }, context);
        expect(response.structuredContent).toEqual({ ...regular, reviewUrl });
    });

    it('keeps review for a batch with one session award and another nomination', async () => {
        const mixed: RecognitionBatchStatus = {
            ...approvedBatch,
            draftCount: 2,
            nominations: [
                ...approvedBatch.nominations,
                { ...batch.nominations[0]!, draftId: secondDraftId },
            ],
        };
        const [prepare] = createRecognitionBatchTools(
            {
                assembleBatch: vi.fn().mockResolvedValue(mixed),
                getBatchStatus: vi.fn(),
                approveCardBatch: vi.fn(),
            },
            siteOrigin
        );
        const response = await prepare!.handler({ draftIds: [draftId, secondDraftId] }, context);
        expect(response.structuredContent).toEqual({ ...mixed, reviewUrl });
    });

    it('opens the session award in LearnCard from the claim card', async () => {
        const { find, load, openExternal } = mountCard();
        load({ ...approvedBatch, claimUrl });

        expect(find('h1', 'Badge ready to claim')).toBeDefined();
        expect(find('h2', 'Session Badge')).toBeDefined();
        expect(find('button', 'Review in LearnCard')).toBeUndefined();
        find('button', 'Claim badge').events.get('click')!();
        await vi.waitFor(() => {
            expect(openExternal).toHaveBeenCalledExactlyOnceWith({
                href: claimUrl,
                redirectUrl: false,
            });
        });
    });

    it('shows a pending session award without provider approval actions', () => {
        const { find, receiveMessage } = mountCard();
        receiveMessage({
            method: 'ui/notifications/tool-result',
            params: { structuredContent: batch },
        });

        expect(find('h1', 'Badge sent for review')).toBeDefined();
        expect(find('button', 'Claim badge')).toBeUndefined();
        expect(find('button', 'Review in LearnCard')).toBeUndefined();
        expect(find('button', 'Approve selected')).toBeUndefined();
    });

    it('shows the badge status without promising a claim when no link is available', () => {
        const { find, receiveMessage } = mountCard();
        receiveMessage({
            method: 'ui/notifications/tool-result',
            params: { structuredContent: approvedBatch },
        });

        expect(find('h1', 'Badge approved')).toBeDefined();
        expect(find('p', 'Check LearnCard for the status of this badge.')).toBeDefined();
        expect(find('button', 'Claim badge')).toBeUndefined();
    });

    it('validates the app approval request and strips upstream claim and proof material', async () => {
        const approveCardBatch = vi.fn().mockResolvedValue({
            ...batch,
            verifier: 'private-verifier',
            nominations: [
                {
                    ...batch.nominations[0],
                    status: 'approved',
                    claim: { challenge: 'private-claim' },
                },
            ],
        });
        const [, approval] = createRecognitionBatchTools(
            { assembleBatch: vi.fn(), getBatchStatus: vi.fn(), approveCardBatch },
            siteOrigin
        );
        const input = { batchId, verifier: 'c'.repeat(64), selectedDraftIds: [draftId] };
        await expect(approval!.handler(input, {})).rejects.toMatchObject({ code: 'unauthorized' });
        await expect(
            approval!.handler({ ...input, verifier: 'invalid' }, context)
        ).rejects.toMatchObject({
            code: 'invalid_request',
        });
        await expect(
            approval!.handler({ ...input, selectedDraftIds: [draftId, draftId] }, context)
        ).rejects.toMatchObject({ code: 'invalid_request' });
        expect(approveCardBatch).not.toHaveBeenCalled();

        const response = await approval!.handler(input, context);
        expect(approveCardBatch).toHaveBeenCalledExactlyOnceWith(binding, input, undefined);
        expect(response.structuredContent).toEqual({
            ...batch,
            nominations: [{ ...batch.nominations[0], status: 'approved' }],
        });
        expect(JSON.stringify(response)).not.toMatch(/private-verifier|private-claim|reviewUrl/);
    });

    it('bundles a valid card with the existing first-party review and refresh fallbacks', () => {
        const html = recognitionBatchCardResource.html;
        expect(script).toBeDefined();
        expect(() => new Script(script!)).not.toThrow();
        expect(html).toContain('Review in LearnCard');
        expect(html).toContain("callTool('get_recognition_batch_status'");
        expect(html).not.toMatch(
            /approveBatch|claimBoostWithLink|innerHTML|localStorage|sessionStorage/u
        );
    });

    it('shows the level from the badge name in the nomination mark', () => {
        const { find, load } = mountCard();
        load({
            ...batch,
            nominations: [{ ...batch.nominations[0]!, badgeName: 'L4 Reliability' }],
        });

        expect(find('span', 'L4')).toBeDefined();
    });

    it('passes only the hash to LearnCard and uses the raw verifier only for final card approval', async () => {
        const { find, load, openExternal, postMessage, receiveMessage, select } = mountCard();
        load(batch);
        expect(find('button', 'Approve selected')).toBeUndefined();
        expect(find('h2', '0 selected')).toBeDefined();
        expect(find('button', 'Review selected in LearnCard').disabled).toBe(true);
        expect(openExternal).not.toHaveBeenCalled();
        select(0);
        expect(find('h2', '1 selected')).toBeDefined();
        find('button', 'Review selected in LearnCard').events.get('click')!();
        await vi.waitFor(() => expect(openExternal).toHaveBeenCalledTimes(1));
        const outbound = new URL(openExternal.mock.calls[0]?.[0].href);
        const hash = new URLSearchParams(outbound.hash.slice(1));
        expect(outbound.origin + outbound.pathname).toBe(reviewUrl);
        expect(hash.get('selected')).toBe(draftId);
        expect(hash.get('cardChallenge')).toMatch(/^[0-9a-f]{64}$/);
        expect(Array.from(hash.keys()).sort()).toEqual(['cardChallenge', 'selected']);
        expect(postMessage.mock.calls.some(([message]) => message.method === 'tools/call')).toBe(
            false
        );
        await vi.waitFor(() => expect(find('button', 'Approve selected').disabled).toBe(false));

        find('button', 'Approve selected').events.get('click')!();
        const approval = postMessage.mock.calls.find(
            ([message]) => message.method === 'tools/call'
        )?.[0];
        expect(approval?.params).toMatchObject({
            name: 'approve_recognition_batch',
            arguments: { batchId, selectedDraftIds: [draftId] },
        });
        const { verifier } = approval.params.arguments;
        expect(verifier).toMatch(/^[0-9a-f]{64}$/);
        expect(outbound.href).not.toContain(verifier);
        expect(createHash('sha256').update(verifier).digest('hex')).toBe(hash.get('cardChallenge'));

        receiveMessage({
            id: approval.id,
            result: {
                structuredContent: {
                    ...batch,
                    nominations: [{ ...batch.nominations[0], status: 'approved' }],
                },
            },
        });
        await vi.waitFor(() => expect(find('p', 'Selected nominations approved.')).toBeDefined());
        expect(find('button', 'Approve selected')).toBeUndefined();
        expect(find('button', 'Review selected in LearnCard')).toBeUndefined();
        expect(find('p', '1 of 1 approved')).toBeDefined();
    });

    it('starts a fresh connection after the selected nominations change', async () => {
        const { find, load, openExternal, postMessage, select } = mountCard();
        load({
            ...batch,
            draftCount: 2,
            nominations: [
                ...batch.nominations,
                {
                    draftId: secondDraftId,
                    recipientProfileId: 'second-engineer',
                    status: 'pending',
                },
            ],
        });
        select(0);
        select(1);
        find('button', 'Review selected in LearnCard').events.get('click')!();
        await vi.waitFor(() => expect(find('button', 'Approve selected').disabled).toBe(false));
        const first = new URLSearchParams(
            new URL(openExternal.mock.calls[0]?.[0].href).hash.slice(1)
        );
        expect(first.get('selected')).toBe([draftId, secondDraftId].join(','));

        select(0, false);
        expect(find('button', 'Approve selected')).toBeUndefined();
        expect(find('h2', '1 selected')).toBeDefined();
        find('button', 'Review selected in LearnCard').events.get('click')!();
        await vi.waitFor(() => expect(openExternal).toHaveBeenCalledTimes(2));
        const next = new URLSearchParams(
            new URL(openExternal.mock.calls[1]?.[0].href).hash.slice(1)
        );
        expect(next.get('selected')).toBe(secondDraftId);
        expect(next.get('cardChallenge')).not.toBe(first.get('cardChallenge'));
        expect(postMessage.mock.calls.some(([message]) => message.method === 'tools/call')).toBe(
            false
        );
    });

    describe('in a standard MCP Apps host such as Claude', () => {
        it('opens the claim through the host for one approved badge', async () => {
            const { find, findRequest, load, receiveMessage } = mountCard({ chatGptBridge: false });
            load({ ...approvedBatch, claimUrl });
            find('button', 'Claim badge').events.get('click')!();
            await vi.waitFor(() => expect(findRequest('ui/open-link')).toBeDefined());
            const link = findRequest('ui/open-link');
            expect(link.params.url).toBe(claimUrl);
            receiveMessage({ id: link.id, result: {} });
        });

        it('opens the review through the host and approves after the reviewer returns', async () => {
            const { find, findRequest, load, receiveMessage, select } = mountCard({
                chatGptBridge: false,
            });
            load(batch);
            select(0);
            find('button', 'Review selected in LearnCard').events.get('click')!();
            await vi.waitFor(() => expect(findRequest('ui/open-link')).toBeDefined());
            const link = findRequest('ui/open-link');
            expect(new URL(link.params.url).origin).toBe(siteOrigin);
            expect(find('button', 'Approve selected')).toBeUndefined();

            receiveMessage({ id: link.id, result: {} });
            await vi.waitFor(() => expect(find('button', 'Approve selected').disabled).toBe(false));
        });

        it.each([
            ['an error result', { result: { isError: true } }],
            ['a protocol error', { error: { code: -32000, message: 'Denied' } }],
        ])('does not offer approval when the host answers with %s', async (_name, reply) => {
            const { find, findRequest, load, receiveMessage, select } = mountCard({
                chatGptBridge: false,
            });
            load(batch);
            select(0);
            find('button', 'Review selected in LearnCard').events.get('click')!();
            await vi.waitFor(() => expect(findRequest('ui/open-link')).toBeDefined());

            receiveMessage({ id: findRequest('ui/open-link').id, ...reply });
            await vi.waitFor(() =>
                expect(find('button', 'Review selected in LearnCard').disabled).toBe(false)
            );
            expect(find('button', 'Approve selected')).toBeUndefined();
        });

        it('leaves time for a person to answer a host confirmation', async () => {
            const { find, findRequest, load, replyDelays, select } = mountCard({
                chatGptBridge: false,
            });
            load(batch);
            select(0);
            find('button', 'Review selected in LearnCard').events.get('click')!();
            await vi.waitFor(() => expect(findRequest('ui/open-link')).toBeDefined());

            expect(replyDelays.get('ui/initialize')).toBe(10_000);
            expect(replyDelays.get('ui/open-link')).toBe(120_000);
        });

        it('keeps the LearnCard review available while the chat has not answered', async () => {
            const { find, findRequest, load, postMessage, select } = mountCard({
                chatGptBridge: false,
            });
            load(batch);
            select(0);
            find('button', 'Review selected in LearnCard').events.get('click')!();
            await vi.waitFor(() => expect(findRequest('ui/open-link')).toBeDefined());
            expect(find('button', 'Review selected in LearnCard').disabled).toBe(true);
            expect(find('button', 'Review in LearnCard').disabled).toBe(false);

            find('button', 'Review in LearnCard').events.get('click')!();
            const links = postMessage.mock.calls
                .map(([message]) => message)
                .filter(message => message.method === 'ui/open-link');
            expect(links).toHaveLength(2);
            expect(links[1].params.url).toBe(reviewUrl + '#selected=' + draftId);
        });

        it('follows the chat theme, including later changes', async () => {
            const { documentElement, findRequest, receiveMessage } = mountCard({
                chatGptBridge: false,
            });
            receiveMessage({
                id: findRequest('ui/initialize').id,
                result: { hostContext: { theme: 'dark' } },
            });
            await vi.waitFor(() => expect(documentElement.style.colorScheme).toBe('dark'));

            receiveMessage({
                method: 'ui/notifications/host-context-changed',
                params: { theme: 'light' },
            });
            expect(documentElement.style.colorScheme).toBe('light');

            receiveMessage({
                method: 'ui/notifications/host-context-changed',
                params: { displayMode: 'fullscreen' },
            });
            expect(documentElement.style.colorScheme).toBe('light');
        });
    });

    it('names no particular chat app', () => {
        expect(recognitionBatchCardResource.html).not.toMatch(/ChatGPT|Claude/u);
    });
});
