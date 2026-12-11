import { RegExpTransformer } from '@learncard/helpers';
import { createTRPCClient, TRPCClient, httpBatchLink, splitLink } from '@trpc/client';
import type { AppRouter } from '@learncard/network-brain-service';

import { callbackLink } from './callbackLink';

export type LCNClient = TRPCClient<AppRouter>;

export type GuardianApprovalGetter = () => string | undefined | Promise<string | undefined>;

const networkBatchLink = (options: Parameters<typeof httpBatchLink<AppRouter>>[0]) =>
    splitLink<AppRouter>({
        condition: operation =>
            operation.path === 'recognition.draftRecognition' ||
            operation.path === 'recognition.draftRecognitionTemplate',
        // Evidence refs like '/a/b/' must stay strings. Send a JSON object so Brain's
        // legacy transformer skips the RegExp decoding used for string-encoded inputs.
        true: httpBatchLink({
            ...options,
            transformer: { serialize: value => value, deserialize: value => value },
        }),
        false: splitLink({
            // Keep size-limited issuance mutations out of unrelated tRPC request batches.
            condition: operation => operation.path === 'inbox.issueBatch',
            true: httpBatchLink({ ...options, maxItems: 1 }),
            false: httpBatchLink(options),
        }),
    });

export const getClient = async (
    url: string,
    didAuthFunction: (challenge?: string) => Promise<string>,
    guardianApprovalGetter?: GuardianApprovalGetter,
    extraHeaders?: Record<string, string>
): Promise<LCNClient> => {
    let challenges: string[] = [];

    const challengeRequester = createTRPCClient<AppRouter>({
        links: [
            networkBatchLink({
                methodOverride: 'POST',
                url,
                maxURLLength: 3072,
                headers: { Authorization: `Bearer ${await didAuthFunction()}`, ...extraHeaders },
                transformer: {
                    input: RegExpTransformer,
                    output: { serialize: o => o, deserialize: o => o },
                },
            }),
        ],
    });

    const getChallenges = async (
        amount = 95 + Math.round((Math.random() - 0.5) * 5)
    ): Promise<string[]> => {
        return challengeRequester.utilities.getChallenges.query({ amount });
    };

    let refillPromise: Promise<void> | undefined;

    const refillChallenges = (): Promise<void> => {
        refillPromise ??= getChallenges()
            .then(result => {
                if (result.length === 0) throw new Error('Challenge refill returned no challenges');

                challenges.push(...result);
            })
            .finally(() => {
                refillPromise = undefined;
            });

        return refillPromise;
    };

    const takeChallenge = async (): Promise<string> => {
        while (true) {
            const challenge = challenges.pop();
            if (challenge !== undefined) return challenge;

            await refillChallenges();
        }
    };

    const trpc = createTRPCClient<AppRouter>({
        links: [
            callbackLink(async () => {
                challenges = await getChallenges();
            }),
            networkBatchLink({
                methodOverride: 'POST',
                maxURLLength: 3072,
                url,
                headers: async () => {
                    const challenge = await takeChallenge();

                    const guardianApproval = guardianApprovalGetter
                        ? await guardianApprovalGetter()
                        : undefined;

                    return {
                        Authorization: `Bearer ${await didAuthFunction(challenge)}`,
                        ...(guardianApproval ? { 'x-guardian-approval': guardianApproval } : {}),
                        ...extraHeaders,
                    };
                },
                transformer: {
                    input: RegExpTransformer,
                    output: { serialize: o => o, deserialize: o => o },
                },
            }),
        ],
    });

    return trpc;
};

// Create a client that always uses a provided API token and never fetches challenges
export const getApiTokenClient = async (
    url: string,
    apiToken: string,
    guardianApprovalGetter?: GuardianApprovalGetter,
    extraHeaders?: Record<string, string>,
    fetch?: Parameters<typeof httpBatchLink<AppRouter>>[0]['fetch']
): Promise<LCNClient> => {
    const trpc = createTRPCClient<AppRouter>({
        links: [
            networkBatchLink({
                methodOverride: 'POST',
                url,
                ...(fetch === undefined ? {} : { fetch }),
                maxURLLength: 3072,
                headers: async () => {
                    const guardianApproval = guardianApprovalGetter
                        ? await guardianApprovalGetter()
                        : undefined;

                    return {
                        Authorization: `Bearer ${apiToken}`,
                        ...(guardianApproval ? { 'x-guardian-approval': guardianApproval } : {}),
                        ...extraHeaders,
                    };
                },
                transformer: {
                    input: RegExpTransformer,
                    output: { serialize: o => o, deserialize: o => o },
                },
            }),
        ],
    });

    return trpc;
};

/** Public routes only: no DID challenges, API tokens, or authority headers. */
export const getAnonymousClient = (url: string): LCNClient =>
    createTRPCClient<AppRouter>({
        links: [
            networkBatchLink({
                methodOverride: 'POST',
                url,
                maxURLLength: 3072,
                transformer: {
                    input: RegExpTransformer,
                    output: { serialize: o => o, deserialize: o => o },
                },
            }),
        ],
    });

export default getClient;
