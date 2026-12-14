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
        title: 'List Recognition Templates',
        description:
            'List badge templates available to your recognition grant. If the response includes nextCursor, pass it as cursor to continue, even when the current page is empty.',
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
        title: 'Draft Recognition',
        description:
            'Save a time-limited badge nomination for review. Use a template ID from list_recognition_templates and include evidence references for the recipient’s recognition.',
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
        title: 'Preview Recognition Template',
        description: 'Validate and preview a badge proposed from a rubric. This does not save it.',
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
        title: 'Save Recognition Template Draft',
        description:
            'Save one badge template after its author explicitly requests it. Preview the badge before saving it.',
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
        title: 'Publish Recognition Template',
        description:
            'Publish one saved badge template after the author approves publication. It remains editable by default. Set lock: true only when the author explicitly asks to lock it. This does not award a badge.',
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
                throw new McpToolError('invalid_request', 'Use a saved badge template ID.');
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
