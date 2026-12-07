import { QueryBuilder, BindParam } from 'neogma';
import type { Transaction } from 'neo4j-driver';
import { InboxCredential } from '@models';
import { InboxCredentialType } from '@learncard/types';
import { flattenObject, inflateObject } from '@helpers/objects.helpers';
import {
    InboxDelivery,
    INBOX_DELIVERY_RETENTION_DAYS,
    INBOX_MAINTENANCE_BATCH_SIZE,
} from 'types/inbox-delivery';

export const updateInboxCredential = async (
    id: string,
    updates: Partial<Omit<InboxCredentialType, 'id' | 'createdAt' | 'credential' | 'refresh'>>
): Promise<InboxCredentialType | null> => {
    const result = await new QueryBuilder(new BindParam({ id, updates: flattenObject(updates) }))
        .match({ model: InboxCredential, identifier: 'inboxCredential' })
        .where('inboxCredential.id = $id')
        .set('inboxCredential += $updates')
        .return('inboxCredential')
        .limit(1)
        .run();

    const inboxCredential = result.records[0]?.get('inboxCredential').properties;

    if (!inboxCredential) return null;

    return inflateObject<InboxCredentialType>(inboxCredential as any);
};

/**
 * Whether the grant a delegate's pending `inboxCredential` was admitted under still allows it,
 * read in the statement that uses it: the grant with the recorded id, still linked to an owner
 * profile, still active, inside its validity window, and held by the same delegate key. Found by
 * id, as `getDelegateAuthGrantById` finds it, so a change of the owner's profile ID does not
 * matter here.
 */
const DELEGATE_GRANT_STILL_HOLDS = `EXISTS {
    MATCH (:Profile)-[:AUTHORIZES_DELEGATE_GRANT]->(grant:DelegateAuthGrant { id: inboxCredential.delegateGrantId })
    WHERE grant.status = "active" AND grant.delegateDid = inboxCredential.delegateDid
        AND datetime(grant.createdAt) <= datetime() AND datetime() < datetime(grant.expiresAt)
}`;

/** Atomically completes an eligible claim and removes its sensitive payload. */
export const finalizeAndWipeInboxCredential = async (
    id: string,
    delivery: InboxDelivery,
    { isAccepted = true }: { isAccepted?: boolean } = {},
    transaction?: Transaction
): Promise<InboxCredentialType | null> => {
    const result = await new QueryBuilder(
        new BindParam({
            id,
            isAccepted,
            finalizedAt: new Date().toISOString(),
            deliveryCredential: JSON.stringify(delivery.credential),
            deliveryRecipientDid: delivery.recipientDid,
            deliveryExpiresAt: new Date(
                Date.now() + INBOX_DELIVERY_RETENTION_DAYS * 86400000
            ).toISOString(),
        })
    )
        .match({ model: InboxCredential, identifier: 'inboxCredential' })
        .where('inboxCredential.id = $id')
        // The write acquires a Neo4j node lock that is held until this transaction commits,
        // even though the temporary property is removed before persisting the final state.
        // Rechecking eligibility after the lock guarantees that only one finalizer succeeds.
        .set('inboxCredential._escrowLock = true')
        .remove('inboxCredential._escrowLock')
        .with('inboxCredential')
        // A delegate's credential is finalized only while its grant, read in this transaction,
        // still holds: a revocation committed while the claim was signing stops the delivery.
        // A credential no delegate asked for has no grant and is unaffected.
        // `evaluateDelegateAuthGrant` decided the full policy before signing. This re-checks
        // only what can change after that: status (only revoke writes it), the validity
        // window and the delegate key. Keep the two in step.
        .where(
            `inboxCredential.currentStatus = "PENDING" AND datetime(inboxCredential.expiresAt) > datetime()
            AND (inboxCredential.delegateGrantId IS NULL OR ${DELEGATE_GRANT_STILL_HOLDS})`
        )
        .set(
            'inboxCredential.currentStatus = "ISSUED", inboxCredential.isAccepted = $isAccepted, inboxCredential.finalizedAt = $finalizedAt, inboxCredential.credential = null, inboxCredential.credentialName = null, inboxCredential.achievementType = null'
        )
        .set(
            'inboxCredential.deliveryCredential = $deliveryCredential, inboxCredential.deliveryRecipientDid = $deliveryRecipientDid, inboxCredential.deliveryExpiresAt = $deliveryExpiresAt'
        )
        .return('inboxCredential')
        .limit(1)
        .run(transaction);

    const inboxCredential = result.records[0]?.get('inboxCredential')?.properties;
    return inboxCredential
        ? inflateObject<InboxCredentialType>(inboxCredential as InboxCredentialType)
        : null;
};

/**
 * Ends a claim refused before signing: under the same lock and re-check as finalization, only a
 * credential that is still `PENDING` becomes `EXPIRED`, and its stored content is wiped in the
 * same statement. Returns null when another claim or expiry already ended it; nothing changes.
 */
export const expireRefusedPendingInboxCredential = async (
    id: string
): Promise<InboxCredentialType | null> => {
    const result = await new QueryBuilder(
        new BindParam({ id, expiredAt: new Date().toISOString() })
    )
        .match({ model: InboxCredential, identifier: 'inboxCredential' })
        .where('inboxCredential.id = $id')
        .set('inboxCredential._escrowLock = true')
        .remove('inboxCredential._escrowLock')
        .with('inboxCredential')
        .where('inboxCredential.currentStatus = "PENDING"')
        .set(
            'inboxCredential.currentStatus = "EXPIRED", inboxCredential.expiredAt = $expiredAt, inboxCredential.credential = null, inboxCredential.credentialName = null, inboxCredential.achievementType = null'
        )
        .return('inboxCredential')
        .limit(1)
        .run();

    const inboxCredential = result.records[0]?.get('inboxCredential')?.properties;
    return inboxCredential
        ? inflateObject<InboxCredentialType>(inboxCredential as InboxCredentialType)
        : null;
};

export const expireInboxCredentials = async (
    limit = INBOX_MAINTENANCE_BATCH_SIZE
): Promise<number> => {
    const result = await new QueryBuilder(new BindParam({ expiredAt: new Date().toISOString() }))
        .match({ model: InboxCredential, identifier: 'inboxCredential' })
        .where(
            'inboxCredential.currentStatus = "PENDING" AND datetime(inboxCredential.expiresAt) <= datetime()'
        )
        .with('inboxCredential')
        .orderBy('inboxCredential.expiresAt, inboxCredential.id')
        .limit(limit)
        // As with claim finalization, serialize state changes on the inbox node before
        // re-evaluating expiry eligibility.
        .set('inboxCredential._escrowLock = true')
        .remove('inboxCredential._escrowLock')
        .with('inboxCredential')
        .where(
            'inboxCredential.currentStatus = "PENDING" AND datetime(inboxCredential.expiresAt) <= datetime()'
        )
        .set(
            'inboxCredential.currentStatus = "EXPIRED", inboxCredential.expiredAt = $expiredAt, inboxCredential.credential = null, inboxCredential.credentialName = null, inboxCredential.achievementType = null'
        )
        .return('count(inboxCredential) as expiredCount')
        .run();

    const expiredCount = result.records[0]?.get('expiredCount');
    return expiredCount?.toNumber() ?? 0;
};

/** Removes expired holder-only recovery copies, preserving the issuer's audit record.
 * Delivery timestamps are canonical UTC ISO strings; direct comparison permits an index range seek.
 */
export const wipeExpiredInboxDeliveries = async (
    limit = INBOX_MAINTENANCE_BATCH_SIZE
): Promise<number> => {
    const result = await new QueryBuilder(new BindParam({ now: new Date().toISOString() }))
        .match({ model: InboxCredential, identifier: 'ic' })
        .where('ic.deliveryCredential IS NOT NULL AND ic.deliveryExpiresAt <= $now')
        .with('ic')
        .orderBy('ic.deliveryExpiresAt, ic.id')
        .limit(limit)
        .remove('ic.deliveryCredential, ic.deliveryRecipientDid, ic.deliveryExpiresAt')
        .return('count(ic) AS wiped')
        .run();
    return result.records[0]?.get('wiped')?.toNumber() ?? 0;
};
