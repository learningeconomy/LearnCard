import { useMutation, useQueryClient } from '@tanstack/react-query';
import { walletStore } from '../../stores/walletStore';

export const useRequestTranscript = () => {
    const learnCard = walletStore.use.wallet();
    const queryClient = useQueryClient();

    return useMutation({
        /** `replaceRequestId`: request again after the school sent a record we couldn't confirm. */
        mutationFn: async (args?: { replaceRequestId?: string }) => {
            if (!learnCard) throw new Error('Account is not ready');
            return learnCard.invoke.transcriptsRequest({
                consent: true,
                ...(args?.replaceRequestId ? { replaceRequestId: args.replaceRequestId } : {}),
            });
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['transcriptStatus', learnCard?.id.did()] });
        },
    });
};
