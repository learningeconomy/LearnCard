import {
    ReferralAudienceContractUpdateValidator,
    ReferralAudienceInputValidator,
    ReferralAudienceResultValidator,
    ReferralSelfTestIssuanceValidator,
    SendContractRequestValidator,
    SendContractRequestResultValidator,
    ContractRequestFieldsValidator,
    ContractRequestValidator,
    ContractSentRequestValidator,
    type ContractRequestTarget,
} from '@learncard/types';
import {
    sendGenericContractRequest,
    decideGenericContractRequest,
    cancelContractRequestById,
    markGenericContractRequestSeen,
    assertGenericRequestWriteScope,
    canManageContractRequests,
    resolveContractRequest,
} from '@helpers/contract-requests.helpers';
import {
    sendContractRequestToEmail,
    contractRequestFromInvite,
    attachContractRequestInvitesForProfile,
} from '@helpers/contract-request-invites.helpers';
import { getContractRequestInvite } from '@accesslayer/contract-request-invite/read';
import { acceptContractRequestOnLiveConsent } from '@helpers/live-referral.helpers';
import { environment } from '@environment';
import {
    reserveContractWriteKey,
    type ContractWriteKeyClaim,
} from '@accesslayer/consentflowcontract/contract-write-key';
import { reserveProfileFieldRevision } from '@accesslayer/profile/update';
import {
    smartResumeFingerprint,
    publishSmartResume,
} from '@accesslayer/consentflowcontract/relationships/smartResume';
import { uploadSmartResume } from '@helpers/smartResume.helpers';
import { isConsentExpiryActive } from '@helpers/consent-expiry.helpers';
import { TRPCError } from '@trpc/server';
import { userHasRequiredScopes } from '@helpers/auth-grant.helpers';
import { getDeliveryDisclosures } from '@accesslayer/readable-delivery';
import { isReferralOutcomeUri } from '@helpers/referral-outcome-uri.helpers';
import { z } from 'zod';

import { t, profileRoute, credentialProfileRoute, openRoute, guardianGatedRoute } from '@routes';

import {
    CONTRACT_APPROVAL_REQUIRED,
    ConsentFlowContractValidator,
    ConsentFlowContractDetailsValidator,
    ConsentFlowContractQueryValidator,
    ConsentFlowTermsValidator,
    ProfileFieldGenerationValidator,
    ConsentFlowExternalGrantExpectationValidator,
    ConsentFlowTermsQueryValidator,
    PaginationOptionsValidator,
    PaginatedConsentFlowContractsValidator,
    PaginatedConsentFlowTermsValidator,
    ConsentFlowTransactionsQueryValidator,
    PaginatedConsentFlowTransactionsValidator,
    PaginatedConsentFlowDataValidator,
    ConsentFlowDataQueryValidator,
    ConsentFlowDataForDidQueryValidator,
    PaginatedConsentFlowDataForDidValidator,
    PaginatedContractConnectionsValidator,
    PaginatedContractCredentialsValidator,
    PaginatedContractSentRequestsValidator,
    VCValidator,
    JWEValidator,
    UnsignedVC,
    AutoBoostConfigValidator,
    ConsentFlowContractChangesValidator,
    ConsentFlowContractUpdateResultValidator,
    ConsentFlowContractVersionValidator,
    ConsentFlowConsentStatusValidator,
    LCNNotificationTypeEnumValidator,
    LCNProfileValidator,
} from '@learncard/types';
import { isVC2Format } from '@learncard/helpers';
import { injectObv3AlignmentsIntoCredentialForBoost } from '@services/skills-provider/inject';
import {
    getConsentFlowContractVersion,
    getConsentFlowContractVersions,
    updateConsentFlowContractVersion,
} from '@accesslayer/consentflowcontract/versions';
import { createConsentFlowContract } from '@accesslayer/consentflowcontract/create';
import {
    reserveReferralSelfTestIssuance,
    type ReferralSelfTestIssuanceClaim,
} from '@accesslayer/consentflowcontract/referral-self-test-issuance';
import {
    getAutoBoostsForContract,
    getConsentFlowContractsForProfile,
    getConsentedContractsForProfile,
    encodeConsentedDataCursor,
    getConsentedDataBetweenProfiles,
    getConsentedDataForContract,
    getConsentedDataForProfile,
    getContractDetailsByUri,
    getContractTermsByUri,
    getContractTermsForProfile,
    getTransactionsForTerms,
    hasProfileConsentedToContract,
    hasGuardianApprovalHistory,
    isProfileConsentFlowContractAdmin,
    getWritersForContract,
} from '@accesslayer/consentflowcontract/relationships/read';
import { inflateObject } from '@helpers/objects.helpers';
import { constructUri, getIdFromUri } from '@helpers/uri.helpers';
import {
    getContractByUri,
    getStoredContractRequest,
    getContractRequestById,
    getRequestedForList,
    getRequestedForListPage,
    getRequestedForForUser,
    getContractById,
    getAllRequestsForTargetProfile,
    getSharedInsightsRequestsForTargetProfile,
} from '@accesslayer/consentflowcontract/read';
import { deleteStorageForUri } from '@cache/storage';
import { deleteConsentFlowContract } from '@accesslayer/consentflowcontract/delete';
import { removeRequestedForRelationship } from '@accesslayer/consentflowcontract/relationships/delete';
import { getContractConnections } from '@accesslayer/consentflowcontract/relationships/connections';
import { InvalidContractConnectionsCursorError } from '@helpers/contract-connections-cursor.helpers';
import { areTermsValid } from '@helpers/contract.helpers';
import { updateDidForProfile, getProfileIdFromString } from '@helpers/did.helpers';
import {
    attachReferralOutcomeToContract,
    reconsentTerms,
    syncCredentialsToContract,
    updateTerms,
    pruneDeletedUrisFromConsentTerms,
    upsertRequestedForRelationship,
    markLegacyContractRequestSeen,
    withdrawTerms,
} from '@accesslayer/consentflowcontract/relationships/update';
import { consentToContract } from '@accesslayer/consentflowcontract/relationships/create';
import { dismissContractSuggestion } from '@accesslayer/consentflowcontract/relationships/suggestions';
import { getProfileByDid, getProfileByProfileId } from '@accesslayer/profile/read';
import { sendBoost, isDraftBoost } from '@helpers/boost.helpers';
import { setCredentialSubjectIds } from '@helpers/credentialSubject.helpers';
import { isRelationshipBlocked } from '@helpers/connection.helpers';
import { getBoostByUri } from '@accesslayer/boost/read';
import { canProfileIssueBoost } from '@accesslayer/boost/relationships/read';
import {
    getCredentialsForContractTerms,
    getAllCredentialsForProfileTerms,
} from '@accesslayer/credential/relationships/read';
import { getCredentialUri } from '@helpers/credential.helpers';
import { getSigningAuthorityForUserByName } from '@accesslayer/signing-authority/relationships/read';
import { getDidWeb } from '@helpers/did.helpers';
import { issueCredentialWithSigningAuthority } from '@helpers/signingAuthority.helpers';
import type { IssuedCredential } from '../types/credential';
import { getProfilesByProfileIds } from '@accesslayer/profile/read';
import { getProfilesThatManageAProfile } from '@accesslayer/profile/relationships/read';
import { resolveAndValidateDeniedWriters } from '@helpers/consentflow.helpers';
import {
    sanitizeProfileForTier,
    stripSensitiveProfileListFields,
} from '@helpers/profile-privacy.helpers';
import { addNotificationToQueue } from '@helpers/notifications.helpers';
import { getNotificationMessage } from '@helpers/notificationMessages';
import { resolveRecipientLocale } from '@helpers/getRecipientLocale.helpers';
import { ProfileType } from 'types/profile';
import {
    getRecipientsForContract,
    addRecipientToContract,
    reconcileReferralAudience,
    removeRecipientFromContract,
    canReadContractData,
    canReadContractConnections,
} from '@accesslayer/consentflowcontract/relationships/recipients';

const publicContractRecipient = (domain: string, recipient: ProfileType) => {
    const profile = updateDidForProfile(domain, recipient);
    return { ...sanitizeProfileForTier(profile, 'unauthenticated'), did: profile.did };
};

const resolveRecipientProfileId = async (identifier: string, domain: string): Promise<string> => {
    const profileId = await getProfileIdFromString(identifier, domain);
    if (!profileId)
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid recipient identifier' });
    return profileId;
};

/** An email-addressed request shows only its email to other parties until it is accepted. */
const contractRequestTarget = (
    domain: string,
    request: {
        addressedByEmail?: boolean;
        status?: string | null;
        email?: string;
        profile?: ProfileType;
    }
): ContractRequestTarget =>
    request.profile && !(request.addressedByEmail && request.status !== 'accepted')
        ? {
              profile: stripSensitiveProfileListFields(
                  sanitizeProfileForTier(
                      updateDidForProfile(domain, request.profile),
                      'authenticated'
                  )
              ),
          }
        : { email: request.email ?? '' };

const LATEST_CONTRACT_APPROVAL_REQUIRED =
    'User has not yet approved the latest version of this contract';

const assertLatestContractApproval = (
    terms: { status?: string; consentedVersion?: number } | null | undefined,
    currentVersion: number
) => {
    if (!terms) return;
    if (
        terms.status === 'needs_reconsent' ||
        terms.status === 'suspended' ||
        (terms.status === 'live' &&
            terms.consentedVersion !== undefined &&
            terms.consentedVersion < currentVersion)
    ) {
        throw new TRPCError({
            code: 'FORBIDDEN',
            message: LATEST_CONTRACT_APPROVAL_REQUIRED,
            cause: { code: CONTRACT_APPROVAL_REQUIRED },
        });
    }
};

const contractRequestReadRoute = profileRoute.use(({ ctx, next }) => {
    const scope = ctx.user.scope ?? '';
    // Keep pre-existing referrer grants working until they are rotated to contracts:read.
    // The global helper treats a flat scope list as OR; the legacy pair requires BOTH.
    const canRead =
        userHasRequiredScopes(scope, 'contracts:read') ||
        (userHasRequiredScopes(scope, 'contracts:write') &&
            userHasRequiredScopes(scope, 'contracts-data:read'));
    if (!canRead)
        throw new TRPCError({
            code: 'UNAUTHORIZED',
            message:
                'This operation requires contracts:read scope or both contracts:write and contracts-data:read scopes',
        });
    return next();
});

// Bound only consented-data reads; other pagination contracts retain their existing limits.
const consentDataReadLimit = z.number().int().min(1).max(200).default(25);

const sentRequestRows = (
    requests: Awaited<ReturnType<typeof getRequestedForList>>,
    domain: string
) =>
    requests.map(request => {
        const { addressedByEmail, email, profile: targetProfile, ...row } = request;
        const target = contractRequestTarget(domain, {
            addressedByEmail,
            status: row.status,
            email,
            profile: targetProfile,
        });
        return 'profile' in target
            ? { ...row, target, profile: target.profile }
            : { ...row, readStatus: null, target };
    });

export const contractsRouter = t.router({
    // No category, value, URI or device clock is needed to reserve a revision.
    reserveProfileFieldRevision: profileRoute
        .meta({ requiredScope: 'contracts-data:write' })
        .input(z.void())
        .output(z.number().int().positive().max(Number.MAX_SAFE_INTEGER))
        .mutation(({ ctx }) => reserveProfileFieldRevision(ctx.user.profile.profileId)),

    createConsentFlowContract: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract',
                tags: ['Contracts'],
                summary: 'Create Consent Flow Contract',
                description: 'Creates a Consent Flow Contract for a profile',
            },
            requiredScope: 'contracts:write',
        })
        .input(
            z.object({
                referralProgram: z.string().trim().min(1).max(100).optional(),
                contract: ConsentFlowContractValidator,
                name: z.string(),
                subtitle: z.string().optional(),
                description: z.string().optional(),
                reasonForAccessing: z.string().optional(),
                needsGuardianConsent: z.boolean().optional(),
                redirectUrl: z.string().optional(),
                frontDoorBoostUri: z.string().optional(),
                image: z.string().optional(),
                expiresAt: z.string().optional(),
                autoboosts: z.array(AutoBoostConfigValidator).optional(),
                writers: z.array(z.string()).optional(),
                recipients: z.array(z.string()).max(50).optional(),
            })
        )
        .output(z.string())
        .mutation(async ({ input, ctx }) => {
            const {
                contract,
                name,
                subtitle,
                description,
                reasonForAccessing,
                needsGuardianConsent,
                redirectUrl,
                frontDoorBoostUri,
                image,
                expiresAt,
                autoboosts,
                writers,
                recipients,
            } = input;

            const recipientIds = [
                ...new Set(
                    await Promise.all(
                        (recipients ?? []).map(id => resolveRecipientProfileId(id, ctx.domain))
                    )
                ),
            ].filter(id => id !== ctx.user.profile.profileId);
            const recipientProfiles = await getProfilesByProfileIds(recipientIds);
            if (recipientProfiles.length !== recipientIds.length) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Could not find all recipient profiles',
                });
            }

            const preparedAutoBoosts: {
                id: string;
                signingAuthorityEndpoint: string;
                signingAuthorityName: string;
            }[] = [];

            // Validate specified writers before creating the contract.
            if (writers && writers.length > 0) {
                const writerProfiles = await getProfilesByProfileIds(writers);

                // Validate that all requested writer profiles were found
                if (writerProfiles.length !== writers.length) {
                    const foundIds = new Set(writerProfiles.map(p => p.profileId));
                    const missingIds = writers.filter(id => !foundIds.has(id));
                    throw new TRPCError({
                        code: 'BAD_REQUEST',
                        message: `Could not find the following writer profiles: ${missingIds.join(
                            ', '
                        )}`,
                    });
                }
            }

            if (autoboosts && autoboosts.length > 0) {
                for (const autoboost of autoboosts) {
                    const { boostUri, signingAuthority } = autoboost;
                    const normalizedSigningAuthority = {
                        ...signingAuthority,
                        name: signingAuthority.name.toLowerCase(),
                    };

                    const boost = await getBoostByUri(boostUri);

                    if (!boost) {
                        throw new TRPCError({
                            code: 'NOT_FOUND',
                            message: `Could not find boost: ${boostUri}`,
                        });
                    }

                    if (!(await canProfileIssueBoost(ctx.user.profile, boost))) {
                        throw new TRPCError({
                            code: 'UNAUTHORIZED',
                            message: `Profile does not have permissions to issue boost: ${boostUri}`,
                        });
                    }

                    if (isDraftBoost(boost)) {
                        throw new TRPCError({
                            code: 'FORBIDDEN',
                            message:
                                'Can not generate claim links for Draft Boosts. Claim links can only be generated for Published Boosts.',
                        });
                    }

                    // Verify the signing authority exists for this user
                    const signingAuthorityExists = await getSigningAuthorityForUserByName(
                        ctx.user.profile,
                        normalizedSigningAuthority.endpoint,
                        normalizedSigningAuthority.name
                    );

                    if (!signingAuthorityExists) {
                        throw new TRPCError({
                            code: 'BAD_REQUEST',
                            message: `Signing authority "${signingAuthority.name}" at endpoint "${signingAuthority.endpoint}" not found for this profile`,
                        });
                    }

                    preparedAutoBoosts.push({
                        id: boost.id,
                        signingAuthorityEndpoint: normalizedSigningAuthority.endpoint,
                        signingAuthorityName: normalizedSigningAuthority.name,
                    });
                }
            }

            // All validation precedes the single atomic creation statement.
            const createdContract = await createConsentFlowContract({
                contract,
                ownerProfileId: ctx.user.profile.profileId,
                recipientIds,
                referralProgram: input.referralProgram,
                writerIds: writers,
                autoboosts: preparedAutoBoosts,
                name,
                subtitle,
                description,
                reasonForAccessing,
                needsGuardianConsent,
                redirectUrl,
                frontDoorBoostUri,
                image,
                expiresAt,
            });

            return constructUri('contract', createdContract.id, ctx.domain);
        }),

    reconcileReferralAudience: profileRoute
        .meta({ requiredScope: 'contracts:write' })
        .input(ReferralAudienceInputValidator)
        .output(ReferralAudienceResultValidator)
        .mutation(({ ctx, input }) =>
            reconcileReferralAudience(
                getIdFromUri(input.contractUri),
                ctx.user.profile.profileId,
                input.recipients,
                input.dryRun,
                input.expectedRecipients
            )
        ),

    addContractRecipient: profileRoute
        .meta({
            requiredScope: 'contracts:write',
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/recipient/add',
                tags: ['Contracts'],
                summary: 'Add a data recipient before first consent',
            },
        })
        .input(z.object({ contractUri: z.string(), recipient: z.string() }))
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const contract = await getContractByUri(input.contractUri);
            if (!contract)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Could not find contract' });
            if (!(await isProfileConsentFlowContractAdmin(ctx.user.profile, contract)))
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not own contract',
                });
            const profileId = await resolveRecipientProfileId(input.recipient, ctx.domain);
            if (!(await getProfileByProfileId(profileId)))
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Could not find recipient profile',
                });
            return addRecipientToContract(contract.id, profileId);
        }),

    removeContractRecipient: profileRoute
        .meta({
            requiredScope: 'contracts:write',
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/recipient/remove',
                tags: ['Contracts'],
                summary: 'Remove a data recipient',
            },
        })
        .input(z.object({ contractUri: z.string(), recipient: z.string() }))
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const contract = await getContractByUri(input.contractUri);
            if (!contract)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Could not find contract' });
            if (!(await isProfileConsentFlowContractAdmin(ctx.user.profile, contract)))
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not own contract',
                });
            return removeRecipientFromContract(
                contract.id,
                await resolveRecipientProfileId(input.recipient, ctx.domain)
            );
        }),

    getConsentFlowContract: openRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/consent-flow-contract',
                tags: ['Contracts'],
                summary: 'Get Consent Flow Contract',
                description: 'Gets Consent Flow Contract Details',
            },
            requiredScope: 'contracts:read',
        })
        .input(z.object({ uri: z.string() }))
        .output(ConsentFlowContractDetailsValidator)
        .query(async ({ input, ctx }) => {
            const decodedUri = decodeURIComponent(input.uri);
            const result = await getContractDetailsByUri(decodedUri);

            if (!result) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Could not find contract' });
            }

            const autoboosts = await getAutoBoostsForContract(result.contract.id, ctx.domain);
            const recipients = await getRecipientsForContract(result.contract.id);
            const readableDeliveryRecipients = await getDeliveryDisclosures(
                [
                    result.contractOwner.profileId,
                    ...recipients.map(recipient => recipient.profileId),
                ],
                ctx.domain
            );

            return {
                owner: updateDidForProfile(ctx.domain, result.contractOwner),
                readableDeliveryRecipients,
                contract: result.contract.contract,
                referralProgram: result.contract.referralProgram,
                name: result.contract.name,
                subtitle: result.contract.subtitle,
                description: result.contract.description,
                reasonForAccessing: result.contract.reasonForAccessing,
                needsGuardianConsent: result.contract.needsGuardianConsent,
                redirectUrl: result.contract.redirectUrl,
                frontDoorBoostUri: result.contract.frontDoorBoostUri,
                image: result.contract.image,
                createdAt: result.contract.createdAt,
                updatedAt: result.contract.updatedAt,
                uri: constructUri('contract', result.contract.id, ctx.domain),
                ...(result.contract.expiresAt ? { expiresAt: result.contract.expiresAt } : {}),
                autoBoosts: autoboosts,
                recipients: recipients.map(recipient =>
                    publicContractRecipient(ctx.domain, recipient)
                ),
                audienceVersion: Number(result.contract.audienceVersion ?? 0),
                version: Number(result.contract.currentVersion ?? 1),
                status: result.contract.status === 'retired' ? 'retired' : 'active',
                latestUpdate: result.contract.latestUpdate,
            };
        }),

    updateConsentFlowContract: profileRoute
        .meta({
            requiredScope: 'contracts:write',
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/update',
                tags: ['Contracts'],
                summary: 'Update Consent Flow Contract',
                description: 'Creates a versioned update to an owned consent flow contract',
            },
        })
        .input(
            z.object({
                uri: z.string(),
                changes: ConsentFlowContractChangesValidator,
                reason: z.string().max(140).optional(),
                reconsentDeadline: z.string().datetime().optional(),
                dryRun: z.boolean().optional(),
                expectedVersion: z.number().int().positive().optional(),
                referralAudience: ReferralAudienceContractUpdateValidator.optional(),
            })
        )
        .output(ConsentFlowContractUpdateResultValidator)
        .mutation(async ({ ctx, input }) => {
            const contract = await getContractByUri(decodeURIComponent(input.uri));
            if (!contract)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Could not find contract' });
            if (!(await isProfileConsentFlowContractAdmin(ctx.user.profile, contract))) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not own contract',
                });
            }
            const engineChanges = {
                ...input.changes,
                autoboosts: undefined as
                    | {
                          id: string;
                          signingAuthorityEndpoint: string;
                          signingAuthorityName: string;
                      }[]
                    | undefined,
            };
            if (input.changes.autoboosts) {
                engineChanges.autoboosts = await Promise.all(
                    input.changes.autoboosts.map(async config => {
                        const boost = await getBoostByUri(config.boostUri);
                        if (!boost) {
                            throw new TRPCError({
                                code: 'NOT_FOUND',
                                message: `Could not find boost: ${config.boostUri}`,
                            });
                        }
                        if (isDraftBoost(boost)) {
                            throw new TRPCError({
                                code: 'FORBIDDEN',
                                message:
                                    'Draft Boosts cannot be used for automatic credential delivery',
                            });
                        }
                        const name = config.signingAuthority.name.toLowerCase();
                        return {
                            id: boost.id,
                            signingAuthorityEndpoint: config.signingAuthority.endpoint,
                            signingAuthorityName: name,
                        };
                    })
                );
            }
            const appHost =
                environment.CLIENT_APP_DOMAIN_NAME ??
                `localhost:${environment.CLIENT_APP_PORT || 3000}`;
            const scheme = environment.IS_OFFLINE ? 'http' : 'https';
            const appBaseUrl =
                ctx.tenant?.emailBranding?.appUrl?.replace(/\/+$/, '') ?? `${scheme}://${appHost}`;
            return updateConsentFlowContractVersion(
                { ...input, changes: engineChanges },
                ctx.user.profile.profileId,
                ctx.domain,
                appBaseUrl
            );
        }),

    getContractVersions: openRoute
        .meta({ requiredScope: 'contracts:read' })
        .input(z.object({ uri: z.string() }))
        .output(z.array(ConsentFlowContractVersionValidator))
        .query(async ({ input }) => getConsentFlowContractVersions(input.uri)),

    getConsentStatus: profileRoute
        .meta({ requiredScope: 'contracts:read' })
        .input(z.object({ uri: z.string(), profileId: z.string() }))
        .output(ConsentFlowConsentStatusValidator)
        .query(async ({ input, ctx }) => {
            const profileId = await getProfileIdFromString(input.profileId, ctx.domain);
            if (!profileId)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Profile not found' });
            const contract = await getContractByUri(decodeURIComponent(input.uri));
            if (!contract)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Could not find contract' });
            const isOwner = await isProfileConsentFlowContractAdmin(ctx.user.profile, contract);
            if (profileId !== ctx.user.profile.profileId && !isOwner) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile cannot inspect this consent',
                });
            }
            const terms = await getContractTermsForProfile(profileId, contract);
            const currentVersion = Number(contract.currentVersion ?? 1);
            const needsReconsent =
                terms?.status === 'needs_reconsent' ||
                terms?.status === 'suspended' ||
                (terms?.consentedVersion !== undefined && terms.consentedVersion < currentVersion);
            const appHost =
                environment.CLIENT_APP_DOMAIN_NAME ??
                `localhost:${environment.CLIENT_APP_PORT || 3000}`;
            const scheme = environment.IS_OFFLINE ? 'http' : 'https';
            const appBaseUrl =
                ctx.tenant?.emailBranding?.appUrl?.replace(/\/+$/, '') ?? `${scheme}://${appHost}`;
            const reviewUrl =
                terms && needsReconsent
                    ? `${appBaseUrl}/consent-flow/review?uri=${encodeURIComponent(input.uri)}`
                    : undefined;
            return {
                status: terms?.status ?? 'not_consented',
                ...(terms?.consentedVersion ? { consentedVersion: terms.consentedVersion } : {}),
                currentVersion,
                needsReconsent,
                ...(reviewUrl ? { reviewUrl } : {}),
            };
        }),

    getConsentFlowContracts: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contracts',
                tags: ['Contracts'],
                summary: 'Get Consent Flow Contracts',
                description: 'Gets Consent Flow Contracts for a profile',
            },
            requiredScope: 'contracts:read',
        })
        .input(
            PaginationOptionsValidator.extend({
                query: ConsentFlowContractQueryValidator.default({}),
                limit: PaginationOptionsValidator.shape.limit.default(25),
            }).default({ limit: 25, query: {} })
        )
        .output(PaginatedConsentFlowContractsValidator)
        .query(async ({ input, ctx }) => {
            const { profile } = ctx.user;

            const { query, limit, cursor } = input;

            const results = await getConsentFlowContractsForProfile(profile, {
                query,
                limit: limit + 1,
                cursor,
                domain: ctx.domain,
            });
            const contracts = results.slice(0, limit);

            const hasMore = results.length > limit;
            const nextCursor = contracts.at(-1)?.contract.updatedAt;

            return {
                hasMore,
                cursor: nextCursor,
                records: contracts.map(({ contract, autoBoosts }) => ({
                    contract: contract.contract,
                    referralProgram: contract.referralProgram,
                    name: contract.name,
                    subtitle: contract.subtitle,
                    description: contract.description,
                    reasonForAccessing: contract.reasonForAccessing,
                    needsGuardianConsent: contract.needsGuardianConsent,
                    redirectUrl: contract.redirectUrl,
                    frontDoorBoostUri: contract.frontDoorBoostUri,
                    image: contract.image,
                    createdAt: contract.createdAt,
                    updatedAt: contract.updatedAt,
                    uri: constructUri('contract', contract.id, ctx.domain),
                    ...(contract.expiresAt ? { expiresAt: contract.expiresAt } : {}),
                    autoBoosts,
                    version: Number(contract.currentVersion ?? 1),
                    status: contract.status === 'retired' ? 'retired' : 'active',
                    latestUpdate: contract.latestUpdate,
                })),
            };
        }),

    deleteConsentFlowContract: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'DELETE',
                path: '/consent-flow-contract',
                tags: ['Contracts'],
                summary: 'Delete a Consent Flow Contract',
                description: 'This route deletes a Consent Flow Contract',
            },
            requiredScope: 'contracts:delete',
        })
        .input(z.object({ uri: z.string() }))
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;

            const { uri } = input;

            const decodedUri = decodeURIComponent(uri);
            const contract = await getContractByUri(decodedUri);

            if (!contract) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Could not find contract' });
            }

            if (!(await isProfileConsentFlowContractAdmin(profile, contract))) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not own contract',
                });
            }
            const appHost =
                environment.CLIENT_APP_DOMAIN_NAME ??
                `localhost:${environment.CLIENT_APP_PORT || 3000}`;
            const scheme = environment.IS_OFFLINE ? 'http' : 'https';
            const appBaseUrl =
                ctx.tenant?.emailBranding?.appUrl?.replace(/\/+$/, '') ?? `${scheme}://${appHost}`;
            await Promise.all([
                deleteConsentFlowContract(contract, ctx.domain, appBaseUrl),
                deleteStorageForUri(uri),
            ]);

            return true;
        }),

    getConsentedDataForContract: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/data-for-contract',
                tags: ['Contracts'],
                summary: 'Get the data that has been consented for a contract',
                description: 'This route grabs all the data that has been consented for a contract',
            },
            requiredScope: 'contracts-data:read',
        })
        .input(
            PaginationOptionsValidator.extend({
                uri: z.string(),
                query: ConsentFlowDataQueryValidator.default({}),
                limit: consentDataReadLimit,
            })
        )
        .output(PaginatedConsentFlowDataValidator)
        .query(async ({ ctx, input }) => {
            const { profile } = ctx.user;

            const { uri, query, limit, cursor } = input;

            const decodedUri = decodeURIComponent(uri);
            const contract = await getContractByUri(decodedUri);

            if (!contract) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Could not find contract' });
            }

            if (!(await canReadContractData(contract.id, profile.profileId))) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile is not in the contract data audience',
                });
            }

            const contractId = getIdFromUri(uri);

            const page = await getConsentedDataForContract(contractId, profile.profileId, {
                query,
                limit,
                cursor,
            });

            return {
                hasMore: page.hasMore,
                cursor: page.nextCursor,
                records: page.records,
            };
        }),

    getConsentedDataForDid: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/data-for-did',
                tags: ['Contracts'],
                summary: 'Get the data that has been consented by a did',
                description: 'This route grabs all the data that has been consented by a did',
            },
            requiredScope: 'contracts-data:read',
        })
        .input(
            PaginationOptionsValidator.extend({
                did: z.string(),
                query: ConsentFlowDataForDidQueryValidator.default({}),
                limit: consentDataReadLimit,
            })
        )
        .output(PaginatedConsentFlowDataForDidValidator)
        .query(async ({ ctx, input }) => {
            const { profile } = ctx.user;

            const { did, query, limit, cursor } = input;

            const decodedDid = decodeURIComponent(did);
            const otherProfile = await getProfileByDid(decodedDid);

            if (!otherProfile) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Could not find profile for did',
                });
            }

            const results = await getConsentedDataBetweenProfiles(
                profile.profileId,
                otherProfile.profileId,
                { query, limit, cursor, domain: ctx.domain }
            );

            const data = results.records;

            return {
                hasMore: results.hasMore,
                cursor: results.nextCursor,
                records: data,
            };
        }),

    getContractConnections: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/consent-flow-contracts/connections',
                tags: ['Contracts'],
                summary: 'Get the current connections of a contract',
                description:
                    'Snapshot of who is currently connected to a contract: one record per consenter whose terms are live, awaiting re-consent or suspended, and not expired. Identifiers only. To stay in sync, read `latestCursor` from the Integration event feed, page through this snapshot, then follow the feed from that cursor; take a new snapshot when the feed answers CURSOR_EXPIRED. The caller must be the contract owner, a contract writer or a data recipient. A profile that only sent a referral and is no longer a data recipient cannot read it, and receives no consent events for the contract either. Each request reads a bounded number of rows, so a page can hold fewer than `limit` records, or none, while `hasMore` is true: keep following `cursor` until `hasMore` is false.',
            },
            requiredScope: 'contracts-data:read',
        })
        .input(
            z.object({
                contractUri: z.string(),
                limit: z.number().int().min(1).max(200).default(100),
                cursor: z.string().optional(),
            })
        )
        .output(PaginatedContractConnectionsValidator)
        .query(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const contract = await getContractByUri(decodeURIComponent(input.contractUri));

            if (!contract) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Could not find contract' });
            }

            if (!(await canReadContractConnections(contract.id, profile.profileId))) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile is not in the contract data audience',
                });
            }

            try {
                return await getContractConnections(contract.id, profile.profileId, {
                    limit: input.limit,
                    cursor: input.cursor,
                    domain: ctx.domain,
                });
            } catch (error) {
                if (error instanceof InvalidContractConnectionsCursorError) {
                    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid cursor' });
                }

                throw error;
            }
        }),

    getConsentedData: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/data',
                tags: ['Contracts'],
                summary: 'Get the data that has been consented for all of your contracts',
                description:
                    'This route grabs all the data that has been consented for all of your contracts',
            },
            requiredScope: 'contracts-data:read',
        })
        .input(
            PaginationOptionsValidator.extend({
                limit: consentDataReadLimit,
                query: ConsentFlowDataQueryValidator.default({}),
            }).default({ limit: 25, query: {} })
        )
        .output(PaginatedConsentFlowDataValidator)
        .query(async ({ ctx, input }) => {
            const { profile } = ctx.user;

            const { query, limit, cursor } = input;

            const page = await getConsentedDataForProfile(profile.profileId, {
                query,
                limit,
                cursor,
            });

            return {
                hasMore: page.hasMore,
                cursor: page.nextCursor,
                records: page.records,
            };
        }),

    writeCredentialToContract: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/write',
                tags: ['Contracts'],
                summary: 'Writes a boost credential to a did that has consented to a contract',
                description: 'Writes a boost credential to a did that has consented to a contract',
            },
            requiredScope: 'contracts-data:write',
        })
        .input(
            z.object({
                did: z.string(),
                contractUri: z.string(),
                boostUri: z.string(),
                credential: VCValidator.or(JWEValidator),
                /** 'suggest' lands it for the holder to accept even where the app may write. */
                mode: z.enum(['suggest']).optional(),
                expectedExternalGrant: ConsentFlowExternalGrantExpectationValidator.optional(),
            })
        )
        .output(z.string())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { domain } = ctx;
            const { did, contractUri, boostUri, credential, mode } = input;

            const decodedDid = decodeURIComponent(did);
            // Get the other profile by DID
            const otherProfile = await getProfileByDid(decodedDid);
            if (!otherProfile) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Profile not found. Are you sure this person exists?',
                });
            }

            // Check if relationship is blocked
            const isBlocked = await isRelationshipBlocked(profile, otherProfile);
            if (isBlocked) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Profile not found. Are you sure this person exists?',
                });
            }

            const decodedContractUri = decodeURIComponent(contractUri);
            // Get contract details
            const contractDetails = await getContractDetailsByUri(decodedContractUri);
            if (!contractDetails) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Could not find contract',
                });
            }
            if (contractDetails.contract.status === 'retired') {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'This contract is no longer active',
                });
            }
            const terms = await getContractTermsForProfile(otherProfile, contractDetails.contract);
            assertLatestContractApproval(
                terms,
                Number(contractDetails.contract.currentVersion ?? 1)
            );

            if (
                !(await hasProfileConsentedToContract(otherProfile, contractDetails.contract)) ||
                !terms
            ) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Target profile has not consented to this contract',
                });
            }

            // Get the boost and verify permissions (similar to sendBoost)
            const boost = await getBoostByUri(boostUri);
            if (!boost) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Could not find boost',
                });
            }

            // Verify the user has permission to issue this boost
            if (!(await canProfileIssueBoost(profile, boost))) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not have permissions to issue boost',
                });
            }

            if (isDraftBoost(boost)) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Draft Boosts can not be sent. Only Published Boosts can be sent.',
                });
            }

            // Check if this boost category is allowed in the contract's terms

            // Check if the boost category is included in the contract terms
            const boostCategory = boost.category;
            if (boostCategory) {
                const categoryAllowed = terms.terms.write?.credentials?.categories?.[boostCategory];
                if (!categoryAllowed) {
                    throw new TRPCError({
                        code: 'FORBIDDEN',
                        message: `Target profile has not consented to receive boosts in the ${boostCategory} category`,
                    });
                }
            }

            // Ensure the current profile is an approved writer and not explicitly denied
            const writers = await getWritersForContract(contractDetails.contract);
            const isWriter = writers.some(writer => writer.profileId === profile.profileId);
            if (!isWriter) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not have permission to write to this contract',
                });
            }

            if (terms.terms.deniedWriters?.includes(profile.profileId)) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Profile is explicitly denied from writing to this contract',
                });
            }

            // Use the sendBoost helper to issue the credential with contract relationship
            return sendBoost({
                from: { type: 'profile', profile },
                to: otherProfile,
                boost,
                credential,
                domain,
                skipNotification: true,
                autoAcceptCredential: false,
                contractTerms: terms,
                forceSuggest: mode === 'suggest',
                expectedExternalGrant: input.expectedExternalGrant,
            });
        }),

    writeCredentialToContractViaSigningAuthority: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/write/via-signing-authority',
                tags: ['Contracts'],
                summary:
                    'Write credential through signing authority for a DID consented to a contract',
                description:
                    'Issues and sends a boost credential via a registered signing authority to a DID that has consented to a contract. An optional idempotencyKey (1-256 characters) is scoped to the domain, contract and writer. The same request replays its credential URI for 24 hours after completion, only while current consent and any expectedExternalGrant pass. A changed request or an unconfirmed attempt returns CONFLICT. Cannot be combined with referralSelfTest.',
            },
            requiredScope: 'contracts-data:write',
        })
        .input(
            z
                .object({
                    did: z.string(),
                    contractUri: z.string(),
                    boostUri: z.string(),
                    signingAuthority: z.object({
                        name: z.string(),
                        endpoint: z.string(),
                    }),
                    /** 'suggest' lands it for the holder to accept even where the app may write. */
                    mode: z.enum(['suggest']).optional(),
                    expectedExternalGrant: ConsentFlowExternalGrantExpectationValidator.optional(),
                    referralSelfTest: ReferralSelfTestIssuanceValidator.optional(),
                    idempotencyKey: z.string().min(1).max(256).optional(),
                })
                .refine(input => !input.idempotencyKey || !input.referralSelfTest, {
                    message: 'Use either idempotencyKey or referralSelfTest, not both.',
                })
        )
        .output(z.string())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { did, contractUri, boostUri, signingAuthority, mode, referralSelfTest } = input;
            if (
                referralSelfTest &&
                (mode !== 'suggest' ||
                    ctx.domain !== 'staging.network.learncard.com' ||
                    environment.DOMAIN_NAME !== ctx.domain)
            )
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Referral self-test suggestions require the staging network.',
                });
            const normalizedSigningAuthority = {
                ...signingAuthority,
                name: signingAuthority.name.toLowerCase(),
            };

            const decodedDid = decodeURIComponent(did);
            const decodedContractUri = decodeURIComponent(contractUri);
            // Get recipient profile
            const otherProfile = await getProfileByDid(decodedDid);
            if (!otherProfile) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Profile not found. Are you sure this person exists?',
                });
            }

            // Check blocked relationship
            const isBlocked = await isRelationshipBlocked(profile, otherProfile);
            if (isBlocked) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Profile not found. Are you sure this person exists?',
                });
            }

            // Get contract details
            const contractDetails = await getContractDetailsByUri(decodedContractUri);
            if (!contractDetails) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Could not find contract' });
            }
            if (contractDetails.contract.status === 'retired') {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'This contract is no longer active',
                });
            }
            const terms = await getContractTermsForProfile(otherProfile, contractDetails.contract);
            assertLatestContractApproval(
                terms,
                Number(contractDetails.contract.currentVersion ?? 1)
            );

            // Verify consent
            if (
                !(await hasProfileConsentedToContract(otherProfile, contractDetails.contract)) ||
                !terms
            ) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Target profile has not consented to this contract',
                });
            }

            // Get boost and verify permissions
            const boost = await getBoostByUri(boostUri);
            if (!boost) throw new TRPCError({ code: 'NOT_FOUND', message: 'Could not find boost' });
            if (!(await canProfileIssueBoost(profile, boost))) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not have permissions to issue boost',
                });
            }
            if (isDraftBoost(boost)) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Draft Boosts can not be sent. Only Published Boosts can be sent.',
                });
            }

            // Check category allowed
            const boostCategory = boost.category;
            if (boostCategory) {
                const categoryAllowed = terms.terms.write?.credentials?.categories?.[boostCategory];
                if (!categoryAllowed) {
                    throw new TRPCError({
                        code: 'FORBIDDEN',
                        message: `Target profile has not consented to receive boosts in the ${boostCategory} category`,
                    });
                }
            }

            // Ensure the current profile is an approved writer and not explicitly denied
            const writers = await getWritersForContract(contractDetails.contract);
            const isWriter = writers.some(writer => writer.profileId === profile.profileId);
            if (!isWriter) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not have permission to write to this contract',
                });
            }

            if (terms.terms.deniedWriters?.includes(profile.profileId)) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Profile is explicitly denied from writing to this contract',
                });
            }

            // Prepare unsigned VC
            let unsignedVc: UnsignedVC;
            try {
                unsignedVc = JSON.parse(boost.dataValues.boost);
                if (isVC2Format(unsignedVc)) {
                    unsignedVc.validFrom = new Date().toISOString();
                } else {
                    unsignedVc.issuanceDate = new Date().toISOString();
                }
                unsignedVc.issuer = { id: getDidWeb(ctx.domain, profile.profileId) };
                setCredentialSubjectIds(unsignedVc, getDidWeb(ctx.domain, otherProfile.profileId));
                if (unsignedVc?.type?.includes('BoostCredential')) unsignedVc.boostId = boostUri;
                // Inject OBv3 skill alignments based on boost's framework/skills
                await injectObv3AlignmentsIntoCredentialForBoost(unsignedVc, boost, ctx.domain);
            } catch (e) {
                console.error('Failed to parse boost', e);
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'Failed to parse boost',
                });
            }

            // Get signing authority
            const sa = await getSigningAuthorityForUserByName(
                profile,
                normalizedSigningAuthority.endpoint,
                normalizedSigningAuthority.name
            );
            if (!sa) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Could not find signing authority for boost',
                });
            }

            let referralSelfTestClaim: ReferralSelfTestIssuanceClaim | undefined;
            if (referralSelfTest) {
                const { requestId, termsUri, contractVersion, audienceVersion } = referralSelfTest;
                const { referral } = terms;
                const contract = contractDetails.contract;
                const stage = ctx.domain;
                if (
                    !referral ||
                    referral.requestId !== requestId ||
                    !referral.externalReferenceId ||
                    !/^referral-self-test-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(
                        referral.externalReferenceId
                    ) ||
                    termsUri !== constructUri('terms', terms.id, stage) ||
                    contractUri !== constructUri('contract', contract.id, stage) ||
                    boostUri !== constructUri('boost', boost.id, stage) ||
                    did !== getDidWeb(stage, otherProfile.profileId) ||
                    !boost.category ||
                    boost.status !== 'LIVE' ||
                    !(await getProfilesThatManageAProfile(profile.profileId)).some(
                        manager => manager.profileId === otherProfile.profileId
                    )
                )
                    throw new TRPCError({
                        code: 'FORBIDDEN',
                        message:
                            'The staged test request, learner, or outcome could not be verified.',
                    });

                const attempt = await reserveReferralSelfTestIssuance({
                    domain: stage,
                    contractId: contract.id,
                    termsId: terms.id,
                    recipientId: otherProfile.profileId,
                    requestId,
                    requesterId: referral.requestedBy,
                    externalReferenceId: referral.externalReferenceId,
                    issuerId: profile.profileId,
                    boostId: boost.id,
                    contractVersion,
                    audienceVersion,
                    signingAuthority: { ...normalizedSigningAuthority, did: sa.relationship.did },
                });
                if (attempt.status === 'complete')
                    return getCredentialUri(attempt.credentialId, stage);
                referralSelfTestClaim = attempt.claim;
            }

            let contractWriteKeyClaim: ContractWriteKeyClaim | undefined;
            if (input.idempotencyKey) {
                const attempt = await reserveContractWriteKey({
                    domain: ctx.domain,
                    contractId: contractDetails.contract.id,
                    writerProfileId: profile.profileId,
                    recipientId: otherProfile.profileId,
                    termsId: terms.id,
                    expectedVersion: terms.consentedVersion,
                    boostId: boost.id,
                    signingAuthority: normalizedSigningAuthority,
                    mode,
                    idempotencyKey: input.idempotencyKey,
                    expectedExternalGrant: input.expectedExternalGrant,
                });
                switch (attempt.status) {
                    case 'complete':
                        return getCredentialUri(attempt.credentialId, ctx.domain);
                    case 'claimed':
                        contractWriteKeyClaim = attempt.claim;
                        break;
                }
            }

            // Issue VC with signing authority
            let credential: IssuedCredential;
            try {
                credential = await issueCredentialWithSigningAuthority(
                    { type: 'profile', profile },
                    unsignedVc,
                    sa,
                    ctx.domain
                );
            } catch (e) {
                console.error('Failed to issue VC with signing authority', e);
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'Could not issue VC with signing authority',
                });
            }

            // Send the boost
            return sendBoost({
                from: { type: 'profile', profile },
                to: otherProfile,
                boost,
                credential,
                domain: ctx.domain,
                skipNotification: true,
                autoAcceptCredential: false,
                contractTerms: terms,
                forceSuggest: mode === 'suggest',
                expectedExternalGrant: input.expectedExternalGrant,
                ...(referralSelfTestClaim && {
                    credentialId: referralSelfTestClaim.credentialId,
                    referralSelfTestClaim,
                }),
                ...(contractWriteKeyClaim && {
                    credentialId: contractWriteKeyClaim.credentialId,
                    contractWriteKeyClaim,
                }),
            });
        }),

    consentToContract: guardianGatedRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/consent',
                tags: ['Contracts'],
                summary: 'Consent To Contract',
                description: 'Consents to a Contract with a hard set of terms',
            },
            requiredScope: 'contracts:write',
        })
        .input(
            z.object({
                terms: ConsentFlowTermsValidator,
                contractUri: z.string(),
                expiresAt: z.string().optional(),
                oneTime: z.boolean().optional(),
                audienceVersion: z.number().int().nonnegative().optional(),
                expectedRequestId: z.string().min(1).optional(),
                recipientToken: z.string().optional(), // SmartResume recipientToken needed for API call
            })
        )
        .output(z.object({ termsUri: z.string(), redirectUrl: z.string().optional() }))
        .mutation(async ({ input, ctx }) => {
            const { profile } = ctx.user;
            const { isChildAccount, hasGuardianApproval, guardianIdentity } = ctx;

            if (isChildAccount && !hasGuardianApproval) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Child accounts require guardian approval to consent to contracts',
                });
            }

            const {
                terms,
                contractUri,
                expiresAt,
                oneTime,
                recipientToken,
                audienceVersion,
                expectedRequestId,
            } = input;

            const contractDetails = await getContractDetailsByUri(contractUri);

            if (!contractDetails) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Could not find contract' });
            }
            if (contractDetails.contract.status === 'retired') {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'This contract is no longer active',
                });
            }

            if (
                contractDetails.contract.expiresAt?.trim() &&
                (!Number.isFinite(Date.parse(contractDetails.contract.expiresAt)) ||
                    Date.parse(contractDetails.contract.expiresAt) <= Date.now())
            ) {
                throw new TRPCError({ code: 'CONFLICT', message: 'This contract has expired.' });
            }
            const isSmartResume =
                contractUri === environment.SMART_RESUME_CONTRACT_URI ||
                contractUri ===
                    'lc:network:network.learncard.com/trpc:contract:55b738f0-49f4-4b33-b6c1-afa99b605cd6';
            if (isSmartResume && !recipientToken) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Missing recipientToken for SmartResume',
                });
            }
            const previousTerms = await getContractTermsForProfile(
                profile,
                contractDetails.contract
            );
            const now = Date.now();
            const expiredTerms = !isConsentExpiryActive(previousTerms?.expiresAt, now);
            // An older accepted version can have its own expiry. A missing legacy version
            // record follows the request write's fallback to the Terms' own expiry.
            const acceptedVersion =
                !isSmartResume && previousTerms?.status === 'live' && !expiredTerms
                    ? await getConsentFlowContractVersion(
                          contractDetails.contract.id,
                          Number(previousTerms.consentedVersion ?? 1)
                      )
                    : undefined;
            const expiredLiveConsent =
                previousTerms?.status === 'live' &&
                (expiredTerms || !isConsentExpiryActive(acceptedVersion?.expiresAt, now));

            if (isSmartResume || !expiredLiveConsent || !expectedRequestId)
                assertLatestContractApproval(
                    previousTerms,
                    Number(contractDetails.contract.currentVersion ?? 1)
                );
            if (expectedRequestId) {
                const request = await getStoredContractRequest(
                    contractDetails.contract.id,
                    profile.profileId,
                    { mode: 'internal', requestId: expectedRequestId }
                );
                if (request?.requestId === expectedRequestId && request.liveReferral) {
                    if (
                        !guardianIdentity &&
                        previousTerms &&
                        (await hasGuardianApprovalHistory(previousTerms))
                    ) {
                        throw new TRPCError({
                            code: 'FORBIDDEN',
                            message: 'This consent requires approval from a current guardian',
                        });
                    }
                    const termsId = await acceptContractRequestOnLiveConsent({
                        contractId: contractDetails.contract.id,
                        targetProfileId: profile.profileId,
                        requestId: expectedRequestId,
                        audienceVersion,
                        domain: ctx.domain,
                    });
                    if (!termsId)
                        throw new TRPCError({
                            code: 'CONFLICT',
                            message:
                                'The referral or active consent changed. Review the invitation again.',
                        });
                    return { termsUri: constructUri('terms', termsId, ctx.domain) };
                }
            }

            const retrySmartResume =
                isSmartResume &&
                Boolean(previousTerms?.smartResumeFingerprint) &&
                (previousTerms?.status === 'live' ||
                    (previousTerms?.status === 'consumed' && previousTerms.oneTime));

            if (!retrySmartResume && previousTerms?.status === 'live' && !expiredLiveConsent) {
                try {
                    await upsertRequestedForRelationship(
                        contractDetails.contract.id,
                        profile.profileId,
                        'accepted'
                    );
                } catch {}
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: "You've already consented to this contract!",
                });
            }

            if (!guardianIdentity) {
                if (previousTerms && (await hasGuardianApprovalHistory(previousTerms))) {
                    throw new TRPCError({
                        code: 'FORBIDDEN',
                        message: 'This consent requires approval from a current guardian',
                    });
                }
            }

            // Outcome selections can only be attached through updateReferralOutcome.
            delete terms.outcomes;
            if (!areTermsValid(terms, contractDetails.contract.contract)) {
                throw new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid Terms for Contract' });
            }

            if (terms.deniedWriters?.length) {
                terms.deniedWriters = await resolveAndValidateDeniedWriters(
                    contractDetails.contract,
                    terms.deniedWriters,
                    ctx.domain
                );
            }

            const fingerprint = isSmartResume
                ? smartResumeFingerprint({
                      terms,
                      expiresAt,
                      oneTime,
                      audienceVersion,
                      recipientToken,
                      expectedRequestId,
                  })
                : undefined;
            // A completed one-time snapshot can be followed by a new reviewed decision.
            // Identical submissions still replay the completed upload instead.
            const newDecisionAfterOneTime =
                retrySmartResume &&
                previousTerms?.status === 'consumed' &&
                previousTerms.oneTime &&
                previousTerms.smartResumePublicationStatus === 'succeeded' &&
                fingerprint !== previousTerms.smartResumeFingerprint;
            if (!retrySmartResume || newDecisionAfterOneTime)
                await consentToContract(
                    profile,
                    contractDetails,
                    {
                        terms,
                        expiresAt: expiresAt ?? (expiredTerms ? '' : undefined),
                        oneTime,
                        audienceVersion,
                        expectedRequestId,
                        smartResumeFingerprint: fingerprint,
                        guardianApproval: guardianIdentity
                            ? {
                                  guardianProfileId: guardianIdentity.profileId,
                                  guardianDid: guardianIdentity.did,
                                  approvedAt: new Date().toISOString(),
                                  contractUpdatedAt: contractDetails.contract.updatedAt,
                              }
                            : undefined,
                    },
                    ctx.domain
                );

            const relationship = await getContractTermsForProfile(
                profile,
                contractDetails.contract
            );

            if (!relationship) {
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'Internal Error. Could not find the newly created terms ',
                });
            }

            const redirectUrl = isSmartResume
                ? await publishSmartResume({
                      contractId: contractDetails.contract.id,
                      profileId: profile.profileId,
                      termsId: relationship.id,
                      fingerprint: fingerprint!,
                      audienceVersion,
                      expectedRequestId,
                      upload: acceptedTerms =>
                          uploadSmartResume(acceptedTerms, ctx.user.did, recipientToken!),
                  })
                : undefined;
            return { termsUri: constructUri('terms', relationship.id, ctx.domain), redirectUrl };
        }),

    getConsentedContracts: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contracts/consent',
                tags: ['Contracts'],
                summary: 'Gets Consented Contracts',
                description: 'Gets all consented contracts for a user',
            },
            requiredScope: 'contracts:read',
        })
        .input(
            PaginationOptionsValidator.extend({
                query: ConsentFlowTermsQueryValidator.default({}),
                limit: PaginationOptionsValidator.shape.limit.default(25),
            }).default({ limit: 25, query: {} })
        )
        .output(PaginatedConsentFlowTermsValidator)
        .query(async ({ input, ctx }) => {
            const { profile } = ctx.user;

            const { query, limit, cursor } = input;

            const results = await getConsentedContractsForProfile(profile, {
                query,
                limit: limit + 1,
                cursor,
                domain: ctx.domain,
            });

            const contracts = results.slice(0, limit);

            return {
                hasMore: results.length > limit,
                cursor: contracts.length
                    ? encodeConsentedDataCursor(
                          contracts.at(-1)!.terms.updatedAt ??
                              contracts.at(-1)!.terms.createdAt ??
                              '',
                          contracts.at(-1)!.terms.id
                      )
                    : undefined,
                records: contracts.map(record => ({
                    contract: {
                        contract: record.contract.contract,
                        name: record.contract.name,
                        subtitle: record.contract.subtitle,
                        description: record.contract.description,
                        reasonForAccessing: record.contract.reasonForAccessing,
                        needsGuardianConsent: record.contract.needsGuardianConsent,
                        redirectUrl: record.contract.redirectUrl,
                        frontDoorBoostUri: record.contract.frontDoorBoostUri,
                        image: record.contract.image,
                        createdAt: record.contract.createdAt,
                        updatedAt: record.contract.updatedAt,
                        uri: constructUri('contract', record.contract.id, ctx.domain),
                        owner: updateDidForProfile(ctx.domain, record.owner),
                        ...(record.contract.expiresAt
                            ? { expiresAt: record.contract.expiresAt }
                            : {}),
                        autoBoosts: record.autoBoosts,
                        audienceVersion: Number(record.contract.audienceVersion ?? 0),
                        version: Number(record.contract.currentVersion ?? 1),
                        status: record.contract.status === 'retired' ? 'retired' : 'active',
                        latestUpdate: record.contract.latestUpdate,
                        recipients: record.recipients.map(recipient =>
                            publicContractRecipient(ctx.domain, recipient)
                        ),
                    },
                    uri: constructUri('terms', record.terms.id, ctx.domain),
                    terms: record.terms.terms,
                    ...(record.terms.referral ? { referral: record.terms.referral } : {}),
                    ...(record.terms.expiresAt ? { expiresAt: record.terms.expiresAt } : {}),
                    ...(record.terms.oneTime ? { oneTime: record.terms.oneTime } : {}),
                    consenter: updateDidForProfile(ctx.domain, profile),
                    status: record.terms.status,
                    consentedVersion: Number(record.terms.consentedVersion ?? 1),
                    lastReviewedVersion: Number(
                        record.terms.lastReviewedVersion ?? record.terms.consentedVersion ?? 1
                    ),
                    ...(record.cumulativeUpdate
                        ? { cumulativeUpdate: record.cumulativeUpdate }
                        : {}),
                    ...(record.terms.reconsentDeadline
                        ? { reconsentDeadline: record.terms.reconsentDeadline }
                        : {}),
                    ...(record.terms.newOptionsUntil
                        ? { newOptionsUntil: record.terms.newOptionsUntil }
                        : {}),
                })),
            };
        }),

    updateConsentedContractTerms: guardianGatedRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/consent/update',
                tags: ['Contracts'],
                summary: 'Updates Contract Terms',
                description: 'Updates the terms for a consented contract',
            },
            requiredScope: 'contracts:write',
        })
        .input(
            z.object({
                uri: z.string(),
                terms: ConsentFlowTermsValidator,
                acceptVersion: z.number().int().positive().optional(),
                expiresAt: z.string().optional(),
                oneTime: z.boolean().optional(),
                audienceVersion: z.number().int().nonnegative().optional(),
            })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { isChildAccount, hasGuardianApproval, guardianIdentity } = ctx;

            if (isChildAccount && !hasGuardianApproval) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message:
                        'Child accounts require guardian approval to update consented contract terms',
                });
            }

            const { uri, terms, acceptVersion, expiresAt, oneTime, audienceVersion } = input;

            const decodedUri = decodeURIComponent(uri);
            const relationship = await getContractTermsByUri(decodedUri);

            if (!relationship) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Could not find contract terms',
                });
            }

            if (relationship.consenter.profileId !== profile.profileId) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not own terms',
                });
            }
            if (relationship.contract.status === 'retired') {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'This contract is no longer active',
                });
            }

            if (!guardianIdentity && (await hasGuardianApprovalHistory(relationship.terms))) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'This consent requires approval from a current guardian',
                });
            }

            if (!acceptVersion) {
                assertLatestContractApproval(
                    relationship.terms,
                    Number(relationship.contract.currentVersion ?? 1)
                );
                if (relationship.terms.status !== 'live') {
                    throw new TRPCError({
                        code: 'FORBIDDEN',
                        message: 'Only live contract terms can be updated',
                    });
                }
            }
            const acceptedContractVersion = await getConsentFlowContractVersion(
                relationship.contract.id,
                acceptVersion ?? Number(relationship.contract.currentVersion ?? 1)
            );
            if (!acceptedContractVersion) {
                throw new TRPCError({ code: 'BAD_REQUEST', message: 'Unknown contract version' });
            }
            if (!areTermsValid(terms, acceptedContractVersion.contract)) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'New Terms are invalid for Contract',
                });
            }

            if (terms.deniedWriters?.length) {
                terms.deniedWriters = await resolveAndValidateDeniedWriters(
                    relationship.contract,
                    terms.deniedWriters,
                    ctx.domain
                );
            }

            const changes = {
                terms,
                // A blank expiresAt ('') clears the expiry, as it always did; omitted means
                // no change. Callers that only edit terms leave expiresAt out (LC-2462).
                expiresAt,
                oneTime,
                audienceVersion,
                ...(guardianIdentity
                    ? {
                          guardianApproval: {
                              guardianProfileId: guardianIdentity.profileId,
                              guardianDid: guardianIdentity.did,
                              approvedAt: new Date().toISOString(),
                              contractUpdatedAt: relationship.contract.updatedAt,
                          },
                      }
                    : {}),
            };
            if (acceptVersion) {
                await reconsentTerms(relationship, { ...changes, acceptVersion }, ctx.domain);
            } else {
                await updateTerms(relationship, changes, ctx.domain);
            }
            await deleteStorageForUri(uri);

            return true;
        }),

    deleteCredentialFromAllContracts: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/consent/prune-deleted-uris',
                tags: ['Contracts'],
                summary: 'Delete credential references from all consent terms',
                description:
                    'Removes deleted credential URIs from any live consent terms that still reference them',
            },
            requiredScope: 'contracts:write',
        })
        .input(
            z.object({
                deletedUris: z.string().array().min(1),
            })
        )
        .output(
            z.object({
                contractsUpdated: z.number(),
                removedSharedUris: z.number(),
            })
        )
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { deletedUris } = input;

            const uniqueDeletedUris = [...new Set(deletedUris.filter(uri => Boolean(uri)))];
            if (!uniqueDeletedUris.length) {
                return { contractsUpdated: 0, removedSharedUris: 0 };
            }

            const pageSize = 100;
            const allContracts: Awaited<ReturnType<typeof getConsentedContractsForProfile>> = [];
            let contractsUpdated = 0;
            let removedSharedUris = 0;
            let cursor: string | undefined = undefined;

            do {
                const results = await getConsentedContractsForProfile(profile, {
                    query: {},
                    limit: pageSize + 1,
                    cursor,
                    domain: ctx.domain,
                });

                const contracts = results.slice(0, pageSize);
                allContracts.push(...contracts);

                cursor =
                    results.length > pageSize && contracts.length
                        ? encodeConsentedDataCursor(
                              contracts.at(-1)!.terms.updatedAt ??
                                  contracts.at(-1)!.terms.createdAt ??
                                  '',
                              contracts.at(-1)!.terms.id
                          )
                        : undefined;
            } while (cursor);

            for (const contract of allContracts) {
                if (contract.terms.status && contract.terms.status !== 'live') {
                    continue;
                }

                const removed = await pruneDeletedUrisFromConsentTerms(
                    contract.terms,
                    uniqueDeletedUris
                );

                if (!removed) continue;

                contractsUpdated += 1;
                removedSharedUris += removed;
            }

            return { contractsUpdated, removedSharedUris };
        }),

    withdrawConsent: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'DELETE',
                path: '/consent-flow-contract/consent/withdraw',
                tags: ['Contracts'],
                summary: 'Withdraws Consent',
                description:
                    'Withdraws consent by marking the terms as withdrawn, clearing attached outcome references, and removing the cached data for the terms URI. Retains the consent record and transaction history for audit. Previously delivered credential copies are not deleted.',
            },
            requiredScope: 'contracts:write',
        })
        .input(z.object({ uri: z.string() }))
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;

            const { uri } = input;

            const decodedUri = decodeURIComponent(uri);
            const relationship = await getContractTermsByUri(decodedUri);

            if (!relationship) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Could not find contract terms',
                });
            }

            if (relationship.consenter.profileId !== profile.profileId) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not own terms',
                });
            }

            await Promise.all([withdrawTerms(relationship, ctx.domain), deleteStorageForUri(uri)]);

            return true;
        }),

    getTermsTransactionHistory: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/consent/history',
                tags: ['Contracts'],
                summary: 'Gets Transaction History',
                description:
                    'Gets the transaction history for a set of Consent Flow Contract Terms',
            },
            requiredScope: 'contracts:read',
        })
        .input(
            PaginationOptionsValidator.extend({
                uri: z.string(),
                query: ConsentFlowTransactionsQueryValidator.default({}),
                limit: PaginationOptionsValidator.shape.limit.default(25),
            })
        )
        .output(PaginatedConsentFlowTransactionsValidator)
        .query(async ({ input, ctx }) => {
            const { profile } = ctx.user;
            const { uri, query, limit, cursor } = input;

            const decodedUri = decodeURIComponent(uri);
            const relationship = await getContractTermsByUri(decodedUri);

            if (!relationship) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Could not find contract terms',
                });
            }

            if (relationship.consenter.profileId !== profile.profileId) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not own terms',
                });
            }

            const termsId = getIdFromUri(uri);

            const results = await getTransactionsForTerms(termsId, {
                query,
                limit: limit + 1,
                cursor,
            });

            const transactions = results.slice(0, limit);

            const hasMore = results.length > limit;
            const lastTransaction = transactions.at(-1);
            const nextCursor = lastTransaction
                ? encodeConsentedDataCursor(lastTransaction.date, lastTransaction.id)
                : undefined;
            return {
                hasMore,
                cursor: nextCursor,
                records: transactions.map(transaction => {
                    const { credentials, ...rest } = transaction;

                    return {
                        ...rest,
                        uris: credentials.map(credential =>
                            getCredentialUri(credential.id, ctx.domain)
                        ),
                    };
                }),
            };
        }),

    verifyConsent: openRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/consent-flow-contract/verify',
                tags: ['Contracts'],
                summary: 'Verifies that a profile has consented to a contract',
                description: 'Checks if a profile has consented to the specified contract',
            },
        })
        .input(z.object({ uri: z.string(), profileId: z.string() }))
        .output(z.boolean())
        .query(async ({ input, ctx }) => {
            const { uri, profileId } = input;

            const resolvedProfileId = await getProfileIdFromString(profileId, ctx.domain);
            if (!resolvedProfileId) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Profile not found' });
            }

            const decodedUri = decodeURIComponent(uri);
            const contract = await getContractByUri(decodedUri);

            if (!contract) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Could not find contract' });
            }
            if (contract.status === 'retired') return false;

            if (contract.expiresAt && new Date() > new Date(contract.expiresAt)) return false;

            const terms = await getContractTermsForProfile(resolvedProfileId, contract);

            if (!terms) return false;

            if (terms.status !== 'live') return false;
            if (
                terms.consentedVersion !== undefined &&
                terms.consentedVersion < Number(contract.currentVersion ?? 1)
            )
                return false;

            if (terms.expiresAt && new Date() > new Date(terms.expiresAt)) return false;

            return true;
        }),

    syncCredentialsToContract: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/sync',
                tags: ['Contracts'],
                summary: 'Sync credentials to a contract',
                description: 'Syncs credentials to a contract that the profile has consented to',
            },
            requiredScope: 'contracts-data:write',
        })
        .input(
            z.object({
                termsUri: z.string(),
                // Omitted for backwards-compatible, explicitly selected credential sharing.
                automatic: z.boolean().optional(),
                audienceVersion: z.number().int().nonnegative().optional(),
                categories: z.record(z.string(), z.string().array()),
                fieldGenerations: z.record(z.string(), ProfileFieldGenerationValidator).optional(),
            })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { termsUri, categories, audienceVersion, automatic, fieldGenerations } = input;

            // Verify the terms exist and belong to this profile
            const relationship = await getContractTermsByUri(termsUri);

            if (!relationship) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Could not find contract terms',
                });
            }

            if (relationship.consenter.profileId !== profile.profileId) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not own these terms',
                });
            }
            if (relationship.contract.status === 'retired') {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'This contract is no longer active',
                });
            }

            assertLatestContractApproval(
                relationship.terms,
                Number(relationship.contract.currentVersion ?? 1)
            );
            // Check if the terms are still live
            if (relationship.terms.status !== 'live') {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Cannot sync credentials to terms that are not live',
                });
            }

            // Check if the terms have expired
            if (
                relationship.terms.expiresAt &&
                new Date() > new Date(relationship.terms.expiresAt)
            ) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Cannot sync credentials to expired terms',
                });
            }

            // Verify all categories exist in the contract
            const contractCategories = relationship.contract.contract.read?.credentials?.categories;
            if (!contractCategories) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Contract does not define any credential categories',
                });
            }

            // Check each category exists in the contract
            for (const category of Object.keys(categories)) {
                if (!contractCategories[category]) {
                    throw new TRPCError({
                        code: 'BAD_REQUEST',
                        message: `Category "${category}" is not defined in the contract`,
                    });
                }
            }

            // Ensure there are credentials to sync
            const totalCredentials = Object.values(categories).reduce(
                (total, uris) => total + uris.length,
                0
            );
            if (totalCredentials === 0) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'No credentials provided to sync',
                });
            }

            // Sync the credentials
            const result = await syncCredentialsToContract(
                relationship,
                categories,
                audienceVersion,
                ctx.domain,
                automatic,
                fieldGenerations
            );

            return result;
        }),

    updateReferralOutcome: guardianGatedRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/outcome',
                tags: ['Contracts'],
                summary: 'Attach or remove a referral outcome',
                description: 'Adds or removes one encrypted outcome URI from consent terms',
            },
            requiredScope: 'contracts-data:write',
        })
        .input(
            z
                .object({
                    termsUri: z.string(),
                    uri: z.string(),
                    audienceVersion: z.number().int().nonnegative().optional(),
                    remove: z.boolean().default(false),
                })
                .refine(input => input.remove || isReferralOutcomeUri(input.uri), {
                    message: 'Invalid credential URI',
                    path: ['uri'],
                })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const relationship = await getContractTermsByUri(input.termsUri);
            if (!relationship)
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Could not find contract terms',
                });
            if (relationship.consenter.profileId !== profile.profileId)
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not own these terms',
                });
            const { isChildAccount, hasGuardianApproval, guardianIdentity } = ctx;
            assertLatestContractApproval(
                relationship.terms,
                Number(relationship.contract.currentVersion ?? 1)
            );
            if (relationship.terms.status !== 'live')
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Only live contract terms can attach an outcome',
                });
            if (isChildAccount && !hasGuardianApproval)
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message:
                        'Child accounts require guardian approval to update consented contract terms',
                });
            if (!guardianIdentity && (await hasGuardianApprovalHistory(relationship.terms)))
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'This consent requires approval from a current guardian',
                });
            return attachReferralOutcomeToContract(
                relationship,
                input.uri,
                input.audienceVersion ?? Number(relationship.contract.audienceVersion ?? 0),
                ctx.domain,
                input.remove
            );
        }),

    getCredentialsForContract: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contract/credentials',
                tags: ['Contracts'],
                summary: 'Get credentials issued via a contract',
                description: 'Gets all credentials that were issued via a contract',
            },
            requiredScope: 'contracts-data:read',
        })
        .input(
            PaginationOptionsValidator.extend({
                termsUri: z.string(),
                includeReceived: z.boolean().default(true),
                limit: PaginationOptionsValidator.shape.limit.default(25),
            })
        )
        .output(PaginatedContractCredentialsValidator)
        .query(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { domain } = ctx;
            const { termsUri, includeReceived, limit, cursor } = input;

            // Verify the terms exist and belong to this profile
            const terms = await getContractTermsByUri(termsUri);
            if (!terms) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Could not find contract terms',
                });
            }

            if (terms.consenter.profileId !== profile.profileId) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not own these terms',
                });
            }

            const termsId = getIdFromUri(termsUri);

            const results = await getCredentialsForContractTerms(termsId, {
                limit: limit + 1,
                cursor,
                includeReceived,
                profileId: profile.profileId,
            });

            const credentials = results.slice(0, limit);
            const hasMore = results.length > limit;
            const nextCursor = credentials.at(-1)?.date;

            // Format the results with proper URIs
            return {
                hasMore,
                cursor: nextCursor,
                records: credentials.map(cred => ({
                    ...cred,
                    termsUri,
                    contractUri: constructUri('contract', terms.contract.id, domain),
                    credentialUri: constructUri('credential', cred.credentialUri, domain),
                    boostUri: constructUri('boost', cred.boostUri, domain),
                    action:
                        (cred.transaction as { action?: string } | undefined)?.action === 'suggest'
                            ? ('suggest' as const)
                            : ('write' as const),
                })),
            };
        }),

    getAllCredentialsForTerms: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contracts/credentials',
                tags: ['Contracts'],
                summary: 'Get all credentials written to any terms',
                description:
                    'Gets all credentials that were written to any terms owned by this profile',
            },
            requiredScope: 'contracts-data:read',
        })
        .input(
            PaginationOptionsValidator.extend({
                includeReceived: z.boolean().default(false),
                limit: PaginationOptionsValidator.shape.limit.default(25),
                /**
                 * LC-2423: which deliveries to list. Defaults to direct writes, which
                 * clients may store; 'suggest' records wait for the holder to accept.
                 */
                actions: z
                    .array(z.enum(['write', 'suggest']))
                    .min(1)
                    .optional(),
            }).default({ includeReceived: false, limit: 25 })
        )
        .output(PaginatedContractCredentialsValidator)
        .query(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { domain } = ctx;
            const { includeReceived, limit, cursor, actions } = input;

            const results = await getAllCredentialsForProfileTerms(profile.profileId, {
                limit: limit + 1,
                cursor,
                includeReceived,
                actions,
            });

            const credentials = results.slice(0, limit);
            const hasMore = results.length > limit;
            const nextCursor = credentials.at(-1)?.date;

            // Format the results with proper URIs
            return {
                hasMore,
                cursor: nextCursor,
                records: credentials.map(cred => ({
                    ...cred,
                    contractUri: constructUri('contract', cred.contract.id, domain),
                    credentialUri: constructUri('credential', cred.credential.id, domain),
                    boostUri: constructUri('boost', cred.boost.id, domain),
                    termsUri: constructUri('terms', cred.terms.id, domain),
                    action: cred.transaction.action === 'suggest' ? 'suggest' : 'write',
                })),
            };
        }),

    dismissContractSuggestion: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contracts/credentials/dismiss',
                tags: ['Contracts'],
                summary: 'Dismiss a suggested credential',
                description:
                    'Dismisses a credential a contract app suggested (LC-2423). It leaves your incoming list and is recorded on your terms. Idempotent.',
            },
            requiredScope: 'credentials:write',
        })
        .input(z.object({ credentialUri: z.string() }))
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const dismissed = await dismissContractSuggestion(
                ctx.user.profile.profileId,
                getIdFromUri(input.credentialUri)
            );
            if (!dismissed) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'No pending suggestion found for this credential',
                });
            }
            return true;
        }),

    addAutoBoostsToContract: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contracts/autoboosts/add',
                tags: ['Contracts'],
                summary: 'Deprecated: add autoboosts to a contract',
                description:
                    'Deprecated compatibility route. Only the contract owner can add autoboosts through a versioned update; additions require reapproval.',
            },
            requiredScope: 'contracts:write autoboosts:write',
        })
        .input(
            z.object({
                contractUri: z.string(),
                autoboosts: z.array(AutoBoostConfigValidator),
            })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { contractUri, autoboosts } = input;

            const contract = await getContractByUri(contractUri);
            if (!contract)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Contract not found' });

            if (!(await isProfileConsentFlowContractAdmin(profile, contract))) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'You do not have permission to modify autoboosts for this contract.',
                });
            }

            const version = await getConsentFlowContractVersion(
                contract.id,
                Number(contract.currentVersion ?? 1)
            );
            if (!version)
                throw new TRPCError({
                    code: 'PRECONDITION_FAILED',
                    message: 'Contract version snapshot is missing',
                });
            const existingBoostIds = new Set(version.autoboosts.map(boost => boost.id));
            const additions = await Promise.all(
                autoboosts.map(async ab => {
                    const boost = await getBoostByUri(ab.boostUri);
                    if (!boost)
                        throw new TRPCError({
                            code: 'NOT_FOUND',
                            message: `Could not find boost: ${ab.boostUri}`,
                        });
                    if (!(await canProfileIssueBoost(profile, boost))) {
                        throw new TRPCError({
                            code: 'UNAUTHORIZED',
                            message: `Profile does not have permissions to issue boost: ${ab.boostUri}`,
                        });
                    }
                    if (isDraftBoost(boost))
                        throw new TRPCError({
                            code: 'FORBIDDEN',
                            message:
                                'Draft Boosts cannot be used for automatic credential delivery',
                        });
                    const signingAuthorityName = ab.signingAuthority.name.toLowerCase();
                    const signingAuthority = await getSigningAuthorityForUserByName(
                        profile,
                        ab.signingAuthority.endpoint,
                        signingAuthorityName
                    );
                    if (!signingAuthority)
                        throw new TRPCError({
                            code: 'FORBIDDEN',
                            message: `Signing authority "${signingAuthorityName}" at endpoint "${ab.signingAuthority.endpoint}" not found for this profile`,
                        });
                    return {
                        id: boost.id,
                        signingAuthorityEndpoint: ab.signingAuthority.endpoint,
                        signingAuthorityName,
                    };
                })
            );
            const uniqueAdditions = additions.filter(
                (boost, index) =>
                    !existingBoostIds.has(boost.id) &&
                    additions.findIndex(candidate => candidate.id === boost.id) === index
            );
            await updateConsentFlowContractVersion(
                {
                    uri: contractUri,
                    changes: { autoboosts: [...version.autoboosts, ...uniqueAdditions] },
                    reason: 'The contract added automatic credential delivery options.',
                },
                profile.profileId,
                ctx.domain
            );

            return true;
        }),

    removeAutoBoostsFromContract: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contracts/autoboosts/remove',
                tags: ['Contracts'],
                summary: 'Remove autoboosts from a contract',
                description:
                    'Removes one or more autoboosts from an existing consent flow contract, identified by their boost URIs. Only the contract owner may change this configuration.',
            },
            requiredScope: 'contracts:write autoboosts:write',
        })
        .input(
            z.object({
                contractUri: z.string(),
                boostUris: z.array(z.string()),
            })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { contractUri, boostUris } = input;

            const contract = await getContractByUri(contractUri);

            if (!contract) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Contract not found' });
            }

            if (!(await isProfileConsentFlowContractAdmin(profile, contract))) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'You do not have permission to modify autoboosts for this contract.',
                });
            }
            const version = await getConsentFlowContractVersion(
                contract.id,
                Number(contract.currentVersion ?? 1)
            );
            if (!version)
                throw new TRPCError({
                    code: 'PRECONDITION_FAILED',
                    message: 'Contract version snapshot is missing',
                });
            const removedIds = new Set(boostUris.map(uri => getIdFromUri(uri)));
            await updateConsentFlowContractVersion(
                {
                    uri: contractUri,
                    changes: {
                        autoboosts: version.autoboosts.filter(boost => !removedIds.has(boost.id)),
                    },
                },
                profile.profileId,
                ctx.domain
            );
            return true;
        }),

    // Same auth chain as profileRoute, but the input (which can carry targetEmail) is never
    // attached to Sentry.
    sendContractRequest: credentialProfileRoute
        .meta({
            requiredScope: 'contracts:write',
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contracts/request',
                tags: ['Contracts'],
                summary: 'Send an attributed contract request',
                description:
                    'Send to a profile (targetProfileId) or to an email address (targetEmail), never both. Returns the request ID. An email-addressed send always answers pending.',
            },
        })
        .input(SendContractRequestValidator)
        .output(SendContractRequestResultValidator)
        .mutation(async ({ ctx, input }) =>
            input.targetEmail
                ? sendContractRequestToEmail(input, ctx.user.profile, ctx.domain, ctx.tenant)
                : sendGenericContractRequest(input, ctx.user.profile, ctx.domain)
        ),

    getContractRequest: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/consent-flow-contracts/request',
                tags: ['Contracts'],
                summary: 'Get one contract request by its request ID',
                description:
                    'Returns the status of a request sent with sendContractRequest. A request addressed to an email shows only that email until it is accepted.',
            },
        })
        .input(z.object({ contractUri: z.string(), requestId: z.string() }))
        .output(ContractRequestValidator)
        .query(async ({ ctx, input }) => {
            const contract = await getContractByUri(input.contractUri);
            if (!contract)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Contract not found' });
            const request = await getContractRequestById(
                contract.id,
                input.requestId,
                ctx.user.profile.profileId
            );
            if (!request) {
                const invite = await getContractRequestInvite(
                    contract.id,
                    input.requestId,
                    ctx.user.profile.profileId
                );
                if (!invite || (invite.attachedProfileId && invite.status !== 'attached'))
                    throw new TRPCError({
                        code: 'NOT_FOUND',
                        message: 'Contract request not found',
                    });
                return contractRequestFromInvite(invite);
            }
            return {
                requestId: request.requestId,
                status: request.status,
                ...(request.externalReferenceId
                    ? { externalReferenceId: request.externalReferenceId }
                    : {}),
                ...(request.requestedAt ? { requestedAt: request.requestedAt } : {}),
                ...(request.expiresAt ? { expiresAt: request.expiresAt } : {}),
                target: contractRequestTarget(ctx.domain, request),
            };
        }),

    denyContractRequest: profileRoute
        .meta({
            requiredScope: 'contracts:write',
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contracts/deny-request',
                tags: ['Contracts'],
                summary: 'Deny a pending contract request as its target',
            },
        })
        .input(z.object({ contractUri: z.string(), requestId: z.string().min(1).optional() }))
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const contract = await getContractByUri(input.contractUri);
            if (!contract)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Contract not found' });
            return decideGenericContractRequest({
                contract,
                targetProfileId: ctx.user.profile.profileId,
                actorProfileId: ctx.user.profile.profileId,
                status: 'denied',
                requestId: input.requestId,
                domain: ctx.domain,
            });
        }),

    sendAiInsightsContractRequest: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contracts/ai-insights/request',
                tags: ['Contracts'],
                summary: 'AI Insights, consent flow notifcation request',
                description:
                    'Sends the targeted user an AI insights consent flow request via a notification',
            },
        })
        .input(
            z.object({
                contractUri: z.string(),
                targetProfileId: z.string(),
                shareLink: z.string(),
            })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { contractUri, targetProfileId, shareLink } = input;

            const { contract: contractByUri, target: targetProfile } = await resolveContractRequest(
                contractUri,
                targetProfileId,
                profile,
                ctx.domain,
                false
            );
            const resolvedTargetProfileId = targetProfile.profileId;

            try {
                await upsertRequestedForRelationship(
                    contractByUri.id,
                    resolvedTargetProfileId,
                    'pending',
                    null,
                    true
                );
            } catch (error) {
                if (error instanceof TRPCError && error.code === 'CONFLICT') throw error;
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Unable to send request',
                });
            }

            await addNotificationToQueue({
                type: LCNNotificationTypeEnumValidator.enum.CONSENT_FLOW_TRANSACTION,
                from: profile,
                to: targetProfile as ProfileType,
                message: getNotificationMessage(
                    'consentFlowViewRequest',
                    resolveRecipientLocale(targetProfile as ProfileType),
                    { name: profile?.displayName }
                ),
                data: {
                    metadata: {
                        type: 'AI Insight',
                        shareLink,
                        contractUri,
                    },
                },
            });

            return true;
        }),

    sendAiInsightShareRequest: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contracts/ai-insights/share-request',
                tags: ['Contracts'],
                summary: 'AI Insights, consent flow share-notifcation request',
                description: 'Sends the targeted user an AI insights share notification',
            },
        })
        .input(
            z.object({
                childProfileId: z.string().optional(),
                targetProfileId: z.string(),
                shareLink: z.string(),
            })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { childProfileId, targetProfileId, shareLink } = input;

            const resolvedTargetProfileId = await getProfileIdFromString(
                targetProfileId,
                ctx.domain
            );
            if (!resolvedTargetProfileId) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Profile not found' });
            }

            const resolvedChildProfileId = childProfileId
                ? await getProfileIdFromString(childProfileId, ctx.domain)
                : undefined;
            if (childProfileId && !resolvedChildProfileId) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Profile not found' });
            }

            if (!profile) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Must be logged in to send a share request',
                });
            }

            const targetProfile = await getProfileByProfileId(resolvedTargetProfileId);

            if (!targetProfile) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Target profile not found.',
                });
            }

            let fromProfile: ProfileType | null = profile;
            if (resolvedChildProfileId)
                fromProfile = await getProfileByProfileId(resolvedChildProfileId);

            if (!fromProfile) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'From profile not found.',
                });
            }

            await addNotificationToQueue({
                type: LCNNotificationTypeEnumValidator.enum.CONSENT_FLOW_TRANSACTION,
                from: fromProfile,
                to: targetProfile as ProfileType,
                message: getNotificationMessage(
                    'consentFlowInvite',
                    resolveRecipientLocale(targetProfile as ProfileType),
                    { name: fromProfile?.displayName }
                ),
                data: {
                    metadata: {
                        type: 'AI Insight',
                        subtype: 'share',
                        shareLink,
                    },
                },
            });

            return true;
        }),

    getContractSentRequests: contractRequestReadRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/consent-flow-contracts/sent-requests',
                tags: ['Contracts'],
                summary: 'Get requests sent for a given contract',
                description:
                    'Legacy array endpoint returning all visible requests. Large lists can exceed the API timeout. Use GET /consent-flow-contracts/sent-requests/page for bounded pagination. Email-addressed requests show target.email and no profile until accepted.',
            },
        })
        .input(
            z.object({
                contractUri: z.string(),
            })
        )
        .output(z.array(ContractSentRequestValidator))
        .query(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { contractUri } = input;

            const contractByUri = await getContractByUri(contractUri);

            if (!contractByUri)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Contract not found' });
            const isAuthorized = await canManageContractRequests(contractByUri, profile.profileId);

            if (
                !isAuthorized &&
                !(await canReadContractData(contractByUri.id, profile.profileId))
            ) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'You do not have permissions to view requests made for this contract.',
                });
            }

            const requests = await getRequestedForList(contractByUri.id, profile.profileId);

            const rows = sentRequestRows(requests, ctx.domain);
            // Sort by send order independently of attachment.
            return rows.sort((a, b) => {
                const [left, right] = [a.requestedAt ?? '', b.requestedAt ?? ''];
                if (left !== right) return left < right ? -1 : 1;
                const [leftId, rightId] = [a.requestId ?? '', b.requestId ?? ''];
                return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
            });
        }),

    getPaginatedContractSentRequests: contractRequestReadRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/consent-flow-contracts/sent-requests/page',
                tags: ['Contracts'],
                summary: 'Get a page of requests sent for a contract',
                description:
                    'Returns visible requests in ascending send-time and request-ID order, with a stable legacy-row tie-breaker. Default limit 25, maximum 200. Pass the returned cursor only when hasMore is true. Email privacy and caller-specific visibility match the legacy array endpoint.',
            },
        })
        .input(
            z.object({
                contractUri: z.string(),
                limit: z.number().int().min(1).max(200).default(25),
                cursor: z.string().min(1).max(2048).optional(),
            })
        )
        .output(PaginatedContractSentRequestsValidator)
        .query(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const contract = await getContractByUri(input.contractUri);
            if (!contract)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Contract not found' });
            if (
                !(await canManageContractRequests(contract, profile.profileId)) &&
                !(await canReadContractData(contract.id, profile.profileId))
            )
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'You do not have permissions to view requests made for this contract.',
                });
            const page = await getRequestedForListPage(contract.id, profile.profileId, input);
            return { ...page, records: sentRequestRows(page.records, ctx.domain) };
        }),

    getRequestStatusForProfile: contractRequestReadRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/consent-flow-contracts/request-status',
                tags: ['Contracts'],
                summary: 'Get request status for a specific profile under a contract',
                description:
                    'Returns the request status and read status for a given profile in a specific contract. A request addressed to an email is returned only to its target until it is accepted; use getContractRequest with the request ID instead.',
            },
        })
        .input(
            z.object({
                contractId: z.string().nullable().optional(),
                contractUri: z.string().nullable().optional(),
                targetProfileId: z.string(),
                requestId: z.string().min(1).optional(),
            })
        )
        .output(
            ContractRequestFieldsValidator.extend({
                referralOnly: z.boolean().optional(),
                profile: LCNProfileValidator,
                status: z.enum(['pending', 'accepted', 'denied', 'cancelled']).nullable(),
                readStatus: z.enum(['unseen', 'seen']).nullable().optional(),
            }).nullable()
        )
        .query(async ({ ctx, input }) => {
            const { profile } = ctx.user;

            const { contractId, contractUri, targetProfileId, requestId } = input;

            const resolvedTargetProfileId = await getProfileIdFromString(
                targetProfileId,
                ctx.domain
            );
            if (!resolvedTargetProfileId) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Profile not found' });
            }

            const contract = contractUri
                ? await getContractByUri(contractUri)
                : contractId
                  ? await getContractById(contractId)
                  : null;

            if (!contract)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Contract not found' });

            const isCheckingOwnStatus = profile.profileId === resolvedTargetProfileId;

            if (!isCheckingOwnStatus) {
                const isAuthorized = await canManageContractRequests(contract, profile.profileId);

                if (!isAuthorized && !(await canReadContractData(contract.id, profile.profileId))) {
                    throw new TRPCError({
                        code: 'UNAUTHORIZED',
                        message:
                            'You do not have permission to view this request status. You must be a contract writer or checking your own status.',
                    });
                }
            }

            const requests = await getRequestedForForUser(
                contract.id,
                resolvedTargetProfileId,
                profile.profileId,
                requestId
            );

            if (!requests?.[0]) return null;
            // An expired email-addressed request is gone for everyone, its target included.
            if (requests[0].status === 'expired') return null;
            // This route is keyed by profile ID. Answering for an email-addressed request
            // would confirm which profile owns the invited email, so answer as if none exists.
            if (
                requests[0].addressedByEmail &&
                requests[0].status !== 'accepted' &&
                !isCheckingOwnStatus
            )
                return null;

            const updatedProfile = updateDidForProfile(ctx.domain, requests[0].profile);

            return {
                ...requests[0],
                referralOnly: isCheckingOwnStatus && requests[0].referralOnly ? true : undefined,
                profile: stripSensitiveProfileListFields(
                    sanitizeProfileForTier(updatedProfile, 'authenticated')
                ),
            };
        }),

    markContractRequestAsSeen: profileRoute
        .meta({
            requiredScope: 'contracts:write',
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contracts/mark-request-as-seen',
                tags: ['Contracts'],
                summary: 'Marks a contract request as seen',
                description:
                    'Updates the read status of a contract request to "seen" for the specified target profile. Targets can mark their existing requests seen. Legacy writer behavior is retained for legacy requests.',
            },
        })
        .input(
            z.object({
                contractUri: z.string(),
                targetProfileId: z.string(),
                requestId: z.string().min(1).optional(),
            })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { contractUri, targetProfileId, requestId } = input;

            const resolvedTargetProfileId = await getProfileIdFromString(
                targetProfileId,
                ctx.domain
            );
            if (!resolvedTargetProfileId) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Profile not found' });
            }

            const contractByUri = await getContractByUri(contractUri);

            if (!contractByUri)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Contract not found' });

            const isTarget = profile.profileId === resolvedTargetProfileId;
            if (requestId && !isTarget)
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Only the target can mark this request seen by ID',
                });
            const request = await getStoredContractRequest(
                contractByUri.id,
                resolvedTargetProfileId,
                { mode: 'public', viewerProfileId: profile.profileId, requestId }
            );
            if (requestId && request?.requestId !== requestId)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Request not found' });
            if (request?.requestId) {
                assertGenericRequestWriteScope(ctx.user.scope);
                if (!isTarget)
                    throw new TRPCError({
                        code: 'UNAUTHORIZED',
                        message: 'Only the target can mark this request seen',
                    });
                return markGenericContractRequestSeen(
                    contractByUri.id,
                    resolvedTargetProfileId,
                    request.requestId
                );
            }
            if (profile.profileId === resolvedTargetProfileId) {
                if (!request)
                    throw new TRPCError({ code: 'NOT_FOUND', message: 'Request not found' });
                await upsertRequestedForRelationship(
                    contractByUri.id,
                    resolvedTargetProfileId,
                    undefined,
                    'seen'
                );
                return true;
            }

            const writers = await getWritersForContract(contractByUri);
            const isAuthorized = writers.some(w => w.profileId === profile.profileId);

            if (!isAuthorized) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'You do not have permissions to update this contract',
                });
            }

            // A writer only updates a legacy request that already exists. Creating one here would
            // let a writer tell an unrequested profile apart from one holding a hidden email request.
            try {
                await markLegacyContractRequestSeen(contractByUri.id, resolvedTargetProfileId);
            } catch (error) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Unable to update request',
                });
            }

            return true;
        }),

    cancelContractRequest: profileRoute
        .meta({
            requiredScope: 'contracts:write',
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contracts/cancel-request',
                tags: ['Contracts'],
                summary: 'Cancels/removes a contract request',
                description:
                    'Cancels a pending generic request while retaining its history. Owner/writers, the requesting recipient, or the target may cancel. Pass requestId, or targetProfileId for a request addressed to a profile. Legacy requests retain deletion behavior.',
            },
        })
        .input(
            z
                .object({
                    contractUri: z.string(),
                    targetProfileId: z.string().optional(),
                    requestId: z.string().optional(),
                })
                .refine(value => Boolean(value.targetProfileId) !== Boolean(value.requestId), {
                    message: 'Provide exactly one of targetProfileId or requestId',
                })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { contractUri, targetProfileId, requestId } = input;

            if (requestId) {
                assertGenericRequestWriteScope(ctx.user.scope);
                const contract = await getContractByUri(contractUri);
                if (!contract)
                    throw new TRPCError({ code: 'NOT_FOUND', message: 'Contract not found' });
                return cancelContractRequestById({
                    contract,
                    requestId,
                    actorProfileId: profile.profileId,
                    domain: ctx.domain,
                });
            }
            if (!targetProfileId)
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'targetProfileId is required',
                });

            const resolvedTargetProfileId = await getProfileIdFromString(
                targetProfileId,
                ctx.domain
            );
            if (!resolvedTargetProfileId) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Profile not found' });
            }

            const contractByUri = await getContractByUri(contractUri);

            if (!contractByUri)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Contract not found' });

            const request = await getStoredContractRequest(
                contractByUri.id,
                resolvedTargetProfileId,
                { mode: 'public', viewerProfileId: profile.profileId }
            );
            if (request?.requestId) {
                assertGenericRequestWriteScope(ctx.user.scope);
                return decideGenericContractRequest({
                    contract: contractByUri,
                    targetProfileId: resolvedTargetProfileId,
                    actorProfileId: profile.profileId,
                    status: 'cancelled',
                    domain: ctx.domain,
                    requestId: request.requestId,
                });
            }

            const isDenyingRequest = profile.profileId === resolvedTargetProfileId;

            if (!isDenyingRequest) {
                const writers = await getWritersForContract(contractByUri);
                const isAuthorized = writers.some(w => w.profileId === profile.profileId);

                if (!isAuthorized) {
                    throw new TRPCError({
                        code: 'UNAUTHORIZED',
                        message:
                            'You do not have permission to view this request status. You must be a contract writer or checking your own status.',
                    });
                }
            }

            try {
                const result = await removeRequestedForRelationship(
                    contractByUri.id,
                    resolvedTargetProfileId
                );

                if (!result.existed) {
                    throw new TRPCError({
                        code: 'NOT_FOUND',
                        message: 'No request found for this user',
                    });
                }

                return true;
            } catch (error) {
                if (error instanceof TRPCError) throw error;

                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Unable to cancel request',
                });
            }
        }),

    getAllContractRequestsForProfile: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/consent-flow-contracts/all-requests-for-profile',
                tags: ['Contracts'],
                summary: 'Get all contract requests for a target profile',
                description:
                    'Gets all contract requests from all contracts for a specified target profile. Users can query their own requests. Requests that were sent to a verified email of the profile are attached first (at most 20 per call).',
            },
        })
        .input(
            z.object({
                targetProfileId: z.string(),
            })
        )
        .output(
            z.array(
                ContractRequestFieldsValidator.extend({
                    contract: ConsentFlowContractValidator.extend({
                        uri: z.string(),
                        name: z.string().optional(),
                        image: z.string().optional(),
                        description: z.string().optional(),
                    }),
                    profile: LCNProfileValidator,
                    status: z.enum(['pending', 'accepted', 'denied', 'cancelled']).nullable(),
                    readStatus: z.enum(['unseen', 'seen']).nullable().optional(),
                })
            )
        )
        .query(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { targetProfileId } = input;

            const resolvedTargetProfileId = await getProfileIdFromString(
                targetProfileId,
                ctx.domain
            );
            if (!resolvedTargetProfileId) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Profile not found' });
            }

            // Users can query their own requests
            const isCheckingOwnRequests = profile.profileId === resolvedTargetProfileId;

            if (!isCheckingOwnRequests) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'You can only query your own contract requests.',
                });
            }

            // Safety net: convert pending invites addressed to this profile's verified emails
            // (at most 20 per call). Never throws; a failure leaves the invite pending.
            await attachContractRequestInvitesForProfile(profile, ctx.domain);

            const requests = await getAllRequestsForTargetProfile(resolvedTargetProfileId);

            // Construct URIs for contracts
            return Promise.all(
                requests.map(async request => {
                    const updatedProfile = updateDidForProfile(ctx.domain, request.profile);

                    return {
                        ...request,
                        profile: stripSensitiveProfileListFields(
                            sanitizeProfileForTier(updatedProfile, 'authenticated')
                        ),
                        contract: {
                            ...inflateObject(request.contract).contract,
                            name: request.contract.name,
                            image: request.contract.image,
                            description: request.contract.description,
                            uri: constructUri('contract', request.contract.id, ctx.domain),
                        },
                    };
                })
            );
        }),

    getSharedInsightsRequestsForProfile: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/consent-flow-contracts/shared-insights-requests-for-profile',
                tags: ['Contracts'],
                summary: 'Get profiles a user has shared insights with',
                description:
                    'Gets profiles with REQUESTED_FOR relationships targeting the current user, including request status.',
            },
        })
        .input(
            z.object({
                targetProfileId: z.string(),
            })
        )
        .output(
            z.array(
                ContractRequestFieldsValidator.extend({
                    profile: LCNProfileValidator,
                    status: z.enum(['pending', 'accepted', 'denied']).nullable(),
                    readStatus: z.enum(['unseen', 'seen']).nullable().optional(),
                    contractUri: z.string().optional(),
                })
            )
        )
        .query(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { targetProfileId } = input;

            const resolvedTargetProfileId = await getProfileIdFromString(
                targetProfileId,
                ctx.domain
            );
            if (!resolvedTargetProfileId) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Profile not found' });
            }

            const isCheckingOwnRequests = profile.profileId === resolvedTargetProfileId;

            if (!isCheckingOwnRequests) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'You can only query your own shared insights requests.',
                });
            }

            const results =
                await getSharedInsightsRequestsForTargetProfile(resolvedTargetProfileId);

            return results.map(({ contractId, ...rest }) => ({
                ...rest,
                contractUri: constructUri('contract', contractId, ctx.domain),
            }));
        }),

    forwardContractRequestToProfile: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/consent-flow-contracts/forward-request-to-profile',
                tags: ['Contracts'],
                summary: 'Forward a contract request',
                description: 'Forwards a contract request to another profile',
            },
        })
        .input(
            z.object({
                parentProfileId: z.string(),
                targetProfileId: z.string(), // teacher OR user we want to share insights with
                contractUri: z.string().optional(),
            })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { contractUri, targetProfileId, parentProfileId } = input;

            const resolvedParentProfileId = await getProfileIdFromString(
                parentProfileId,
                ctx.domain
            );
            if (!resolvedParentProfileId) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Profile not found' });
            }

            const resolvedTargetProfileId = await getProfileIdFromString(
                targetProfileId,
                ctx.domain
            );
            if (!resolvedTargetProfileId) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Profile not found' });
            }

            const parentProfile = await getProfileByProfileId(resolvedParentProfileId);
            const targetProfile = await getProfileByProfileId(resolvedTargetProfileId);

            if (!parentProfile) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Parent profile not found.',
                });
            }

            const managers = await getProfilesThatManageAProfile(profile.profileId);
            const isChild = managers.some(m => m.profileId === parentProfile.profileId);

            if (!isChild) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile is not a child of the parent profile',
                });
            }

            await addNotificationToQueue({
                type: LCNNotificationTypeEnumValidator.enum.CONSENT_FLOW_TRANSACTION,
                from: profile,
                to: parentProfile as ProfileType,
                message: getNotificationMessage(
                    'consentFlowShare',
                    resolveRecipientLocale(parentProfile as ProfileType),
                    { name: profile?.displayName, targetName: targetProfile?.displayName }
                ),
                data: {
                    metadata: {
                        type: 'AI Insight',
                        subtype: 'forwarded-share',
                        targetProfileId: resolvedTargetProfileId,
                        contractUri,
                    },
                },
            });

            return true;
        }),
});

export type ContractsRouter = typeof contractsRouter;
