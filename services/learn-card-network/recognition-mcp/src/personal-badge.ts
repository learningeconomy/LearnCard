import { createHash, createHmac, randomUUID } from 'node:crypto';

import { defineMcpTool, jsonToolResponse, McpToolError, type McpUiResource } from '@learncard/mcp';
import {
    RecognitionPersonalBadgeProposalValidator,
    RecognitionPersonalEmailBadgeEnvelopeValidator,
    RecognitionPersonalEmailRecipientValidator,
} from '@learncard/types';
import { CompactEncrypt } from 'jose';

import { isPersonalSenderDid, RECOGNITION_DRAFT_SCOPE } from './auth';
import { buildRecognitionCardHtml } from './card-shell';
import { parseRecognitionEndpoint } from './endpoint';

const PERSONAL_BADGE_PREVIEW_TTL_SECONDS = 10 * 60;
const PERSONAL_BADGE_REVIEW_PATH = '/recognition/send';

const personalBadgeInput = RecognitionPersonalBadgeProposalValidator.pick({
    name: true,
    description: true,
})
    .extend({
        recipientProfileId:
            RecognitionPersonalBadgeProposalValidator.shape.recipientProfileId.optional(),
        recipientEmail: RecognitionPersonalEmailRecipientValidator.optional(),
    })
    .refine(
        ({ recipientProfileId, recipientEmail }) =>
            Boolean(recipientProfileId) !== Boolean(recipientEmail)
    );

export const createPersonalBadgePreview = (siteOrigin: string, brokerKey?: Buffer) => {
    const walletOrigin = parseRecognitionEndpoint(siteOrigin, 'LearnCard wallet origin').origin;
    const emailKey =
        brokerKey?.length === 32
            ? createHmac('sha256', brokerKey)
                  .update('learncard:recognition-personal-email:v1', 'utf8')
                  .digest()
            : undefined;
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
    const emailOffer = badge?.recipientAddressedByEmail === true;
    if (
        !badge || typeof badge.name !== 'string' || typeof badge.description !== 'string' ||
        typeof badge.senderProfileId !== 'string' ||
        review?.origin !== walletOrigin || review.pathname !== ${JSON.stringify(PERSONAL_BADGE_REVIEW_PATH)} ||
        review.username || review.password || review.search ||
        (emailOffer
            ? !/^#emailProposal=[A-Za-z0-9_-]+\.\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(review.hash)
            : typeof badge.recipientProfileId !== 'string' || !/^#proposal=[A-Za-z0-9_-]+$/.test(review.hash))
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
        element('dt', 'To'), element('dd', emailOffer
            ? 'Email recipient · review address in LearnCard'
            : '@' + badge.recipientProfileId)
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
            'Prepare a badge someone can send from their own LearnCard wallet. Use the exact LearnCard username or email address supplied by the user. Ask for one if you only know the recipient’s name. Keep contact details out of the badge title and description. Offer the returned review link so the user can check the recipient and confirm the send in LearnCard. Keep the proposal ID in the background.',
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
                'The recipient’s exact LearnCard username, without @. Provide this or recipientEmail.'
            ),
            recipientEmail: personalBadgeInput.shape.recipientEmail.describe(
                'The recipient’s exact email address supplied by the user. Provide this or recipientProfileId.'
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
                    'Use one exact recipient username or email address, a badge title, and a short description.'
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

            const { recipientEmail, recipientProfileId, name, description } = input.data;
            const proposalDetails = {
                proposalId: randomUUID(),
                senderProfileId: senderProfileId.data,
                name,
                description,
                expiresAt,
            };
            const reviewUrl = new URL(PERSONAL_BADGE_REVIEW_PATH, walletOrigin);
            if (recipientEmail) {
                if (!emailKey) {
                    throw new McpToolError('forbidden', 'Email badge previews are unavailable.');
                }
                const address = recipientEmail.toLowerCase();
                if (
                    name.toLowerCase().includes(address) ||
                    description.toLowerCase().includes(address)
                ) {
                    throw new McpToolError(
                        'invalid_request',
                        'Leave the recipient’s email address out of the badge title and description.'
                    );
                }
                const proposal = RecognitionPersonalEmailBadgeEnvelopeValidator.parse({
                    ...proposalDetails,
                    recipientEmail,
                    senderDid,
                });
                const encrypted = await new CompactEncrypt(
                    Buffer.from(JSON.stringify(proposal), 'utf8')
                )
                    .setProtectedHeader({
                        alg: 'dir',
                        enc: 'A256GCM',
                        typ: 'learncard-recognition-email+jwe',
                    })
                    .encrypt(emailKey);
                reviewUrl.hash = `emailProposal=${encrypted}`;
                return jsonToolResponse({
                    proposal: { ...proposalDetails, recipientAddressedByEmail: true },
                    reviewUrl: reviewUrl.href,
                });
            }

            const proposal = { ...proposalDetails, recipientProfileId };
            const senderFingerprint = createHash('sha256')
                .update(JSON.stringify([proposal.proposalId, senderDid]))
                .digest('hex');
            const walletProposal = { ...proposal, senderFingerprint };
            reviewUrl.hash = `proposal=${Buffer.from(JSON.stringify(walletProposal)).toString('base64url')}`;
            return jsonToolResponse({ proposal, reviewUrl: reviewUrl.href });
        },
    });

    return { tool, resource };
};
