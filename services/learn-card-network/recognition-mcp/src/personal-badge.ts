import { createHash, randomUUID } from 'node:crypto';

import { defineMcpTool, jsonToolResponse, McpToolError, type McpUiResource } from '@learncard/mcp';
import { RecognitionPersonalBadgeProposalValidator } from '@learncard/types';

import { isPersonalSenderDid, RECOGNITION_DRAFT_SCOPE } from './auth';
import { buildRecognitionCardHtml } from './card-shell';
import { parseRecognitionEndpoint } from './endpoint';

const PERSONAL_BADGE_PREVIEW_TTL_SECONDS = 10 * 60;
const PERSONAL_BADGE_REVIEW_PATH = '/recognition/send';

const personalBadgeInput = RecognitionPersonalBadgeProposalValidator.pick({
    recipientProfileId: true,
    name: true,
    description: true,
});

export const createPersonalBadgePreview = (siteOrigin: string) => {
    const walletOrigin = parseRecognitionEndpoint(siteOrigin, 'LearnCard wallet origin').origin;
    const resource: McpUiResource = {
        uri: 'ui://learncard-recognition/personal-badge.html',
        name: 'Personal badge preview',
        redirectDomains: [walletOrigin],
        html: buildRecognitionCardHtml(
            'Personal badge preview',
            String.raw`
const walletOrigin = ${JSON.stringify(walletOrigin)};
const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
};
const render = (result) => {
    const badge = result?.proposal;
    const review = typeof result?.reviewUrl === 'string' ? URL.parse(result.reviewUrl) : null;
    if (
        !badge || typeof badge.name !== 'string' || typeof badge.description !== 'string' ||
        typeof badge.recipientProfileId !== 'string' || typeof badge.senderProfileId !== 'string' ||
        review?.origin !== walletOrigin || review.pathname !== ${JSON.stringify(PERSONAL_BADGE_REVIEW_PATH)} ||
        review.username || review.password || review.search || !/^#proposal=[A-Za-z0-9_-]+$/.test(review.hash)
    ) {
        cardRoot.textContent = 'The badge preview is unavailable.';
        return;
    }

    const top = element('div', '', 'badge-top');
    const mark = element('div', '★', 'badge-mark');
    mark.setAttribute('aria-hidden', 'true');
    const heading = element('div');
    heading.append(element('p', 'Sends from you', 'eyebrow'), element('h1', badge.name));
    top.append(mark, heading);

    const people = element('dl', '', 'badge-people');
    people.append(
        element('dt', 'From'), element('dd', '@' + badge.senderProfileId),
        element('dt', 'To'), element('dd', '@' + badge.recipientProfileId)
    );

    const button = element('button', 'Review in LearnCard');
    button.type = 'button';
    const feedback = element('p', '', 'badge-feedback');
    feedback.setAttribute('role', 'status');
    button.onclick = async () => {
        button.disabled = true;
        feedback.textContent = '';
        try {
            if (window.openai?.openExternal) {
                await window.openai.openExternal({ href: review.href, redirectUrl: false });
            } else {
                await openLink(review.href);
            }
        } catch {
            feedback.textContent = 'Use the review link in chat to open LearnCard.';
        } finally {
            button.disabled = false;
        }
    };
    cardRoot.replaceChildren(
        top,
        people,
        element('p', badge.description, 'badge-description'),
        element('p', 'You’ll confirm the send in your LearnCard wallet.', 'badge-disclosure'),
        button,
        feedback
    );
};`,
            `
    h1, .badge-description, .badge-people dd { overflow-wrap: anywhere; }
    .badge-people { display: grid; grid-template-columns: max-content 1fr; gap: 6px 12px; margin: 18px 0 12px; }
    .badge-people dt { font-weight: 600; }
    .badge-people dd { margin: 0; }
    .badge-description { white-space: pre-wrap; }
    .badge-disclosure { margin: 16px 0 12px; }
    .badge-feedback:empty { display: none; }
    .badge-feedback:not(:empty) { margin-top: 8px; }
`
        ),
    };

    const tool = defineMcpTool({
        name: 'prepare_personal_badge',
        title: 'Preview a Personal Badge',
        description:
            'Prepare a badge someone can send from their own LearnCard wallet. Ask for the exact LearnCard username if you only know the recipient’s name. Draft a short badge title and description from the user’s request. Show who it’s from and who it’s for. Offer the returned review link so the user can confirm the send in LearnCard. Keep the proposal ID in the background.',
        oauthScopes: [RECOGNITION_DRAFT_SCOPE],
        uiResourceUri: resource.uri,
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: false,
        },
        inputSchema: {
            recipientProfileId: personalBadgeInput.shape.recipientProfileId.describe(
                'The recipient’s exact LearnCard username, without @'
            ),
            name: personalBadgeInput.shape.name.describe('The badge title'),
            description: personalBadgeInput.shape.description.describe(
                'What the sender is thanking or recognizing the recipient for'
            ),
        },
        handler: async (args, { authInfo }) => {
            const senderProfileId =
                RecognitionPersonalBadgeProposalValidator.shape.senderProfileId.safeParse(
                    authInfo?.extra?.personalProfileId
                );
            const senderDid = authInfo?.extra?.personalSenderDid;
            if (
                !authInfo?.scopes.includes(RECOGNITION_DRAFT_SCOPE) ||
                !senderProfileId.success ||
                !isPersonalSenderDid(senderDid)
            ) {
                throw new McpToolError(
                    'forbidden',
                    'Connect your personal LearnCard wallet first.'
                );
            }

            const input = personalBadgeInput.safeParse(args);
            if (!input.success || input.data.recipientProfileId === senderProfileId.data) {
                throw new McpToolError(
                    'invalid_request',
                    'Use another person’s exact LearnCard username, a badge title, and a short description.'
                );
            }

            const now = Math.floor(Date.now() / 1000);
            const expiresAt = Math.min(
                now + PERSONAL_BADGE_PREVIEW_TTL_SECONDS,
                Math.floor(authInfo.expiresAt ?? Infinity)
            );
            if (expiresAt <= now) {
                throw new McpToolError(
                    'unauthorized',
                    'Reconnect your LearnCard wallet to continue.'
                );
            }

            const proposal = {
                proposalId: randomUUID(),
                senderProfileId: senderProfileId.data,
                ...input.data,
                expiresAt,
            };
            const senderFingerprint = createHash('sha256')
                .update(JSON.stringify([proposal.proposalId, senderDid]))
                .digest('hex');
            const walletProposal = { ...proposal, senderFingerprint };
            const reviewUrl = new URL(PERSONAL_BADGE_REVIEW_PATH, walletOrigin);
            reviewUrl.hash = `proposal=${Buffer.from(JSON.stringify(walletProposal)).toString('base64url')}`;
            return jsonToolResponse({ proposal, reviewUrl: reviewUrl.href });
        },
    });

    return { tool, resource };
};
