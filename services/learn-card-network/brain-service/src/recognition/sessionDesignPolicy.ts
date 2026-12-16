import { getAuthGrantById, isAuthGrantAssociatedWithProfile } from '@accesslayer/auth-grant/read';
import { getProfileByDid, getProfileByProfileId } from '@accesslayer/profile/read';
import { environment, getRecognitionOAuthRuntimeEnvironment } from '@environment';
import type { ProfileType } from 'types/profile';

import { isRecognitionControllerDid } from './approvalPolicy';
import {
    getRecognitionSessionDesignScope,
    getStagingOptInSessionDesignScope,
    RECOGNITION_SESSION_DESIGN_GRANT_PREFIX,
    RECOGNITION_STAGING_OPT_IN_SESSION_DESIGN_GRANT_PREFIX,
} from './grants';

export const isSessionDesignEnvironment = (): boolean => {
    const local =
        !environment.LAMBDA_STAGE &&
        /^(localhost|127\.0\.0\.1)(%3A\d+)?$/iu.test(environment.DOMAIN_NAME ?? '');
    return (
        environment.LAMBDA_STAGE !== 'production' &&
        (environment.DOMAIN_NAME === 'staging.network.learncard.com' || local)
    );
};

export const getConfiguredSessionDesignGrantId = (): string | undefined => {
    const grantId = environment.RECOGNITION_SESSION_DESIGN_GRANT_ID;
    if (
        !grantId ||
        !isSessionDesignEnvironment() ||
        grantId === environment.RECOGNITION_SESSION_AWARD_GRANT_ID ||
        grantId === environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID ||
        grantId === environment.RECOGNITION_NOTIFICATION_GRANT_ID
    )
        return;
    return grantId;
};

type SessionDesignGrantBinding = {
    id: string;
    provider: ProfileType;
    recipient: ProfileType;
    weeklyLimit: number;
    scope: string;
};

export type RecognitionSessionDesignGrant = SessionDesignGrantBinding &
    ({ mode: 'fixed' } | { mode: 'staging-opt-in'; providerWeeklyLimit: number });

/** A staging opt-in grant only accepts the controller DID verified by Recognition OAuth. */
export const readSessionDesignGrant = async (
    grantId: string,
    learnerDid?: string
): Promise<RecognitionSessionDesignGrant | undefined> => {
    if (grantId !== getConfiguredSessionDesignGrantId()) return;

    const {
        RECOGNITION_PILOT_SESSION_ORGANIZATION_PROFILE_ID: providerProfileId,
        RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID: fixedRecipientProfileId,
    } = getRecognitionOAuthRuntimeEnvironment();
    const recipientDid = learnerDid ?? environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID;
    if (!providerProfileId || !recipientDid || !isRecognitionControllerDid(recipientDid)) return;
    if (learnerDid === undefined && !fixedRecipientProfileId) return;

    const [grant, associated, provider, recipient] = await Promise.all([
        getAuthGrantById(grantId),
        isAuthGrantAssociatedWithProfile(grantId, providerProfileId),
        getProfileByProfileId(providerProfileId),
        learnerDid !== undefined
            ? getProfileByDid(learnerDid)
            : fixedRecipientProfileId
              ? getProfileByProfileId(fixedRecipientProfileId)
              : undefined,
    ]);
    if (
        !associated ||
        !provider?.isServiceProfile ||
        (provider.type !== undefined && provider.type !== 'organization') ||
        !isRecognitionControllerDid(provider.did) ||
        recipient?.did !== recipientDid ||
        grant?.status !== 'active' ||
        grant.actAs ||
        (grant.expiresAt && !(Date.parse(grant.expiresAt) > Date.now()))
    )
        return;

    const binding = { id: grantId, provider, recipient, scope: grant.scope };
    if (learnerDid !== undefined) {
        const scope = getStagingOptInSessionDesignScope(grant.scope);
        if (
            !scope ||
            !grant.challenge.startsWith(RECOGNITION_STAGING_OPT_IN_SESSION_DESIGN_GRANT_PREFIX) ||
            recipient.isServiceProfile ||
            recipient.profileId === provider.profileId
        )
            return;
        return { ...binding, ...scope, mode: 'staging-opt-in' };
    }

    const scope = getRecognitionSessionDesignScope(grant.scope);
    if (
        !scope ||
        !grant.challenge.startsWith(RECOGNITION_SESSION_DESIGN_GRANT_PREFIX) ||
        scope.recipientProfileId !== fixedRecipientProfileId ||
        recipient.profileId !== fixedRecipientProfileId
    )
        return;
    return { ...binding, weeklyLimit: scope.weeklyLimit, mode: 'fixed' };
};
