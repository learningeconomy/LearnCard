import {
    defineMcpTool,
    jsonToolResponse,
    McpToolError,
    type McpToolContext,
    type McpUiResource,
} from '@learncard/mcp';
import { z } from 'zod';

import { getPersonalChatAuthorization, RECOGNITION_DRAFT_SCOPE } from './auth';
import { buildRecognitionCardHtml } from './card-shell';
import {
    personalChatConfirmation,
    personalTemplateDesign,
    personalTemplateRecord,
    personalTemplateSearch,
    type PersonalChatBrain,
} from './personal-chat-brain';

const PERSONAL_TEMPLATE_CONFIRMATION = 'learncard/personalTemplateConfirmation';
const personalTemplateInput = z.strictObject({ template: personalTemplateDesign });

export const isApprovedPersonalBadgeArtwork = (image?: string, artworkOrigin?: string): boolean => {
    if (image === undefined) return true;
    const url = URL.parse(image);
    return Boolean(
        url &&
        url.protocol === 'https:' &&
        url.origin === artworkOrigin &&
        !url.username &&
        !url.password
    );
};

export const personalBadgeDesignStyles = `
    h1, .badge-description, .badge-criteria { overflow-wrap: anywhere; }
    .badge-description, .badge-criteria { white-space: pre-wrap; }
    .badge-mark img { width: 56px; height: 56px; border-radius: 14px; object-fit: contain; }
    .badge-feedback:empty { display: none; }
    .badge-feedback:not(:empty) { margin-top: 8px; }
`;

export const personalBadgeDesignSource = (artworkOrigin?: string) => String.raw`
const approvedBadgeArtworkUrl = (image) => {
    const url = typeof image === 'string' ? URL.parse(image) : null;
    return url?.protocol === 'https:' && url.origin === ${JSON.stringify(artworkOrigin ?? '')} &&
        !url.username && !url.password ? url : null;
};
const makeBadgeMark = (imageUrl, approval, feedback) => {
    const mark = element('div', '★', 'badge-mark');
    mark.setAttribute('aria-hidden', 'true');
    const url = approvedBadgeArtworkUrl(imageUrl);
    if (!url) return mark;
    approval.disabled = true;
    feedback.textContent = 'Loading badge artwork…';
    const image = element('img');
    image.alt = '';
    image.referrerPolicy = 'no-referrer';
    image.onload = () => {
        approval.disabled = false;
        feedback.textContent = '';
    };
    image.onerror = () => {
        mark.replaceChildren();
        approval.disabled = true;
        feedback.textContent = 'The artwork didn’t load. Open a new preview with artwork you can review.';
    };
    mark.replaceChildren(image);
    image.src = url.href;
    return mark;
};
const appendCriteria = (card, criteria) => {
    if (typeof criteria !== 'string' || !criteria) return;
    card.append(element('h2', 'How to earn it'), element('p', criteria, 'badge-criteria'));
};`;

const createTemplateResource = (artworkOrigin: string): McpUiResource => ({
    uri: 'ui://learncard-recognition/personal-template.html',
    name: 'Personal badge template',
    resourceDomains: [artworkOrigin],
    html: buildRecognitionCardHtml(
        'Personal badge template',
        String.raw`
const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
};
${personalBadgeDesignSource(artworkOrigin)}
const render = (result, metadata) => {
    const design = result?.template;
    const confirmation = metadata?.[${JSON.stringify(PERSONAL_TEMPLATE_CONFIRMATION)}];
    if (
        typeof result?.proposalId !== 'string' || typeof design?.name !== 'string' ||
        typeof design.description !== 'string' || typeof design.criteria !== 'string' ||
        confirmation?.proposalId !== result.proposalId ||
        !/^[A-Za-z0-9_-]{43}$/.test(confirmation.confirmationToken)
    ) {
        cardRoot.textContent = 'The template preview is unavailable. Open a new preview to try again.';
        return;
    }

    if (design.image !== undefined && !approvedBadgeArtworkUrl(design.image)) {
        cardRoot.textContent = 'The template artwork cannot be previewed. Open a new template preview.';
        return;
    }

    const heading = element('div');
    heading.append(element('p', 'Your badge template', 'eyebrow'), element('h1', design.name));
    const top = element('div', '', 'badge-top');

    const button = element('button', 'Save template');
    button.type = 'button';
    const feedback = element('p', '', 'badge-feedback');
    feedback.setAttribute('role', 'status');
    top.append(makeBadgeMark(design.image, button, feedback), heading);
    button.onclick = async (event) => {
        if (button.disabled || !event.isTrusted) return;
        button.disabled = true;
        button.textContent = 'Saving…';
        feedback.textContent = '';
        try {
            const reply = await callTool('save_personal_badge_template', {
                proposalId: result.proposalId,
                confirmationToken: confirmation.confirmationToken,
            });
            if (reply?.isError && reply.structuredContent?.error?.code === 'not_found') {
                button.textContent = 'Preview unavailable';
                feedback.textContent = 'This template preview has expired or is unavailable. Open a new preview to save the design.';
                return;
            }
            if (reply?.isError || typeof reply?.structuredContent?.templateId !== 'string') {
                throw new Error('The template was not saved.');
            }
            button.textContent = 'Template saved';
            feedback.textContent = 'Use this template the next time you send a badge.';
        } catch {
            button.textContent = 'Try again';
            button.disabled = false;
            feedback.textContent = 'The save could not be confirmed. Try again from this preview.';
        }
    };

    cardRoot.replaceChildren(top, element('h2', 'What this recognizes'), element('p', design.description, 'badge-description'));
    appendCriteria(cardRoot, design.criteria);
    cardRoot.append(element('p', 'Save this design to reuse it later.', 'template-disclosure'), button, feedback);
};`,
        personalBadgeDesignStyles + '\n    .template-disclosure { margin: 16px 0 12px; }'
    ),
});

const requirePersonalTemplateAuthorization = (context: McpToolContext) => {
    const authorization = getPersonalChatAuthorization(context);
    if (!authorization?.templatesEnabled) {
        throw new McpToolError(
            'forbidden',
            'Allow access to personal badge templates in LearnCard first.'
        );
    }
    return authorization;
};

export const createPersonalBadgeTemplateTools = (
    brain: PersonalChatBrain,
    artworkOrigin: string
) => {
    const resource = createTemplateResource(artworkOrigin);
    return {
        resource,
        tools: [
            defineMcpTool({
                name: 'preview_personal_badge_template',
                title: 'Preview a Personal Badge Template',
                description:
                    'Design a reusable badge for the connected person. Describe what it recognizes and what someone does to earn it. Use an artwork URL only if the user supplied it and it is hosted on the configured LearnCard artwork origin. Show the design and let the person click Save template. Saving a template never sends a badge.',
                oauthScopes: [RECOGNITION_DRAFT_SCOPE],
                uiResourceUri: resource.uri,
                annotations: {
                    readOnlyHint: true,
                    destructiveHint: false,
                    idempotentHint: false,
                    openWorldHint: false,
                },
                inputSchema: personalTemplateInput.shape,
                handler: async (args, context) => {
                    const authorization = requirePersonalTemplateAuthorization(context);
                    const input = personalTemplateInput.safeParse(args);
                    if (!input.success) {
                        throw new McpToolError('invalid_request', 'Check the badge design.');
                    }
                    if (!isApprovedPersonalBadgeArtwork(input.data.template.image, artworkOrigin)) {
                        throw new McpToolError(
                            'invalid_request',
                            'Use an HTTPS URL from the approved LearnCard artwork host, or leave artwork blank.'
                        );
                    }
                    const { proposalId, confirmationToken, template } = await brain.prepareTemplate(
                        authorization,
                        input.data,
                        context.signal
                    );
                    if (!isApprovedPersonalBadgeArtwork(template.image, artworkOrigin)) {
                        throw new McpToolError(
                            'upstream_unavailable',
                            'The template artwork cannot be previewed.'
                        );
                    }
                    return {
                        ...jsonToolResponse({ proposalId, template }),
                        _meta: {
                            [PERSONAL_TEMPLATE_CONFIRMATION]: { proposalId, confirmationToken },
                        },
                    };
                },
            }),
            defineMcpTool({
                name: 'list_personal_badge_templates',
                title: 'Find My Badge Templates',
                description:
                    'Find saved personal badge templates by title. When the person wants to send one, use its templateId in prepare_personal_badge with the exact recipient they supplied. Ask which template they mean if more than one matches.',
                oauthScopes: [RECOGNITION_DRAFT_SCOPE],
                annotations: {
                    readOnlyHint: true,
                    destructiveHint: false,
                    idempotentHint: true,
                    openWorldHint: false,
                },
                inputSchema: personalTemplateSearch.shape,
                outputSchema: { templates: personalTemplateRecord.array() },
                handler: async (args, context) => {
                    const authorization = requirePersonalTemplateAuthorization(context);
                    const input = personalTemplateSearch.safeParse(args);
                    if (!input.success) {
                        throw new McpToolError('invalid_request', 'Check the badge title.');
                    }
                    return jsonToolResponse({
                        templates: await brain.listTemplates(
                            authorization,
                            input.data,
                            context.signal
                        ),
                    });
                },
            }),
            defineMcpTool({
                name: 'save_personal_badge_template',
                title: 'Save My Badge Template',
                description: 'Save the exact design selected in the personal badge template card.',
                oauthScopes: [RECOGNITION_DRAFT_SCOPE],
                uiVisibility: ['app'],
                annotations: {
                    readOnlyHint: false,
                    destructiveHint: false,
                    idempotentHint: true,
                    openWorldHint: false,
                },
                inputSchema: personalChatConfirmation.shape,
                outputSchema: personalTemplateRecord.shape,
                handler: async (args, context) => {
                    const authorization = requirePersonalTemplateAuthorization(context);
                    const input = personalChatConfirmation.safeParse(args);
                    if (!input.success) {
                        throw new McpToolError(
                            'invalid_request',
                            'Save the template from its preview.'
                        );
                    }
                    return jsonToolResponse(
                        await brain.saveTemplate(authorization, input.data, context.signal)
                    );
                },
            }),
        ],
    };
};
