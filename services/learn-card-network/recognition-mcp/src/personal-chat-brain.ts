import { createHmac } from 'node:crypto';

import { McpToolError } from '@learncard/mcp';
import type { AppRouter } from '@learncard/network-brain-service';
import {
    RecognitionPersonalBadgeProposalValidator,
    RecognitionPersonalEmailRecipientValidator,
} from '@learncard/types';
import { createTRPCClient, httpLink, TRPCClientError } from '@trpc/client';
import { z } from 'zod';

import type { PersonalChatAuthorization } from './auth';
import { fetchRecognitionEndpoint, parseRecognitionEndpoint } from './endpoint';

const PERSONAL_CHAT_BROKER_PREFIX = 'lc-recognition-personal-v1.';
const PERSONAL_CHAT_BROKER_HEADER = 'x-learncard-recognition-personal-send';
// Leave five seconds of clock skew under Brain's 60-second acceptance bound.
const PERSONAL_CHAT_BROKER_TTL_SECONDS = 55;
const badgeFields = RecognitionPersonalBadgeProposalValidator.shape;

export const personalChatConfirmation = z.strictObject({
    proposalId: z.uuid(),
    confirmationToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
});

const chatProposalDetails = personalChatConfirmation.extend({
    senderProfileId: badgeFields.senderProfileId,
    name: badgeFields.name,
    description: badgeFields.description,
});
const chatProposal = z.union([
    chatProposalDetails.extend({
        recipientProfileId: badgeFields.recipientProfileId,
        recipientDisplayName: z.string().optional(),
    }),
    chatProposalDetails.extend({
        recipientAddressedByEmail: z.literal(true),
        recipientEmail: RecognitionPersonalEmailRecipientValidator,
    }),
]);

export const personalChatReceipt = z.strictObject({
    status: z.enum(['sent', 'emailPending']),
    receiptId: z.string().min(1).max(256),
});

type PersonalChatProposalInput = {
    name: string;
    description: string;
} & ({ recipientProfileId: string } | { recipientEmail: string });

export type PersonalChatBrain = {
    prepare: (
        authorization: PersonalChatAuthorization,
        input: PersonalChatProposalInput,
        signal?: AbortSignal
    ) => Promise<z.infer<typeof chatProposal>>;
    confirm: (
        authorization: PersonalChatAuthorization,
        input: z.infer<typeof personalChatConfirmation>,
        signal?: AbortSignal
    ) => Promise<z.infer<typeof personalChatReceipt>>;
};

const toChatToolError = (error: unknown): McpToolError => {
    if (error instanceof TRPCClientError) {
        switch (error.data?.code) {
            case 'UNAUTHORIZED':
                return new McpToolError(
                    'unauthorized',
                    'Reconnect your personal LearnCard wallet.'
                );
            case 'FORBIDDEN':
            case 'NOT_FOUND':
                return new McpToolError(
                    'forbidden',
                    'This personal badge or recipient is unavailable.'
                );
            case 'BAD_REQUEST':
                return new McpToolError(
                    'invalid_request',
                    'Check the badge and exact recipient and try again.'
                );
            case 'PRECONDITION_FAILED':
                return new McpToolError(
                    'forbidden',
                    'This LearnCard wallet needs a signing authority to send badges in chat.'
                );
            case 'TOO_MANY_REQUESTS':
                return new McpToolError('rate_limited', 'The personal badge limit was reached.');
            case 'CONFLICT':
                return new McpToolError(
                    'upstream_unavailable',
                    'The send could not be confirmed. Check again from the same preview.'
                );
        }
    }
    return new McpToolError('upstream_unavailable', 'The personal badge service is unavailable.');
};

export const createRecognitionPersonalChatBrain = (
    brainUrl: string,
    brokerKey: Buffer
): PersonalChatBrain => {
    const url = parseRecognitionEndpoint(brainUrl, 'Recognition Brain endpoint').href;
    const call = async <T>(
        { grantId, clientId, subject, expiresAt }: PersonalChatAuthorization,
        action: (client: ReturnType<typeof createTRPCClient<AppRouter>>) => Promise<T>
    ): Promise<T> => {
        const now = Math.floor(Date.now() / 1000);
        if (expiresAt <= now) {
            throw new McpToolError('unauthorized', 'Reconnect your personal LearnCard wallet.');
        }
        const expiry = Math.min(expiresAt, now + PERSONAL_CHAT_BROKER_TTL_SECONDS);
        const payload = Buffer.from(JSON.stringify([grantId, clientId, subject, expiry])).toString(
            'base64url'
        );
        const assertion = PERSONAL_CHAT_BROKER_PREFIX + payload;
        const mac = createHmac('sha256', brokerKey).update(assertion).digest('base64url');
        const client = createTRPCClient<AppRouter>({
            links: [
                httpLink({
                    url,
                    fetch: fetchRecognitionEndpoint,
                    headers: { [PERSONAL_CHAT_BROKER_HEADER]: `${assertion}.${mac}` },
                    transformer: { serialize: value => value, deserialize: value => value },
                }),
            ],
        });
        try {
            return await action(client);
        } catch (error) {
            throw toChatToolError(error);
        }
    };

    return {
        prepare: (authorization, input, signal) =>
            call(authorization, async client =>
                chatProposal.parse(
                    await client.recognitionPersonalSend.prepare.mutate(input, { signal })
                )
            ),
        confirm: (authorization, input, signal) =>
            call(authorization, async client =>
                personalChatReceipt.parse(
                    await client.recognitionPersonalSend.confirm.mutate(input, { signal })
                )
            ),
    };
};
