import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { environment } from '@environment';

const delegatesValidator = z.record(z.string(), z.string().min(1));

/** Both approval authorization and review notifications use the same named delegate. */
export const getRecognitionApprovalDelegate = (issuerProfileId: string): string | undefined => {
    try {
        const delegates = delegatesValidator.parse(
            JSON.parse(environment.RECOGNITION_APPROVAL_DELEGATES ?? '{}')
        );

        return Object.hasOwn(delegates, issuerProfileId) ? delegates[issuerProfileId] : undefined;
    } catch {
        throw new TRPCError({
            code: 'SERVICE_UNAVAILABLE',
            message: 'Recognition approval is unavailable.',
        });
    }
};
