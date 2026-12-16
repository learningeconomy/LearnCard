import { createHmac } from 'node:crypto';

import { canonicalizeCredentialJson } from '@learncard/helpers';
import { McpToolError } from '@learncard/mcp';
import {
    RECOGNITION_AUTHOR_GRANT_HEADER,
    RECOGNITION_DRAFT_GRANT_HEADER,
    RECOGNITION_FRIDAY_RUN_HEADER,
    RECOGNITION_SESSION_DESIGN_GRANT_HEADER,
    RecognitionFridayRunSecretValidator,
} from '@learncard/types';
import { getApiTokenClient, type LCNClient } from '@learncard/network-brain-client';
import type {
    RecognitionAutonomousBadgeInput,
    RecognitionAutonomousBadgeReceipt,
    RecognitionBatchId,
    RecognitionBatchInput,
    RecognitionBatchStatus,
    RecognitionCardApprovalInput,
    RecognitionDraftInput,
    RecognitionDraftReceipt,
    RecognitionPublishTemplateInput,
    RecognitionAuthorTemplateInput,
    RecognitionAuthorTemplateReceipt,
    RecognitionTemplateListInput,
    RecognitionTemplateList,
} from '@learncard/types';
import { TRPCClientError } from '@trpc/client';
import { fetchRecognitionEndpoint, parseRecognitionEndpoint } from './endpoint';

export type RecognitionBinding = {
    grantId: string;
    clientId: string;
};

export type RecognitionBrain = {
    listRecognitionTemplates: (
        binding: RecognitionBinding,
        input: RecognitionTemplateListInput,
        signal?: AbortSignal
    ) => Promise<RecognitionTemplateList>;
    draftRecognition: (
        binding: RecognitionBinding,
        input: RecognitionDraftInput,
        signal?: AbortSignal
    ) => Promise<RecognitionDraftReceipt>;
};

export type RecognitionAuthorBrain = {
    draftRecognitionTemplate: (
        binding: RecognitionBinding,
        input: RecognitionAuthorTemplateInput,
        signal?: AbortSignal
    ) => Promise<RecognitionAuthorTemplateReceipt>;
    publishRecognitionTemplate: (
        binding: RecognitionBinding,
        input: RecognitionPublishTemplateInput,
        signal?: AbortSignal
    ) => Promise<RecognitionAuthorTemplateReceipt>;
};

export type RecognitionBatchBrain = {
    assembleBatch: (
        binding: RecognitionBinding,
        input: RecognitionBatchInput,
        signal?: AbortSignal
    ) => Promise<RecognitionBatchStatus>;
    getBatchStatus: (
        binding: RecognitionBinding,
        input: RecognitionBatchId,
        signal?: AbortSignal
    ) => Promise<RecognitionBatchStatus>;
    approveCardBatch: (
        binding: RecognitionBinding,
        input: RecognitionCardApprovalInput,
        signal?: AbortSignal
    ) => Promise<RecognitionBatchStatus>;
};

export type RecognitionBrainOptions<Binding extends RecognitionBinding = RecognitionBinding> = {
    brainUrl: string;
    /** Returns the Brain authorization for this verified grant and client. */
    getBrainCredential: (binding: Binding) => Promise<string | null>;
};

const revokedGrant = () =>
    new McpToolError('unauthorized', 'This Recognition grant is no longer available.');

const toToolError = (
    error: unknown,
    unavailableMessage = 'This badge template is unavailable.',
    conflictMessage?: string,
    rateLimitMessage = 'The Recognition draft limit was reached.'
): McpToolError => {
    const code = error instanceof TRPCClientError ? error.data?.code : undefined;

    switch (code) {
        case 'UNAUTHORIZED':
            return revokedGrant();
        case 'FORBIDDEN':
        case 'NOT_FOUND':
            return new McpToolError('forbidden', unavailableMessage);
        case 'BAD_REQUEST':
            return new McpToolError('invalid_request', 'Check the Recognition request.');
        case 'CONFLICT':
            if (conflictMessage) return new McpToolError('invalid_request', conflictMessage);
            break;
        case 'TOO_MANY_REQUESTS':
            return new McpToolError('rate_limited', rateLimitMessage);
    }

    return new McpToolError('upstream_unavailable', 'The Recognition service is unavailable.');
};

const createBrainCaller = <Binding extends RecognitionBinding>(
    { brainUrl, getBrainCredential }: RecognitionBrainOptions<Binding>,
    grantHeader: string,
    rateLimitMessage?: string
) => {
    const endpoint = parseRecognitionEndpoint(brainUrl, 'Recognition Brain endpoint').href;
    const call = async <T>(
        binding: Binding,
        action: (client: LCNClient) => Promise<T>,
        options: {
            unavailableMessage?: string;
            conflictMessage?: string;
            getAdditionalHeaders?: () => Record<string, string>;
        } = {}
    ): Promise<T> => {
        const { unavailableMessage, conflictMessage, getAdditionalHeaders } = options;
        let token: string | null;
        try {
            token = await getBrainCredential(binding);
        } catch (error) {
            throw toToolError(error, unavailableMessage);
        }
        if (!token) throw revokedGrant();

        try {
            const client = await getApiTokenClient(
                endpoint,
                token,
                undefined,
                { ...getAdditionalHeaders?.(), [grantHeader]: binding.grantId },
                fetchRecognitionEndpoint
            );
            return await action(client);
        } catch (error) {
            throw toToolError(error, unavailableMessage, conflictMessage, rateLimitMessage);
        }
    };

    const resolveGrant = async (
        binding: Binding,
        query: (client: LCNClient) => Promise<{ grantId: string; subject?: string }>,
        expectedSubject?: string
    ): Promise<string | null> => {
        try {
            const { grantId, subject } = await call(binding, query);
            return grantId === binding.grantId &&
                (expectedSubject === undefined || subject === expectedSubject)
                ? grantId
                : null;
        } catch (error) {
            if (error instanceof McpToolError && error.code === 'unauthorized') return null;
            throw error;
        }
    };

    return { call, resolveGrant };
};

type GrantResolver = {
    /** Returns the exact live grant ID, or null if the binding no longer has a matching grant. */
    resolveGrant: (binding: RecognitionBinding) => Promise<string | null>;
};

type RecognitionSessionDesignBinding = RecognitionBinding & {
    subject?: string;
    expiresAt?: number;
};

export type RecognitionSessionDesignBrain = {
    resolveGrant: (
        binding: RecognitionSessionDesignBinding,
        expectedSubject: string
    ) => Promise<string | null>;
    createAndOfferSessionBadge: (
        binding: RecognitionSessionDesignBinding,
        input: RecognitionAutonomousBadgeInput,
        signal?: AbortSignal
    ) => Promise<RecognitionAutonomousBadgeReceipt>;
};

export const createRecognitionSessionDesignBrain = (
    options: RecognitionBrainOptions<RecognitionSessionDesignBinding>
): RecognitionSessionDesignBrain => {
    const { call, resolveGrant } = createBrainCaller(
        options,
        RECOGNITION_SESSION_DESIGN_GRANT_HEADER,
        'The weekly session badge limit was reached.'
    );
    return {
        resolveGrant: (binding, expectedSubject) =>
            resolveGrant(
                binding,
                client => client.recognition.getSessionDesignGrantBinding.query(),
                expectedSubject
            ),
        createAndOfferSessionBadge: (binding, input, signal) =>
            call(
                binding,
                client => client.recognition.createAndOfferSessionBadge.mutate(input, { signal }),
                {
                    unavailableMessage: 'This session badge authorization is unavailable.',
                    conflictMessage:
                        'LearnCard could not complete the badge offer for this assessment.',
                }
            ),
    };
};

export type RecognitionBrainClient = RecognitionBrain &
    RecognitionBatchBrain & {
        /** Self-serve callers also require Brain to confirm the signed-in subject. */
        resolveGrant: (
            binding: RecognitionBinding,
            expectedSubject?: string
        ) => Promise<string | null>;
    };

/** Connects interactive nomination tools to Brain using their scoped draft grant. */
export const createRecognitionBrain = (
    options: RecognitionBrainOptions
): RecognitionBrainClient => {
    const { call, resolveGrant } = createBrainCaller(options, RECOGNITION_DRAFT_GRANT_HEADER);

    return {
        resolveGrant: (binding, expectedSubject) =>
            resolveGrant(
                binding,
                client => client.recognition.getDraftGrantBinding.query(),
                expectedSubject
            ),

        assembleBatch: (binding, input, signal) =>
            call(binding, client => client.recognition.assembleBatch.mutate(input, { signal }), {
                unavailableMessage: 'One or more badge nominations in this batch are unavailable.',
            }),

        getBatchStatus: (binding, input, signal) =>
            call(binding, client => client.recognition.getBatchStatus.query(input, { signal }), {
                unavailableMessage: 'This Recognition batch is unavailable.',
            }),

        approveCardBatch: (binding, input, signal) =>
            call(binding, client => client.recognition.approveCardBatch.mutate(input, { signal })),

        listRecognitionTemplates: (binding, input, signal) =>
            call(binding, client =>
                client.recognition.listRecognitionTemplates.query(input, { signal })
            ),
        draftRecognition: (binding, input, signal) =>
            call(binding, client => client.recognition.draftRecognition.mutate(input, { signal }), {
                conflictMessage:
                    'This nomination identifier is already in use. Retry with the original details.',
            }),
    };
};

/** Use only in the provider's trusted scheduled submission integration. */
export const createFridayRecognitionBrain = ({
    brainUrl,
    binding: { grantId: scheduledGrantId, clientId: scheduledClientId },
    draftToken,
    runSecret,
}: {
    brainUrl: string;
    binding: RecognitionBinding;
    draftToken: string;
    runSecret?: string;
}): Pick<RecognitionBrain, 'draftRecognition'> & Pick<RecognitionBatchBrain, 'assembleBatch'> => {
    if (
        runSecret !== undefined &&
        !RecognitionFridayRunSecretValidator.safeParse(runSecret).success
    ) {
        throw new TypeError(
            'The scheduled nomination signing secret requires 64 lowercase hexadecimal characters.'
        );
    }

    const key = runSecret === undefined ? undefined : Buffer.from(runSecret, 'hex');
    const { call } = createBrainCaller(
        {
            brainUrl,
            getBrainCredential: async binding =>
                binding.grantId === scheduledGrantId && binding.clientId === scheduledClientId
                    ? draftToken
                    : null,
        },
        RECOGNITION_DRAFT_GRANT_HEADER
    );

    const proofHeaders = (
        path: 'recognition.draftRecognition' | 'recognition.assembleBatch',
        input: RecognitionDraftInput | RecognitionBatchInput
    ): (() => Record<string, string>) | undefined => {
        if (!key) return undefined;
        return () => {
            const timestamp = Date.now();
            const digest = createHmac('sha256', key)
                .update(
                    canonicalizeCredentialJson([
                        'recognition-friday-v2',
                        scheduledGrantId,
                        timestamp,
                        path,
                        input,
                    ])
                )
                .digest('hex');
            return { [RECOGNITION_FRIDAY_RUN_HEADER]: `${timestamp}.${digest}` };
        };
    };

    return {
        draftRecognition: (binding, input, signal) =>
            call(binding, client => client.recognition.draftRecognition.mutate(input, { signal }), {
                getAdditionalHeaders: proofHeaders('recognition.draftRecognition', input),
            }),
        assembleBatch: (binding, input, signal) =>
            call(binding, client => client.recognition.assembleBatch.mutate(input, { signal }), {
                getAdditionalHeaders: proofHeaders('recognition.assembleBatch', input),
            }),
    };
};

/** Connects authoring tools to Brain using the separately consented author grant. */
export const createRecognitionAuthorBrain = (
    options: RecognitionBrainOptions
): RecognitionAuthorBrain & GrantResolver => {
    const { call, resolveGrant } = createBrainCaller(options, RECOGNITION_AUTHOR_GRANT_HEADER);

    return {
        resolveGrant: binding =>
            resolveGrant(binding, client => client.recognition.getAuthorGrantBinding.query()),
        draftRecognitionTemplate: (binding, input, signal) =>
            call(binding, client =>
                client.recognition.draftRecognitionTemplate.mutate(input, { signal })
            ),
        publishRecognitionTemplate: (binding, input, signal) =>
            call(binding, client =>
                client.recognition.publishRecognitionTemplate.mutate(input, { signal })
            ),
    };
};
