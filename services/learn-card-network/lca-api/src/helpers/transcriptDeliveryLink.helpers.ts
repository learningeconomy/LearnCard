import { getDidWeb } from '@learncard/helpers';
import type { LCNNotification } from '@learncard/types';

import { getTranscriptIssuersForProfile } from '@helpers/classlink.config';
import { getAccountDids } from '@helpers/classlinkContext.helpers';
import {
    findLatestTranscriptRequests,
    linkTranscriptRequestDelivery,
} from '../models/TranscriptRequest';
import { findUserKeyByDid } from '../models/UserKey';

/**
 * Clock-skew allowance between lca-api's `requestedAt` and the network's `sent` time. Both
 * are server clocks; this matches the app's `DELIVERY_SKEW_MS`.
 */
export const TRANSCRIPT_DELIVERY_SKEW_MS = 5 * 60_000;

export type TranscriptDeliveryLinkOutcome =
    | 'linked'
    | 'not_transcript_issuer'
    | 'unauthenticated'
    | 'ambiguous_delivery'
    | 'no_open_request'
    | 'failed';

/** The network domain of a service-root caller DID (`did:web:<domain>`), if it is one. */
const getServiceDomain = (callerDid: string | undefined): string | undefined =>
    /^did:web:([^:]+)$/.exec(callerDid ?? '')?.[1];

const log = (outcome: TranscriptDeliveryLinkOutcome): void => {
    // Fixed event and outcome only: never a DID, profile ID, credential URI or request ID.
    if (outcome === 'linked') console.info('transcripts.delivery.linked');
    else if (outcome === 'failed') console.warn('transcripts.delivery.link_failed');
    else if (outcome !== 'not_transcript_issuer')
        console.info('transcripts.delivery.not_linked', { reason: outcome });
};

/** The authenticated caller of the notification webhook. */
export type TranscriptDeliveryCaller = { did?: string; isHolderVerified?: boolean } | undefined;

const linkDelivery = async (
    notification: LCNNotification,
    caller: TranscriptDeliveryCaller
): Promise<TranscriptDeliveryLinkOutcome> => {
    const { from, to } = notification;
    if (typeof from === 'string' || !from.profileId) return 'not_transcript_issuer';
    const issuers = getTranscriptIssuersForProfile(from.profileId);
    if (issuers.length === 0) return 'not_transcript_issuer';

    // Only facts the network authenticated: the caller signed as the network's service root
    // (an unverified VP holder could otherwise claim the root and lock a request to a bogus
    // URI), and the sender and recipient are profiles in that same network.
    const serviceDomain = getServiceDomain(caller?.did);
    if (
        !caller?.isHolderVerified ||
        !serviceDomain ||
        from.did !== getDidWeb(serviceDomain, from.profileId) ||
        !to.profileId ||
        to.did !== getDidWeb(serviceDomain, to.profileId)
    )
        return 'unauthenticated';

    const uris = notification.data?.vcUris ?? [];
    // The network's own `sent` time is required: lca-api's clock would always pass the
    // timing check below, and `deliveredAt` is documented as the network's time.
    if (!notification.sent) return 'ambiguous_delivery';
    const deliveredAt = new Date(notification.sent);
    if (uris.length !== 1 || !uris[0] || !Number.isFinite(deliveredAt.getTime()))
        return 'ambiguous_delivery';
    const deliveredCredentialUri = uris[0];

    // The recipient's account owns requests made as its profile DID or recorded under any of
    // its account DIDs. A Firebase uid is never used: nothing here authenticates one.
    const userKey = await findUserKeyByDid(to.did);
    const owner = {
        firebaseUids: [],
        dids: [to.did, ...(userKey ? getAccountDids(userKey) : [])],
    };

    for (const { issuer, states } of issuers) {
        const [latest] = await findLatestTranscriptRequests(owner, states);
        if (
            !latest ||
            latest.status !== 'requested' ||
            latest.receivedAt ||
            latest.deliveredCredentialUri ||
            (latest.issuerKey && latest.issuerKey !== issuer.key) ||
            deliveredAt.getTime() < latest.requestedAt.getTime() - TRANSCRIPT_DELIVERY_SKEW_MS
        )
            continue;
        const linked = await linkTranscriptRequestDelivery(latest.jti, {
            deliveredAt,
            deliveredCredentialUri,
            skewMs: TRANSCRIPT_DELIVERY_SKEW_MS,
        });
        if (linked) return 'linked';
    }
    return 'no_open_request';
};

/**
 * Links a `CREDENTIAL_RECEIVED` delivery from a configured transcript issuer's network
 * profile to the recipient account's outstanding transcript request, recording
 * `deliveredAt` (the network's `sent` time) and `deliveredCredentialUri` on it.
 *
 * Matching uses only what the network authenticated, never the credential's own fields:
 *
 * - the caller signed as the network's service root (`isHolderVerified`);
 * - the sender profile is a configured transcript issuer's `profileId`;
 * - the recipient is the account that owns the request (same DID ownership as the routes);
 * - the request is the newest one for a state served by that issuer, still `requested`,
 *   not received and not linked, made for that issuer when it recorded one;
 * - the network's `sent` time is present and at or after
 *   `requestedAt - TRANSCRIPT_DELIVERY_SKEW_MS`.
 *
 * The app still checks the credential itself (issuer DID, type, subject, verification)
 * before claiming it. Never throws: notification ingest must not fail because of this.
 */
export const linkTranscriptDelivery = async (
    notification: LCNNotification,
    caller: TranscriptDeliveryCaller
): Promise<TranscriptDeliveryLinkOutcome> => {
    if (notification.type !== 'CREDENTIAL_RECEIVED') return 'not_transcript_issuer';
    let outcome: TranscriptDeliveryLinkOutcome;
    try {
        outcome = await linkDelivery(notification, caller);
    } catch {
        // The caught error may carry query filters (DIDs); never log it.
        outcome = 'failed';
    }
    log(outcome);
    return outcome;
};
