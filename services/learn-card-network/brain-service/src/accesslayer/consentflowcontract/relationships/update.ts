import { v4 as uuid } from 'uuid';
import { getConsentFlowContractVersionRecord } from '@accesslayer/consentflowcontract/versions';
import { termsReferralSnapshotCypher } from '@helpers/consent-referral.helpers';
import { appendConsentEvent, tryDispatchContractEvent } from '@helpers/contract-events.helpers';
import { QueryBuilder, BindParam } from 'neogma';
import { TRPCError } from '@trpc/server';
import {
    MAX_REFERRAL_OUTCOMES,
    ConsentFlowTerms as ConsentFlowTermsType,
    ConsentFlowTransaction as ConsentFlowTransactionType,
    ConsentFlowGuardianApproval,
    LCNProfile,
    VC,
    UnsignedVC,
} from '@learncard/types';
import { ConsentFlowTerms, ConsentFlowTransaction, ConsentFlowContract } from '@models';
import { neogma } from '@instance';
import { flattenObject, inflateObject } from '@helpers/objects.helpers';
import { computeNextShareUntil } from '@helpers/consent-share-until.helpers';
import { DbContractType, DbTermsType, DbTermsValidator } from 'types/consentflowcontract';
import { getBoostUri, sendBoost, stampIssuanceDate } from '@helpers/boost.helpers';
import { setCredentialSubjectIds } from '@helpers/credentialSubject.helpers';
import { getDidWeb } from '@helpers/did.helpers';
import { getSigningAuthorityForUserByName } from '@accesslayer/signing-authority/relationships/read';
import { issueCredentialWithSigningAuthority } from '@helpers/signingAuthority.helpers';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import { injectObv3AlignmentsIntoCredentialForBoost } from '@services/skills-provider/inject';
import { removeRequestedForRelationship } from './delete';
import { parkEmailRequestCypher } from '@helpers/contract-request-visibility.helpers';
import { storedContractRequestTimes } from '@helpers/contract-request-cap.helpers';
import {
    lockContractAudience,
    audienceVersionWhere,
    consentMutationWhere,
    assertAudienceMutation,
    runAudienceMutation,
} from './recipients';

/** Keep profile generations when an older client edits terms without the new field. */
export const preserveProfileFieldGenerations = (
    current: ConsentFlowTermsType,
    next: ConsentFlowTermsType
): ConsentFlowTermsType => {
    const merged = structuredClone(next);
    for (const [category, previous] of Object.entries(
        current.read?.credentials?.categories ?? {}
    )) {
        if (!category.startsWith('VerifiableData:') || !previous.fieldGeneration) continue;
        // A missing category is disabled, but its fence must survive a later re-enable.
        const grant = (merged.read.credentials.categories[category] ??= {});
        if (!grant.fieldGeneration) {
            // Do not attach the current generation to a different unversioned answer.
            if (
                (grant.sharing || (grant.shared?.length ?? 0) > 0) &&
                JSON.stringify(grant.shared ?? []) !== JSON.stringify(previous.shared ?? [])
            ) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'Profile field generation is required to change the shared answer.',
                });
            }
            grant.fieldGeneration = previous.fieldGeneration;
        } else if (grant.fieldGeneration < previous.fieldGeneration)
            throw new TRPCError({
                code: 'CONFLICT',
                message: 'Profile field generation is stale.',
            });
    }
    return merged;
};

/** Category edits must not rewrite separately selected outcomes or flatten their atomic array. */
const flattenEditableTerms = (terms: ConsentFlowTermsType) => {
    const editable = { ...terms };
    delete editable.outcomes;
    return flattenObject({ terms: editable });
};

export const claimAutoBoostTransaction = async (
    contractId: string,
    termsId: string,
    boostId: string,
    allowConsumedOneTime = false
) => {
    const id = uuid();
    const result = await neogma.queryRunner.run(
        `MATCH (contract:ConsentFlowContract {id:$contractId})
         SET contract.autoBoostClaimLock = coalesce(contract.autoBoostClaimLock, 0) + 1
         WITH contract
         MATCH (terms:ConsentFlowTerms {id:$termsId})-[:CONSENTS_TO]->(contract)
         WHERE coalesce(contract.status, 'active') <> 'retired'
           AND (terms.status = 'live' OR
                ($allowConsumedOneTime AND terms.status = 'consumed' AND terms.oneTime = true))
           AND coalesce(terms.consentedVersion, 1) = coalesce(contract.currentVersion, 1)
         SET terms.autoBoostClaimLock = coalesce(terms.autoBoostClaimLock, 0) + 1
         WITH terms
         OPTIONAL MATCH (terms)<-[:IS_FOR]-(existing:ConsentFlowTransaction {boostId:$boostId})
         OPTIONAL MATCH (terms)<-[:IS_FOR]-(legacy:ConsentFlowTransaction)-[:ISSUED_VIA_TRANSACTION]-
                        (credential:Credential)-[:INSTANCE_OF]->(:Boost {id:$boostId})
         OPTIONAL MATCH (claim:ConsentFlowAutoBoostClaim {termsId:$termsId, boostId:$boostId})
         WITH terms, existing, legacy, claim
         WHERE existing IS NULL AND legacy IS NULL AND claim IS NULL
         CREATE (:ConsentFlowAutoBoostClaim {id:$id, termsId:$termsId, boostId:$boostId})
         RETURN $id AS id`,
        { contractId, termsId, boostId, id, allowConsumedOneTime }
    );
    const created = result.records[0]?.get('id');
    return created ? String(created) : null;
};

export const completeAutoBoostTransaction = async (
    claimId: string,
    termsId: string,
    boostId: string
) => {
    await neogma.queryRunner.run(
        `MATCH (terms:ConsentFlowTerms {id:$termsId})
         MATCH (claim:ConsentFlowAutoBoostClaim {id:$claimId})
         MATCH (terms)<-[:IS_FOR]-(transaction:ConsentFlowTransaction)
               <-[:ISSUED_VIA_TRANSACTION]-(credential:Credential)-[:INSTANCE_OF]->(:Boost {id:$boostId})
         WITH claim, collect(DISTINCT transaction) AS transactions
         FOREACH (transaction IN transactions | SET transaction.boostId = $boostId)
         DETACH DELETE claim`,
        { termsId, claimId, boostId }
    );
};

export const releaseAutoBoostClaim = async (claimId: string) => {
    await neogma.queryRunner.run(
        `MATCH (claim:ConsentFlowAutoBoostClaim {id:$claimId}) DETACH DELETE claim`,
        { claimId }
    );
};
export const isAutoBoostConsentCurrent = async (
    contractId: string,
    termsId: string,
    allowConsumedOneTime = false
) => {
    const result = await neogma.queryRunner.run(
        `MATCH (contract:ConsentFlowContract {id:$contractId})
         MATCH (terms:ConsentFlowTerms {id:$termsId})-[:CONSENTS_TO]->(contract)
         RETURN coalesce(contract.status, 'active') <> 'retired'
            AND (terms.status = 'live' OR
                 ($allowConsumedOneTime AND terms.status = 'consumed' AND terms.oneTime = true))
            AND coalesce(terms.consentedVersion, 1) = coalesce(contract.currentVersion, 1) AS current`,
        { contractId, termsId, allowConsumedOneTime }
    );
    return result.records[0]?.get('current') === true;
};

export const reconsentTerms = async (
    relationship: {
        terms: DbTermsType;
        consenter: LCNProfile;
        contract: DbContractType;
        contractOwner: LCNProfile;
    },
    {
        terms,
        expiresAt,
        oneTime,
        guardianApproval,
        audienceVersion,
        expectedRequestId,
        smartResumeFingerprint,
        acceptVersion,
    }: {
        terms: ConsentFlowTermsType;
        expiresAt?: string;
        oneTime?: boolean;
        guardianApproval?: ConsentFlowGuardianApproval;
        audienceVersion?: number;
        expectedRequestId?: string;
        smartResumeFingerprint?: string;
        acceptVersion?: number;
    },
    domain: string
): Promise<boolean> => {
    terms = preserveProfileFieldGenerations(relationship.terms.terms, terms);
    const currentVersion = Number(relationship.contract.currentVersion ?? 1);
    const version = acceptVersion ?? currentVersion;
    if (!Number.isInteger(version) || version !== currentVersion) {
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'Only the latest contract version can be accepted',
        });
    }
    const effectiveOneTime = oneTime ?? relationship.terms.oneTime ?? false;

    const transaction = {
        id: uuid(),
        action: 'reconsent',
        date: new Date().toISOString(),
        ...(typeof expiresAt === 'string' ? { expiresAt } : {}),
        ...(typeof oneTime === 'boolean' ? { oneTime } : {}),
    } as const satisfies ConsentFlowTransactionType;

    const existingFlat = {
        ...flattenEditableTerms(relationship.terms.terms),
        ...flattenObject({ guardianApproval: relationship.terms.guardianApproval }),
    };
    const newFlat = {
        ...flattenEditableTerms(terms),
        ...(guardianApproval ? flattenObject({ guardianApproval }) : {}),
    };
    const removedProperties = Object.fromEntries(
        Object.keys(existingFlat)
            .filter(key => !(key in newFlat))
            .map(key => [key, null])
    );

    const result = await runAudienceMutation(
        appendConsentEvent(
            lockContractAudience(
                new QueryBuilder(
                    new BindParam({
                        expectedContractVersion: version,
                        audienceVersion: audienceVersion ?? null,
                        expectedRequestId: expectedRequestId ?? null,
                        consenterProfileId: relationship.consenter.profileId,
                        termsMutationVersion: Number(relationship.terms.mutationVersion ?? 0),
                        // One-time terms are consumed at once and never report a date.
                        nextShareUntil: effectiveOneTime ? null : computeNextShareUntil(terms),
                        keepDueNextShareUntil: !effectiveOneTime,
                        nextShareUntilNow: new Date().toISOString(),
                        params: {
                            ...newFlat,
                            ...removedProperties,
                            // Older withdrawals may have left active selections on the terms.
                            ...(relationship.terms.status === 'withdrawn'
                                ? { 'terms.outcomes': null }
                                : {}),
                            ...(smartResumeFingerprint
                                ? {
                                      smartResumeFingerprint,
                                      smartResumePublicationStatus: 'pending',
                                      smartResumeMutationVersion:
                                          Number(relationship.terms.mutationVersion ?? 0) + 1,
                                      smartResumeLeaseId: null,
                                      smartResumeLeaseUntil: null,
                                      smartResumeRedirectUrl: null,
                                  }
                                : {}),
                            updatedAt: transaction.date,
                            status: effectiveOneTime ? 'consumed' : 'live',

                            consentedVersion: version,
                            lastReviewedVersion: version,
                            reconsentDeadline: null,
                            newOptionsUntil: null,
                            ...(typeof expiresAt === 'string' ? { expiresAt } : {}),
                            ...(typeof oneTime === 'boolean' ? { oneTime } : {}),
                        },
                    })
                ),
                relationship.contract.id
            )
                .where(
                    `${audienceVersionWhere} AND ${consentMutationWhere} AND coalesce(contract.status, 'active') <> 'retired' AND coalesce(contract.currentVersion, 1) = $expectedContractVersion`
                )
                .set('contract.hasConsented = true')
                .with('contract')
                .match({
                    model: ConsentFlowTerms,
                    where: { id: relationship.terms.id },
                    identifier: 'terms',
                })
                .where('coalesce(terms.mutationVersion, 0) = $termsMutationVersion')
                .set('terms += $params')
                // A date that is already due but not yet reported by the deadline job is kept,
                // so a terms write landing before the job runs cannot drop that event.
                .set(
                    'terms.nextShareUntil = CASE WHEN $keepDueNextShareUntil AND terms.nextShareUntil IS NOT NULL AND terms.nextShareUntil <= $nextShareUntilNow THEN terms.nextShareUntil ELSE $nextShareUntil END'
                )
                .set('terms.mutationVersion = coalesce(terms.mutationVersion, 0) + 1')
                .with('terms, contract')
                .create({
                    related: [
                        {
                            identifier: 'transaction',
                            model: ConsentFlowTransaction,
                            properties: transaction,
                        },
                        ConsentFlowTransaction.getRelationshipByAlias('isFor'),
                        { identifier: 'terms' },
                    ],
                })
                .set('transaction += $params')
                .with('terms, contract, transaction'),
            {
                consenterProfileId: relationship.consenter.profileId,
                transaction,
                domain: domain,
                messageKey: 'consentFlowTransactionReconsented',
                expectedRequestId,
            }
        ).return('terms.id AS id')
    );
    assertAudienceMutation(result.records.length);

    const versionSnapshot = await getConsentFlowContractVersionRecord(
        relationship.contract.id,
        version
    );
    const configuredAutoBoosts = new Map(
        (versionSnapshot?.autoboosts ?? []).map(config => [config.id, config])
    );
    const autoBoostsResult = (
        await ConsentFlowContract.findRelationships({
            alias: 'autoReceive',
            where: { source: { id: relationship.contract.id } },
        })
    ).filter(boost => configuredAutoBoosts.has(boost.target.id));

    if (autoBoostsResult.length > 0) {
        // For each auto-boost, issue it to the consenter
        await Promise.all(
            autoBoostsResult.map(async boostRel => {
                let claimId: string | undefined;
                let sendStarted = false;
                try {
                    const boost = boostRel.target;

                    const config = configuredAutoBoosts.get(boost.id)!;
                    const signingAuthorityEndpoint = config.signingAuthorityEndpoint || 'default';
                    const signingAuthorityName = config.signingAuthorityName || 'default';
                    const issuer =
                        (config.issuer && (await getProfileByProfileId(config.issuer))) ||
                        relationship.contractOwner;

                    if (terms.deniedWriters?.includes(issuer.profileId)) return;

                    // Get the contract owner's signing authority
                    const contractOwnerSigningAuthority = await getSigningAuthorityForUserByName(
                        issuer,
                        signingAuthorityEndpoint,
                        signingAuthorityName
                    );

                    if (!contractOwnerSigningAuthority) {
                        console.error(
                            `Signing authority "${signingAuthorityName}" at endpoint "${signingAuthorityEndpoint}" not found for contract owner`
                        );
                        return;
                    }

                    const boostCategory = boost.dataValues.category;
                    if (boostCategory) {
                        const categoryWritePermission =
                            terms.write?.credentials?.categories?.[boostCategory];

                        // Category not found in write permissions - deny autoboost
                        if (!categoryWritePermission) return;

                        // Check if write permission is explicitly denied (false) or not granted (undefined)
                        // Only issue autoboost if write permission is explicitly granted (true)
                        if (categoryWritePermission !== true) return;
                    }
                    claimId =
                        (await claimAutoBoostTransaction(
                            relationship.contract.id,
                            relationship.terms.id,
                            String(boost.dataValues.id),
                            effectiveOneTime
                        )) ?? undefined;
                    if (!claimId) return;
                    // Get boost instance
                    const boostCredential = JSON.parse(boost.dataValues?.boost) as UnsignedVC | VC;

                    // Set the issuer and subject
                    boostCredential.issuer = { id: contractOwnerSigningAuthority.relationship.did };

                    stampIssuanceDate(boostCredential);

                    if (boostCredential.type.includes('BoostCredential')) {
                        boostCredential.boostId = getBoostUri(boost.dataValues.id, domain);
                    }

                    setCredentialSubjectIds(
                        boostCredential,
                        getDidWeb(domain, relationship.consenter.profileId)
                    );

                    // Issue the credential using contract owner's signing authority
                    // Inject OBv3 skill alignments based on boost's framework/skills
                    await injectObv3AlignmentsIntoCredentialForBoost(
                        boostCredential,
                        boostRel.target,
                        domain
                    );
                    const vc = await issueCredentialWithSigningAuthority(
                        { type: 'profile', profile: issuer },
                        boostCredential,
                        contractOwnerSigningAuthority,
                        domain,
                        true,
                        undefined,
                        true,
                        [getDidWeb(domain, relationship.contractOwner.profileId)]
                    );

                    // Send the boost to the consenter
                    if (
                        !(await isAutoBoostConsentCurrent(
                            relationship.contract.id,
                            relationship.terms.id,
                            effectiveOneTime
                        ))
                    ) {
                        await releaseAutoBoostClaim(claimId);
                        claimId = undefined;
                        return;
                    }
                    sendStarted = true;
                    await sendBoost({
                        from: { type: 'profile', profile: relationship.contractOwner },
                        to: relationship.consenter,
                        boost: boostRel.target,
                        credential: vc,
                        domain,
                        skipNotification: true,
                        autoAcceptCredential: false,
                        allowConsumedOneTime: effectiveOneTime,
                        contractTerms: {
                            ...relationship.terms,
                            terms,
                            oneTime: oneTime ?? relationship.terms.oneTime,
                            consentedVersion: version,
                            status: effectiveOneTime ? 'consumed' : 'live',
                        },
                        contractWriterProfileId: issuer.profileId,
                    });
                    await completeAutoBoostTransaction(
                        claimId,
                        relationship.terms.id,
                        String(boost.dataValues.id)
                    );
                    claimId = undefined;
                } catch (error) {
                    if (claimId && sendStarted) {
                        console.error(
                            'Auto-boost claim send failed; delivery may be ambiguous',
                            {
                                claimId,
                                termsId: relationship.terms.id,
                                boostId: String(boostRel.target.dataValues.id),
                            },
                            error
                        );
                    } else {
                        console.error('Error processing auto-boost:', error);
                    }
                    if (claimId && !sendStarted) await releaseAutoBoostClaim(claimId);
                }
            })
        );
    }
    await tryDispatchContractEvent(transaction.id);

    return result.summary.counters.containsUpdates();
};

export const updateTerms = async (
    relationship: {
        terms: DbTermsType;
        consenter: LCNProfile;
        contract: DbContractType;
        contractOwner: LCNProfile;
    },
    {
        terms,
        expiresAt,
        oneTime,
        guardianApproval,
        audienceVersion,
    }: {
        terms: ConsentFlowTermsType;
        expiresAt?: string;
        oneTime?: boolean;
        guardianApproval?: ConsentFlowGuardianApproval;
        audienceVersion?: number;
    },
    domain: string
): Promise<boolean> => {
    if (
        relationship.terms.status === 'needs_reconsent' ||
        relationship.terms.status === 'suspended'
    ) {
        throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'User has not yet approved the latest version of this contract',
        });
    }
    terms = preserveProfileFieldGenerations(relationship.terms.terms, terms);
    const effectiveOneTime = oneTime ?? relationship.terms.oneTime ?? false;

    const transaction = {
        id: uuid(),
        action: 'update',
        date: new Date().toISOString(),
        ...(typeof expiresAt === 'string' ? { expiresAt } : {}),
        ...(typeof oneTime === 'boolean' ? { oneTime } : {}),
    } as const satisfies ConsentFlowTransactionType;

    /* -------------------------------------------------------------------------- */
    /* Remove stale flattened properties (e.g. old array indexes)                */
    /* -------------------------------------------------------------------------- */

    // 1. Flatten both the existing stored terms and the new terms we are saving
    const existingFlat = {
        ...flattenEditableTerms(relationship.terms.terms),
        ...flattenObject({ guardianApproval: relationship.terms.guardianApproval }),
    };
    const newFlatInner = {
        ...flattenEditableTerms(terms),
        ...(guardianApproval ? flattenObject({ guardianApproval }) : {}),
    };

    // 2. Determine keys that are present in the existing node but NOT in the new update
    const keysToRemove = Object.keys(existingFlat).filter(key => !(key in newFlatInner));

    // 3. Build a params object: keys for new/updated properties + keys to delete (set to null)
    const paramsForSet = {
        ...newFlatInner,
        updatedAt: transaction.date,
        status: effectiveOneTime ? 'consumed' : 'live',

        lastReviewedVersion: Number(relationship.contract.currentVersion ?? 1),
        ...(typeof expiresAt === 'string' ? { expiresAt } : {}),
        ...(typeof oneTime === 'boolean' ? { oneTime } : {}),
        newOptionsUntil: null,
        ...Object.fromEntries(keysToRemove.map(k => [k, null])),
    };

    const result = await runAudienceMutation(
        appendConsentEvent(
            lockContractAudience(
                new QueryBuilder(
                    new BindParam({
                        params: paramsForSet,
                        // One-time terms are consumed at once and never report a date.
                        nextShareUntil: effectiveOneTime ? null : computeNextShareUntil(terms),
                        keepDueNextShareUntil: !effectiveOneTime,
                        nextShareUntilNow: new Date().toISOString(),
                        expectedContractVersion: Number(relationship.contract.currentVersion ?? 1),
                        audienceVersion: audienceVersion ?? null,
                        termsMutationVersion: Number(relationship.terms.mutationVersion ?? 0),
                    })
                ),
                relationship.contract.id
            )
                .where(
                    `${audienceVersionWhere} AND coalesce(contract.status, 'active') <> 'retired' AND coalesce(contract.currentVersion, 1) = $expectedContractVersion`
                )
                .set('contract.hasConsented = true')
                .with('contract')
                .match({
                    model: ConsentFlowTerms,
                    where: { id: relationship.terms.id },
                    identifier: 'terms',
                })
                .where('coalesce(terms.mutationVersion, 0) = $termsMutationVersion')
                .set('terms += $params')
                // A date that is already due but not yet reported by the deadline job is kept,
                // so a terms write landing before the job runs cannot drop that event.
                .set(
                    'terms.nextShareUntil = CASE WHEN $keepDueNextShareUntil AND terms.nextShareUntil IS NOT NULL AND terms.nextShareUntil <= $nextShareUntilNow THEN terms.nextShareUntil ELSE $nextShareUntil END'
                )
                .set('terms.mutationVersion = coalesce(terms.mutationVersion, 0) + 1')
                .with('terms, contract')
                .create({
                    related: [
                        {
                            identifier: 'transaction',
                            model: ConsentFlowTransaction,
                            properties: transaction,
                        },
                        ConsentFlowTransaction.getRelationshipByAlias('isFor'),
                        { identifier: 'terms' },
                    ],
                })
                .set('transaction += $params')
                .with('terms, contract, transaction'),
            {
                consenterProfileId: relationship.consenter.profileId,
                transaction,
                domain: domain,
                messageKey: 'consentFlowTransactionUpdatedTerms',
            }
        ).return('terms.id AS id')
    );
    assertAudienceMutation(result.records.length);

    const latestVersion = Number(relationship.contract.currentVersion ?? 1);
    const versionSnapshot = await getConsentFlowContractVersionRecord(
        relationship.contract.id,
        latestVersion
    );
    const configuredAutoBoosts = new Map(
        (versionSnapshot?.autoboosts ?? []).map(config => [config.id, config])
    );
    const autoBoosts = (
        await ConsentFlowContract.findRelationships({
            alias: 'autoReceive',
            where: { source: { id: relationship.contract.id } },
        })
    ).filter(boost => configuredAutoBoosts.has(boost.target.id));

    if (autoBoosts.length > 0) {
        // For each auto-boost, issue it to the consenter
        await Promise.all(
            autoBoosts.map(async boost => {
                let claimId: string | undefined;
                let sendStarted = false;
                try {
                    const config = configuredAutoBoosts.get(boost.target.id)!;
                    const signingAuthorityEndpoint = config.signingAuthorityEndpoint || 'default';
                    const signingAuthorityName = config.signingAuthorityName || 'default';
                    const issuer =
                        (config.issuer && (await getProfileByProfileId(config.issuer))) ||
                        relationship.contractOwner;

                    if (terms.deniedWriters?.includes(issuer.profileId)) return;

                    // Get the contract owner's signing authority
                    const contractOwnerSigningAuthority = await getSigningAuthorityForUserByName(
                        issuer,
                        signingAuthorityEndpoint,
                        signingAuthorityName
                    );

                    if (!contractOwnerSigningAuthority) {
                        console.error(
                            `Signing authority "${signingAuthorityName}" at endpoint "${signingAuthorityEndpoint}" not found for contract owner`
                        );
                        return;
                    }

                    const boostCategory = boost.target.category;
                    if (boostCategory) {
                        const categoryWritePermission =
                            terms.write?.credentials?.categories?.[boostCategory];

                        if (!categoryWritePermission) return;

                        // Check if write permission is explicitly denied (false) or not granted (undefined)
                        // Only issue autoboost if write permission is explicitly granted (true)
                        if (categoryWritePermission !== true) return;
                    }
                    claimId =
                        (await claimAutoBoostTransaction(
                            relationship.contract.id,
                            relationship.terms.id,
                            String(boost.target.id),
                            effectiveOneTime
                        )) ?? undefined;
                    if (!claimId) return;

                    // Get boost instance
                    const boostCredential = JSON.parse(boost.target.boost) as UnsignedVC | VC;

                    // Set the issuer and subject
                    boostCredential.issuer = { id: contractOwnerSigningAuthority.relationship.did };

                    stampIssuanceDate(boostCredential);

                    if (boostCredential.type.includes('BoostCredential')) {
                        boostCredential.boostId = getBoostUri(boost.target.id, domain);
                    }

                    setCredentialSubjectIds(
                        boostCredential,
                        getDidWeb(domain, relationship.consenter.profileId)
                    );

                    // Issue the credential using contract owner's signing authority
                    // Inject OBv3 skill alignments based on boost's framework/skills
                    await injectObv3AlignmentsIntoCredentialForBoost(
                        boostCredential,
                        boost.target,
                        domain
                    );
                    const vc = await issueCredentialWithSigningAuthority(
                        { type: 'profile', profile: issuer },
                        boostCredential,
                        contractOwnerSigningAuthority,
                        domain,
                        true,
                        undefined,
                        true,
                        [getDidWeb(domain, relationship.contractOwner.profileId)]
                    );

                    if (
                        !(await isAutoBoostConsentCurrent(
                            relationship.contract.id,
                            relationship.terms.id,
                            effectiveOneTime
                        ))
                    ) {
                        await releaseAutoBoostClaim(claimId);
                        claimId = undefined;
                        return;
                    }
                    sendStarted = true;
                    await sendBoost({
                        from: { type: 'profile', profile: relationship.contractOwner },
                        to: relationship.consenter,
                        boost: boost.target,
                        credential: vc,
                        domain,
                        skipNotification: true,
                        autoAcceptCredential: false,
                        allowConsumedOneTime: effectiveOneTime,
                        contractTerms: {
                            ...relationship.terms,
                            terms,
                            oneTime: oneTime ?? relationship.terms.oneTime,
                            consentedVersion: latestVersion,
                            status: effectiveOneTime ? 'consumed' : 'live',
                        },
                        contractWriterProfileId: issuer.profileId,
                    });
                    await completeAutoBoostTransaction(
                        claimId,
                        relationship.terms.id,
                        String(boost.target.id)
                    );
                    claimId = undefined;
                } catch (error) {
                    if (claimId && sendStarted) {
                        console.error(
                            'Auto-boost claim send failed; delivery may be ambiguous',
                            {
                                claimId,
                                termsId: relationship.terms.id,
                                boostId: String(boost.target.id),
                            },
                            error
                        );
                    } else {
                        console.error('Error processing auto-boost:', error);
                    }
                    if (claimId && !sendStarted) await releaseAutoBoostClaim(claimId);
                }
            })
        );
    }

    await tryDispatchContractEvent(transaction.id);

    return result.summary.counters.containsUpdates();
};

/** Append or remove one selection under the audience lock without rewriting category grants. */
export const attachReferralOutcomeToContract = async (
    relationship: {
        terms: DbTermsType;
        consenter: LCNProfile;
        contract: DbContractType;
    },
    uri: string,
    audienceVersion: number | undefined,
    domain?: string,
    remove = false
): Promise<boolean> => {
    const transaction = {
        id: uuid(),
        action: remove ? 'update' : 'sync',
        date: new Date().toISOString(),
        outcomeChange: { uri, remove },
    } as const satisfies ConsentFlowTransactionType;
    const now = new Date().toISOString();
    const result = await runAudienceMutation(
        appendConsentEvent(
            lockContractAudience(
                new QueryBuilder(
                    new BindParam({
                        expectedContractVersion: Number(relationship.contract.currentVersion ?? 1),
                        audienceVersion: audienceVersion ?? null,
                        uri,
                        remove,
                        maxOutcomes: MAX_REFERRAL_OUTCOMES,
                        now,
                        params: flattenObject({ updatedAt: now }),
                        transactionParams: flattenObject(transaction),
                    })
                ),
                relationship.contract.id
            )
                .where(
                    `${audienceVersionWhere} AND coalesce(contract.status, 'active') <> 'retired' AND coalesce(contract.currentVersion, 1) = $expectedContractVersion`
                )
                .match({
                    model: ConsentFlowTerms,
                    where: { id: relationship.terms.id },
                    identifier: 'terms',
                })
                .where(
                    `terms.status = 'live'
                    AND (CASE WHEN terms.expiresAt IS NULL OR trim(terms.expiresAt) = '' THEN true ELSE datetime(terms.expiresAt) > datetime($now) END)
                    AND (CASE WHEN contract.expiresAt IS NULL OR trim(contract.expiresAt) = '' THEN true ELSE datetime(contract.expiresAt) > datetime($now) END)`
                )
                // The second WITH permits WHERE; an importing WITH cannot have a WHERE clause.
                .raw(
                    `WITH terms, contract,
                    $uri IN coalesce(terms.\`terms.outcomes\`, []) AS present,
                    size(coalesce(terms.\`terms.outcomes\`, [])) >= $maxOutcomes AS capped
                    CALL {
                    WITH terms, contract, present, capped
                    WITH terms, contract, present, capped
                    WHERE ($remove AND present) OR (NOT $remove AND NOT present AND NOT capped)`
                )
                .set(
                    `terms.\`terms.outcomes\` = CASE WHEN $remove
                    THEN [outcome IN coalesce(terms.\`terms.outcomes\`, []) WHERE outcome <> $uri]
                    ELSE coalesce(terms.\`terms.outcomes\`, []) + [$uri] END`
                )
                .set('terms += $params')
                .set('terms.mutationVersion = coalesce(terms.mutationVersion, 0) + 1')
                .with('terms, contract')
                .create({
                    related: [
                        { identifier: 'transaction', model: ConsentFlowTransaction },
                        ConsentFlowTransaction.getRelationshipByAlias('isFor'),
                        { identifier: 'terms' },
                    ],
                })
                .set('transaction += $transactionParams')
                .with('terms, contract, transaction'),
            {
                consenterProfileId: relationship.consenter.profileId,
                transaction,
                domain,
                messageKey: remove ? 'consentFlowOutcomeRemoved' : 'consentFlowOutcomeAttached',
            }
        )
            .raw('RETURN count(transaction) AS changed }')
            .return('changed, present, capped')
    );
    assertAudienceMutation(result.records.length);
    const record = result.records[0]!;
    if (!remove && !record.get('present') && record.get('capped'))
        throw new TRPCError({
            code: 'BAD_REQUEST',
            message: `A term may have at most ${MAX_REFERRAL_OUTCOMES} outcomes.`,
        });
    const changed = record.get('changed').toNumber() > 0;
    if (changed) await tryDispatchContractEvent(transaction.id);
    return changed;
};

export const withdrawTerms = async (
    relationship: {
        terms: DbTermsType;
        consenter: LCNProfile;
        contract: DbContractType;
        contractOwner: LCNProfile;
    },
    domain?: string
): Promise<boolean> => {
    const transaction = {
        id: uuid(),
        action: 'withdraw',
        date: new Date().toISOString(),
    } as const satisfies ConsentFlowTransactionType;

    const result = await runAudienceMutation(
        appendConsentEvent(
            lockContractAudience(new QueryBuilder(), relationship.contract.id)
                .match({
                    model: ConsentFlowTerms,
                    where: { id: relationship.terms.id },
                    identifier: 'terms',
                })
                .set('terms.status = "withdrawn"')
                .set('terms.`terms.outcomes` = null')
                .set('terms.nextShareUntil = null')
                .set('terms.mutationVersion = coalesce(terms.mutationVersion, 0) + 1')
                .with('terms, contract')
                .create({
                    related: [
                        {
                            identifier: 'transaction',
                            model: ConsentFlowTransaction,
                            properties: transaction,
                        },
                        ConsentFlowTransaction.getRelationshipByAlias('isFor'),
                        { identifier: 'terms' },
                    ],
                })
                .with('terms, contract, transaction'),
            {
                consenterProfileId: relationship.consenter.profileId,
                transaction,
                domain,
                messageKey: 'consentFlowTransactionWithdrawn',
            }
        ).return('terms.id AS id')
    );

    await tryDispatchContractEvent(transaction.id);

    try {
        await removeRequestedForRelationship(
            relationship.contract.id,
            relationship.consenter.profileId
        );
    } catch (error) {
        console.log('No request found to remove');
    }

    return result.summary.counters.containsUpdates();
};

export const syncCredentialsToContract = async (
    relationship: {
        terms: DbTermsType;
        consenter: LCNProfile;
        contract: DbContractType;
        contractOwner: LCNProfile;
    },
    categories: Record<string, string[]>,
    audienceVersion?: number,
    domain?: string,
    automatic = false,
    fieldGenerations?: Record<string, string>
): Promise<boolean> => {
    if (
        relationship.terms.status === 'needs_reconsent' ||
        relationship.terms.status === 'suspended'
    ) {
        throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'User has not yet approved the latest version of this contract',
        });
    }
    // First define the transaction with sync terms data
    // Create a structure that matches the terms format with multiple categories
    const syncTerms: ConsentFlowTermsType = {
        read: {
            credentials: {
                categories: {},
            },
        },
    } as any;

    // Add each category to the sync terms
    for (const [category, uris] of Object.entries(categories)) {
        syncTerms.read.credentials.categories[category] = {
            shared: uris,
        };
    }

    // Create the transaction object
    const transaction = {
        id: uuid(),
        action: 'sync',
        date: new Date().toISOString(),
        terms: syncTerms,
    } as const satisfies ConsentFlowTransactionType;

    // Update the terms with the synced credentials
    // Clone the existing terms to avoid modifying the original
    const updatedTerms = JSON.parse(
        JSON.stringify(relationship.terms.terms)
    ) as ConsentFlowTermsType;

    // Ensure the credentials structure exists
    if (!updatedTerms.read) updatedTerms.read = {} as any;
    if (!updatedTerms.read.credentials) updatedTerms.read.credentials = {} as any;
    if (!updatedTerms.read.credentials.categories) updatedTerms.read.credentials.categories = {};

    // Process each category
    for (const [category, credentialUris] of Object.entries(categories)) {
        // Initialize the category if it doesn't exist
        if (!updatedTerms.read.credentials.categories[category]) {
            updatedTerms.read.credentials.categories[category] = {
                sharing: true,
                shared: [],
            };
        }

        const grant = updatedTerms.read.credentials.categories[category];
        if (category.startsWith('VerifiableData:')) {
            if (credentialUris.length !== 1) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Expected one answer per profile field.',
                });
            }
            const incomingGeneration = fieldGenerations?.[category];
            if (
                grant.fieldGeneration &&
                !incomingGeneration &&
                (automatic || JSON.stringify(grant.shared ?? []) !== JSON.stringify(credentialUris))
            ) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'Profile field generation is required to change the shared answer.',
                });
            }
            if (
                incomingGeneration &&
                grant.fieldGeneration &&
                incomingGeneration < grant.fieldGeneration
            ) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'Profile field generation is stale.',
                });
            }
            if (incomingGeneration) grant.fieldGeneration = incomingGeneration;
            grant.shared = credentialUris;
        } else {
            grant.shared = [...new Set([...(grant.shared ?? []), ...credentialUris])];
        }
    }

    // Use flattenObject for both the query params and transaction properties to handle Neo4j limitations
    const result = await runAudienceMutation(
        appendConsentEvent(
            lockContractAudience(
                new QueryBuilder(
                    new BindParam({
                        expectedContractVersion: Number(relationship.contract.currentVersion ?? 1),
                        audienceVersion: audienceVersion ?? null,
                        // Automatic delivery must still have category-wide consent at the write.
                        // Explicit selections keep the existing selective-sharing behavior.
                        automaticCategories: automatic ? Object.keys(categories) : [],
                        termsMutationVersion: Number(relationship.terms.mutationVersion ?? 0),
                        now: new Date().toISOString(),
                        params: {
                            ...flattenEditableTerms(updatedTerms),
                            updatedAt: new Date().toISOString(),
                        },
                        transactionParams: (flattenObject as any)(transaction),
                    })
                ),
                relationship.contract.id
            )
                .where(
                    `${audienceVersionWhere} AND coalesce(contract.status, 'active') <> 'retired' AND coalesce(contract.currentVersion, 1) = $expectedContractVersion`
                )
                .match({
                    model: ConsentFlowTerms,
                    where: { id: relationship.terms.id },
                    identifier: 'terms',
                })
                .where(
                    `coalesce(terms.mutationVersion, 0) = $termsMutationVersion AND terms.status = 'live'
            AND (CASE WHEN terms.expiresAt IS NULL OR trim(terms.expiresAt) = '' THEN true ELSE datetime(terms.expiresAt) > datetime($now) END)
            AND all(category IN $automaticCategories WHERE
                terms['terms.read.credentials.categories.' + category + '.sharing'] = true
                AND terms['terms.read.credentials.categories.' + category + '.shareAll'] = true
                AND (CASE WHEN terms['terms.read.credentials.categories.' + category + '.shareUntil'] IS NULL
                    OR trim(toString(terms['terms.read.credentials.categories.' + category + '.shareUntil'])) = ''
                    THEN true ELSE datetime(terms['terms.read.credentials.categories.' + category + '.shareUntil']) > datetime.realtime() END))
            AND (CASE WHEN contract.expiresAt IS NULL OR trim(contract.expiresAt) = '' THEN true ELSE datetime(contract.expiresAt) > datetime($now) END)`
                )
                .set('terms += $params')
                .set('terms.mutationVersion = coalesce(terms.mutationVersion, 0) + 1')
                .with('terms, contract')
                .create({
                    related: [
                        { identifier: 'transaction', model: ConsentFlowTransaction },
                        ConsentFlowTransaction.getRelationshipByAlias('isFor'),
                        { identifier: 'terms' },
                    ],
                })
                .set('transaction += $transactionParams')
                .with('terms, contract, transaction'),
            {
                consenterProfileId: relationship.consenter.profileId,
                transaction,
                domain,
                messageKey:
                    Object.keys(categories).length === 1
                        ? 'consentFlowTransactionSyncedSingle'
                        : 'consentFlowTransactionSyncedPlural',
            }
        ).return('terms.id AS id')
    );
    assertAudienceMutation(result.records.length);

    await tryDispatchContractEvent(transaction.id);

    return result.summary.counters.containsUpdates();
};

export const pruneDeletedUrisFromConsentTerms = async (
    terms: DbTermsType,
    deletedUris: string[]
): Promise<number> => {
    const deletedUriSet = new Set(deletedUris.filter((uri): uri is string => Boolean(uri)));
    if (!deletedUriSet.size) return 0;

    const session = neogma.driver.session();
    try {
        return await session.executeWrite(async dbTransaction => {
            // The route's snapshot can predate a consent update. Lock the same
            // contract as delivery/withdrawal before reading current sharing data.
            const parent = await dbTransaction.run(
                `MATCH (terms:ConsentFlowTerms {id:$termsId})-[:CONSENTS_TO]->(contract:ConsentFlowContract)
                 RETURN contract.id AS contractId`,
                { termsId: terms.id }
            );
            if (!parent.records.length) return 0;
            const lockAndRead = lockContractAudience(
                new QueryBuilder(new BindParam({ termsId: terms.id })),
                parent.records[0]!.get('contractId')
            ).raw(`MATCH (terms:ConsentFlowTerms {id:$termsId})-[:CONSENTS_TO]->(contract)
                   WHERE coalesce(terms.status, 'live') = 'live'
                   RETURN properties(terms) AS terms`);
            const locked = await dbTransaction.run(
                lockAndRead.getStatement(),
                lockAndRead.getBindParam().get()
            );
            if (!locked.records.length) return 0;
            const current = DbTermsValidator.safeParse(
                inflateObject(locked.records[0]!.get('terms'))
            );
            // Maintenance must not rewrite malformed stored consent. Empty legacy
            // permissions retain the canonical validator's defaults and become a no-op.
            if (!current.success) return 0;
            const updatedTerms = current.data.terms;
            const existingFlat = flattenObject({ terms: updatedTerms });
            let removedSharedUris = 0;

            for (const categoryInfo of Object.values(
                updatedTerms.read?.credentials?.categories ?? {}
            )) {
                const previousShared = categoryInfo.shared ?? [];
                const nextShared = previousShared.filter(uri => !deletedUriSet.has(uri));
                removedSharedUris += previousShared.length - nextShared.length;
                categoryInfo.shared = nextShared;
            }
            if (!removedSharedUris) return 0;

            const newFlat = flattenObject({ terms: updatedTerms });
            // Limit maintenance writes to shared URI lists, including removed indexes.
            // Never copy grant bindings, permissions, expiry or one-time state back.
            const isSharedKey = (key: string): boolean =>
                /^terms\.read\.credentials\.categories\..+\.shared(?:\.\d+)?$/.test(key);
            const transaction = {
                id: uuid(),
                action: 'sync',
                date: new Date().toISOString(),
                terms: updatedTerms,
            } as const satisfies ConsentFlowTransactionType;
            const paramsForSet = {
                ...Object.fromEntries(Object.entries(newFlat).filter(([key]) => isSharedKey(key))),
                ...Object.fromEntries(
                    Object.keys(existingFlat)
                        .filter(key => isSharedKey(key) && !(key in newFlat))
                        .map(key => [key, null])
                ),
                updatedAt: transaction.date,
            };

            const update = new QueryBuilder(
                new BindParam({
                    params: paramsForSet,
                    transactionParams: flattenObject(transaction),
                })
            )
                .match({ model: ConsentFlowTerms, where: { id: terms.id }, identifier: 'terms' })
                .set('terms += $params')
                .set('terms.mutationVersion = coalesce(terms.mutationVersion, 0) + 1')
                .with('terms')
                .create({
                    related: [
                        { identifier: 'transaction', model: ConsentFlowTransaction },
                        ConsentFlowTransaction.getRelationshipByAlias('isFor'),
                        { identifier: 'terms' },
                    ],
                })
                .set('transaction += $transactionParams')
                .raw(termsReferralSnapshotCypher());
            await dbTransaction.run(update.getStatement(), update.getBindParam().get());
            return removedSharedUris;
        });
    } finally {
        await session.close();
    }
};

/**
 * Marks an existing legacy (unattributed) request seen. Never creates a relationship, so a
 * contract writer's call has the same effect whether or not the profile holds a request.
 */
export const markLegacyContractRequestSeen = async (
    id: string,
    profileId: string
): Promise<void> => {
    await neogma.queryRunner.run(
        `MATCH (contract:ConsentFlowContract {id: $id})
        SET contract.audienceLock = coalesce(contract.audienceLock, 0) + 1
        WITH contract
        MATCH (contract)-[r:REQUESTED_FOR|PREVIOUS_VISIBLE_REQUEST]->(:Profile {profileId: $profileId})
        WHERE r.requestId IS NULL AND NOT coalesce(r.requestHistoryOnly, false)
        SET r.readStatus = 'seen'`,
        { id, profileId }
    );
};

export const upsertRequestedForRelationship = async (
    id: string,
    profileId: string,
    status?: 'pending' | 'accepted' | 'denied',
    readStatus?: 'seen' | 'unseen' | null,
    preservePendingEmail = false
) => {
    const cypher = `
        MATCH (contract:ConsentFlowContract {id: $id})
        SET contract.audienceLock = coalesce(contract.audienceLock, 0) + 1
        WITH contract
        MATCH (profile:Profile {profileId: $profileId})
        OPTIONAL MATCH (contract)-[existing:REQUESTED_FOR]->(profile)
        OPTIONAL MATCH (contract)-[previous:PREVIOUS_VISIBLE_REQUEST]->(profile)
        WITH contract, profile, existing, previous,
            coalesce($preservePendingEmail AND existing.addressedByEmail = true AND existing.status <> 'accepted', false) AS restoreVisible,
            ${storedContractRequestTimes('profile')} AS profileTimes,
            ${storedContractRequestTimes('email')} AS emailTimes
        WHERE CASE WHEN restoreVisible THEN previous.requestId IS NULL ELSE existing.requestId IS NULL END
        ${parkEmailRequestCypher('existing', 'profile', "restoreVisible AND existing.status = 'pending'")}
        WITH contract, profile, existing, previous, restoreVisible, profileTimes, emailTimes
        OPTIONAL MATCH (contract)-[:HAS_REQUEST_INVITE]->(invite:ContractRequestInvite)
            WHERE restoreVisible AND existing.status <> 'pending' AND invite.id = existing.requestId
        FOREACH (_ IN CASE WHEN invite IS NOT NULL THEN [1] ELSE [] END |
            SET invite += {status: existing.status, attachedProfileId: null, attachedAt: null})
        MERGE (contract)-[r:REQUESTED_FOR]->(profile)
        FOREACH (_ IN CASE WHEN restoreVisible THEN [1] ELSE [] END |
            SET r = coalesce(properties(previous), {})
            SET r.profileRequestTimes = profileTimes, r.emailRequestTimes = emailTimes)
        FOREACH (_ IN CASE WHEN restoreVisible AND previous IS NOT NULL THEN [1] ELSE [] END |
            DELETE previous)
        SET r.requestHistoryOnly = null
        ${status !== undefined ? 'SET r.status = $status' : ''}
        ${readStatus !== undefined ? 'SET r.readStatus = $readStatus' : ''}
        RETURN r
    `;

    const params = {
        id,
        profileId,
        preservePendingEmail,
        ...(status !== undefined ? { status } : {}),
        ...(readStatus !== undefined ? { readStatus } : {}),
    };

    const result = await neogma.queryRunner.run(cypher, params);
    if (!result.records.length)
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'An attributed request already exists for this profile.',
        });
};
