import type { TenantBranding } from '@learncard/email-templates';
import { TRPCError } from '@trpc/server';
import { UnsignedVC, VC, JWE, LCNNotificationTypeEnumValidator } from '@learncard/types';

import { storeCredential } from '@accesslayer/credential/create';
import { neogma } from '@instance';
import type { IssuedCredential } from 'types/credential';
import {
    createReceivedCredentialRelationship,
    createSentCredentialRelationship,
    setDefaultClaimedRole,
} from '@accesslayer/credential/relationships/create';
import {
    getCredentialSentToProfile,
    getCredentialReceivedByProfile,
    getBoostIdForCredentialInstance,
} from '@accesslayer/credential/relationships/read';
import { getOwnerProfileForListing } from '@accesslayer/app-store-listing/relationships/read';
import { constructUri, getDomainFromUri, getUriParts } from './uri.helpers';
import { addNotificationToQueue } from './notifications.helpers';
import { getNotificationMessage } from './notificationMessages';
import { resolveRecipientLocale } from './getRecipientLocale.helpers';
import { logCredentialClaimed } from './activity.helpers';
import { ProfileType } from 'types/profile';
import { AppStoreListingType } from 'types/app-store-listing';
import { processClaimHooks } from './claim-hooks.helpers';
import { ensureConnectionsForCredentialAcceptance } from './connection.helpers';
import { handleConnectionPromptsForCredentialClaim } from './connectionPrompt.helpers';
import { activateCredentialRefreshForAcceptedCredential } from '@accesslayer/credential-refresh';
import { deliverPendingCredentialRefreshNotificationForAcceptedCredential } from './credential-refresh.helpers';

const isProfileType = (source: ProfileType | AppStoreListingType): source is ProfileType => {
    return 'profileId' in source;
};

export const getCredentialUri = (id: string, domain: string): string =>
    constructUri('credential', id, domain);

export const sendCredential = async (
    from: ProfileType,
    to: ProfileType,
    credential: VC | UnsignedVC | JWE | IssuedCredential,
    domain: string,
    metadata?: Record<string, unknown> | undefined,
    activityId?: string,
    integrationId?: string,
    /** Local profile that owns any local status lists; defaults to the sender. */
    statusOwnerProfileId: string = from.profileId
): Promise<string> => {
    const credentialInstance = await neogma.getTransaction(null, async tx => {
        const instance = await storeCredential(credential, tx, statusOwnerProfileId, {
            lenient: true,
        });
        await createSentCredentialRelationship(
            { type: 'profile', profile: from },
            to,
            instance,
            metadata,
            activityId,
            integrationId,
            tx
        );
        return instance;
    });

    const uri = getCredentialUri(credentialInstance.id, domain);

    const isEndorsement = metadata?.type === 'endorsement';

    const message = getNotificationMessage(
        isEndorsement ? 'endorsementReceived' : 'credentialReceived',
        resolveRecipientLocale(to),
        { from: from.displayName }
    );

    await addNotificationToQueue({
        type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
        to,
        from,
        message,
        data: {
            vcUris: [uri],
            ...(metadata ? { metadata } : {}),
        },
    });

    return uri;
};

export const acceptCredential = async (
    profile: ProfileType,
    uri: string,
    options: { skipNotification?: boolean; metadata?: Record<string, unknown> } = {
        skipNotification: false,
    },
    branding?: Partial<TenantBranding>
): Promise<boolean> => {
    const { id, type } = getUriParts(uri);

    if (type !== 'credential') {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Not a credential URI' });
    }

    const pendingVc = await getCredentialSentToProfile(id, profile);

    if (!pendingVc) {
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Pending Credential not found',
        });
    }

    if (pendingVc.relationship.status === 'revoked') {
        throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Credential has been revoked',
        });
    }

    if (pendingVc.relationship.status === 'suspended') {
        throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Credential is suspended',
        });
    }
    // A dismissed suggestion stays dismissed. An already-received credential never reaches
    // this status, so retried acceptance of a claimed credential still succeeds.
    if (pendingVc.relationship.status === 'dismissed') {
        throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Credential was dismissed',
        });
    }
    // Acceptance is idempotent so clients can safely recover after a completed
    // request whose response was interrupted or whose local follow-up failed.
    const alreadyReceived = Boolean(await getCredentialReceivedByProfile(id, profile));

    // LC-2423: a dismissed delivery can no longer be claimed (an already-accepted one is
    // never dismissed, so retries keep working). createReceivedCredentialRelationship
    // enforces the same rule atomically at the write.
    if (!alreadyReceived && pendingVc.relationship.status === 'dismissed') {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Credential has been dismissed' });
    }

    if (!alreadyReceived) {
        await createReceivedCredentialRelationship(
            profile,
            pendingVc.source,
            pendingVc.target,
            pendingVc.relationship.metadata
        );

        await processClaimHooks(profile, pendingVc.target);

        await setDefaultClaimedRole(profile, pendingVc.target);
    }

    // Managed credential refresh coupling (LC-2117/LC-2135): acceptance activates a
    // matching `awaiting_claim` aggregate. Idempotent and best-effort — a failed write
    // must not break acceptance (dual-write safety); the holder refresh endpoint
    // lazily reconciles from the canonical CREDENTIAL_RECEIVED relationship.
    try {
        await activateCredentialRefreshForAcceptedCredential(
            pendingVc.target.id,
            profile.profileId
        );
    } catch (error) {
        console.error(
            'Credential Helpers - Failed to activate credential refresh on acceptance:',
            error
        );
    }

    // Automatic connection batches can partially commit because every target pair owns an
    // independent transaction. Re-run this idempotent reconciliation even after the credential is
    // already received, while retaining an error until new-acceptance-only side effects finish.
    let automaticConnectionFailed = false;
    let automaticConnectionError: unknown;
    try {
        await ensureConnectionsForCredentialAcceptance(profile, pendingVc.target.id);
    } catch (error) {
        automaticConnectionFailed = true;
        automaticConnectionError = error;
    }

    const sourceProfile = isProfileType(pendingVc.source)
        ? pendingVc.source
        : await getOwnerProfileForListing(pendingVc.source.listing_id);

    if (!sourceProfile) {
        throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Could not determine credential issuer',
        });
    }

    try {
        await deliverPendingCredentialRefreshNotificationForAcceptedCredential({
            credentialNodeId: pendingVc.target.id,
            issuerProfile: sourceProfile,
            holderProfile: profile,
            branding,
        });
    } catch (error) {
        console.error(
            'Credential Helpers - Failed to deliver pending credential refresh notification:',
            error
        );
    }

    if (!alreadyReceived) {
        const originalActivityId = pendingVc.relationship.activityId;
        const integrationId = pendingVc.relationship.integrationId;

        const boostId = await getBoostIdForCredentialInstance(pendingVc.target);
        const boostUri = boostId
            ? constructUri('boost', boostId, getDomainFromUri(uri))
            : undefined;

        await logCredentialClaimed({
            activityId: originalActivityId,
            actorProfileId: sourceProfile.profileId,
            recipientType: 'profile',
            recipientIdentifier: profile.profileId,
            recipientProfileId: profile.profileId,
            credentialUri: uri,
            boostUri,
            integrationId,
            source: 'claim',
            metadata: options?.metadata,
        });
    }

    const promptResult = isProfileType(pendingVc.source)
        ? await handleConnectionPromptsForCredentialClaim({
              claimer: profile,
              sender: sourceProfile,
              triggerId: `credential:${id}`,
              vcUris: [uri],
              metadata: options.metadata,
          })
        : {};

    const shouldSendLegacyNotification =
        !options?.skipNotification &&
        !alreadyReceived &&
        (!promptResult.senderPrompt?.isNew || promptResult.senderNotificationFailed);

    if (shouldSendLegacyNotification) {
        const legacyNotificationMetadata = options.metadata
            ? Object.fromEntries(
                  Object.entries(options.metadata).filter(([key]) => key !== 'connectionPrompt')
              )
            : undefined;

        try {
            await addNotificationToQueue({
                type: LCNNotificationTypeEnumValidator.enum.BOOST_ACCEPTED,
                to: sourceProfile,
                from: profile,
                message: getNotificationMessage(
                    'boostAccepted',
                    resolveRecipientLocale(sourceProfile),
                    {
                        name: profile.displayName,
                    }
                ),
                data: {
                    vcUris: [uri],
                    ...(legacyNotificationMetadata ? { metadata: legacyNotificationMetadata } : {}),
                },
            });
        } catch (error) {
            console.error('Failed to enqueue legacy credential claim notification', {
                claimerProfileId: profile.profileId,
                senderProfileId: sourceProfile.profileId,
                credentialId: id,
                credentialUri: uri,
                error,
            });
        }
    }

    if (automaticConnectionFailed) throw automaticConnectionError;

    return true;
};
