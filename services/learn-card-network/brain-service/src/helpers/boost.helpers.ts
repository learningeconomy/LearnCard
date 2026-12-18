import type { ContractWriteAction } from '@helpers/contract-write-mode.helpers';
import cloneDeep from 'lodash/cloneDeep';
import type { Transaction } from 'neo4j-driver';
import { neogma } from '@instance';
import { lockClaimLinkRequestForStorage } from '@accesslayer/claim-link-request-fence';
import type { ReferralSelfTestIssuanceClaim } from '@accesslayer/consentflowcontract/referral-self-test-issuance';
import type { ContractWriteKeyClaim } from '@accesslayer/consentflowcontract/contract-write-key';
import {
    CredentialFieldError,
    isDisplayOnlyAnchorTemplate,
    isEncrypted,
    isVC2Format,
    materializeCredentialFields,
} from '@learncard/helpers';
import { TRPCError } from '@trpc/server';
import {
    VC,
    JWE,
    UnsignedVC,
    LCNNotificationTypeEnumValidator,
    ContactMethodQueryType,
    ConsentFlowExternalGrantExpectation,
} from '@learncard/types';
import { ProfileType, SigningAuthorityForUserType } from 'types/profile';
import {
    CredentialIssuer,
    getIssuerDisplayName,
    getIssuerOwnerProfile,
    getIssuerProfileId,
    isAppStoreListingIssuer,
} from '../types/issuer';
import { trace, traceDb } from '@tracing';
import { injectObv3AlignmentsIntoCredentialForBoost } from '@services/skills-provider/inject';
import {
    renderBoostTemplate,
    parseRenderedTemplate,
    shouldAutoAppendTemplateEvidence,
} from '@helpers/template.helpers';
import { setCredentialSubjectIds } from '@helpers/credentialSubject.helpers';

import { getBoostOwner } from '@accesslayer/boost/relationships/read';
import { BoostInstance, CredentialInstance } from '@models';
import { constructUri } from './uri.helpers';
import { storeCredential } from '@accesslayer/credential/create';
import { releaseUnlinkedCredential } from '@accesslayer/credential/delete';
import { createBoostInstanceOfRelationship } from '@accesslayer/boost/relationships/create';
import {
    createSentCredentialRelationship,
    createContractCredentialRelationships,
    createListingSentCredentialRelationship,
} from '@accesslayer/credential/relationships/create';
import { acceptCredential, getCredentialUri } from './credential.helpers';
import { issueCredentialWithSigningAuthority } from './signingAuthority.helpers';
import { addNotificationToQueue } from './notifications.helpers';
import { getNotificationMessage } from './notificationMessages';
import { resolveRecipientLocale } from './getRecipientLocale.helpers';
import { BoostStatus, getBoostOwnerProfile } from 'types/boost';
import { getDidWeb } from './did.helpers';
import { DbTermsType } from 'types/consentflowcontract';
import { appendBitstringStatusListEntries } from './status-list.helpers';
import { getIssuedCredentialPayload } from './issuedCredentialStatus.helpers';
import type { IssuedCredential } from '../types/credential';
import type { Context } from '@routes';

/** No commit was attempted: the caller can safely retry this claim's storage. */
export class ClaimLinkStorageRejectedError extends Error {
    constructor(cause: unknown) {
        super('Claim-link storage transaction was rolled back', { cause });
        this.name = 'ClaimLinkStorageRejectedError';
    }
}

export const getBoostUri = (id: string, domain: string): string =>
    constructUri('boost', id, domain);

export const isProfileBoostOwner = async (
    profile: ProfileType,
    boost: BoostInstance
): Promise<boolean> => {
    const owner = await getBoostOwner(boost);

    if (!owner) return false;

    const ownerProfile = getBoostOwnerProfile(owner);
    return ownerProfile.profileId === profile.profileId;
};

export const isDraftBoost = (boost: BoostInstance): boolean => {
    return boost.status === BoostStatus.enum.DRAFT;
};

export const isProvisionalBoost = (boost: BoostInstance): boolean => {
    return boost.status === BoostStatus.enum.PROVISIONAL;
};

export const isEditableBoost = (boost: BoostInstance): boolean => {
    return isDraftBoost(boost) || isProvisionalBoost(boost);
};

/**
 * Public claim-link visibility is controlled by defaultPermissions.canView.
 * If unset (legacy records), treat as viewable.
 */
export const isBoostViewableByClaimLink = async (boost: BoostInstance): Promise<boolean> => {
    const defaultRoles = await boost.findRelationships({ alias: 'defaultRole' });
    const defaultRole = defaultRoles[0]?.target;
    const canView = defaultRole?.canView ?? defaultRole?.dataValues?.canView;

    if (typeof canView === 'boolean') return canView;

    return true;
};

/**
 * Stamps the issuance time onto a credential built from a Boost template.
 *
 * A template's own issuanceDate/validFrom is when the template was written, not when this
 * credential is issued, and templates created through the API are not date-validated: a
 * malformed value (e.g. "2025-10-19+053008:18:16") makes DIDKit refuse to sign. VC 2.0
 * templates get validFrom and lose any leftover issuanceDate, which the VC 2.0 context doesn't
 * define (DIDKit rejects it as an undefined JSON-LD term). VC 1.1 templates get issuanceDate.
 */
export const stampIssuanceDate = <T extends UnsignedVC | VC>(
    credential: T,
    now: string = new Date().toISOString()
): T => {
    if (isVC2Format(credential)) {
        credential.validFrom = now;
        delete credential.issuanceDate;
    } else {
        credential.issuanceDate = now;
    }

    return credential;
};

export const convertCredentialToBoostTemplateJSON = (
    credential: VC | UnsignedVC,
    defaultIssuerDid?: string
): string => {
    const template = cloneDeep(credential);

    delete template.proof;
    template.issuer = defaultIssuerDid ?? 'did:example:123';

    setCredentialSubjectIds(template, 'did:example:123');
    return JSON.stringify(template);
};

export const sendBoost = async ({
    from,
    to,
    boost,
    credential,
    domain,
    skipNotification = false,
    autoAcceptCredential = false,
    contractTerms,
    expectedExternalGrant,
    contractWriterProfileId,
    allowConsumedOneTime = false,
    metadata,
    listingId,
    activityId,
    integrationId,
    credentialId,
    atomicClaimLink = false,
    claimLinkOwnerToken,
    onStorageStart,
    forceSuggest = false,
    referralSelfTestClaim,
    contractWriteKeyClaim,
}: {
    from: CredentialIssuer;
    to: ProfileType;
    boost: BoostInstance;
    credential: VC | JWE | IssuedCredential;
    domain: string;
    skipNotification?: boolean;
    autoAcceptCredential?: boolean;
    contractTerms?: DbTermsType;
    expectedExternalGrant?: ConsentFlowExternalGrantExpectation;
    contractWriterProfileId?: string;
    allowConsumedOneTime?: boolean;
    metadata?: Record<string, unknown>;
    activityId?: string;
    integrationId?: string;
    listingId?: string;
    credentialId?: string;
    atomicClaimLink?: boolean;
    claimLinkOwnerToken?: string;
    onStorageStart?: () => void;
    /** Contract writes: land as a suggestion even where the app could write (LC-2423). */
    forceSuggest?: boolean;
    referralSelfTestClaim?: ReferralSelfTestIssuanceClaim;
    contractWriteKeyClaim?: ContractWriteKeyClaim;
}): Promise<string> => {
    return trace(
        'boost',
        'sendBoost',
        async () => {
            const sourceBoostUri = getBoostUri(boost.dataValues.id, domain);
            const fromProfile = getIssuerOwnerProfile(from);

            const payload = getIssuedCredentialPayload(credential);
            // Pre-signed credentials may predate their network Boost (send can create
            // one from the signed payload). Preserve them without inventing a signed
            // association; only an explicit conflicting claim is rejected.
            if (
                !isEncrypted(payload) &&
                (payload as VC).boostId !== undefined &&
                (payload as VC).boostId !== sourceBoostUri
            ) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Credential boostId must match the Boost being sent.',
                });
            }

            // Preserve the issuer's payload without decrypting or counter-signing it.
            // Contract auto-boosts are signed by the writer, whose profile owns the status list.
            const persistDelivery = async (
                transaction?: Transaction
            ): Promise<CredentialInstance> => {
                const stored = await traceDb('storeCredential', () => {
                    if (atomicClaimLink) onStorageStart?.();
                    return storeCredential(
                        credential,
                        transaction,
                        contractWriterProfileId ?? fromProfile.profileId,
                        credentialId === undefined ? undefined : { credentialId }
                    );
                });
                if (!contractTerms) {
                    await traceDb('createRelationships', async () => {
                        await createBoostInstanceOfRelationship(stored, boost, transaction);
                        await createSentCredentialRelationship(
                            from,
                            to,
                            stored,
                            metadata,
                            activityId,
                            integrationId,
                            transaction
                        );
                        if (
                            listingId &&
                            (!isAppStoreListingIssuer(from) ||
                                from.listing.listing_id !== listingId)
                        ) {
                            await createListingSentCredentialRelationship(
                                listingId,
                                to,
                                stored,
                                metadata,
                                activityId,
                                integrationId,
                                transaction
                            );
                        }
                    });
                }
                return stored;
            };
            let credentialInstance: CredentialInstance;
            // Claim recovery distinguishes rejected writes from an unacknowledged commit.
            if (atomicClaimLink) {
                const session = neogma.driver.session();
                const transaction = session.beginTransaction();
                let commitStarted = false;
                try {
                    if (credentialId) {
                        if (!claimLinkOwnerToken) throw new Error('Claim-link owner is required');
                        await lockClaimLinkRequestForStorage(
                            transaction,
                            credentialId,
                            claimLinkOwnerToken
                        );
                    }
                    credentialInstance = await persistDelivery(transaction);
                    commitStarted = true;
                    await transaction.commit();
                } catch (error) {
                    try {
                        await transaction.rollback();
                    } catch {
                        // Rollback failure cannot replace the original storage/commit outcome.
                    }
                    if (!commitStarted) throw new ClaimLinkStorageRejectedError(error);
                    throw error;
                } finally {
                    await session.close();
                }
            } else {
                credentialInstance = contractTerms
                    ? await persistDelivery()
                    : await neogma.getTransaction(null, persistDelivery);
            }

            let contractAction: ContractWriteAction | undefined;
            try {
                if (contractTerms) {
                    contractAction = await traceDb('createRelationships', () =>
                        createContractCredentialRelationships({
                            issuer: from,
                            writerProfileId: contractWriterProfileId ?? fromProfile.profileId,
                            recipient: to,
                            credential: credentialInstance,
                            boost,
                            terms: contractTerms,
                            expectedExternalGrant,
                            metadata,
                            activityId,
                            integrationId,
                            listingId,
                            allowConsumedOneTime,
                            forceSuggest,
                            ...(referralSelfTestClaim && { referralSelfTestClaim }),
                            ...(contractWriteKeyClaim && { contractWriteKeyClaim }),
                        })
                    );
                }
            } catch (error) {
                try {
                    await releaseUnlinkedCredential(credentialInstance.id);
                } catch {
                    console.error('BOOST_UNLINKED_CREDENTIAL_CLEANUP_FAILED');
                }
                throw error;
            }
            const suggested = contractAction === 'suggest';
            // A suggestion waits for the holder (LC-2423): never accept it for them.
            if (autoAcceptCredential && !suggested) {
                await acceptCredential(to, getCredentialUri(credentialInstance.id, domain), {
                    skipNotification,
                });
            }

            const boostUri = getCredentialUri(credentialInstance.id, domain);

            // Contract writes are usually silent because the app syncs them in; a
            // suggestion needs the holder, so it always tells them.
            if (suggested) {
                addNotificationToQueue({
                    type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_SUGGESTED,
                    to,
                    from: fromProfile,
                    message: getNotificationMessage(
                        'credentialSuggested',
                        resolveRecipientLocale(to),
                        { issuer: getIssuerDisplayName(from) }
                    ),
                    data: {
                        vcUris: [boostUri],
                        metadata: { ...(metadata ?? {}), boostUri: sourceBoostUri },
                    },
                }).catch((err: unknown) => {
                    console.error('[sendBoost] CREDENTIAL_SUGGESTED notification enqueue failed', {
                        err: err instanceof Error ? err.message : String(err),
                        to: to.profileId,
                    });
                });
            }

            if (typeof boostUri === 'string') {
                if (!skipNotification && !suggested) {
                    // LC-1644: fire-and-forget the BOOST_RECEIVED notification enqueue.
                    // addNotificationToQueue is an SQS SendMessage in prod (~5-30ms) or a
                    // direct webhook call in offline/dev. Neither produces a value the caller
                    // needs, and notifications are eventually-consistent by design — there's
                    // no correctness benefit to making sendBoost wait on the enqueue ack.
                    // Any enqueue failure is logged so operators still have visibility;
                    // the original boostUri return path is unaffected.
                    trace('notification', 'addNotificationToQueue', () =>
                        addNotificationToQueue({
                            type: LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                            to: to,
                            from: fromProfile,
                            message: getNotificationMessage(
                                'boostReceived',
                                resolveRecipientLocale(to),
                                { issuer: getIssuerDisplayName(from) }
                            ),
                            data: {
                                vcUris: [boostUri!],
                                metadata: {
                                    ...(metadata ?? {}),
                                    boostUri: sourceBoostUri,
                                },
                            },
                        })
                    ).catch((err: unknown) => {
                        console.error('[sendBoost] BOOST_RECEIVED notification enqueue failed', {
                            err: err instanceof Error ? err.message : String(err),
                            from: getIssuerProfileId(from),
                            to: to.profileId,
                            boostUri,
                        });
                    });
                }

                return boostUri;
            } else {
                throw new Error('Error sending boost.');
            }
        },
        { from: getIssuerProfileId(from), to: to.profileId }
    );
};

export const isDirectRecognitionClaimHolder = (user: Context['user']): boolean =>
    user?.isChallengeValid === true &&
    user.isHolderVerified === true &&
    !user.isAuthGrant &&
    !user.onBehalfOf;

export const issueClaimLinkBoost = async (
    boost: BoostInstance,
    domain: string,
    from: CredentialIssuer,
    to: ProfileType,
    signingAuthorityForUser: SigningAuthorityForUserType,
    credentialId?: string,
    onStorageStart?: () => void,
    claimLinkOwnerToken?: string,
    recognition?: 'human' | 'automatic'
): Promise<string> => {
    const boostCredential = JSON.parse(boost.dataValues?.boost) as UnsignedVC | VC;
    const boostId = boost?.dataValues?.id;
    const boostURI = getBoostUri(boostId, domain);
    const fromProfile = getIssuerOwnerProfile(from);

    boostCredential.issuer = signingAuthorityForUser.relationship.did;

    stampIssuanceDate(boostCredential);

    setCredentialSubjectIds(boostCredential, getDidWeb(domain, to.profileId));

    if (boostCredential.type.includes('BoostCredential')) {
        boostCredential.boostId = boostURI;
    }

    await injectObv3AlignmentsIntoCredentialForBoost(boostCredential, boost, domain);

    if (recognition) {
        appendTemplateEvidenceToCredential(boostCredential, {
            evidence: {
                type: ['Evidence'],
                name: 'Recognition approval',
                narrative:
                    recognition === 'automatic'
                        ? 'The organization’s scheduled approval policy authorized this nomination.'
                        : 'An authorized human approved this nomination.',
            },
        });
    }

    const vc = await issueCredentialWithSigningAuthority(
        from,
        await appendBitstringStatusListEntries(boostCredential, fromProfile.profileId, domain),
        signingAuthorityForUser,
        domain,
        true
    );

    return sendBoost({
        from,
        to,
        boost,
        credential: vc,
        domain,
        skipNotification: true,
        autoAcceptCredential: true,
        credentialId,
        atomicClaimLink: true,
        claimLinkOwnerToken,
        onStorageStart,
    });
};

/**
 * Helper to detect if a recipient string is an email or phone number (for inbox routing)
 */
export const isInboxRecipient = (recipient: string): ContactMethodQueryType | null => {
    // Email pattern
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
        return { type: 'email', value: recipient };
    }

    // Phone pattern (starts with + followed by digits, or just digits with optional dashes/spaces)
    if (/^\+?[\d\s-]{10,}$/.test(recipient.replace(/[\s-]/g, ''))) {
        return { type: 'phone', value: recipient };
    }

    return null;
};

/**
 * Prepares an unsigned credential from a boost template.
 * Handles templateData rendering, issuance date, boostId injection, and OBv3 alignments.
 */
export const prepareCredentialFromBoost = async (
    boost: BoostInstance,
    boostUri: string,
    domain: string,
    options: {
        templateData?: Record<string, unknown>;
        recipientDid?: string;
        recipientName?: string;
        issuerDid?: string;
        /** Transient issuance body for a display-only managed anchor; never persisted. */
        credential?: UnsignedVC | VC;
    } = {}
): Promise<UnsignedVC> => {
    const { templateData, recipientDid, recipientName, issuerDid } = options;

    let boostJsonString = options.credential
        ? convertCredentialToBoostTemplateJSON(options.credential)
        : boost.dataValues.boost;
    if (!options.credential && isDisplayOnlyAnchorTemplate(JSON.parse(boostJsonString))) {
        throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Display-only anchors require an issuance credential in the request.',
        });
    }
    const allowAutoAppendEvidence = shouldAutoAppendTemplateEvidence(boostJsonString);

    // Auto-inject known system variables into templateData
    const autoData: Record<string, unknown> = {};
    if (recipientName) autoData.recipient_name = recipientName;

    const mergedTemplateData = { ...autoData, ...templateData };

    if (Object.keys(mergedTemplateData).length > 0) {
        boostJsonString = renderBoostTemplate(boostJsonString, mergedTemplateData);
    }

    let credential: UnsignedVC;
    try {
        credential = materializeCredentialFields(
            parseRenderedTemplate<UnsignedVC>(boostJsonString)
        ) as UnsignedVC;
    } catch (error) {
        if (error instanceof CredentialFieldError)
            throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
        throw error;
    }

    appendTemplateEvidenceToCredential(credential, mergedTemplateData, allowAutoAppendEvidence);

    stampIssuanceDate(credential);

    // Set issuer if provided
    if (issuerDid) {
        credential.issuer = issuerDid;
    }

    if (recipientDid) setCredentialSubjectIds(credential, recipientDid);

    // Embed boostId for BoostCredential types
    if (credential?.type?.includes('BoostCredential')) {
        (credential as Record<string, unknown>).boostId = boostUri;
    }

    // Inject OBv3 alignments
    await injectObv3AlignmentsIntoCredentialForBoost(credential, boost, domain);

    return credential;
};

/**
 * Merges `evidence` entries from `templateData` onto a credential's top-level
 * `evidence` array, in-place.
 *
 * Why this exists: not every boost template opts into rendering evidence via
 * a `{{evidence}}` / `{{#evidence}}...{{/evidence}}` section. For those
 * templates we still want evidence supplied at send-time (e.g. a
 * recipient-specific media attachment from the issuer UI) to land on the
 * final credential — this helper is the post-render append step that makes
 * that happen.
 *
 * Callers should pair this with `shouldAutoAppendTemplateEvidence` from
 * `@helpers/template.helpers`:
 *   - If the boost JSON already references `{{evidence}}`, pass
 *     `allowAutoAppend = false` so we don't duplicate what the template
 *     already rendered.
 *   - Otherwise pass `true` and this helper will append.
 *
 * Normalization details:
 *   - `templateData.evidence` may be a single object or an array; both are
 *     coerced to an array.
 *   - Any `last` field on an evidence item is stripped — it's a rendering
 *     hint used by Mustache iteration (`{{#last}}`) and must not leak onto
 *     the credential.
 *   - Existing `credential.evidence` (single object or array) is preserved
 *     and the new entries are appended after it.
 *
 * NOTE: This function mutates `credential.evidence` in place (and also
 * returns the same reference for chaining convenience).
 *
 * @param credential      The unsigned VC produced by parsing the rendered boost
 * @param templateData    The same template data used for rendering; may carry `evidence`
 * @param allowAutoAppend `false` when the template already renders evidence itself
 * @returns               The (possibly-mutated) credential reference
 */
export const appendTemplateEvidenceToCredential = (
    credential: UnsignedVC,
    templateData?: Record<string, unknown>,
    allowAutoAppend: boolean = true
): UnsignedVC => {
    // Template author is handling evidence themselves — leave the credential alone.
    if (!allowAutoAppend) return credential;

    const templateEvidence = templateData?.evidence;

    // Nothing to append.
    if (!templateEvidence) return credential;

    // Accept either a single evidence object or an array of them, and strip
    // the `last` marker used upstream for Mustache iteration hints — it has
    // no meaning on the final credential.
    const normalizedTemplateEvidence = (
        Array.isArray(templateEvidence) ? templateEvidence : [templateEvidence]
    ).map(evidenceItem => {
        if (evidenceItem && typeof evidenceItem === 'object' && 'last' in evidenceItem) {
            const { last, ...rest } = evidenceItem as Record<string, unknown>;

            return rest;
        }

        return evidenceItem;
    });

    // An empty array (or an array that was all-falsy after normalization)
    // shouldn't clobber existing evidence.
    if (normalizedTemplateEvidence.length === 0) return credential;

    // Refuse to append onto a boost whose @context can't expand the
    // EvidenceFile subterms — otherwise the signer fails later with an opaque
    // JSON-LD key-expansion error. Surface a clear message instead so the
    // caller can prompt the user to republish the boost.
    const usesEvidenceExtensions = normalizedTemplateEvidence.some(item => {
        if (!item || typeof item !== 'object') return false;
        const evidence = item as Record<string, unknown>;
        const types = Array.isArray(evidence.type) ? evidence.type : [evidence.type];
        return (
            types.includes('EvidenceFile') ||
            ['fileName', 'fileType', 'fileSize'].some(key => key in evidence)
        );
    });
    if (usesEvidenceExtensions && !credentialContextSupportsDynamicEvidence(credential)) {
        throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message:
                'This boost was created before per-recipient evidence was supported. Republish the boost against the latest boost context (>= 1.0.3) to enable recipient attachments.',
        });
    }

    // Preserve any evidence that was already baked into the credential by
    // the template, coercing a single-object shape to an array so we can spread.
    const existingEvidence = credential.evidence
        ? Array.isArray(credential.evidence)
            ? credential.evidence
            : [credential.evidence]
        : [];

    credential.evidence = [...existingEvidence, ...normalizedTemplateEvidence];

    return credential;
};

/**
 * Returns true when the credential's `@context` array references a boost
 * context that defines `EvidenceFile`/`fileName`/`fileType`/`fileSize`
 * (LearnCard boost context 1.0.3 or newer), or already has those terms
 * defined inline. Used as a precondition for auto-appending the dynamic
 * `EvidenceFile` shape produced by `convertAttachmentsToEvidence`.
 */
const credentialContextSupportsDynamicEvidence = (credential: UnsignedVC): boolean => {
    const ctx = (credential as Record<string, unknown>)['@context'];
    const entries = Array.isArray(ctx) ? ctx : ctx ? [ctx] : [];

    return entries.some(entry => {
        if (typeof entry === 'string') {
            return /\/ctx\.learncard\.com\/boosts\/1\.(?:(?:0\.(?:[3-9]|\d{2,}))|(?:[1-9]\d*\.\d+))/.test(
                entry
            );
        }
        if (entry && typeof entry === 'object') {
            return 'EvidenceFile' in (entry as Record<string, unknown>);
        }
        return false;
    });
};

/**
 * Resolves a boost from a URI and validates it exists.
 * Throws TRPCError if not found.
 */
export const resolveBoostByUri = async (boostUri: string): Promise<BoostInstance> => {
    const { getBoostByUri } = await import('@accesslayer/boost/read');

    const boost = await getBoostByUri(boostUri);

    if (!boost) {
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Could not find boost',
        });
    }

    return boost;
};
