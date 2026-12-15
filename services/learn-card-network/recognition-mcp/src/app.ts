import { createMcpApp, type McpEvent, type McpLogLevel, type McpUiResource } from '@learncard/mcp';

import {
    createRecognitionBatchTools,
    recognitionBatchCardResource,
    type RecognitionSessionAwardEnrollment,
} from './batch-card';
import { createRecognitionMcpAuth, type RecognitionMcpAuthOptions } from './auth';
import type { RecognitionAuthorBrain, RecognitionBatchBrain, RecognitionBrain } from './brain';
import { createPersonalBadgePreview } from './personal-badge';
import { recognitionTemplatePreviewCard } from './template-preview-card';
import { createRecognitionMcpTools } from './tools';

type CreateRecognitionMcpAppOptions = {
    auth: RecognitionMcpAuthOptions;
    brain: RecognitionBrain;
    authorBrain?: RecognitionAuthorBrain;
    batchReview?: { brain: RecognitionBatchBrain; siteOrigin: string };
    sessionAward?: RecognitionSessionAwardEnrollment;
    personalSend?: { siteOrigin: string };
    onEvent?: (level: McpLogLevel, event: McpEvent) => void;
};

export const createRecognitionMcpApp = ({
    auth,
    brain,
    authorBrain,
    batchReview,
    sessionAward,
    personalSend,
    onEvent,
}: CreateRecognitionMcpAppOptions) => {
    if (authorBrain && !auth.resolveAuthorGrant) {
        throw new TypeError('Configure a live author grant resolver before enabling authoring');
    }
    if (sessionAward && !batchReview) {
        throw new TypeError('Configure badge review before enabling session awards');
    }
    const uiResources: McpUiResource[] = [];
    const tools = createRecognitionMcpTools(brain, {
        authorBrain,
        previewUiResourceUri: recognitionTemplatePreviewCard.uri,
    });
    if (authorBrain) uiResources.push(recognitionTemplatePreviewCard);
    if (batchReview) {
        tools.push(
            ...createRecognitionBatchTools(
                batchReview.brain,
                batchReview.siteOrigin,
                sessionAward && { enrollment: sessionAward, draftBrain: brain }
            )
        );
        uiResources.push({
            ...recognitionBatchCardResource,
            redirectDomains: [new URL(batchReview.siteOrigin).origin],
        });
    }

    const personal = personalSend && createPersonalBadgePreview(personalSend.siteOrigin);
    if (personal) uiResources.push(personal.resource);
    const mcpAuth = createRecognitionMcpAuth(auth);
    const allTools = personal ? [...tools, personal.tool] : tools;

    return createMcpApp({
        serverInfo: { name: 'learncard-recognition', version: '0.1.0' },
        auth: mcpAuth,
        allowedOrigins: [new URL(mcpAuth.baseUrl).origin],
        tools: authInfo => {
            if (!authInfo) return allTools;
            if (authInfo.extra?.personalProfileId !== undefined)
                return personal ? [personal.tool] : [];
            return tools;
        },
        uiResources,
        onEvent,
    });
};
