import {
    contractWriteActionCypher,
    type ContractWriteAction,
} from '@helpers/contract-write-mode.helpers';
import { termsReferralSnapshotCypher } from '@helpers/consent-referral.helpers';
import { QueryBuilder, BindParam } from 'neogma';
import { neogma } from '@instance';
import type { Transaction } from 'neo4j-driver';
import type { ConsentFlowExternalGrantExpectation } from '@learncard/types';
import { getSentEndorsementRequestIds } from '@learncard/helpers';
import { v4 as uuid } from 'uuid';

import {
    CredentialInstance,
    Credential,
    Boost,
    BoostInstance,
    Role,
    Profile,
    ConsentFlowTransaction,
    AppStoreListing,
} from '@models';
import { flattenObject } from '@helpers/objects.helpers';
import { ProfileType } from 'types/profile';
import { CredentialIssuer, getIssuerOwnerProfile, isAppStoreListingIssuer } from 'types/issuer';
import { clearDidWebCacheForChildProfileManagers } from '@accesslayer/boost/relationships/update';
import { getBoostIdForCredentialInstance } from '@accesslayer/credential/relationships/read';
import { DbTermsType } from 'types/consentflowcontract';
import { TRPCError } from '@trpc/server';
import { runAudienceMutation } from '@accesslayer/consentflowcontract/relationships/recipients';
import {
    referralSelfTestIssuanceAllowed,
    type ReferralSelfTestIssuanceClaim,
} from '@accesslayer/consentflowcontract/referral-self-test-issuance';

export const createSentCredentialRelationship = async (
    issuer: CredentialIssuer,
    to: ProfileType,
    credential: CredentialInstance,
    metadata?: Record<string, unknown>,
    activityId?: string,
    integrationId?: string,
    transaction?: Transaction
): Promise<void> => {
    const properties: Record<string, unknown> = flattenObject({
        to: to.profileId,
        date: new Date().toISOString(),
        ...(metadata ? { metadata } : {}),
        ...(activityId ? { activityId } : {}),
        ...(integrationId ? { integrationId } : {}),
    });
    // Keep the derived keys on the edge as a Neo4j list, outside caller-controlled metadata.
    if (metadata?.type === 'endorsement') {
        properties.endorsementRequestIds = getSentEndorsementRequestIds(metadata);
    }

    // Always write the Profile -> CREDENTIAL_SENT -> Credential edge from the
    // issuer's owner profile. Many existing queries (getBoostRecipients, etc.)
    // match on this specific shape, so maintaining this invariant prevents
    // silent regressions when credentials are issued via alternative issuer
    // types (e.g., AppStoreListing).
    const ownerProfile = getIssuerOwnerProfile(issuer);

    await new QueryBuilder(new BindParam({ params: properties }))
        .match({
            related: [
                {
                    model: Profile,
                    where: { profileId: ownerProfile.profileId },
                    identifier: 'profile',
                },
            ],
        })
        .match({
            related: [
                { model: Credential, where: { id: credential.id }, identifier: 'credential' },
            ],
        })
        .create(
            `(profile)-[r:${Profile.getRelationshipByAlias('credentialSent').name}]->(credential)`
        )
        .set('r = $params')
        .run(transaction);

    // If the issuer is an AppStoreListing, additionally write the
    // AppStoreListing -> CREDENTIAL_SENT -> Credential edge so that
    // listing-scoped queries (getCredentialsByIssuer, getCredentialsSentByListingToProfile)
    // can attribute the credential to the listing without having to traverse
    // the owner profile.
    if (isAppStoreListingIssuer(issuer)) {
        await new QueryBuilder(new BindParam({ params: properties }))
            .match({
                related: [
                    {
                        model: AppStoreListing,
                        where: { listing_id: issuer.listing.listing_id },
                        identifier: 'listing',
                    },
                ],
            })
            .match({
                related: [
                    { model: Credential, where: { id: credential.id }, identifier: 'credential' },
                ],
            })
            .create(
                `(listing)-[r:${
                    AppStoreListing.getRelationshipByAlias('credentialSent').name
                }]->(credential)`
            )
            .set('r = $params')
            .run(transaction);
    }
};

export const createListingSentCredentialRelationship = async (
    listingId: string,
    to: ProfileType,
    credential: CredentialInstance,
    metadata?: Record<string, unknown>,
    activityId?: string,
    integrationId?: string,
    transaction?: Transaction
): Promise<void> => {
    const properties = flattenObject({
        to: to.profileId,
        date: new Date().toISOString(),
        ...(metadata ? { metadata } : {}),
        ...(activityId ? { activityId } : {}),
        ...(integrationId ? { integrationId } : {}),
    });

    await new QueryBuilder(new BindParam({ params: properties }))
        .match({
            related: [
                {
                    model: AppStoreListing,
                    where: { listing_id: listingId },
                    identifier: 'listing',
                },
            ],
        })
        .match({
            related: [
                { model: Credential, where: { id: credential.id }, identifier: 'credential' },
            ],
        })
        .create(
            `(listing)-[r:${
                AppStoreListing.getRelationshipByAlias('credentialSent').name
            }]->(credential)`
        )
        .set('r = $params')
        .run(transaction);
};

export const createReceivedCredentialRelationship = async (
    to: ProfileType,
    from: ProfileType | { listing_id: string },
    credential: CredentialInstance,
    metadata?: Record<string, unknown>,
    transaction?: Transaction
): Promise<void> => {
    const fromId = 'profileId' in from ? from.profileId : from.listing_id;
    const properties = flattenObject({
        from: fromId,
        date: new Date().toISOString(),
        ...(metadata ? { metadata } : {}),
    });
    const sent = Profile.getRelationshipByAlias('credentialSent').name;
    const received = Credential.getRelationshipByAlias('credentialReceived').name;

    // LC-2423: claim and dismiss are mutually exclusive. The dismissed check lives in the same
    // statement as the write, after the credential's write lock (dismissContractSuggestion
    // takes the same lock), so a stale second device cannot claim a dismissed delivery,
    // even concurrently.
    const result = await (transaction ?? neogma.queryRunner).run(
        `MATCH (credential:Credential {id: $credentialId})
         MATCH (profile:Profile {profileId: $profileId})
         SET credential.claimLock = true REMOVE credential.claimLock
         WITH credential, profile
         OPTIONAL MATCH ()-[dismissedDelivery:${sent} {to: $profileId, status: 'dismissed'}]->(credential)
         WITH credential, profile, count(dismissedDelivery) AS dismissedCount
         FOREACH (_ IN CASE WHEN dismissedCount = 0 THEN [1] ELSE [] END |
             CREATE (credential)-[r:${received}]->(profile) SET r = $properties)
         RETURN dismissedCount`,
        { credentialId: credential.id, profileId: to.profileId, properties }
    );

    const { dismissedCount } = (result.records[0]?.toObject() ?? {}) as {
        dismissedCount?: { toNumber?: () => number } | number;
    };
    const dismissed =
        typeof dismissedCount === 'number' ? dismissedCount : (dismissedCount?.toNumber?.() ?? 0);

    if (dismissed > 0) {
        throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Credential was dismissed',
        });
    }
};

export const setDefaultClaimedRole = async (
    profile: ProfileType,
    credential: CredentialInstance,
    transaction?: Transaction
): Promise<void> => {
    await new QueryBuilder()
        .match({
            related: [
                { identifier: 'credential', model: Credential, where: { id: credential.id } },
                {
                    ...Credential.getRelationshipByAlias('instanceOf'),
                    identifier: 'instanceOf',
                    direction: 'out',
                },
                { identifier: 'boost', model: Boost },
                Boost.getRelationshipByAlias('claimRole'),
                { identifier: 'role', model: Role },
            ],
        })
        .with('boost, role')
        .match({ model: Profile, where: { profileId: profile.profileId }, identifier: 'profile' })
        .where(
            `NOT EXISTS { MATCH (profile)-[:${
                Boost.getRelationshipByAlias('hasRole').name
            }]-(boost)}`
        )
        .create({
            related: [
                { identifier: 'profile' },
                `-[:${Boost.getRelationshipByAlias('hasRole').name} { roleId: role.id }]->`,
                { identifier: 'boost' },
            ],
        })
        .run(transaction);

    // An enclosing transaction invalidates caches only after its writes commit.
    if (transaction) return;

    try {
        const boostId = await getBoostIdForCredentialInstance(credential);

        if (boostId) await clearDidWebCacheForChildProfileManagers(boostId);
    } catch (error) {
        console.error('Could not clear did:web cache for accepted boost credential', error);
    }
};

/**
 * Commit delivery and its audit entry under the same lock as access updates.
 * Signing may have awaited an external service; the captured grant is not authority.
 */
export const createContractCredentialRelationships = async ({
    issuer,
    writerProfileId,
    recipient,
    credential,
    boost,
    terms,
    expectedExternalGrant,
    metadata,
    activityId,
    integrationId,
    listingId,
    allowConsumedOneTime = false,
    forceSuggest = false,
    referralSelfTestClaim,
}: {
    issuer: CredentialIssuer;
    writerProfileId: string;
    recipient: ProfileType;
    credential: CredentialInstance;
    boost: BoostInstance;
    terms: DbTermsType;
    expectedExternalGrant?: ConsentFlowExternalGrantExpectation;
    metadata?: Record<string, unknown>;
    activityId?: string;
    integrationId?: string;
    listingId?: string;
    allowConsumedOneTime?: boolean;
    /** The sender asked for a suggestion even where it could write (LC-2423). */
    forceSuggest?: boolean;
    referralSelfTestClaim?: ReferralSelfTestIssuanceClaim;
}): Promise<ContractWriteAction> => {
    const date = new Date().toISOString();
    const owner = getIssuerOwnerProfile(issuer);
    const listingIds = [
        ...new Set([
            ...(isAppStoreListingIssuer(issuer) ? [issuer.listing.listing_id] : []),
            ...(listingId ? [listingId] : []),
        ]),
    ];
    // Commit the test receipt with the suggestion, even if the response to the sender is lost.
    const testClaimCheck = referralSelfTestClaim
        ? `MATCH (attempt:ReferralSelfTestIssuance {id: $testId, ownerToken: $testOwnerToken, credentialId: $credentialId})
           WHERE attempt.completedAt IS NULL AND $forceSuggest AND boost.status = 'LIVE'
             AND boost.id = $testBinding.boostId AND issuer.profileId = $testBinding.issuerId
             AND ${referralSelfTestIssuanceAllowed}`
        : '';
    const result = await runAudienceMutation(
        new QueryBuilder(
            new BindParam({
                termsId: terms.id,
                expectedVersion: terms.consentedVersion,
                expectedExternalRevision: expectedExternalGrant?.revision ?? null,
                expectedExternalHash: expectedExternalGrant?.hash ?? null,
                issuerId: owner.profileId,
                writerProfileId,
                recipientId: recipient.profileId,
                credentialId: credential.id,
                boostId: boost.id,
                listingIds,
                allowConsumedOneTime,
                forceSuggest,
                ...(referralSelfTestClaim && {
                    testId: referralSelfTestClaim.id,
                    testOwnerToken: referralSelfTestClaim.ownerToken,
                    testBinding: referralSelfTestClaim.binding,
                }),
                sent: flattenObject({
                    to: recipient.profileId,
                    date,
                    ...(metadata ? { metadata } : {}),
                    ...(activityId ? { activityId } : {}),
                    ...(integrationId ? { integrationId } : {}),
                }),
                transactionId: uuid(),
                date,
            })
        ).raw(`
                MATCH (terms:ConsentFlowTerms {id:$termsId})-[:CONSENTS_TO]->(contract:ConsentFlowContract)
                SET contract.audienceLock = coalesce(contract.audienceLock, 0) + 1
                WITH terms, contract
                WHERE coalesce(contract.status, 'active') <> 'retired'
                  AND contract.currentVersion = $expectedVersion
                  AND terms.consentedVersion = $expectedVersion
                  AND (terms.status = 'live' OR
                    ($allowConsumedOneTime AND terms.status = 'consumed' AND terms.oneTime = true))
                  AND (terms.expiresAt IS NULL OR trim(terms.expiresAt) = '' OR datetime(terms.expiresAt) > datetime.realtime())
                  AND (contract.expiresAt IS NULL OR trim(contract.expiresAt) = '' OR datetime(contract.expiresAt) > datetime.realtime())
                  AND NOT $writerProfileId IN coalesce(terms['terms.deniedWriters'], [])
                  AND EXISTS { MATCH (contract)-[:CREATED_BY|CAN_WRITE]->(:Profile {profileId:$writerProfileId}) }
                  AND EXISTS { MATCH (:Profile {profileId:$recipientId})-[:CREATED_BY]->(terms) }
                WITH terms, contract,
                    ($expectedExternalRevision IS NULL OR coalesce(
                        terms['terms.externalGrant.revision'] = $expectedExternalRevision
                        AND terms['terms.externalGrant.hash'] = $expectedExternalHash,
                        false)) AS externalGrantMatches
                CALL {
                    WITH terms, contract, externalGrantMatches
                    WITH terms, contract WHERE NOT externalGrantMatches
                    RETURN null AS id, null AS action, true AS externalGrantMismatch
                    UNION
                    WITH terms, contract, externalGrantMatches
                    WITH terms, contract WHERE externalGrantMatches
                MATCH (credential:Credential {id:$credentialId}), (boost:Boost {id:$boostId}),
                    (issuer:Profile {profileId:$issuerId})
                WHERE boost.category IS NULL OR terms['terms.write.credentials.categories.' + boost.category] = true
                ${testClaimCheck}
                OPTIONAL MATCH (listing:AppStoreListing) WHERE listing.listing_id IN $listingIds
                WITH terms, contract, credential, boost, issuer, collect(DISTINCT listing) AS listings${referralSelfTestClaim ? ', attempt' : ''}
                WHERE size(listings) = size($listingIds)
                CREATE (credential)-[:${Credential.getRelationshipByAlias('instanceOf').name}]->(boost)
                CREATE (issuer)-[sent:${Profile.getRelationshipByAlias('credentialSent').name}]->(credential)
                SET sent = $sent
                FOREACH (listing IN listings |
                    CREATE (listing)-[delivery:CREDENTIAL_SENT]->(credential)
                    SET delivery = $sent)
                CREATE (transaction:ConsentFlowTransaction {id:$transactionId, action:${contractWriteActionCypher()}, date:$date, boostId:$boostId})
                    -[:${ConsentFlowTransaction.getRelationshipByAlias('isFor').name}]->(terms)
                FOREACH (_ IN CASE WHEN $expectedExternalRevision IS NULL THEN [] ELSE [1] END |
                    SET transaction.consentMutationVersion = coalesce(terms.mutationVersion, 0),
                        transaction.externalGrantRevision = terms['terms.externalGrant.revision'],
                        transaction.externalGrantHash = terms['terms.externalGrant.hash'])
                ${termsReferralSnapshotCypher()}
                CREATE (credential)-[:${Credential.getRelationshipByAlias('issuedViaTransaction').name} {date:$date}]->(transaction)
                ${
                    referralSelfTestClaim
                        ? `CREATE (attempt)-[:ISSUED_TEST_OUTCOME]->(credential)
                           CREATE (attempt)-[:TESTED_TERMS]->(terms)
                           SET attempt.completedAt = timestamp()`
                        : ''
                }
                    RETURN transaction.id AS id, transaction.action AS action, false AS externalGrantMismatch
                }
                RETURN id, action, externalGrantMismatch
            `)
    );
    if (result.records[0]?.get('externalGrantMismatch')) {
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'External grant revision or hash does not match the expected grant',
        });
    }
    if (!result.records.length) {
        throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'User has not yet approved the latest version of this contract',
        });
    }
    return result.records[0]!.get('action') as ContractWriteAction;
};
