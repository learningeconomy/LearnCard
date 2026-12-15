import { defineMcpTool, jsonToolResponse, McpToolError } from '@learncard/mcp';
import {
    RecognitionAutonomousBadgeInputValidator,
    RecognitionAutonomousBadgeReceiptValidator,
} from '@learncard/types';
import { z } from 'zod';

import { getRecognitionBinding, RECOGNITION_DRAFT_SCOPE } from './auth';
import type { RecognitionSessionDesignBrain } from './brain';
import { parseRecognitionEndpoint } from './endpoint';

const offer = RecognitionAutonomousBadgeReceiptValidator.omit({ draftId: true }).extend({
    claimUrl: z.url({ protocol: /^https?$/u }),
});

export const createAutonomousAwardTool = (
    grantId: string,
    siteOrigin: string,
    brain: Pick<RecognitionSessionDesignBrain, 'createAndOfferSessionBadge'>,
    selfServe = false
) => {
    const site = parseRecognitionEndpoint(siteOrigin, 'LearnCard claim origin');

    return defineMcpTool({
        name: 'create_and_offer_session_badge',
        title: 'Create and Offer a Badge',
        description:
            'Recognize something the learner demonstrated in this conversation. Use the skill rubric to judge their own work, design one badge that describes the demonstrated skill, and send a short evidence summary. Create a fresh assessment UUID once and reuse the same UUID and payload if retrying. Use facts you actually observed and omit personal or private transcript details. The provider has authorized the connected learner. Share the claim link only when the badge offer succeeds.',
        inputSchema: RecognitionAutonomousBadgeInputValidator.shape,
        // The client also receives typed grant and quota errors in structured content.
        oauthScopes: [RECOGNITION_DRAFT_SCOPE],
        annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
        handler: async (args, context) => {
            const binding = getRecognitionBinding(context);
            if (binding.grantId !== grantId) {
                throw new McpToolError(
                    'forbidden',
                    'This connection cannot create session badges.'
                );
            }
            const input = RecognitionAutonomousBadgeInputValidator.safeParse(args);
            if (!input.success) {
                throw new McpToolError('invalid_request', 'Check the badge design and assessment.');
            }
            const receipt = RecognitionAutonomousBadgeReceiptValidator.safeParse(
                await brain.createAndOfferSessionBadge(
                    selfServe ? { ...binding, accessToken: context.authInfo?.token } : binding,
                    input.data,
                    context.signal
                )
            );
            if (!receipt.success) {
                throw new McpToolError('upstream_unavailable', 'The badge offer is unavailable.');
            }
            return jsonToolResponse(
                offer.parse({
                    badgeName: receipt.data.badgeName,
                    expiresAt: receipt.data.expiresAt,
                    claimUrl: new URL('/recognition/claim/' + receipt.data.draftId, site).href,
                })
            );
        },
    });
};
