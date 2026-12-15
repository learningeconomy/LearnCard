import { getAuthGrantById, isAuthGrantAssociatedWithProfile } from '@accesslayer/auth-grant/read';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import { environment, getRecognitionOAuthRuntimeEnvironment } from '@environment';

import { isRecognitionControllerDid } from './approvalPolicy';
import {
    getRecognitionSessionDesignScope,
    RECOGNITION_SESSION_DESIGN_GRANT_PREFIX,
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

/** The server verifies the provider and learner against a single live, owner-minted grant. */
export const readSessionDesignGrant = async (grantId: string) => {
    if (grantId !== getConfiguredSessionDesignGrantId()) return;

    const {
        RECOGNITION_PILOT_SESSION_ORGANIZATION_PROFILE_ID: providerProfileId,
        RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID: recipientProfileId,
    } = getRecognitionOAuthRuntimeEnvironment();
    const recipientDid = environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID;
    if (!providerProfileId || !recipientProfileId || !recipientDid) return;

    const [grant, associated, provider, recipient] = await Promise.all([
        getAuthGrantById(grantId),
        isAuthGrantAssociatedWithProfile(grantId, providerProfileId),
        getProfileByProfileId(providerProfileId),
        getProfileByProfileId(recipientProfileId),
    ]);
    if (
        !associated ||
        !provider?.isServiceProfile ||
        (provider.type !== undefined && provider.type !== 'organization') ||
        !isRecognitionControllerDid(provider.did) ||
        recipient?.did !== recipientDid ||
        !isRecognitionControllerDid(recipientDid) ||
        grant?.status !== 'active' ||
        grant.actAs ||
        !grant.challenge.startsWith(RECOGNITION_SESSION_DESIGN_GRANT_PREFIX) ||
        (grant.expiresAt && !(Date.parse(grant.expiresAt) > Date.now()))
    )
        return;

    const scope = getRecognitionSessionDesignScope(grant.scope);
    if (scope?.recipientProfileId !== recipientProfileId) return;
    return { id: grantId, provider, recipient, weeklyLimit: scope.weeklyLimit, scope: grant.scope };
};

export type RecognitionSessionDesignGrant = NonNullable<
    Awaited<ReturnType<typeof readSessionDesignGrant>>
>;
