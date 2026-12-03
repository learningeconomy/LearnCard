import {
    defineMcpTool,
    jsonToolResponse,
    McpToolError,
    type McpToolDefinition,
} from '@learncard/mcp';
import {
    RecognitionDraftInputValidator,
    RecognitionDraftReceiptValidator,
    RecognitionTemplateListInputValidator,
    RecognitionTemplateListValidator,
} from '@learncard/types';

import { getRecognitionBinding } from './auth';
import type { RecognitionBrain } from './brain';

export const createRecognitionMcpTools = (brain: RecognitionBrain): McpToolDefinition[] => [
    defineMcpTool({
        name: 'list_recognition_templates',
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

            return jsonToolResponse(RecognitionTemplateListValidator.parse(templates));
        },
    }),
    defineMcpTool({
        name: 'draft_recognition',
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

            return jsonToolResponse(RecognitionDraftReceiptValidator.parse(receipt));
        },
    }),
];
