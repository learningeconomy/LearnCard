import { createMcpApp, type McpEvent, type McpLogLevel, type McpUiResource } from '@learncard/mcp';

import {
    createRecognitionBatchTools,
    recognitionBatchCardResource,
    type RecognitionSessionAwardEnrollment,
} from './batch-card';
import { createRecognitionMcpAuth, type RecognitionMcpAuthOptions } from './auth';
import { createAutonomousAwardTool } from './autonomous-award';
import type {
    RecognitionAuthorBrain,
    RecognitionBatchBrain,
    RecognitionBrain,
    RecognitionSessionDesignBrain,
} from './brain';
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
        selfServe?: boolean;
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

    const mcpAuth = createRecognitionMcpAuth(auth);
    const autonomousTool =
        sessionDesign &&
        createAutonomousAwardTool(
            sessionDesign.grantId,
            sessionDesign.siteOrigin,
            sessionDesign.brain,
            sessionDesign.selfServe
        );

    return createMcpApp({
        serverInfo: { name: 'learncard-recognition', version: '0.1.0' },
        auth: mcpAuth,
        allowedOrigins: [new URL(mcpAuth.baseUrl).origin],
        tools:
            sessionAward?.learnerOnly || autonomousTool
                ? authInfo => {
                      if (!authInfo) return autonomousTool ? [...tools, autonomousTool] : tools;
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
                  }
                : tools,
        uiResources,
        onEvent,
    });
};
