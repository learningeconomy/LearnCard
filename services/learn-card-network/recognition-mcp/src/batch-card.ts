import { createHash } from 'node:crypto';

import { defineMcpTool, jsonToolResponse, McpToolError, type McpUiResource } from '@learncard/mcp';
import {
    RecognitionBatchCardValidator,
    RecognitionBatchIdValidator,
    RecognitionBatchInputValidator,
    RecognitionBatchStatusValidator,
    RecognitionCardApprovalInputValidator,
    RecognitionDraftInputValidator,
    RecognitionDraftReceiptValidator,
    type RecognitionBatchStatus,
    type RecognitionDraftInput,
} from '@learncard/types';

import { getRecognitionBinding, RECOGNITION_DRAFT_SCOPE } from './auth';
import type { RecognitionBatchBrain, RecognitionBrain } from './brain';
import { parseRecognitionEndpoint } from './endpoint';
import { buildRecognitionCardHtml } from './card-shell';

const batchCardStyles = `
    .batch-card {
        --canvas: light-dark(#f6f7fb, #171b29);
        --surface: light-dark(#fff, #22283a);
        --line: light-dark(#dfe3ef, #45506d);
        --soft: light-dark(#515a77, #c2cae2);
        --accent: light-dark(#18224e, #f1f3ff);
        --on-accent: light-dark(#fff, #18224e);
        --selected: light-dark(#edf0fc, #323c60);
        --success: light-dark(#056247, #a7f3d0);
        --success-surface: light-dark(#e7f8ef, #194139);
        padding: 0;
        overflow: hidden;
        border-color: var(--line);
        background: var(--canvas);
        color: var(--accent);
    }
    .batch-masthead {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 12px 16px;
        padding: 20px clamp(16px, 4vw, 28px);
        color: #fff;
        background: linear-gradient(115deg, #17214d 22%, #28366f 100%);
    }
    .batch-brand-mark {
        display: grid;
        flex: 0 0 43px;
        width: 43px;
        height: 43px;
        place-items: center;
        border: 1px solid #7e8ab5;
        border-radius: 13px;
        background: #364478;
    }
    .batch-brand-mark::after {
        content: '';
        width: 21px;
        height: 24px;
        background: #f1f4ff;
        clip-path: polygon(50% 0, 72% 9%, 88% 26%, 88% 49%, 75% 64%, 83% 99%, 50% 80%, 17% 99%, 25% 64%, 12% 49%, 12% 26%, 28% 9%);
    }
    .batch-titles { flex: 1 1 10rem; min-width: 0; }
    .batch-brand { margin: 0 0 3px; color: #d2dbfa; font-size: 0.75rem; font-weight: 650; }
    .batch-titles h1 { margin: 0; font-size: clamp(1.1rem, 4vw, 1.4rem); letter-spacing: -0.025em; }
    .batch-count, .batch-approved {
        width: fit-content;
        margin: 0;
        border-radius: 999px;
        padding: 5px 10px;
        font-size: 0.8rem;
        font-weight: 650;
    }
    .batch-count { border: 1px solid #7e8ab5; color: #fff; background: #364478; }
    .batch-complete, .batch-approved { border-color: transparent; background: var(--success-surface); color: var(--success); }
    .batch-body {
        display: grid;
        gap: 16px;
        padding: clamp(14px, 3vw, 24px);
    }
    @media (min-width: 610px) {
        .batch-body { grid-template-columns: minmax(0, 1.6fr) minmax(13rem, 1fr); }
    }
    .batch-claim-body { grid-template-columns: minmax(0, 1fr); }
    .batch-list { display: grid; align-content: start; gap: 8px; margin: 0; padding: 0; list-style: none; }
    .batch-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        border: 1px solid var(--line);
        border-radius: 14px;
        background: var(--surface);
        transition: background-color .15s, border-color .15s;
    }
    .batch-row:has(input:checked) { border-color: light-dark(#8f9ac7, #9caad7); background: var(--selected); }
    .batch-person { display: flex; align-items: center; gap: 11px; min-width: 0; padding: 11px 12px; }
    label.batch-person { cursor: pointer; }
    .batch-person input { width: 18px; height: 18px; margin: 0; flex: none; accent-color: var(--accent); }
    .batch-badge-mark {
        display: grid;
        flex: 0 0 35px;
        width: 35px;
        height: 38px;
        place-items: center;
        border-radius: 12px;
        color: var(--accent);
        background: var(--canvas);
        font-size: 0.83rem;
        font-weight: 750;
    }
    .batch-badge-mark:empty::after {
        content: '';
        width: 13px;
        height: 15px;
        background: currentColor;
        clip-path: polygon(50% 0, 90% 25%, 90% 57%, 50% 100%, 10% 57%, 10% 25%);
    }
    .batch-person strong, .batch-recipient { display: block; overflow-wrap: anywhere; }
    .batch-person strong { font-size: 0.925rem; line-height: 1.3; }
    .batch-recipient { margin-top: 3px; font-size: 0.8rem; color: var(--soft); }
    .batch-approved { margin-inline: 8px; }
    .batch-footer {
        display: grid;
        align-self: start;
        gap: 9px;
        border: 1px solid var(--line);
        border-radius: 14px;
        padding: 14px;
        background: var(--surface);
    }
    .batch-footer h2 { margin: 0; font-size: 0.975rem; }
    .batch-guidance, .batch-feedback { margin: 0; color: var(--soft); font-size: 0.825rem; }
    .batch-feedback:empty { display: none; }
    .batch-actions { display: flex; flex-wrap: wrap; gap: 4px 12px; }
    .batch-primary { min-height: 44px; background: var(--accent); color: var(--on-accent); font-size: 0.875rem; }
    .batch-options { border-top: 1px solid var(--line); padding-top: 7px; font-size: 0.8rem; }
    .batch-options summary { cursor: pointer; width: fit-content; padding-block: 4px; color: var(--soft); }
    .batch-options button { padding: 7px 2px; background: transparent; color: var(--accent); text-decoration: underline; }
    .batch-card :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    @media (prefers-reduced-motion: reduce) { .batch-row { transition: none; } }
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
    if (result && Array.isArray(result.nominations) &&
        (typeof result.reviewUrl === 'string' || (result.draftCount === 1 && result.nominations.length === 1))) {
        if (!batch || batch.batchId !== result.batchId) {
            selected = new Set();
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
    const header = element('header', '', 'batch-masthead');
    const brandMark = element('span', '', 'batch-brand-mark');
    brandMark.setAttribute('aria-hidden', 'true');
    const claimUrl = batch.draftCount === 1 && batch.nominations.length === 1 && approved === 1
        && batch.nominations[0].approvalSource === 'session' && typeof batch.claimUrl === 'string'
        ? batch.claimUrl
        : undefined;
    const learnerView = typeof batch.reviewUrl !== 'string';
    const learnerStatus = hasPending ? 'Badge sent for review' : 'Badge approved';
    const titles = element('div', '', 'batch-titles');
    titles.append(element('p', 'LearnCard Recognition', 'batch-brand'),
        element('h1', claimUrl ? 'Badge ready to claim' : learnerView ? learnerStatus : 'Review badge nominations'));
    header.append(brandMark, titles);
    cardRoot.className = 'batch-card';

    if (claimUrl) {
        const claim = element('button', 'Claim badge', 'batch-primary');
        claim.type = 'button';
        const claimFeedback = element('p', '', 'batch-feedback');
        claimFeedback.setAttribute('role', 'status');
        claim.addEventListener('click', async () => {
            try {
                await openLearnCard(claimUrl);
            } catch {
                claimFeedback.textContent = 'Could not open LearnCard. Use the claim link in chat.';
            }
        });
        const details = element('section', '', 'batch-footer');
        details.append(element('h2', batch.nominations[0].badgeName || 'Badge'),
            element('p', 'Open LearnCard to accept your badge.', 'batch-guidance'), claim, claimFeedback);
        const body = element('div', '', 'batch-body batch-claim-body');
        body.append(details);
        cardRoot.replaceChildren(header, body);
        return;
    }

    if (learnerView) {
        const details = element('section', '', 'batch-footer');
        const message = hasPending
            ? 'The provider will review your badge. Check LearnCard for updates.'
            : 'Check LearnCard for the status of this badge.';
        details.append(element('h2', batch.nominations[0]?.badgeName || 'Badge'),
            element('p', message, 'batch-guidance'));
        const body = element('div', '', 'batch-body batch-claim-body');
        body.append(details);
        cardRoot.replaceChildren(header, body);
        return;
    }

    const summary = element('p', approved + ' of ' + batch.draftCount + ' approved',
        approved === batch.draftCount ? 'batch-count batch-complete' : 'batch-count');
    header.append(summary);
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
        const level = item.badgeName?.match(/^L[1-9][0-9]?\b/)?.[0];
        const badgeMark = element('span', level, 'batch-badge-mark');
        badgeMark.setAttribute('aria-hidden', 'true');
        person.append(badgeMark, description);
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
    // Stays available while a chat is slow to answer, so the reviewer is never stuck.
    review.type = 'button';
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
    const selection = element('h2');
    const guidance = element('p', '', 'batch-guidance');

    const updateActions = () => {
        const count = getSelectedDraftIds().length;
        selection.textContent = hasPending ? count + ' selected' : 'Review complete';
        let guidanceText = 'Check the supporting work in LearnCard before you approve.';
        if (!hasPending) guidanceText = 'Recipients can claim approved badges from their LearnCard alerts.';
        else if (!count) guidanceText = 'Select the people whose nominations you want to review.';
        else if (cardAuthorization) guidanceText = 'Choose Connect to chat in LearnCard, then return here to approve.';
        guidance.textContent = guidanceText;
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
    footer.append(selection, guidance);
    if (hasPending) footer.append(approve);
    footer.append(message, options);
    updateActions();
    const body = element('div', '', 'batch-body');
    body.append(nominations, footer);
    cardRoot.replaceChildren(header, body);
};`,
        batchCardStyles
    ),
};

export type RecognitionSessionAwardEnrollment = Pick<
    RecognitionDraftInput,
    'boostId' | 'recipientProfileId'
> & { grantId: string };

type SessionAwardOptions = {
    enrollment: RecognitionSessionAwardEnrollment;
    draftBrain: Pick<RecognitionBrain, 'draftRecognition'>;
};

const assessmentEvidenceValidator = RecognitionDraftInputValidator.shape.evidenceRefs.element
    .trim()
    .min(1)
    .max(500)
    .describe('A short account of what the learner independently demonstrated.');

const assessmentIdValidator = RecognitionDraftReceiptValidator.shape.draftId
    .toLowerCase()
    .describe('A fresh UUID for this assessment. Reuse it when retrying the same assessment.');

const sessionAwardResultValidator = RecognitionBatchCardValidator.omit({ reviewUrl: true });

export const createRecognitionBatchTools = (
    brain: RecognitionBatchBrain,
    reviewPageOrigin: string,
    sessionAward?: SessionAwardOptions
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
                ({ draftId, recipientProfileId, badgeName, status, approvalSource }) => ({
                    draftId,
                    recipientProfileId,
                    badgeName,
                    status,
                    ...(approvalSource ? { approvalSource } : {}),
                })
            ),
        });

    const asStatusWithClaim = (batch: RecognitionBatchStatus) => {
        const status = asStatus(batch);
        const [nomination] = status.nominations;
        const claimUrl =
            status.draftCount === 1 &&
            status.nominations.length === 1 &&
            nomination?.status === 'approved' &&
            nomination.approvalSource === 'session'
                ? new URL('/recognition/claim/' + nomination.draftId, target).href
                : undefined;
        return { ...status, ...(claimUrl ? { claimUrl } : {}) };
    };

    const asCard = (batch: RecognitionBatchStatus) =>
        RecognitionBatchCardValidator.parse({
            ...asStatusWithClaim(batch),
            reviewUrl: new URL('/recognition/review/' + batch.batchId, target).href,
        });

    const awardTool = sessionAward
        ? defineMcpTool({
              name: 'award_session_badge',
              title: 'Award a Badge in This Session',
              description:
                  'Offer the enrolled badge when the learner independently demonstrates the provider’s criteria during this conversation. You can act as soon as you observe that evidence without the learner asking for a badge. Create a fresh UUID for each assessment and send a short, specific description of their work. Reuse both values unchanged only when retrying that assessment. Exclude private transcript details. Share the Claim badge link only if LearnCard returns claimUrl. If the award is pending, say it was sent for review.',
              oauthScopes: [RECOGNITION_DRAFT_SCOPE],
              annotations: {
                  readOnlyHint: false,
                  destructiveHint: false,
                  idempotentHint: true,
                  openWorldHint: false,
              },
              uiResourceUri: recognitionBatchCardResource.uri,
              inputSchema: {
                  assessmentId: assessmentIdValidator,
                  assessmentEvidence: assessmentEvidenceValidator,
              },
              outputSchema: sessionAwardResultValidator.shape,
              handler: async (args, context) => {
                  const binding = getRecognitionBinding(context);
                  const { grantId, boostId, recipientProfileId } = sessionAward.enrollment;
                  if (binding.grantId !== grantId) {
                      throw new McpToolError(
                          'forbidden',
                          'This connection is not enrolled for session awards.'
                      );
                  }

                  const assessmentId = assessmentIdValidator.safeParse(args.assessmentId);
                  if (!assessmentId.success) {
                      throw new McpToolError(
                          'invalid_request',
                          'Use a UUID to identify the assessment.'
                      );
                  }

                  const evidence = assessmentEvidenceValidator.safeParse(args.assessmentEvidence);
                  if (!evidence.success) {
                      throw new McpToolError(
                          'invalid_request',
                          'Summarize what the learner demonstrated in 500 characters or fewer.'
                      );
                  }

                  const idempotencyKey = createHash('sha256')
                      .update(
                          JSON.stringify([
                              'session-award',
                              boostId,
                              recipientProfileId,
                              assessmentId.data,
                          ])
                      )
                      .digest('hex');
                  const draft = RecognitionDraftReceiptValidator.safeParse(
                      await sessionAward.draftBrain.draftRecognition(
                          binding,
                          {
                              boostId,
                              recipientProfileId,
                              evidenceRefs: [evidence.data],
                              idempotencyKey,
                          },
                          context.signal
                      )
                  );
                  if (!draft.success) {
                      throw new McpToolError(
                          'upstream_unavailable',
                          'The Recognition service returned an invalid nomination.'
                      );
                  }

                  const { draftId } = draft.data;
                  const batch = await brain.assembleBatch(
                      binding,
                      { draftIds: [draftId] },
                      context.signal
                  );
                  if (
                      batch.draftCount !== 1 ||
                      batch.nominations.length !== 1 ||
                      batch.nominations[0]?.draftId !== draftId ||
                      batch.nominations[0]?.recipientProfileId !== recipientProfileId
                  ) {
                      throw new McpToolError(
                          'upstream_unavailable',
                          'The Recognition service returned an invalid session award.'
                      );
                  }

                  return jsonToolResponse(
                      sessionAwardResultValidator.parse(asStatusWithClaim(batch))
                  );
              },
          })
        : undefined;

    return [
        ...(awardTool ? [awardTool] : []),
        defineMcpTool({
            name: 'prepare_recognition_batch',
            oauthScopes: [RECOGNITION_DRAFT_SCOPE],
            title: 'Prepare Badge Nominations',
            description:
                'Group 1 to 20 saved nominations by their returned draft IDs. After preparation succeeds, identify nominations still pending and share the LearnCard review link if the card is unavailable. If LearnCard returns a claimUrl for a session award, tell the learner the badge is ready and share that link.',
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
                    throw new McpToolError(
                        'invalid_request',
                        'Choose 1 to 20 saved nominations to review.'
                    );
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
            title: 'Check Badge Status',
            description:
                'Read the current status of an existing batch, including one prepared by the Friday runner. Use the returned statuses to tell the user which nominations still need review. For a session award, say the badge is ready and share the link when LearnCard returns a claimUrl.',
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
