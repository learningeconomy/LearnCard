import { createMcpApp, type McpEvent, type McpLogLevel, type McpUiResource } from '@learncard/mcp';

import {
    createRecognitionBatchTools,
    recognitionBatchCardResource,
    type RecognitionSessionAwardEnrollment,
} from './batch-card';
import {
    createRecognitionMcpAuth,
    getPersonalChatAuthorization,
    type RecognitionMcpAuthOptions,
} from './auth';
import { createAutonomousAwardTool } from './autonomous-award';
import type {
    RecognitionAuthorBrain,
    RecognitionBatchBrain,
    RecognitionBrain,
    RecognitionSessionDesignBrain,
} from './brain';
import { createPersonalBadgePreview } from './personal-badge';
import type { PersonalChatBrain } from './personal-chat-brain';
import { createPersonalBadgeTemplateTools } from './personal-template';
import { recognitionTemplatePreviewCard } from './template-preview-card';
import { createRecognitionMcpTools } from './tools';

type CreateRecognitionMcpAppOptions = {
    auth: RecognitionMcpAuthOptions;
    brain: RecognitionBrain;
    authorBrain?: RecognitionAuthorBrain;
    batchReview?: { brain: RecognitionBatchBrain; siteOrigin: string };
    sessionAward?: RecognitionSessionAwardEnrollment & { learnerOnly?: boolean };
    sessionDesign?: {
        grantId: string;
        siteOrigin: string;
        brain: RecognitionSessionDesignBrain;
    };
    personalSend?: {
        siteOrigin: string;
        artworkOrigin?: string;
        brokerKey?: Buffer;
        chatBrain?: PersonalChatBrain;
    };
    onEvent?: (level: McpLogLevel, event: McpEvent) => void;
};

export const createRecognitionMcpApp = ({
    auth,
    brain,
    authorBrain,
    batchReview,
    sessionAward,
    sessionDesign,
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

    const artworkOrigin = personalSend?.artworkOrigin ?? new URL(auth.resourceUrl).origin;
    const personal =
        personalSend &&
        createPersonalBadgePreview(
            personalSend.siteOrigin,
            personalSend.brokerKey,
            personalSend.chatBrain,
            artworkOrigin
        );
    if (personal) uiResources.push(personal.resource);
    const personalTemplates =
        personalSend?.chatBrain &&
        createPersonalBadgeTemplateTools(personalSend.chatBrain, artworkOrigin);
    if (personalTemplates) uiResources.push(personalTemplates.resource);
    const mcpAuth = createRecognitionMcpAuth(auth);
    const autonomousTool =
        sessionDesign &&
        createAutonomousAwardTool(
            sessionDesign.grantId,
            sessionDesign.siteOrigin,
            sessionDesign.brain
        );
    const allTools = [
        ...tools,
        ...(personal ? [personal.tool] : []),
        ...(personal?.sendTool ? [personal.sendTool] : []),
        ...(personalTemplates?.tools ?? []),
        ...(autonomousTool ? [autonomousTool] : []),
    ];

    return createMcpApp({
        serverInfo: { name: 'learncard-recognition', version: '0.1.0' },
        auth: mcpAuth,
        allowedOrigins: [new URL(mcpAuth.baseUrl).origin],
        tools: authInfo => {
            if (!authInfo) return allTools;
            if (authInfo.extra?.personalProfileId !== undefined) {
                if (!personal) return [];
                const authorization = getPersonalChatAuthorization({ authInfo });
                if (!personal.sendTool || !authorization) return [personal.tool];
                return [
                    authorization.templatesEnabled ? personal.templatePreviewTool : personal.tool,
                    personal.sendTool,
                    ...(authorization.templatesEnabled ? (personalTemplates?.tools ?? []) : []),
                ];
            }

            const grantId = authInfo.extra?.grantId;
            if (autonomousTool && sessionDesign?.grantId === grantId) {
                return [autonomousTool];
            }
            if (!sessionAward?.learnerOnly) return tools;
            if (grantId === sessionAward.grantId) {
                return tools.filter(
                    tool =>
                        tool.name === 'list_recognition_templates' ||
                        tool.name === 'award_session_badge'
                );
            }
            return tools.filter(tool => tool.name !== 'award_session_badge');
        },
        uiResources,
        onEvent,
    });
};
