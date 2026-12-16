import {
    defineMcpTool,
    jsonToolResponse,
    McpToolError,
    type McpToolDefinition,
} from '@learncard/mcp';
import {
    RecognitionPublishTemplateInputValidator,
    RecognitionAuthorTemplateInputValidator,
    RecognitionAuthorTemplateReceiptValidator,
    RecognitionDraftInputValidator,
    RecognitionDraftReceiptValidator,
    RecognitionTemplateListInputValidator,
    RecognitionTemplateListValidator,
} from '@learncard/types';
import { previewRecognitionTemplate } from '@learncard/helpers';

import {
    getRecognitionAuthorBinding,
    getRecognitionBinding,
    RECOGNITION_AUTHOR_SCOPE,
    RECOGNITION_DRAFT_SCOPE,
} from './auth';
import type { RecognitionAuthorBrain, RecognitionBrain } from './brain';

const invalidBrainResponse = () =>
    new McpToolError(
        'upstream_unavailable',
        'The Recognition service returned an invalid response.'
    );

type RecognitionAuthorToolsOptions = {
    authorBrain?: RecognitionAuthorBrain;
    previewUiResourceUri?: `ui://${string}`;
};

export const createRecognitionMcpTools = (
    brain: RecognitionBrain,
    options?: RecognitionAuthorToolsOptions
): McpToolDefinition[] => [
    defineMcpTool({
        name: 'list_recognition_templates',
        oauthScopes: [RECOGNITION_DRAFT_SCOPE],
        title: 'Find Badges',
        description:
            'Find badges available for nominations in this connection. Keep badge IDs and pagination in the background. If the response includes nextCursor, use it as cursor to continue, even after an empty page.',
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
        inputSchema: RecognitionTemplateListInputValidator.unwrap().shape,
        outputSchema: RecognitionTemplateListValidator.shape,
        handler: async (args, context) => {
            const binding = getRecognitionBinding(context);
            const input = RecognitionTemplateListInputValidator.safeParse(args);
            if (!input.success) {
                throw new McpToolError('invalid_request', 'Use a valid cursor and page size.');
            }

            const templates = await brain.listRecognitionTemplates(
                binding,
                input.data,
                context.signal
            );

            const output = RecognitionTemplateListValidator.safeParse(templates);
            if (!output.success) throw invalidBrainResponse();

            return jsonToolResponse(output.data);
        },
    }),
    defineMcpTool({
        name: 'draft_recognition',
        oauthScopes: [RECOGNITION_DRAFT_SCOPE],
        title: 'Nominate Someone for a Badge',
        description:
            'Save a badge nomination once the person, badge, and supporting evidence are clear. Find the badge ID with list_recognition_templates. Use the returned draftId with prepare_recognition_batch when available. If preparation is unavailable or fails, report that the nomination was saved and its submission for review is unconfirmed. For a scheduled nomination or session award, save a unique private 64-character lowercase hexadecimal idempotencyKey before the call and reuse it with the same inputs on retry. Keep IDs in the background.',
        annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: false,
        },
        inputSchema: RecognitionDraftInputValidator.shape,
        outputSchema: RecognitionDraftReceiptValidator.shape,
        handler: async (args, context) => {
            const binding = getRecognitionBinding(context);
            const input = RecognitionDraftInputValidator.safeParse(args);
            if (!input.success) {
                throw new McpToolError(
                    'invalid_request',
                    'Check the template, recipient and evidence.'
                );
            }

            const receipt = await brain.draftRecognition(binding, input.data, context.signal);
            const output = RecognitionDraftReceiptValidator.safeParse(receipt);
            if (!output.success) throw invalidBrainResponse();

            return jsonToolResponse(output.data);
        },
    }),
    ...(options?.authorBrain
        ? createAuthorTools(options.authorBrain, options.previewUiResourceUri)
        : []),
];

const createAuthorTools = (
    brain: RecognitionAuthorBrain,
    previewUiResourceUri?: `ui://${string}`
): McpToolDefinition[] => [
    defineMcpTool({
        name: 'preview_recognition_template',
        oauthScopes: [RECOGNITION_AUTHOR_SCOPE],
        title: 'Preview Badge Design',
        description:
            'Check and show a proposed badge design in chat. Previewing leaves the design unsaved. Present the designs and ask once if the author wants those badges to be available to award.',
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
        inputSchema: RecognitionAuthorTemplateInputValidator.shape,
        ...(previewUiResourceUri ? { uiResourceUri: previewUiResourceUri } : {}),
        handler: async (args, context) => {
            getRecognitionAuthorBinding(context);
            return jsonToolResponse(previewRecognitionTemplate(args.template));
        },
    }),
    defineMcpTool({
        name: 'draft_recognition_template',
        oauthScopes: [RECOGNITION_AUTHOR_SCOPE],
        title: 'Save Badge Design',
        description:
            'Save one previewed badge design when its author asks to save it or confirms making it available to award. If the author confirmed publication, use the returned boostId with publish_recognition_template. Handle each approved design in the background using its exact saved ID.',
        annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: false,
        },
        inputSchema: RecognitionAuthorTemplateInputValidator.shape,
        outputSchema: RecognitionAuthorTemplateReceiptValidator.shape,
        handler: async (args, context) => {
            const binding = getRecognitionAuthorBinding(context);
            const input = RecognitionAuthorTemplateInputValidator.safeParse(args);
            if (!input.success)
                throw new McpToolError('invalid_request', 'Check the badge template.');
            const draft = await brain.draftRecognitionTemplate(binding, input.data, context.signal);
            const output = RecognitionAuthorTemplateReceiptValidator.safeParse(draft);
            if (!output.success) throw invalidBrainResponse();

            return jsonToolResponse(output.data);
        },
    }),
    defineMcpTool({
        name: 'publish_recognition_template',
        oauthScopes: [RECOGNITION_AUTHOR_SCOPE],
        title: 'Make Badge Available to Award',
        description:
            'Make one saved badge design available for future awards. Use the exact boostId returned when saving that design, after the author confirms making it available. One confirmation can cover all the designs shown together. Say “Ready to award and still editable” for PROVISIONAL or “Ready to award and locked” for LIVE. Set lock: true only when the author explicitly asks to lock it.',
        annotations: {
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
            openWorldHint: false,
        },
        inputSchema: RecognitionPublishTemplateInputValidator.shape,
        outputSchema: RecognitionAuthorTemplateReceiptValidator.shape,
        handler: async (args, context) => {
            const binding = getRecognitionAuthorBinding(context);
            const input = RecognitionPublishTemplateInputValidator.safeParse(args);
            if (!input.success)
                throw new McpToolError(
                    'invalid_request',
                    'Choose the saved badge design to make available.'
                );
            const template = await brain.publishRecognitionTemplate(
                binding,
                input.data,
                context.signal
            );
            const output = RecognitionAuthorTemplateReceiptValidator.safeParse(template);
            if (!output.success) throw invalidBrainResponse();

            return jsonToolResponse(output.data);
        },
    }),
];
