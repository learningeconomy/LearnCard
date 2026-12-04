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

const batchCardStyles = `
    .batch-card {
        --surface: light-dark(#fff, #1c1f27);
        --panel: light-dark(#f4f5f9, #282c37);
        --line: light-dark(#e2e3e9, #424757);
        --soft: light-dark(#52597a, #bfc5d6);
        --accent: light-dark(#18224e, #eef0fa);
        --on-accent: light-dark(#fff, #18224e);
        --success: light-dark(#065f46, #a7f3d0);
        --success-surface: light-dark(#ecfdf5, #17372e);
        display: grid;
        gap: 16px;
        padding: 18px;
        background: var(--surface);
    }
    .batch-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; }
    .batch-header h1 { margin: 0; }
    .batch-count, .batch-approved {
        width: fit-content;
        margin: 0;
        border-radius: 999px;
        padding: 4px 10px;
        background: var(--panel);
        color: var(--soft);
        font-size: 0.8rem;
        font-weight: 650;
    }
    .batch-complete, .batch-approved { background: var(--success-surface); color: var(--success); }
    .batch-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
    .batch-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        border: 1px solid var(--line);
        border-radius: 12px;
        background: var(--surface);
    }
    .batch-person { display: flex; align-items: center; gap: 12px; min-width: 0; padding: 10px 12px; }
    label.batch-person { cursor: pointer; }
    .batch-person input { width: 17px; height: 17px; margin: 0; flex: none; accent-color: var(--accent); }
    .batch-person strong, .batch-recipient { display: block; overflow-wrap: anywhere; }
    .batch-recipient { font-size: 0.825rem; color: var(--soft); }
    .batch-approved { margin-inline: 12px; }
    .batch-footer { display: grid; gap: 10px; }
    .batch-guidance, .batch-feedback { margin: 0; color: var(--soft); font-size: 0.875rem; }
    .batch-guidance strong { color: var(--accent); }
    .batch-feedback:empty { display: none; }
    .batch-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
    .batch-primary { justify-self: start; background: var(--accent); color: var(--on-accent); }
    .batch-options { border-top: 1px solid var(--line); padding-top: 8px; font-size: 0.825rem; }
    .batch-options summary { cursor: pointer; width: fit-content; color: var(--soft); }
    .batch-options button { padding: 7px 4px; background: transparent; color: var(--accent); text-decoration: underline; }
    .batch-card :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
`;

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

const element = (name, text, className) => {
    const node = document.createElement(name);
    if (text) node.textContent = text;
    if (className) node.className = className;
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
    feedback = '';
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
    const hasPending = batch.nominations.some(item => item.status === 'pending');
    const header = element('header', '', 'batch-header');
    const summary = element('p', approved + ' of ' + batch.draftCount + ' approved',
        approved === batch.draftCount ? 'batch-count batch-complete' : 'batch-count');
    header.append(element('h1', 'Review badge nominations'), summary);
    const nominations = element('ul', '', 'batch-list');
    for (const item of batch.nominations) {
        const row = element('li', '', 'batch-row');
        const pending = item.status === 'pending';
        const person = element(pending ? 'label' : 'div', '', 'batch-person');
        if (pending) {
            const checkbox = element('input');
            checkbox.type = 'checkbox';
            checkbox.disabled = approving || refreshing;
            checkbox.checked = selected.has(item.draftId);
            checkbox.addEventListener('change', () => {
                if (checkbox.checked) selected.add(item.draftId);
                else selected.delete(item.draftId);
                if (cardAuthorization) {
                    cardAuthorization = undefined;
                    feedback = 'Selection changed. Confirm the new selection in LearnCard.';
                }
                updateActions();
            });
            person.append(checkbox);
        }
        const description = element('span');
        description.append(element('strong', item.badgeName || 'Badge'),
            element('span', item.recipientProfileId, 'batch-recipient'));
        person.append(description);
        row.append(person);
        if (!pending) row.append(element('span', 'Approved', 'batch-approved'));
        nominations.append(row);
    }

    const approve = element('button', '', 'batch-primary');
    approve.type = 'button';
    approve.addEventListener('click', () => { void approveSelection(); });

    const reconnect = element('button', 'Connect again');
    reconnect.type = 'button';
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
            feedback = '';
            render(batch.batchId === batchId ? reply?.structuredContent : undefined);
        } catch {
            refreshing = false;
            feedback = 'Could not refresh approval status.';
            render();
        }
    });
    const message = element('p', '', 'batch-feedback');
    message.setAttribute('role', 'status');
    const selectedCount = element('strong');
    const nextStep = element('span');
    const guidance = element('p', '', 'batch-guidance');
    guidance.append(selectedCount, nextStep);

    const updateActions = () => {
        const count = getSelectedDraftIds().length;
        selectedCount.textContent = hasPending ? count + ' selected. ' : '';
        let guidanceText = 'Review your selection in LearnCard before approving it here.';
        if (!hasPending) guidanceText = 'Recipients can claim approved badges from their LearnCard alerts.';
        else if (!count) guidanceText = 'Choose a nomination to keep reviewing.';
        else if (cardAuthorization) guidanceText = 'Choose Connect to ChatGPT in LearnCard, then return here to approve.';
        nextStep.textContent = guidanceText;
        approve.textContent = cardAuthorization ? 'Approve selected' : 'Review selected in LearnCard';
        approve.disabled = approving || refreshing || !count;
        reconnect.hidden = !cardAuthorization;
        message.textContent = feedback;
    };

    const actions = element('div', '', 'batch-actions');
    const options = element('details', '', 'batch-options');
    actions.append(reconnect, review, refresh);
    options.append(element('summary', 'More options'), actions);
    const footer = element('footer', '', 'batch-footer');
    footer.append(guidance);
    if (hasPending) footer.append(approve);
    footer.append(message, options);
    updateActions();
    cardRoot.className = 'batch-card';
    cardRoot.replaceChildren(header, nominations, footer);
};`,
        batchCardStyles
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
