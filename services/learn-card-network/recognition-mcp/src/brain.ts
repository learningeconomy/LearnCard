import { McpToolError } from '@learncard/mcp';
import { RECOGNITION_DRAFT_GRANT_HEADER } from '@learncard/types';
import { getApiTokenClient, type LCNClient } from '@learncard/network-brain-client';
import type {
    RecognitionDraftInput,
    RecognitionDraftReceipt,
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

export type RecognitionBrainClient = RecognitionBrain & {
    /** Returns the exact live grant ID, or null if the binding no longer has a matching grant. */
    resolveGrant: (binding: RecognitionBinding) => Promise<string | null>;
};

export type RecognitionBrainOptions = {
    brainUrl: string;
    /** Returns the dedicated Brain API token registered for this verified grant and client. */
    getBrainCredential: (binding: RecognitionBinding) => Promise<string | null>;
};

const revokedGrant = () =>
    new McpToolError('unauthorized', 'This Recognition grant is no longer available.');

const toToolError = (error: unknown): McpToolError => {
    const code = error instanceof TRPCClientError ? error.data?.code : undefined;

    switch (code) {
        case 'UNAUTHORIZED':
            return revokedGrant();
        case 'FORBIDDEN':
            return new McpToolError('forbidden', 'This badge template is unavailable.');
        case 'BAD_REQUEST':
            return new McpToolError('invalid_request', 'Check the Recognition request.');
        case 'TOO_MANY_REQUESTS':
            return new McpToolError('rate_limited', 'The Recognition draft limit was reached.');
        default:
            return new McpToolError(
                'upstream_unavailable',
                'The Recognition service is unavailable.'
            );
    }
};

/** Connects the MCP tools to Brain using a server-owned token for the authenticated binding. */
export const createRecognitionBrain = ({
    brainUrl,
    getBrainCredential,
}: RecognitionBrainOptions): RecognitionBrainClient => {
    const endpoint = parseRecognitionEndpoint(brainUrl, 'Recognition Brain endpoint').href;
    const call = async <T>(
        binding: RecognitionBinding,
        action: (client: LCNClient) => Promise<T>
    ): Promise<T> => {
        let token: string | null;
        try {
            token = await getBrainCredential(binding);
        } catch (error) {
            throw toToolError(error);
        }
        if (!token) throw revokedGrant();

        try {
            const client = await getApiTokenClient(
                endpoint,
                token,
                undefined,
                { [RECOGNITION_DRAFT_GRANT_HEADER]: binding.grantId },
                fetchRecognitionEndpoint
            );
            return await action(client);
        } catch (error) {
            throw toToolError(error);
        }
    };

    return {
        resolveGrant: async binding => {
            try {
                const { grantId } = await call(binding, client =>
                    client.recognition.getDraftGrantBinding.query()
                );
                // Confirm the response names the requested grant as well as sending it in the request.
                return grantId === binding.grantId ? grantId : null;
            } catch (error) {
                if (error instanceof McpToolError && error.code === 'unauthorized') return null;
                throw error;
            }
        },

        listRecognitionTemplates: (binding, input, signal) =>
            call(binding, client =>
                client.recognition.listRecognitionTemplates.query(input, { signal })
            ),
        draftRecognition: (binding, input, signal) =>
            call(binding, client => client.recognition.draftRecognition.mutate(input, { signal })),
    };
};
