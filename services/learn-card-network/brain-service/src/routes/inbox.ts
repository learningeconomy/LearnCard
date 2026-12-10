import { trace } from '@tracing';
import {
    submitInboxBatch,
    getInboxBatch,
    issueKeyedInboxCredential,
} from '@helpers/inbox-queue.helpers';
import {
    assertInboxRefreshEnabled,
    inboxRefreshRequestDigest,
    getInboxRefreshRequestDigestCandidates,
    getInboxRefreshReplay,
    getInboxRefreshReceipt,
    resumeInboxRefreshDelivery,
} from '@helpers/inbox-refresh.helpers';
import { getDidWeb } from '@helpers/did.helpers';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { t, profileRoute, openRoute, verifiedContactRoute, scopedRoute } from '@routes';
import {
    PaginationOptionsValidator,
    IssueInboxCredentialValidator,
    IssueInboxCredentialBatchValidator,
    InboxBatchReceiptValidator,
    InboxBatchStatusValidator,
    IssueInboxCredentialResponseValidator,
    InboxCredentialValidator,
    PaginatedInboxCredentialsValidator,
    InboxCredentialQueryValidator,
    ContactMethodQueryValidator,
    ClaimInboxCredentialValidator,
    LCNNotificationTypeEnumValidator,
    VCValidator,
    UnsignedVC,
    JWEValidator,
    GuardianApprovalRequestStatusValidator,
} from '@learncard/types';
import { getInboxCredentialMeta } from '@helpers/credential-meta.helpers';
import { assertDelegatedInboxIssuance } from '@helpers/delegate-auth-request.helpers';
import { claimIntoInbox, issueToInbox, resolveInboxCredentialInput } from '@helpers/inbox.helpers';
import {
    hasMustacheVariables,
    renderBoostTemplate,
    parseRenderedTemplate,
} from '@helpers/template.helpers';
import { getProfileByVerifiedContactMethod } from '@accesslayer/contact-method/relationships/read';
import { getBoostsForProfile } from '@accesslayer/boost/read';
import {
    generateGuardianApprovalToken,
    generateGuardianApprovalUrl,
    validateGuardianApprovalTokenDetailed,
    markGuardianApprovalTokenAsUsed,
    acquireGuardianSendLock,
    releaseGuardianSendLock,
    recordGuardianSendAttempt,
    getGuardianApprovalStatus,
    getGuardianApprovalRequest,
    setGuardianApprovalRequest,
    deleteGuardianApprovalRequest,
    invalidateGuardianApprovalToken,
    isGuardianApprovalTokenCurrent,
    normalizeGuardianEmail,
    DEFAULT_GUARDIAN_APPROVAL_TTL_HOURS,
} from '@helpers/guardian-approval.helpers';
import { getDeliveryService } from '@services/delivery/delivery.factory';
import {
    getInboxCredentialsForProfile,
    getInboxCredentialByIdAndGuardianEmail,
    getContactMethodForInboxCredential,
    getInboxCredentialById,
    getInboxDeliveriesForDid,
} from '@accesslayer/inbox-credential/read';
import { updateInboxCredential } from '@accesslayer/inbox-credential/update';
import { readIntegrationByPublishableKey } from '@accesslayer/integration/read';
import {
    getPrimarySigningAuthorityForListing,
    getSigningAuthoritiesForListingByName,
    getPrimarySigningAuthorityForIntegration,
    getPrimarySigningAuthorityForUser,
} from '@accesslayer/signing-authority/relationships/read';
import { getOwnerProfileForIntegration } from '@accesslayer/integration/relationships/read';
import {
    readAppStoreListingById,
    readAppStoreListingBySlug,
    getListingsForIntegration,
} from '@accesslayer/app-store-listing/read';
import { getIntegrationForListing } from '@accesslayer/app-store-listing/relationships/read';
import { isDomainWhitelisted } from '@helpers/integrations.helpers';
import {
    getContactMethodsForProfile,
    getContactMethodByValue,
    getContactMethodById,
} from '@accesslayer/contact-method/read';
import { createContactMethod } from '@accesslayer/contact-method/create';
import { updateContactMethod } from '@accesslayer/contact-method/update';
import {
    generateContactMethodVerificationToken,
    validateContactMethodVerificationToken,
} from '@helpers/contact-method.helpers';
import { getProfileByProfileId, getProfileByDid } from '@accesslayer/profile/read';

import { createProfileManager } from '@accesslayer/profile-manager/create';
import { createManagesRelationship } from '@accesslayer/profile-manager/relationships/create';
import { getProfilesThatManageAProfile } from '@accesslayer/profile/relationships/read';
import { doesProfileManageProfile } from '@accesslayer/profile-manager/relationships/read';
import { getProfileByContactMethod } from '@accesslayer/contact-method/read';
import { getProfileForInboxCredential } from '@accesslayer/inbox-credential/read';

import { updateProfile } from '@accesslayer/profile/update';
import { addNotificationToQueue } from '@helpers/notifications.helpers';
import { getNotificationMessage } from '@helpers/notificationMessages';
import { resolveRecipientLocale } from '@helpers/getRecipientLocale.helpers';
import { logCredentialSent } from '@helpers/activity.helpers';
import { finalizeInboxCredentialsForProfile } from '@helpers/finalize-inbox.helpers';
import { claimPendingGuardianLinksForProfile } from '@helpers/guardian-links.helpers';

const EMBED_INBOX_EXPIRY_DAYS = 720;
// These routes expose tracking metadata only, never escrow or holder recovery material.
const InboxCredentialMetadataValidator = InboxCredentialValidator.omit({ credential: true });

export const inboxRouter = t.router({
    getMyInboxDeliveries: scopedRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/inbox/deliveries',
                tags: ['Universal Inbox'],
                summary: 'Recover claimed inbox deliveries',
                description:
                    'Returns the same holder-encrypted delivery for seven days after a claim, including claims made without a network profile. Decrypt locally with the claiming DID.',
            },
            requiredScope: 'inbox:read',
        })
        .input(
            z
                .object({
                    limit: z.number().int().min(1).max(100).default(25),
                    cursor: z.string().optional(),
                })
                .default({ limit: 25 })
        )
        .output(
            z.object({
                records: z.array(
                    z.object({ id: z.string(), credential: JWEValidator, expiresAt: z.string() })
                ),
                hasMore: z.boolean(),
                cursor: z.string().optional(),
            })
        )
        .query(async ({ ctx, input }) => {
            // DID-auth JWTs may use the controller key while the claim VP uses
            // the profile's did:web. Only include aliases of the authenticated profile.
            const recipientDids = new Set([ctx.user.did]);
            if (ctx.user.profile) {
                recipientDids.add(ctx.user.profile.did);
                recipientDids.add(getDidWeb(ctx.domain, ctx.user.profile.profileId));
            }
            const pages = await Promise.all(
                [...recipientDids].map(did =>
                    getInboxDeliveriesForDid(did, { ...input, limit: input.limit + 1 })
                )
            );
            const deliveries = pages
                .flat()
                .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
            const records = deliveries.slice(0, input.limit);
            return {
                records,
                hasMore: deliveries.length > input.limit,
                cursor: records.at(-1)?.id,
            };
        }),
    // Request guardian approval via email
    sendGuardianApprovalEmail: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/inbox/guardian-approval/send',
                tags: ['Universal Inbox', 'Profiles'],
                summary: 'Send Guardian Approval Email',
                description:
                    "Generates a one-time approval token and emails a link to the guardian. When the link is consumed, the requester's profile will be marked as approved.",
            },
            requiredScope: 'profiles:write',
        })
        .input(
            z.object({
                guardianEmail: z.string().email(),
                ttlHours: z
                    .number()
                    .int()
                    .min(0)
                    .max(24 * 30)
                    .optional(),
                template: z
                    .object({
                        id: z.string().optional(),
                        model: z.record(z.string(), z.any()).optional(),
                    })
                    .optional(),
            })
        )
        .output(
            z.object({
                message: z.string(),
                approvalUrl: z.string(),
                status: z.literal('accepted'),
            })
        )
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { guardianEmail, ttlHours, template } = input;

            if (profile.approved !== false) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Profile is not awaiting guardian approval.',
                });
            }

            let lockId: string | null;
            try {
                lockId = await acquireGuardianSendLock(profile.profileId);
            } catch {
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'Failed to send guardian approval email',
                });
            }
            if (!lockId) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'A guardian approval email is already being sent.',
                });
            }

            try {
                const [current, previous] = await Promise.all([
                    getGuardianApprovalStatus(profile),
                    getGuardianApprovalRequest(profile.profileId),
                ]);
                const sameAddress =
                    !!previous &&
                    normalizeGuardianEmail(previous.guardianEmail) ===
                        normalizeGuardianEmail(guardianEmail);

                if (current.attemptsRemaining === 0 || (sameAddress && current.resendAvailableAt)) {
                    throw new TRPCError({
                        code: 'TOO_MANY_REQUESTS',
                        message: current.resendAvailableAt
                            ? `Guardian approval email recently requested. Try again after ${current.resendAvailableAt}.`
                            : 'Guardian approval email recently requested. Try again later.',
                    });
                }

                await recordGuardianSendAttempt(profile.profileId);

                // A corrected address must never leave the old link able to approve.
                if (previous?.token && !sameAddress) {
                    await invalidateGuardianApprovalToken(previous.token);
                }
                const retainedToken = sameAddress ? previous?.token : undefined;

                await setGuardianApprovalRequest(profile.profileId, {
                    status: 'sending',
                    guardianEmail,
                    token: retainedToken,
                    updatedAt: new Date().toISOString(),
                });

                const effectiveTtlHours = ttlHours ?? DEFAULT_GUARDIAN_APPROVAL_TTL_HOURS;
                let token: string | undefined;
                let approvalUrl = '';

                try {
                    token = await generateGuardianApprovalToken(
                        profile.profileId,
                        guardianEmail,
                        effectiveTtlHours
                    );
                    approvalUrl = generateGuardianApprovalUrl(
                        token,
                        ctx.tenant?.emailBranding?.appUrl
                    );

                    // Send email via delivery service
                    const deliveryService = getDeliveryService({
                        type: 'email',
                        value: guardianEmail,
                    });
                    const injectedTemplateFields = {
                        requester: {
                            displayName: profile.displayName,
                            profileId: profile.profileId,
                        },
                        guardian: { email: guardianEmail },
                    };

                    await deliveryService.send({
                        contactMethod: { type: 'email', value: guardianEmail },
                        templateId: template?.id || 'guardian-approval',
                        templateModel: {
                            approvalUrl,
                            approvalToken: token,
                            ...injectedTemplateFields,
                            ...(template?.model || {}),
                        },
                        branding: ctx.tenant?.emailBranding,
                        // Guardian email may not have a profile; fall back to the inviting child's locale.
                        locale: resolveRecipientLocale(profile),
                        // messageStream: 'guardian-approval',
                    });
                } catch (error) {
                    console.error('Failed to send guardian approval email:', error);
                    if (token) await invalidateGuardianApprovalToken(token);
                    await setGuardianApprovalRequest(profile.profileId, {
                        status: 'failed',
                        guardianEmail,
                        token: retainedToken,
                        updatedAt: new Date().toISOString(),
                    });
                    throw new TRPCError({
                        code: 'INTERNAL_SERVER_ERROR',
                        message: 'Failed to send guardian approval email',
                    });
                }

                const acceptedAt = new Date();
                try {
                    await setGuardianApprovalRequest(profile.profileId, {
                        status: 'accepted',
                        guardianEmail,
                        token,
                        updatedAt: acceptedAt.toISOString(),
                        acceptedAt: acceptedAt.toISOString(),
                        expiresAt: new Date(
                            acceptedAt.getTime() + effectiveTtlHours * 60 * 60 * 1000
                        ).toISOString(),
                    });
                } catch (error) {
                    console.error('Failed to record accepted guardian approval email:', error);
                }

                if (retainedToken) {
                    try {
                        await invalidateGuardianApprovalToken(retainedToken);
                    } catch (error) {
                        console.error(
                            'Failed to invalidate superseded guardian approval link:',
                            error
                        );
                    }
                }

                return {
                    message: 'Guardian approval email accepted for delivery.',
                    approvalUrl,
                    status: 'accepted' as const,
                };
            } catch (error) {
                if (error instanceof TRPCError) throw error;
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'Failed to send guardian approval email',
                });
            } finally {
                await releaseGuardianSendLock(profile.profileId, lockId);
            }
        }),

    // Current account-level guardian approval email status for the authenticated learner
    getGuardianApprovalStatus: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/inbox/guardian-approval-status',
                tags: ['Universal Inbox', 'Profiles'],
                summary: 'Get Guardian Approval Email Status',
                description:
                    'Returns the latest guardian approval email outcome, the guardian address on file, and when another email may be requested. "accepted" means the email provider accepted the message, not that it was delivered.',
            },
            requiredScope: 'profiles:read',
        })
        .input(z.void())
        .output(GuardianApprovalRequestStatusValidator)
        .query(async ({ ctx }) => getGuardianApprovalStatus(ctx.user.profile)),

    // Open route: consume approval token and mark requester as approved
    approveGuardianRequest: openRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/inbox/guardian-approval/approve',
                tags: ['Universal Inbox', 'Profiles'],
                summary: 'Approve Guardian Request',
                description:
                    'Consumes a guardian approval token and marks the requesting user profile as approved.',
            },
        })
        .input(z.object({ token: z.string() }))
        .output(z.object({ message: z.string() }))
        .mutation(async ({ input, ctx }) => {
            const { token } = input;

            // Validate token with detailed result
            const validation = await validateGuardianApprovalTokenDetailed(token);
            if (!validation.valid) {
                const errorMessages = {
                    invalid:
                        'Invalid approval token. The token may not exist or has been corrupted.',
                    expired:
                        'This approval token has expired. Please request a new approval email.',
                    already_used: 'This approval token has already been used.',
                };
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: errorMessages[validation.reason],
                });
            }

            if (!(await isGuardianApprovalTokenCurrent(validation.data))) {
                await invalidateGuardianApprovalToken(token);
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message:
                        'This approval link is no longer active. A newer link has been sent to the guardian.',
                });
            }

            // Fetch requester profile and mark approved
            const requester = await getProfileByProfileId(validation.data.requesterProfileId);
            if (!requester) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Requester profile not found' });
            }

            const alreadyApproved = !!requester.approved;
            if (!alreadyApproved) {
                const updated = await updateProfile(requester, { approved: true });
                if (!updated) {
                    throw new TRPCError({
                        code: 'INTERNAL_SERVER_ERROR',
                        message: 'Failed to mark profile as approved',
                    });
                }

                // Notify the user that their account has been approved
                await addNotificationToQueue({
                    type: LCNNotificationTypeEnumValidator.enum.PROFILE_PARENT_APPROVED,
                    to: requester,
                    from: requester,
                    message: getNotificationMessage(
                        'parentAccountApproved',
                        resolveRecipientLocale(requester)
                    ),
                });

                // Send email notification to the approved user
                const contactMethods = await getContactMethodsForProfile(requester.did);
                const emailContact =
                    contactMethods.find(cm => cm.type === 'email' && cm.isVerified) ||
                    contactMethods.find(cm => cm.type === 'email');

                if (emailContact) {
                    try {
                        const deliveryService = getDeliveryService({
                            type: 'email',
                            value: emailContact.value,
                        });
                        await deliveryService.send({
                            contactMethod: { type: 'email', value: emailContact.value },
                            templateId: 'account-approved-email',
                            templateModel: {
                                user: {
                                    displayName: requester.displayName,
                                    profileId: requester.profileId,
                                },
                            },
                            branding: ctx.tenant?.emailBranding,
                            locale: resolveRecipientLocale(requester),
                        });
                    } catch (emailError) {
                        // Log error but don't fail the approval
                        console.error('Failed to send account approval email:', emailError);
                    }
                }
            }

            // Mark token as used (idempotent)
            await markGuardianApprovalTokenAsUsed(token);
            await deleteGuardianApprovalRequest(requester.profileId);

            return {
                message: alreadyApproved
                    ? 'Profile already approved.'
                    : 'Profile approved successfully.',
            };
        }),

    // Open route (GET): approve via path parameter for direct email link usage
    approveGuardianRequestByPath: openRoute
        .meta({
            openapi: {
                method: 'GET',
                path: '/inbox/guardian-approval/{token}',
                tags: ['Universal Inbox', 'Profiles'],
                summary: 'Approve Guardian Request (GET)',
                description: 'GET endpoint to consume guardian approval token from URL path.',
            },
        })
        .input(z.object({ token: z.string() }))
        .output(z.object({ message: z.string() }))
        .query(async ({ input, ctx }) => {
            const { token } = input;

            // Validate token with detailed result
            const validation = await validateGuardianApprovalTokenDetailed(token);
            if (!validation.valid) {
                const errorMessages = {
                    invalid:
                        'Invalid approval token. The token may not exist or has been corrupted.',
                    expired:
                        'This approval token has expired. Please request a new approval email.',
                    already_used: 'This approval token has already been used.',
                };
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: errorMessages[validation.reason],
                });
            }

            if (!(await isGuardianApprovalTokenCurrent(validation.data))) {
                await invalidateGuardianApprovalToken(token);
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message:
                        'This approval link is no longer active. A newer link has been sent to the guardian.',
                });
            }

            const requester = await getProfileByProfileId(validation.data.requesterProfileId);
            if (!requester) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Requester profile not found' });
            }

            const alreadyApproved = !!requester.approved;
            if (!alreadyApproved) {
                const updated = await updateProfile(requester, { approved: true });
                if (!updated) {
                    throw new TRPCError({
                        code: 'INTERNAL_SERVER_ERROR',
                        message: 'Failed to mark profile as approved',
                    });
                }

                // Notify the user that their account has been approved
                await addNotificationToQueue({
                    type: LCNNotificationTypeEnumValidator.enum.PROFILE_PARENT_APPROVED,
                    to: requester,
                    from: requester,
                    message: getNotificationMessage(
                        'parentAccountApproved',
                        resolveRecipientLocale(requester)
                    ),
                });

                // Send email notification to the approved user
                const contactMethods = await getContactMethodsForProfile(requester.did);
                const emailContact =
                    contactMethods.find(cm => cm.type === 'email' && cm.isVerified) ||
                    contactMethods.find(cm => cm.type === 'email');

                if (emailContact) {
                    try {
                        const deliveryService = getDeliveryService({
                            type: 'email',
                            value: emailContact.value,
                        });
                        await deliveryService.send({
                            contactMethod: { type: 'email', value: emailContact.value },
                            templateId: 'account-approved-email',
                            templateModel: {
                                user: {
                                    displayName: requester.displayName,
                                    profileId: requester.profileId,
                                },
                            },
                            branding: ctx.tenant?.emailBranding,
                            locale: resolveRecipientLocale(requester),
                        });
                    } catch (emailError) {
                        // Log error but don't fail the approval
                        console.error('Failed to send account approval email:', emailError);
                    }
                }
            }

            await markGuardianApprovalTokenAsUsed(token);
            await deleteGuardianApprovalRequest(requester.profileId);

            return {
                message: alreadyApproved
                    ? 'Profile already approved.'
                    : 'Profile approved successfully.',
            };
        }),
    // Issue a credential to someone's inbox
    issue: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/inbox/issue',
                tags: ['Universal Inbox'],
                summary: 'Issue Credential to Universal Inbox',
                description:
                    "Issue a credential to a recipient's inbox. If the recipient exists with a verified email, the credential is auto-delivered. Supports either a credential object or a templateUri to resolve the credential from a boost template.",
            },
            requiredScope: 'inbox:write',
        })
        .input(IssueInboxCredentialValidator)
        .output(IssueInboxCredentialResponseValidator)
        .mutation(async ({ ctx, input }) => {
            // A delegated request is decided here, before any other path of this mutation can
            // answer it: the refresh replay below returns early, and so may a path a later
            // change adds. The organisation's own request skips this block and runs as before.
            let delegatedResolution:
                Awaited<ReturnType<typeof resolveInboxCredentialInput>> | undefined;
            if (ctx.user.delegate !== undefined) {
                delegatedResolution = await resolveInboxCredentialInput(input, ctx);
                assertDelegatedInboxIssuance(ctx.user, input, delegatedResolution.credential);
            }

            const { profile } = ctx.user;
            const { recipient, configuration } = input;

            if (input.idempotencyKey && !input.refresh) {
                return issueKeyedInboxCredential(profile, input, ctx);
            }

            const refreshDigest = input.refresh ? inboxRefreshRequestDigest(input) : undefined;
            if (input.refresh) {
                await assertInboxRefreshEnabled(ctx.user.scope);
                const replay = await getInboxRefreshReplay(
                    profile.profileId,
                    input.idempotencyKey,
                    refreshDigest!,
                    getInboxRefreshRequestDigestCandidates(input)
                );
                if (replay && (replay.claimUrl || replay.inbox.currentStatus !== 'PENDING')) {
                    await resumeInboxRefreshDelivery(replay.inbox.refreshId!, ctx.domain);
                    const receipt = await getInboxRefreshReceipt(
                        replay.inbox.refreshId!,
                        ctx.domain
                    );
                    return {
                        issuanceId: replay.inbox.id,
                        status: replay.inbox.currentStatus,
                        recipient,
                        claimUrl: replay.claimUrl,
                        refresh: receipt,
                        ...(replay.inbox.currentStatus === 'ISSUED'
                            ? { recipientDid: receipt.holderDid }
                            : {}),
                    };
                }
            }

            const { credential, resolvedBoostUri } =
                delegatedResolution ?? (await resolveInboxCredentialInput(input, ctx));

            // Normalize signing authority name if provided
            const normalizedConfiguration = configuration?.signingAuthority
                ? {
                      ...configuration,
                      signingAuthority: {
                          ...configuration.signingAuthority,
                          name: configuration.signingAuthority.name.toLowerCase(),
                      },
                  }
                : configuration;

            try {
                const result = await issueToInbox(
                    profile,
                    recipient,
                    credential,
                    {
                        ...normalizedConfiguration,
                        boostUri: resolvedBoostUri,
                        refresh: input.refresh,
                        idempotencyKey: input.idempotencyKey,
                        refreshRequestDigest: refreshDigest,
                        refreshRequestDigestCandidates: input.refresh
                            ? getInboxRefreshRequestDigestCandidates(input)
                            : undefined,
                    },
                    ctx
                );

                return {
                    refresh: result.refresh,
                    issuanceId: result.inboxCredential.id,
                    status: result.status,
                    recipient,
                    claimUrl: result.claimUrl,
                    recipientDid: result.recipientDid,
                };
            } catch (error) {
                if (error instanceof TRPCError) {
                    throw error;
                }

                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'Failed to issue credential to inbox: ' + error,
                });
            }
        }),

    issueBatch: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/inbox/issue-batch',
                tags: ['Universal Inbox'],
                summary: 'Issue Credentials to Universal Inbox (Batch)',
                description:
                    'Queue 1–100 credentials for background issuance. Returns a durable batch ID; poll GET /inbox/batches/{batchId} for ordered results. Request and item idempotency keys are issuer-scoped for 24 hours. Maximum JSON payload: 4 MiB.',
            },
            requiredScope: 'inbox:write',
        })
        .input(IssueInboxCredentialBatchValidator)
        .output(InboxBatchReceiptValidator)
        .mutation(({ ctx, input }) =>
            trace('route', 'issueBatch', () => submitInboxBatch(ctx.user.profile, input, ctx), {
                itemCount: input.items.length,
            })
        ),

    getBatch: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/inbox/batches/{batchId}',
                tags: ['Universal Inbox'],
                summary: 'Get Inbox Batch Progress',
            },
            requiredScope: 'inbox:read',
        })
        .input(z.object({ batchId: z.string() }))
        .output(InboxBatchStatusValidator)
        .query(({ ctx, input }) => getInboxBatch(ctx.user.profile.profileId, input.batchId)),

    claim: verifiedContactRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/inbox/claim',
                tags: ['Universal Inbox'],
                summary: 'Claim Universal Inbox Credential',
                description: 'Claim a credential from the inbox',
            },
        })
        .input(ClaimInboxCredentialValidator)
        .output(
            z.object({
                inboxCredential: InboxCredentialMetadataValidator,
                status: z.string(),
                recipientDid: z.string().optional(),
            })
        )
        .mutation(async ({ ctx, input }) => {
            const { contactMethod, domain } = ctx;
            const { credential, configuration } = input;

            if (!credential)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Credential not found' });

            if (!configuration)
                throw new TRPCError({ code: 'BAD_REQUEST', message: 'Configuration is required' });
            const { publishableKey } = configuration;

            const integration = await readIntegrationByPublishableKey(publishableKey);
            if (!integration)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Integration not found' });

            if (!isDomainWhitelisted(domain, integration.whitelistedDomains))
                throw new TRPCError({ code: 'UNAUTHORIZED' });

            const { listingId, listingSlug } = configuration;
            let listing = null;

            if (listingId || listingSlug) {
                listing = listingId
                    ? await readAppStoreListingById(listingId)
                    : await readAppStoreListingBySlug(listingSlug || '');

                if (!listing)
                    throw new TRPCError({ code: 'NOT_FOUND', message: 'Listing not found' });

                const listingIntegration = await getIntegrationForListing(listing.listing_id);
                if (!listingIntegration || listingIntegration.id !== integration.id) {
                    throw new TRPCError({
                        code: 'UNAUTHORIZED',
                        message: 'Listing is not associated with this integration',
                    });
                }
            } else {
                const listings = await getListingsForIntegration(integration.id, { limit: 2 });
                if (listings.length === 1) {
                    listing = listings[0] ?? null;
                }
                // 0 or >1 listings: listing stays null, fall through to SA fallback
            }

            let signingAuthorityRel;

            if (listing) {
                signingAuthorityRel = configuration?.signingAuthorityName
                    ? (
                          await getSigningAuthoritiesForListingByName(
                              listing,
                              configuration.signingAuthorityName.toLowerCase()
                          )
                      ).at(0)
                    : await getPrimarySigningAuthorityForListing(listing);
            }

            if (!signingAuthorityRel) {
                signingAuthorityRel = await getPrimarySigningAuthorityForIntegration(
                    integration.id
                );
            }

            if (!signingAuthorityRel) {
                const owner = await getOwnerProfileForIntegration(integration.id);
                if (owner) {
                    signingAuthorityRel = await getPrimarySigningAuthorityForUser(owner);
                }
            }

            if (!signingAuthorityRel)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Signing Authority not found' });

            const issuerProfile = await getOwnerProfileForIntegration(integration.id);
            if (!issuerProfile)
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Issuer Profile not found' });

            // If credential is a name reference (no @context), resolve the boost template by name
            let resolvedCredential = credential;
            if (!(credential as any)['@context'] && (credential as any).name) {
                const matchingBoosts = await getBoostsForProfile(issuerProfile, {
                    limit: 1,
                    query: {
                        name: (credential as any).name,
                        meta: { integrationId: integration.id },
                    },
                });

                if (!matchingBoosts.length) {
                    throw new TRPCError({
                        code: 'NOT_FOUND',
                        message: `No template found with name "${
                            (credential as any).name
                        }" for this integration`,
                    });
                }

                try {
                    resolvedCredential = JSON.parse(matchingBoosts[0]!.boost);
                } catch {
                    throw new TRPCError({
                        code: 'INTERNAL_SERVER_ERROR',
                        message: 'Failed to parse credential template',
                    });
                }
            }

            // Render Mustache template variables in the credential (e.g. {{Recipient_name}})
            const credentialJson = JSON.stringify(resolvedCredential);
            if (hasMustacheVariables(credentialJson)) {
                const recipientProfile = await getProfileByVerifiedContactMethod(
                    contactMethod.type,
                    contactMethod.value
                );
                const templateData: Record<string, string> = {
                    Recipient_name: recipientProfile?.displayName || contactMethod.value,
                    recipient_name: recipientProfile?.displayName || contactMethod.value,
                    Recipient_email: contactMethod.value,
                    recipient_email: contactMethod.value,
                };
                const rendered = renderBoostTemplate(credentialJson, templateData);
                resolvedCredential = parseRenderedTemplate(rendered);
            }

            // Log initial activity so embed claims appear in the dashboard
            const activityId = await logCredentialSent({
                actorProfileId: issuerProfile.profileId,
                onBehalfOf: ctx.user?.onBehalfOf,
                recipientType: contactMethod.type as 'email' | 'phone',
                recipientIdentifier: contactMethod.value,
                integrationId: integration.id,
                source: 'claim',
                metadata: { templateName: (resolvedCredential as any)?.name },
            });

            // Claim Credential into Contact Method's inbox
            const result = await claimIntoInbox(
                issuerProfile,
                signingAuthorityRel,
                contactMethod,
                resolvedCredential as UnsignedVC,
                {
                    expiresInDays: configuration.expiresInDays ?? EMBED_INBOX_EXPIRY_DAYS,
                    integrationId: integration.id,
                    activityId,
                },
                ctx,
                listing?.slug
            );

            return {
                inboxCredential: result.inboxCredential,
                status: result.status,
                recipientDid: result.recipientDid,
            };
        }),

    // Finalize all pending inbox credentials for verified contact methods
    finalize: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/inbox/finalize',
                tags: ['Universal Inbox'],
                summary: 'Finalize Universal Inbox Credentials',
                description:
                    'Sign and issue all pending inbox credentials for verified contact methods of the authenticated profile. Credentials awaiting guardian approval are skipped and counted in guardianPending.',
            },
            requiredScope: 'inbox:write',
        })
        .input(z.object({}).default({}))
        .output(
            z.object({
                processed: z.number(),
                claimed: z.number(),
                errors: z.number(),
                guardianPending: z.number(),
                verifiableCredentials: z.array(VCValidator.or(JWEValidator)),
                deliveries: z.array(
                    z.object({ id: z.string(), credential: VCValidator.or(JWEValidator) })
                ),
            })
        )
        .mutation(async ({ ctx }) => {
            const { profile } = ctx.user;

            return finalizeInboxCredentialsForProfile(profile, ctx.domain);
        }),

    // Get inbox credentials issued by this profile
    getMyIssuedCredentials: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/inbox/issued',
                tags: ['Universal Inbox'],
                summary: 'Get My Issued Universal Inbox Credentials',
                description: 'Get all inbox credentials issued by the authenticated profile',
            },
            requiredScope: 'inbox:read',
        })
        .input(
            PaginationOptionsValidator.extend({
                limit: PaginationOptionsValidator.shape.limit.default(25),
                query: InboxCredentialQueryValidator.optional(),
                recipient: ContactMethodQueryValidator.optional(),
            }).default({ limit: 25 })
        )
        .output(
            PaginatedInboxCredentialsValidator.extend({
                records: z.array(InboxCredentialMetadataValidator),
            })
        )
        .query(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { limit, cursor, query, recipient } = input;

            const credentials = await getInboxCredentialsForProfile(profile.profileId, {
                limit: limit + 1,
                cursor,
                query,
                recipient,
            });

            const hasMore = credentials.length > limit;
            const newCursor = credentials.at(hasMore ? -2 : -1)?.createdAt;
            return {
                hasMore,
                records: credentials.slice(0, limit),
                ...(newCursor && { cursor: newCursor }),
            };
        }),

    // Get a specific inbox credential (if owned by the profile)
    getInboxCredential: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/inbox/credentials/{credentialId}',
                tags: ['Universal Inbox'],
                summary: 'Get Universal Inbox Credential Details',
                description:
                    'Get details of a specific inbox credential (if owned by the authenticated profile)',
            },
            requiredScope: 'inbox:read',
        })
        .input(
            z.object({
                credentialId: z.string(),
            })
        )
        .output(InboxCredentialMetadataValidator)
        .query(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { credentialId } = input;

            // Get all credentials for this profile and find the requested one
            const inboxCredentials = await getInboxCredentialsForProfile(profile.profileId, {
                limit: 1,
                query: { id: credentialId },
            });

            const inboxCredential = inboxCredentials[0];
            if (!inboxCredential) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Inbox credential not found or not owned by you',
                });
            }

            return {
                ...inboxCredential,
                ...(inboxCredential.refreshId
                    ? {
                          refresh: await getInboxRefreshReceipt(
                              inboxCredential.refreshId,
                              ctx.domain
                          ),
                      }
                    : {}),
            };
        }),

    // ─── Guardian Credential Approval Routes ─────────────────────────────────────
    // NOTE: LC-1729/1730/1731 guardian features are not feature complete. The guardian
    // child account model creates a MANAGES relationship but guardian children are full
    // independent accounts — not the same as family child accounts. Part of a larger
    // effort to make child accounts independent of parent accounts.

    // Open route: get pending credential details for a guardian to review
    getGuardianPendingCredential: openRoute
        .meta({
            openapi: {
                method: 'GET',
                path: '/inbox/guardian-credential-approval/{token}',
                tags: ['Universal Inbox'],
                summary: 'Get Guardian Pending Credential',
                description:
                    'Returns metadata about a credential awaiting guardian approval. Uses the credential-scoped approval token from the guardian email.',
            },
        })
        .input(z.object({ token: z.string() }))
        .output(
            z.object({
                inboxCredentialId: z.string(),
                guardianStatus: z.string(),
                issuer: z.object({ displayName: z.string(), profileId: z.string() }),
                credentialName: z.string().optional(),
                createdAt: z.string(),
                expiresAt: z.string(),
                canApproveInApp: z.boolean(),
            })
        )
        .query(async ({ ctx, input }) => {
            const { token } = input;

            const validation = await validateGuardianApprovalTokenDetailed(token);
            if (!validation.valid) {
                const errorMessages = {
                    invalid: 'Invalid or unknown approval token.',
                    expired: 'This approval link has expired.',
                    already_used: 'This approval link has already been used.',
                };
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: errorMessages[validation.reason],
                });
            }

            const { inboxCredentialId, guardianEmail } = validation.data;
            if (!inboxCredentialId) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Token is not a credential-scoped approval token.',
                });
            }

            const inboxCredential = await getInboxCredentialByIdAndGuardianEmail(
                inboxCredentialId,
                guardianEmail
            );
            if (!inboxCredential) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Credential not found for this token.',
                });
            }

            const issuerProfile = await getProfileByDid(inboxCredential.issuerDid);

            const { credentialName } = getInboxCredentialMeta(inboxCredential);

            // Best-effort check: if the caller has an authenticated profile,
            // check MANAGES relationship for OTP-skip eligibility
            let canApproveInApp = false;
            try {
                // openRoute may have ctx.user.did if auth headers are present,
                // but ctx.user.profile is only set by didRoute. Resolve manually.
                const callerDid = ctx?.user?.did;
                if (callerDid) {
                    const callerProfile = await getProfileByDid(callerDid);
                    const childProfile = await getProfileForInboxCredential(inboxCredential.id);
                    if (callerProfile?.profileId && childProfile) {
                        canApproveInApp = await doesProfileManageProfile(
                            callerProfile.profileId,
                            childProfile.profileId
                        );
                    }
                }
            } catch {
                // Non-critical — default to false (OTP flow)
            }

            return {
                inboxCredentialId: inboxCredential.id,
                guardianStatus: inboxCredential.guardianStatus ?? 'AWAITING_GUARDIAN',
                issuer: {
                    displayName: issuerProfile?.displayName ?? 'Unknown Issuer',
                    profileId: issuerProfile?.profileId ?? '',
                },
                credentialName,
                createdAt: inboxCredential.createdAt,
                expiresAt: inboxCredential.expiresAt,
                canApproveInApp,
            };
        }),

    // Open route: send OTP to guardian's email so they can prove email ownership
    sendGuardianChallenge: openRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/inbox/guardian-credential-approval/{token}/challenge',
                tags: ['Universal Inbox'],
                summary: 'Send Guardian OTP Challenge',
                description:
                    'Sends a 6-digit verification code to the guardian email associated with this approval token. The code must be passed to approve or reject.',
            },
        })
        .input(z.object({ token: z.string() }))
        .output(z.object({ message: z.string() }))
        .mutation(async ({ input, ctx }) => {
            const { token } = input;

            const validation = await validateGuardianApprovalTokenDetailed(token);
            if (!validation.valid) {
                const errorMessages = {
                    invalid: 'Invalid or unknown approval token.',
                    expired: 'This approval link has expired.',
                    already_used: 'This approval link has already been used.',
                };
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: errorMessages[validation.reason],
                });
            }

            const { inboxCredentialId, guardianEmail } = validation.data;
            if (!inboxCredentialId) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Token is not a credential-scoped approval token.',
                });
            }

            // Find or create a ContactMethod for the guardian's email
            let guardianContactMethod = await getContactMethodByValue('email', guardianEmail);
            if (!guardianContactMethod) {
                guardianContactMethod = await createContactMethod({
                    type: 'email',
                    value: guardianEmail,
                    isVerified: false,
                    isPrimary: false,
                });
            }

            // Generate a 6-digit OTP with a 1-hour TTL
            const otpCode = await generateContactMethodVerificationToken(
                guardianContactMethod.id,
                'email',
                1,
                '6-digit-code'
            );

            const deliveryService = getDeliveryService({ type: 'email', value: guardianEmail });
            // Guardian email may not yet belong to a profile; resolve locale best-effort, else 'en'.
            const guardianOtpProfile = await getProfileByContactMethod(guardianContactMethod.id);
            await deliveryService.send({
                contactMethod: { type: 'email', value: guardianEmail },
                templateId: 'guardian-email-otp',
                templateModel: {
                    verificationCode: otpCode,
                },
                branding: ctx.tenant?.emailBranding,
                locale: resolveRecipientLocale(guardianOtpProfile),
                messageStream: 'universal-inbox',
            });

            return { message: 'Verification code sent.' };
        }),

    // Open route: guardian approves a credential (requires OTP verification)
    approveGuardianCredential: openRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/inbox/guardian-credential-approval/{token}/approve',
                tags: ['Universal Inbox'],
                summary: 'Approve Guardian Credential',
                description:
                    'Guardian approves a pending credential. Requires a valid OTP from sendGuardianChallenge. Sets guardianStatus=GUARDIAN_APPROVED and marks isAccepted=true so the recipient can claim it.',
            },
        })
        .input(z.object({ token: z.string(), otpCode: z.string() }))
        .output(z.object({ message: z.string(), alreadyLinked: z.boolean() }))
        .mutation(async ({ input, ctx }) => {
            const { token, otpCode } = input;

            const validation = await validateGuardianApprovalTokenDetailed(token);
            if (!validation.valid) {
                const errorMessages = {
                    invalid: 'Invalid or unknown approval token.',
                    expired: 'This approval link has expired.',
                    already_used: 'This approval link has already been used.',
                };
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: errorMessages[validation.reason],
                });
            }

            const { inboxCredentialId, guardianEmail } = validation.data;
            if (!inboxCredentialId) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Token is not a credential-scoped approval token.',
                });
            }

            // Validate OTP — proves the guardian controls guardianEmail
            const otpContactMethodId = await validateContactMethodVerificationToken(otpCode);
            if (!otpContactMethodId) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Invalid or expired verification code.',
                });
            }
            const otpContactMethod = await getContactMethodById(otpContactMethodId);
            if (
                !otpContactMethod ||
                otpContactMethod.value.toLowerCase() !== guardianEmail.toLowerCase()
            ) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Verification code does not match guardian email.',
                });
            }

            const inboxCredential = await getInboxCredentialByIdAndGuardianEmail(
                inboxCredentialId,
                guardianEmail
            );
            if (!inboxCredential) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Credential not found for this token.',
                });
            }

            if (inboxCredential.guardianStatus !== 'AWAITING_GUARDIAN') {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: `Credential is already ${inboxCredential.guardianStatus
                        ?.toLowerCase()
                        .replace(/_/g, ' ')}.`,
                });
            }

            await updateInboxCredential(inboxCredentialId, {
                guardianStatus: 'GUARDIAN_APPROVED',
                isAccepted: true,
                guardianApprovedAt: new Date().toISOString(),
            });

            await markGuardianApprovalTokenAsUsed(token);

            // Auto-link: if the guardian already has a LearnCard account, establish the MANAGES
            // relationship immediately (OTP already proved email ownership — no extra step needed).
            let alreadyLinked = false;
            try {
                const existingCm = await getContactMethodByValue('email', guardianEmail);
                // Mark CM verified since OTP proved ownership
                if (existingCm && !existingCm.isVerified) {
                    await updateContactMethod(existingCm.id, { isVerified: true });
                }
                const guardianProfile = existingCm
                    ? await getProfileByContactMethod(existingCm.id)
                    : null;
                if (guardianProfile) {
                    const childProfile = await getProfileForInboxCredential(inboxCredentialId);
                    if (childProfile) {
                        const existingManagers = await getProfilesThatManageAProfile(
                            childProfile.profileId
                        );
                        const alreadyManages = existingManagers.some(
                            m => m.profileId === guardianProfile.profileId
                        );
                        if (!alreadyManages) {
                            const manager = await createProfileManager({
                                displayName: guardianProfile.displayName ?? 'Guardian',
                                managerType: 'guardian',
                            });
                            await Promise.all([
                                createManagesRelationship(manager.id, childProfile.profileId),
                                manager.relateTo({
                                    alias: 'administratedBy',
                                    where: { profileId: guardianProfile.profileId },
                                }),
                            ]);
                        }
                        alreadyLinked = true;
                    }
                }
            } catch (err) {
                console.error(
                    '[approveGuardianCredential] Failed to auto-link existing guardian account:',
                    err
                );
            }

            // Notify the student
            try {
                const studentContactMethod =
                    await getContactMethodForInboxCredential(inboxCredentialId);
                if (studentContactMethod) {
                    const issuerProfile = await getProfileByDid(inboxCredential.issuerDid);
                    const deliveryService = getDeliveryService(studentContactMethod);
                    await deliveryService.send({
                        contactMethod: studentContactMethod,
                        templateId: 'guardian-approved-claim',
                        templateModel: {
                            issuer: { name: issuerProfile?.displayName ?? 'Your issuer' },
                        },
                        branding: ctx.tenant?.emailBranding,
                        messageStream: 'universal-inbox',
                    });
                }
            } catch (err) {
                console.error(
                    '[approveGuardianCredential] Failed to send student notification:',
                    err
                );
            }

            return {
                message: 'Credential approved. The recipient can now claim it.',
                alreadyLinked,
            };
        }),

    // Open route: guardian rejects a credential (requires OTP verification)
    rejectGuardianCredential: openRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/inbox/guardian-credential-approval/{token}/reject',
                tags: ['Universal Inbox'],
                summary: 'Reject Guardian Credential',
                description:
                    'Guardian rejects a pending credential. Requires a valid OTP from sendGuardianChallenge. Sets guardianStatus=GUARDIAN_REJECTED so the credential will not be claimable.',
            },
        })
        .input(z.object({ token: z.string(), otpCode: z.string() }))
        .output(z.object({ message: z.string() }))
        .mutation(async ({ input, ctx }) => {
            const { token, otpCode } = input;

            const validation = await validateGuardianApprovalTokenDetailed(token);
            if (!validation.valid) {
                const errorMessages = {
                    invalid: 'Invalid or unknown approval token.',
                    expired: 'This approval link has expired.',
                    already_used: 'This approval link has already been used.',
                };
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: errorMessages[validation.reason],
                });
            }

            const { inboxCredentialId, guardianEmail } = validation.data;
            if (!inboxCredentialId) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Token is not a credential-scoped approval token.',
                });
            }

            // Validate OTP — proves the guardian controls guardianEmail
            const otpContactMethodId = await validateContactMethodVerificationToken(otpCode);
            if (!otpContactMethodId) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Invalid or expired verification code.',
                });
            }
            const otpContactMethod = await getContactMethodById(otpContactMethodId);
            if (
                !otpContactMethod ||
                otpContactMethod.value.toLowerCase() !== guardianEmail.toLowerCase()
            ) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Verification code does not match guardian email.',
                });
            }

            const inboxCredential = await getInboxCredentialByIdAndGuardianEmail(
                inboxCredentialId,
                guardianEmail
            );
            if (!inboxCredential) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Credential not found for this token.',
                });
            }

            if (inboxCredential.guardianStatus !== 'AWAITING_GUARDIAN') {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: `Credential is already ${inboxCredential.guardianStatus
                        ?.toLowerCase()
                        .replace(/_/g, ' ')}.`,
                });
            }

            await updateInboxCredential(inboxCredentialId, {
                guardianStatus: 'GUARDIAN_REJECTED',
            });

            await markGuardianApprovalTokenAsUsed(token);

            // Notify the student
            try {
                const studentContactMethod =
                    await getContactMethodForInboxCredential(inboxCredentialId);
                if (studentContactMethod) {
                    const issuerProfile = await getProfileByDid(inboxCredential.issuerDid);
                    const deliveryService = getDeliveryService(studentContactMethod);
                    await deliveryService.send({
                        contactMethod: studentContactMethod,
                        templateId: 'guardian-rejected-credential',
                        templateModel: {
                            issuer: { name: issuerProfile?.displayName ?? 'Your issuer' },
                        },
                        branding: ctx.tenant?.emailBranding,
                        messageStream: 'universal-inbox',
                    });
                }
            } catch (err) {
                console.error(
                    '[rejectGuardianCredential] Failed to send student notification:',
                    err
                );
            }

            return { message: 'Credential rejected.' };
        }),

    claimPendingGuardianLinks: profileRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/inbox/claim-guardian-links',
                tags: ['Universal Inbox'],
                summary: 'Claim Pending Guardian Links',
                description:
                    'After creating a LearnCard account, call this to automatically establish ProfileManager → MANAGES relationships for any credentials previously approved by this email address.',
            },
        })
        .input(z.object({}))
        .output(
            z.array(
                z.object({
                    childProfileId: z.string(),
                    childDisplayName: z.string(),
                    managerId: z.string().nullable(),
                })
            )
        )
        .mutation(async ({ ctx }) => {
            return claimPendingGuardianLinksForProfile(ctx.user.profile);
        }),

    // Authenticated route: guardian approves a credential in-app (no OTP needed)
    approveGuardianCredentialInApp: profileRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/inbox/guardian-credential-approval/in-app/approve',
                tags: ['Universal Inbox'],
                summary: 'Approve Guardian Credential In-App',
                description:
                    'Authenticated guardian approves a pending credential. Requires MANAGES relationship with the child. No OTP needed.',
            },
        })
        .input(z.object({ inboxCredentialId: z.string() }))
        .output(z.object({ success: z.boolean() }))
        .mutation(async ({ ctx, input }) => {
            const { inboxCredentialId } = input;
            const guardianProfile = ctx.user.profile;

            const inboxCredential = await getInboxCredentialById(inboxCredentialId);
            if (!inboxCredential) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Credential not found.' });
            }

            if (inboxCredential.guardianStatus !== 'AWAITING_GUARDIAN') {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: `Credential is already ${inboxCredential.guardianStatus
                        ?.toLowerCase()
                        .replace(/_/g, ' ')}.`,
                });
            }

            const childProfile = await getProfileForInboxCredential(inboxCredentialId);
            if (!childProfile) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Child profile not found for this credential.',
                });
            }

            const manages = await doesProfileManageProfile(
                guardianProfile.profileId,
                childProfile.profileId
            );
            if (!manages) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'You do not have a guardian relationship with this child.',
                });
            }

            await updateInboxCredential(inboxCredentialId, {
                guardianStatus: 'GUARDIAN_APPROVED',
                isAccepted: true,
                guardianApprovedAt: new Date().toISOString(),
                guardianApprovedByDid: guardianProfile.did,
            });

            // Notify the student via email
            try {
                const studentContactMethod =
                    await getContactMethodForInboxCredential(inboxCredentialId);
                if (studentContactMethod) {
                    const issuerProfile = await getProfileByDid(inboxCredential.issuerDid);
                    const deliveryService = getDeliveryService(studentContactMethod);
                    await deliveryService.send({
                        contactMethod: studentContactMethod,
                        templateId: 'guardian-approved-claim',
                        templateModel: {
                            issuer: { name: issuerProfile?.displayName ?? 'Your issuer' },
                        },
                        branding: ctx.tenant?.emailBranding,
                        messageStream: 'universal-inbox',
                    });
                }
            } catch (err) {
                console.error(
                    '[approveGuardianCredentialInApp] Failed to send student email:',
                    err
                );
            }

            // Notify the student via in-app notification
            try {
                const studentProfile = await getProfileForInboxCredential(inboxCredentialId);
                if (studentProfile) {
                    const { credentialName, achievementType } =
                        getInboxCredentialMeta(inboxCredential);

                    await addNotificationToQueue({
                        type: LCNNotificationTypeEnumValidator.enum.GUARDIAN_APPROVED,
                        to: studentProfile,
                        from: guardianProfile,
                        message: getNotificationMessage(
                            'guardianApproved',
                            resolveRecipientLocale(studentProfile),
                            { credentialName: credentialName ?? 'a credential' }
                        ),
                        data: { inboxCredentialId, credentialName, achievementType },
                    });
                }
            } catch (err) {
                console.error(
                    '[approveGuardianCredentialInApp] Failed to send student notification:',
                    err
                );
            }

            return { success: true };
        }),

    // Authenticated route: guardian rejects a credential in-app (no OTP needed)
    rejectGuardianCredentialInApp: profileRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/inbox/guardian-credential-approval/in-app/reject',
                tags: ['Universal Inbox'],
                summary: 'Reject Guardian Credential In-App',
                description:
                    'Authenticated guardian rejects a pending credential. Requires MANAGES relationship with the child. No OTP needed.',
            },
        })
        .input(z.object({ inboxCredentialId: z.string() }))
        .output(z.object({ success: z.boolean() }))
        .mutation(async ({ ctx, input }) => {
            const { inboxCredentialId } = input;
            const guardianProfile = ctx.user.profile;

            const inboxCredential = await getInboxCredentialById(inboxCredentialId);
            if (!inboxCredential) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Credential not found.' });
            }

            if (inboxCredential.guardianStatus !== 'AWAITING_GUARDIAN') {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: `Credential is already ${inboxCredential.guardianStatus
                        ?.toLowerCase()
                        .replace(/_/g, ' ')}.`,
                });
            }

            const childProfile = await getProfileForInboxCredential(inboxCredentialId);
            if (!childProfile) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Child profile not found for this credential.',
                });
            }

            const manages = await doesProfileManageProfile(
                guardianProfile.profileId,
                childProfile.profileId
            );
            if (!manages) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'You do not have a guardian relationship with this child.',
                });
            }

            await updateInboxCredential(inboxCredentialId, {
                guardianStatus: 'GUARDIAN_REJECTED',
            });

            // Notify the student via email
            try {
                const studentContactMethod =
                    await getContactMethodForInboxCredential(inboxCredentialId);
                if (studentContactMethod) {
                    const issuerProfile = await getProfileByDid(inboxCredential.issuerDid);
                    const deliveryService = getDeliveryService(studentContactMethod);
                    await deliveryService.send({
                        contactMethod: studentContactMethod,
                        templateId: 'guardian-rejected-credential',
                        templateModel: {
                            issuer: { name: issuerProfile?.displayName ?? 'Your issuer' },
                        },
                        branding: ctx.tenant?.emailBranding,
                        messageStream: 'universal-inbox',
                    });
                }
            } catch (err) {
                console.error('[rejectGuardianCredentialInApp] Failed to send student email:', err);
            }

            // Notify the student via in-app notification
            try {
                const studentProfile = await getProfileForInboxCredential(inboxCredentialId);
                if (studentProfile) {
                    const { credentialName, achievementType } =
                        getInboxCredentialMeta(inboxCredential);

                    await addNotificationToQueue({
                        type: LCNNotificationTypeEnumValidator.enum.GUARDIAN_REJECTED,
                        to: studentProfile,
                        from: guardianProfile,
                        message: getNotificationMessage(
                            'guardianRejected',
                            resolveRecipientLocale(studentProfile),
                            { credentialName: credentialName ?? 'a credential' }
                        ),
                        data: { inboxCredentialId, credentialName, achievementType },
                    });
                }
            } catch (err) {
                console.error(
                    '[rejectGuardianCredentialInApp] Failed to send student notification:',
                    err
                );
            }

            return { success: true };
        }),
});

export type InboxRouter = typeof inboxRouter;
