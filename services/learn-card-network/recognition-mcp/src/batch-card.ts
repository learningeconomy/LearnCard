import { defineMcpTool, jsonToolResponse, McpToolError, type McpUiResource } from '@learncard/mcp';
import {
    RecognitionBatchCardValidator,
    RecognitionBatchIdValidator,
    RecognitionBatchInputValidator,
    RecognitionBatchStatusValidator,
    RecognitionCardApprovalInputValidator,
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
let cardAuthorization;
let approving = false;
let refreshing = false;
let feedback = '';

const element = (name, text) => {
    const node = document.createElement(name);
    if (text) node.textContent = text;
    return node;
};
const getSelectedDraftIds = () => batch.nominations
    .filter(item => item.status === 'pending' && selected.has(item.draftId))
    .map(item => item.draftId);
const hasSelection = (batchId, draftIds) =>
    batch.batchId === batchId && getSelectedDraftIds().join(',') === draftIds.join(',');
const hex = (bytes) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const openLearnCard = async (href) => {
    if (window.openai?.openExternal) {
        await window.openai.openExternal({ href, redirectUrl: false });
    } else {
        await openLink(href);
    }
};
const openReview = async (reviewUrl, selectedDraftIds, cardChallenge) => {
    const url = new URL(reviewUrl);
    const params = new URLSearchParams({ selected: selectedDraftIds.join(',') });
    if (cardChallenge) params.set('cardChallenge', cardChallenge);
    url.hash = params.toString();
    await openLearnCard(url.href);
};
const connectForApproval = async (currentBatch, selectedDraftIds) => {
    cardAuthorization = undefined;
    const verifier = hex(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    if (!hasSelection(currentBatch.batchId, selectedDraftIds)) return;
    await openReview(currentBatch.reviewUrl, selectedDraftIds, hex(new Uint8Array(digest)));
    if (!hasSelection(currentBatch.batchId, selectedDraftIds)) return;
    cardAuthorization = { verifier, selectedDraftIds };
    feedback = 'In LearnCard, review the selected nominations and choose Connect to ChatGPT. Then return here and choose Approve selected.';
};
const approveSelection = async (reconnect = false) => {
    const selectedDraftIds = getSelectedDraftIds();
    if (approving || refreshing || !selectedDraftIds.length) return;

    const currentBatch = batch;
    const authorization = reconnect ? undefined : cardAuthorization;
    approving = true;
    feedback = authorization ? 'Approving selected nominations…' : 'Opening LearnCard…';
    render();
    try {
        if (!authorization) {
            await connectForApproval(currentBatch, selectedDraftIds);
            return;
        }
        const reply = await callTool('approve_recognition_batch', {
            batchId: currentBatch.batchId,
            verifier: authorization.verifier,
            selectedDraftIds: authorization.selectedDraftIds,
        });
        if (batch.batchId !== currentBatch.batchId || cardAuthorization !== authorization) return;

        if (reply?.isError) {
            const code = reply.structuredContent?.error?.code;
            feedback = code === 'forbidden'
                ? 'Connect in LearnCard, then try again. If the connection expired, choose Connect again.'
                : 'Could not confirm approval. Try again or refresh status.';
            return;
        }
        const result = reply?.structuredContent;
        if (result?.batchId !== currentBatch.batchId || !Array.isArray(result.nominations)) {
            throw new Error('Approval status unavailable');
        }
        cardAuthorization = undefined;
        const approved = result.nominations.filter(item =>
            item.status === 'approved' && authorization.selectedDraftIds.includes(item.draftId)
        ).length;
        feedback = approved === authorization.selectedDraftIds.length
            ? 'Selected nominations approved.'
            : 'Approval status updated. Review the remaining nominations in LearnCard.';
        render({ ...result, reviewUrl: currentBatch.reviewUrl });
    } catch {
        if (batch.batchId !== currentBatch.batchId) return;
        feedback = authorization
            ? 'Could not confirm approval. Try again or refresh status.'
            : 'Could not connect in LearnCard. You can use Review in LearnCard instead.';
    } finally {
        approving = false;
        render();
    }
};

const render = (result) => {
    if (result && Array.isArray(result.nominations) && typeof result.reviewUrl === 'string') {
        if (!batch || batch.batchId !== result.batchId) {
            selected = new Set(result.nominations.filter(item => item.status === 'pending').map(item => item.draftId));
            cardAuthorization = undefined;
            feedback = '';
        }
        batch = result;
        if (cardAuthorization && cardAuthorization.selectedDraftIds.join(',') !== getSelectedDraftIds().join(',')) {
            cardAuthorization = undefined;
            feedback = 'Approval status changed. Check the remaining nominations.';
        }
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
        checkbox.disabled = approving || refreshing || item.status === 'approved';
        checkbox.checked = item.status === 'approved' || selected.has(item.draftId);
        checkbox.addEventListener('change', () => {
            if (checkbox.checked) selected.add(item.draftId);
            else selected.delete(item.draftId);
            if (cardAuthorization) {
                cardAuthorization = undefined;
                feedback = 'Selection changed. Connect in LearnCard for the new selection.';
            }
            approve.disabled = !getSelectedDraftIds().length;
            reconnect.hidden = true;
            message.textContent = feedback;
        });
        const description = element('span', ' ' + (item.badgeName || 'Badge') + ' · ' +
            item.recipientProfileId + (item.status === 'approved' ? ' · Approved' : ''));
        label.append(checkbox, description);
        row.append(label);
        nominations.append(row);
    }

    const approve = element('button', 'Approve selected');
    approve.type = 'button';
    approve.disabled = approving || refreshing || !getSelectedDraftIds().length;
    approve.addEventListener('click', () => { void approveSelection(); });

    const reconnect = element('button', 'Connect again');
    reconnect.type = 'button';
    reconnect.hidden = !cardAuthorization;
    reconnect.disabled = approving || refreshing;
    reconnect.addEventListener('click', () => { void approveSelection(true); });

    const review = element('button', 'Review in LearnCard');
    review.type = 'button';
    review.disabled = approving;
    review.addEventListener('click', async () => {
        try {
            await openReview(batch.reviewUrl, getSelectedDraftIds());
        } catch {
            feedback = 'Could not open LearnCard. Use the review link in chat.';
            render();
        }
    });

    const refresh = element('button', refreshing ? 'Refreshing…' : 'Refresh status');
    refresh.type = 'button';
    refresh.disabled = refreshing || approving;
    refresh.addEventListener('click', async () => {
        if (refreshing || approving) return;
        const batchId = batch.batchId;
        refreshing = true;
        feedback = 'Checking approval status…';
        render();
        try {
            const reply = await callTool('get_recognition_batch_status', { batchId });
            if (reply?.isError) throw new Error('Status unavailable');
            refreshing = false;
            feedback = cardAuthorization ? 'Finish connecting in LearnCard, then choose Approve selected.' : '';
            render(batch.batchId === batchId ? reply?.structuredContent : undefined);
        } catch {
            refreshing = false;
            feedback = 'Could not refresh approval status.';
            render();
        }
    });
    const message = element('p', feedback);
    message.setAttribute('role', 'status');
    const actions = element('div');
    actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px';
    actions.append(approve, reconnect, review, refresh);
    cardRoot.replaceChildren(heading, summary, nominations, actions, message);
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

    const asStatus = (batch: RecognitionBatchStatus) =>
        RecognitionBatchStatusValidator.parse({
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
        });

    const asCard = (batch: RecognitionBatchStatus) =>
        RecognitionBatchCardValidator.parse({
            ...asStatus(batch),
            reviewUrl: new URL('/recognition/review/' + batch.batchId, target).href,
        });

    return [
        defineMcpTool({
            name: 'prepare_recognition_batch',
            oauthScopes: [RECOGNITION_DRAFT_SCOPE],
            title: 'Prepare Badge Nominations for Review',
            description:
                'Group saved badge draft IDs from this grant. An authorized person reviews them in LearnCard, then can approve in the card or finish in LearnCard.',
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
            name: 'approve_recognition_batch',
            oauthScopes: [RECOGNITION_DRAFT_SCOPE],
            title: 'Approve Selected Badge Nominations',
            description:
                'Approve the exact badge nominations connected by a signed-in reviewer in LearnCard. Called by the approval card after the reviewer confirms.',
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
            uiVisibility: ['app'],
            inputSchema: RecognitionCardApprovalInputValidator.shape,
            outputSchema: RecognitionBatchStatusValidator.shape,
            handler: async (args, context) => {
                const input = RecognitionCardApprovalInputValidator.safeParse(args);
                if (!input.success)
                    throw new McpToolError(
                        'invalid_request',
                        'Use the approval card to connect in LearnCard.'
                    );
                const batch = await brain.approveCardBatch(
                    getRecognitionBinding(context),
                    input.data,
                    context.signal
                );
                return jsonToolResponse(asStatus(batch));
            },
        }),
        defineMcpTool({
            name: 'get_recognition_batch_status',
            oauthScopes: [RECOGNITION_DRAFT_SCOPE],
            title: 'Open Badge Nomination Review',
            description:
                'Open the review card for an existing nomination batch and read its current status.',
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
            uiResourceUri: recognitionBatchCardResource.uri,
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
