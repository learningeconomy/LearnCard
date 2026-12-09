import { defineMcpTool, jsonToolResponse, McpToolError, type McpUiResource } from '@learncard/mcp';
import {
    RecognitionBatchCardValidator,
    RecognitionBatchIdValidator,
    RecognitionBatchInputValidator,
    type RecognitionBatchStatus,
} from '@learncard/types';

import { getRecognitionBinding, RECOGNITION_DRAFT_SCOPE } from './auth';
import type { RecognitionBatchBrain } from './brain';
import { parseRecognitionEndpoint } from './endpoint';
import { buildRecognitionCardHtml } from './card-shell';

export const recognitionBatchCardResource: McpUiResource = {
    uri: 'ui://recognition/batch-review.html',
    name: 'Review badge nominations',
    html: buildRecognitionCardHtml(
        'Review badge nominations',
        String.raw`
let batch;
let selected = new Set();
let refreshing = false;
let feedback = '';
const element = (name, text) => {
    const node = document.createElement(name);
    if (text) node.textContent = text;
    return node;
};
const render = (result) => {
    if (result && Array.isArray(result.nominations) && typeof result.reviewUrl === 'string') {
        if (!batch || batch.batchId !== result.batchId) {
            selected = new Set(result.nominations.filter(item => item.status === 'pending').map(item => item.draftId));
        }
        batch = result;
    }
    if (!batch) return;

    const approved = batch.nominations.filter(item => item.status === 'approved').length;
    const heading = element('h1', 'Review badge nominations');
    const summary = element('p', approved + ' of ' + batch.draftCount + ' approved');
    const nominations = element('ul');
    for (const item of batch.nominations) {
        const row = element('li');
        const label = element('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.disabled = item.status === 'approved';
        checkbox.checked = checkbox.disabled || selected.has(item.draftId);
        checkbox.addEventListener('change', () => {
            if (checkbox.checked) selected.add(item.draftId);
            else selected.delete(item.draftId);
        });
        const description = element('span', ' ' + (item.badgeName || 'Badge') + ' · ' +
            item.recipientProfileId + (item.status === 'approved' ? ' · Approved' : ''));
        label.append(checkbox, description);
        row.append(label);
        nominations.append(row);
    }

    const review = element('button', 'Review in LearnCard');
    review.type = 'button';
    review.addEventListener('click', async () => {
        const url = new URL(batch.reviewUrl);
        const selection = batch.nominations
            .filter(item => item.status === 'pending' && selected.has(item.draftId))
            .map(item => item.draftId);
        url.hash = new URLSearchParams({ selected: selection.join(',') }).toString();
        try {
            if (window.openai?.openExternal) {
                await window.openai.openExternal({ href: url.href, redirectUrl: false });
            } else {
                await openLink(url.href);
            }
        } catch {
            feedback = 'Could not open LearnCard. Use the review link in chat.';
            render();
        }
    });

    const refresh = element('button', refreshing ? 'Refreshing…' : 'Refresh status');
    refresh.type = 'button';
    refresh.style.marginInlineStart = '8px';
    refresh.disabled = refreshing;
    refresh.addEventListener('click', async () => {
        if (refreshing) return;
        refreshing = true;
        feedback = 'Checking approval status…';
        render();
        try {
            const reply = await callTool('get_recognition_batch_status', { batchId: batch.batchId });
            if (reply?.isError) throw new Error('Status unavailable');
            refreshing = false;
            feedback = '';
            render(reply?.structuredContent);
        } catch {
            refreshing = false;
            feedback = 'Could not refresh approval status.';
            render();
        }
    });
    const message = element('p', feedback);
    message.setAttribute('role', 'status');
    cardRoot.replaceChildren(heading, summary, nominations, review, refresh, message);
};`
    ),
};

export const createRecognitionBatchTools = (
    brain: RecognitionBatchBrain,
    reviewPageOrigin: string
) => {
    const target = parseRecognitionEndpoint(
        reviewPageOrigin,
        'LearnCard recognition review origin'
    );
    if (target.pathname !== '/') throw new TypeError('Set the LearnCard review site origin');

    const asCard = (batch: RecognitionBatchStatus) =>
        RecognitionBatchCardValidator.parse({
            batchId: batch.batchId,
            draftCount: batch.draftCount,
            expiresAt: batch.expiresAt,
            nominations: batch.nominations.map(
                ({ draftId, recipientProfileId, badgeName, status }) => ({
                    draftId,
                    recipientProfileId,
                    badgeName,
                    status,
                })
            ),
            reviewUrl: new URL('/recognition/review/' + batch.batchId, target).href,
        });

    return [
        defineMcpTool({
            name: 'prepare_recognition_batch',
            oauthScopes: [RECOGNITION_DRAFT_SCOPE],
            title: 'Prepare Badge Nominations for Review',
            description:
                'Group saved badge draft IDs from this grant and return a review link. Use after gathering nominations. A person reviews and approves them in LearnCard.',
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
            uiResourceUri: recognitionBatchCardResource.uri,
            inputSchema: RecognitionBatchInputValidator.shape,
            outputSchema: RecognitionBatchCardValidator.shape,
            handler: async (args, context) => {
                const input = RecognitionBatchInputValidator.safeParse(args);
                if (!input.success)
                    throw new McpToolError('invalid_request', 'Choose 1 to 20 badge drafts.');
                const batch = await brain.assembleBatch(
                    getRecognitionBinding(context),
                    input.data,
                    context.signal
                );
                return jsonToolResponse(asCard(batch));
            },
        }),
        defineMcpTool({
            name: 'get_recognition_batch_status',
            oauthScopes: [RECOGNITION_DRAFT_SCOPE],
            title: 'Check Badge Nomination Status',
            description: 'Read the approval status of a badge nomination batch from this grant.',
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
            inputSchema: RecognitionBatchIdValidator.shape,
            outputSchema: RecognitionBatchCardValidator.shape,
            handler: async (args, context) => {
                const input = RecognitionBatchIdValidator.safeParse(args);
                if (!input.success)
                    throw new McpToolError('invalid_request', 'Use a valid batch identifier.');
                const batch = await brain.getBatchStatus(
                    getRecognitionBinding(context),
                    input.data,
                    context.signal
                );
                return jsonToolResponse(asCard(batch));
            },
        }),
    ];
};
