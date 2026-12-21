import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { localUsersProfileId } from '@accesslayer/profile/read';
import { environment } from '@environment';

/** Public local did:web aliases follow the handle, so use the stored controller for approval. */
export const isRecognitionControllerDid = (did: string): boolean =>
    did.startsWith('did:') && !localUsersProfileId(did);

const controllerDid = z.string().refine(isRecognitionControllerDid);
const delegatesValidator = z.record(controllerDid, controllerDid);

/** Both the issuer and its one named delegate are configured by stored controller DID. */
export const getRecognitionApprovalDelegate = (issuerDid: string): string | undefined => {
    try {
        const delegates = delegatesValidator.parse(
            JSON.parse(environment.RECOGNITION_APPROVAL_DELEGATES ?? '{}')
        );
        return Object.hasOwn(delegates, issuerDid) ? delegates[issuerDid] : undefined;
    } catch {
        throw new TRPCError({
            code: 'SERVICE_UNAVAILABLE',
            message: 'Recognition approval is unavailable.',
        });
    }
};
