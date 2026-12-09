import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePersonalEmailSession } from './usePersonalEmailSession';
import { walletStore } from '../../stores/walletStore';

/**
 * Personal-email status for a ClassLink sign-in. Each fetch is a DID-authenticated
 * lca-api call, so callers must pass `enabled: false` unless the tenant flag
 * (`features.classlinkPersonalEmail`) and session checks allow the prompt.
 */
export const useClassLinkPersonalEmail = (options: { enabled?: boolean } = {}) => {
    const learnCard = walletStore.use.wallet();
    const enabled = options.enabled ?? true;
    return useQuery({
        queryKey: ['classlinkPersonalEmail', learnCard?.id.did()],
        queryFn: async () => {
            if (!learnCard) throw new Error('Account is not ready');
            return learnCard.invoke.classlinkGetPersonalEmail();
        },
        enabled: enabled && !!learnCard,
        retry: false,
    });
};

export const useStartPersonalEmail = () => {
    const getSession = usePersonalEmailSession();
    const learnCard = walletStore.use.wallet();
    return useMutation({
        mutationFn: async (input: { email: string }) => {
            if (!learnCard) throw new Error('Account is not ready');
            return learnCard.invoke.classlinkStartPersonalEmail({
                ...input,
                session: await getSession(),
            });
        },
    });
};

export const useVerifyPersonalEmail = () => {
    const getSession = usePersonalEmailSession();
    const learnCard = walletStore.use.wallet();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (input: { email: string; code: string }) => {
            if (!learnCard) throw new Error('Account is not ready');
            return learnCard.invoke.classlinkVerifyPersonalEmail({
                ...input,
                session: await getSession(),
            });
        },
        onSuccess: (result, input) => {
            if (result.success) {
                queryClient.setQueryData(['classlinkPersonalEmail', learnCard?.id.did()], {
                    email: input.email,
                    verified: true,
                });
            }
        },
    });
};
