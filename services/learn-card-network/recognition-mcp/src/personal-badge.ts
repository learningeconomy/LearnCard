import { createHash, createHmac, randomUUID } from 'node:crypto';

import { defineMcpTool, jsonToolResponse, McpToolError, type McpUiResource } from '@learncard/mcp';
import {
    RecognitionPersonalBadgeProposalValidator,
    RecognitionPersonalEmailBadgeEnvelopeValidator,
    RecognitionPersonalEmailRecipientValidator,
} from '@learncard/types';
import { CompactEncrypt } from 'jose';
import { z } from 'zod';

import { getPersonalChatAuthorization, isPersonalSenderDid, RECOGNITION_DRAFT_SCOPE } from './auth';
import { buildRecognitionCardHtml } from './card-shell';
import { parseRecognitionEndpoint } from './endpoint';
import {
    personalChatConfirmation,
    personalChatReceipt,
    personalTemplateRecord,
    type PersonalChatBrain,
} from './personal-chat-brain';
import {
    isApprovedPersonalBadgeArtwork,
    personalBadgeDesignSource,
    personalBadgeDesignStyles,
} from './personal-template';

const PERSONAL_BADGE_PREVIEW_TTL_SECONDS = 10 * 60;
const PERSONAL_BADGE_REVIEW_PATH = '/recognition/send';

const recipientInput = {
    recipientProfileId:
        RecognitionPersonalBadgeProposalValidator.shape.recipientProfileId.optional(),
    recipientEmail: RecognitionPersonalEmailRecipientValidator.optional(),
};
const badgeContent = RecognitionPersonalBadgeProposalValidator.pick({
    name: true,
    description: true,
}).shape;
const templateIdInput = personalTemplateRecord.shape.templateId.optional();
const personalBadgeInput = z
    .strictObject({
        ...recipientInput,
        name: badgeContent.name.optional(),
        description: badgeContent.description.optional(),
        templateId: templateIdInput,
    })
    .refine(
        ({ recipientProfileId, recipientEmail, name, description, templateId }) =>
            Boolean(recipientProfileId) !== Boolean(recipientEmail) &&
            (templateId ? !name && !description : Boolean(name && description))
    );

export const createPersonalBadgePreview = (
    siteOrigin: string,
    brokerKey?: Buffer,
    chatBrain?: PersonalChatBrain,
    artworkOrigin?: string
) => {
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
        ...(artworkOrigin ? { resourceDomains: [artworkOrigin] } : {}),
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
${personalBadgeDesignSource(artworkOrigin)}
const render = (result, metadata) => {
    const badge = result?.proposal;
    const review = typeof result?.reviewUrl === 'string' ? URL.parse(result.reviewUrl) : null;
    const emailOffer = badge?.recipientAddressedByEmail === true;
    const inChat = result?.confirmInChat === true;
    const confirmation = metadata?.['learncard/personalBadgeConfirmation'];
    const chatReady = inChat && badge &&
        typeof badge.proposalId === 'string' && confirmation?.proposalId === badge.proposalId &&
        /^[A-Za-z0-9_-]{43}$/.test(confirmation.confirmationToken) &&
        (emailOffer ? typeof confirmation.recipientEmail === 'string' : typeof badge.recipientProfileId === 'string');
    if (
        !badge || typeof badge.name !== 'string' || typeof badge.description !== 'string' ||
        typeof badge.senderProfileId !== 'string'
    ) {
        cardRoot.textContent = 'The badge preview is unavailable.';
        return;
    }
    if (inChat ? !chatReady : (
        review?.origin !== walletOrigin || review.pathname !== ${JSON.stringify(PERSONAL_BADGE_REVIEW_PATH)} ||
        review.username || review.password || review.search ||
        (emailOffer
            ? !/^#emailProposal=[A-Za-z0-9_-]+\.\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(review.hash)
            : typeof badge.recipientProfileId !== 'string' || !/^#proposal=[A-Za-z0-9_-]+$/.test(review.hash))
    )) {
        cardRoot.textContent = inChat
            ? 'The send control is unavailable. Open a new badge preview to try again.'
            : 'The badge preview is unavailable.';
        return;
    }

    if (badge.image !== undefined && !approvedBadgeArtworkUrl(badge.image)) {
        cardRoot.textContent = 'The badge artwork cannot be previewed. Choose a different design.';
        return;
    }

    const top = element('div', '', 'badge-top');
    const mark = makeBadgeMark(badge.image);
    const heading = element('div');
    heading.append(element('p', 'Sends from you', 'eyebrow'), element('h1', badge.name));
    top.append(mark, heading);

    const people = element('dl', '', 'badge-people');
    people.append(
        element('dt', 'From'), element('dd', '@' + badge.senderProfileId),
        element('dt', 'To'), element('dd', emailOffer
            ? inChat ? confirmation.recipientEmail : 'Email recipient · review address in LearnCard'
            : badge.recipientDisplayName
                ? badge.recipientDisplayName + ' (@' + badge.recipientProfileId + ')'
                : '@' + badge.recipientProfileId)
    );

    const button = element('button', inChat ? 'Send badge' : 'Review in LearnCard');
    button.type = 'button';
    const feedback = element('p', '', 'badge-feedback');
    feedback.setAttribute('role', 'status');
    button.onclick = async (event) => {
        if (button.disabled || (inChat && !event.isTrusted)) return;
        button.disabled = true;
        feedback.textContent = '';
        if (inChat) {
            button.textContent = 'Sending…';
            try {
                const reply = await callTool('send_personal_badge', {
                    proposalId: badge.proposalId,
                    confirmationToken: confirmation.confirmationToken,
                });
                const status = reply?.structuredContent?.status;
                if (reply?.isError || (status !== 'sent' && !(emailOffer && status === 'emailPending'))) {
                    throw new Error('The send was not confirmed.');
                }
                if (status === 'emailPending') {
                    button.textContent = 'Email requested';
                    feedback.textContent = 'LearnCard accepted your badge offer. The recipient can claim it from the email invitation.';
                } else {
                    button.textContent = 'Sent';
                    feedback.textContent = 'Badge sent. The recipient can accept it in LearnCard.';
                }
            } catch {
                feedback.textContent = 'The send could not be confirmed. You can try again from this preview.';
                button.textContent = 'Try again';
                button.disabled = false;
            }
            return;
        }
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
    cardRoot.replaceChildren(top, people, element('p', badge.description, 'badge-description'));
    appendCriteria(cardRoot, badge.criteria);
    cardRoot.append(
        element('p', inChat
            ? emailOffer
                ? 'LearnCard will deliver this badge on your behalf. The recipient will find it in LearnCard or receive a claim email.'
                : 'LearnCard will send this badge on your behalf.'
            : 'You’ll confirm the send in your LearnCard wallet.', 'badge-disclosure'),
        button,
        feedback
    );
};`,
            `${personalBadgeDesignStyles}
    .badge-people dd { overflow-wrap: anywhere; }
    .badge-people { display: grid; grid-template-columns: max-content 1fr; gap: 6px 12px; margin: 18px 0 12px; }
    .badge-people dt { font-weight: 600; }
    .badge-people dd { margin: 0; }
    .badge-disclosure { margin: 16px 0 12px; }
`
        ),
    };

    const tool = defineMcpTool({
        name: 'prepare_personal_badge',
        title: 'Preview a Personal Badge',
        description:
            'Prepare a badge someone can send from their own LearnCard account. Use the exact LearnCard username or email address supplied by the user. Ask for one if you only know the recipient’s name. Keep contact details out of the badge title and description. If the card offers Send badge, ask the sender to confirm there. If the result includes a review link, share it so the sender can confirm in LearnCard. Keep proposal identifiers in the background.',
        oauthScopes: [RECOGNITION_DRAFT_SCOPE],
        uiResourceUri: resource.uri,
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: false,
        },
        inputSchema: {
            recipientProfileId: recipientInput.recipientProfileId.describe(
                'The recipient’s exact LearnCard username, without @. Provide this or recipientEmail.'
            ),
            recipientEmail: recipientInput.recipientEmail.describe(
                'The recipient’s exact email address supplied by the user. Provide this or recipientProfileId.'
            ),
            name: badgeContent.name.describe('The badge title'),
            description: badgeContent.description.describe(
                'What the sender is thanking or recognizing the recipient for'
            ),
        },
        handler: async (args, context) => {
            const { authInfo, signal } = context;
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

            const { recipientEmail, recipientProfileId, name, description, templateId } =
                input.data;
            const chatAuthorization = getPersonalChatAuthorization(context);
            if (templateId && (!chatBrain || !chatAuthorization?.templatesEnabled)) {
                throw new McpToolError(
                    'forbidden',
                    'Allow access to personal badge templates in LearnCard first.'
                );
            }
            if (recipientEmail && name && description) {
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
            }

            if (chatAuthorization) {
                const chatRecipient = recipientEmail
                    ? { recipientEmail }
                    : recipientProfileId && { recipientProfileId };
                const design = templateId
                    ? { templateId }
                    : name && description && { name, description };
                if (!chatBrain || !chatRecipient || !design) {
                    throw new McpToolError(
                        'upstream_unavailable',
                        'Sending in chat is temporarily unavailable. Try again later.'
                    );
                }
                const prepared = await chatBrain.prepare(
                    chatAuthorization,
                    { ...chatRecipient, ...design },
                    signal
                );
                const preparedAddress =
                    'recipientEmail' in prepared ? prepared.recipientEmail : undefined;
                const preparedUsername =
                    'recipientProfileId' in prepared ? prepared.recipientProfileId : undefined;
                if (
                    prepared.senderProfileId !== chatAuthorization.profileId ||
                    preparedAddress !== recipientEmail?.toLowerCase() ||
                    preparedUsername !== recipientProfileId
                ) {
                    throw new McpToolError(
                        'upstream_unavailable',
                        'The badge preview is unavailable.'
                    );
                }
                if (!isApprovedPersonalBadgeArtwork(prepared.image, artworkOrigin)) {
                    throw new McpToolError(
                        'upstream_unavailable',
                        'The badge artwork cannot be previewed. Choose a different design.'
                    );
                }
                const { confirmationToken, ...badge } = prepared;
                const publicProposal =
                    'recipientEmail' in badge
                        ? {
                              proposalId: badge.proposalId,
                              senderProfileId: badge.senderProfileId,
                              name: badge.name,
                              description: badge.description,
                              ...(badge.criteria ? { criteria: badge.criteria } : {}),
                              ...(badge.image ? { image: badge.image } : {}),
                              recipientAddressedByEmail: true,
                          }
                        : badge;
                return {
                    ...jsonToolResponse({ proposal: publicProposal, confirmInChat: true }),
                    // ChatGPT forwards result metadata to the card only. Brain independently
                    // checks the live grant and the token for this exact proposal.
                    _meta: {
                        'learncard/personalBadgeConfirmation': {
                            proposalId: badge.proposalId,
                            confirmationToken,
                            ...(preparedAddress ? { recipientEmail: preparedAddress } : {}),
                        },
                    },
                };
            }

            if (!name || !description) {
                throw new McpToolError('invalid_request', 'Check the badge title and description.');
            }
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

    const templatePreviewTool = defineMcpTool({
        ...tool,
        description:
            tool.description +
            ' To reuse a saved personal design, find it with list_personal_badge_templates and provide only its templateId and the recipient. For a new one-off badge, provide the name and description instead.',
        inputSchema: {
            ...tool.inputSchema,
            templateId: templateIdInput.describe('A saved personal template ID'),
            name: personalBadgeInput.shape.name.describe('A title for a new one-off badge'),
            description: personalBadgeInput.shape.description.describe(
                'What a new one-off badge recognizes'
            ),
        },
    });

    const sendTool =
        chatBrain &&
        defineMcpTool({
            name: 'send_personal_badge',
            title: 'Send Personal Badge',
            description:
                'Send the exact personal badge confirmed by the sender in the preview card.',
            oauthScopes: [RECOGNITION_DRAFT_SCOPE],
            uiVisibility: ['app'],
            annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: true,
                openWorldHint: true,
            },
            inputSchema: personalChatConfirmation.shape,
            outputSchema: personalChatReceipt.shape,
            handler: async (args, context) => {
                const authorization = getPersonalChatAuthorization(context);
                if (!authorization) {
                    throw new McpToolError(
                        'forbidden',
                        'This connection can only preview personal badges.'
                    );
                }
                const input = personalChatConfirmation.safeParse(args);
                if (!input.success) {
                    throw new McpToolError(
                        'invalid_request',
                        'Confirm the send from the badge preview.'
                    );
                }
                return jsonToolResponse(
                    await chatBrain.confirm(authorization, input.data, context.signal)
                );
            },
        });

    return { tool, templatePreviewTool, sendTool, resource };
};
