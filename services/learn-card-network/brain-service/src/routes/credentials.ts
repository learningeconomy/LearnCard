import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import {
    HolderExportMetadataValidator,
    JWEValidator,
    SentCredentialInfoValidator,
    UnsignedVCValidator,
    VCValidator,
} from '@learncard/types';
import { acceptCredential, sendCredential } from '@helpers/credential.helpers';

import {
    getCredentialByUri,
    getIncomingCredentialsForProfile,
    getReceivedCredentialsForProfile,
    getSentCredentialsForProfile,
    getSentEndorsementForRequest,
    getRevokedCredentialUrisForProfile,
} from '@accesslayer/credential/read';
import { getHolderExportMetadataForProfile } from '@accesslayer/consentflowcontract/relationships/read';

import { deleteStorageForUri } from '@cache/storage';

import { t, profileRoute } from '@routes';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import { getCredentialOwner } from '@accesslayer/credential/relationships/read';
import { deleteCredential } from '@accesslayer/credential/delete';
import { isRelationshipBlocked } from '@helpers/connection.helpers';
import { logCredentialSent } from '@helpers/activity.helpers';
import { getDidWeb, getProfileIdFromString } from '@helpers/did.helpers';
import { runSendConformanceLint } from '@helpers/credential-conformance.helpers';

export const credentialsRouter = t.router({
    sendCredential: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/credential/send/{profileId}',
                tags: ['Credentials'],
                summary: 'Send a Credential',
                description: 'This endpoint sends a credential to a user based on their profileId',
            },
            requiredScope: 'credentials:write',
        })
        .input(
            z.object({
                profileId: z.string(),
                credential: UnsignedVCValidator.or(VCValidator).or(JWEValidator),
                metadata: z.record(z.string(), z.unknown()).optional(),
            })
        )
        .output(z.string())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { profileId, credential, metadata } = input;

            const resolvedProfileId = await getProfileIdFromString(profileId, ctx.domain);
            if (!resolvedProfileId) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Profile not found' });
            }

            const targetProfile = await getProfileByProfileId(resolvedProfileId);

            const isBlocked = await isRelationshipBlocked(profile, targetProfile);
            if (!targetProfile || isBlocked) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Profile not found. Are you sure this person exists?',
                });
            }

            // Log credential activity FIRST to get activityId
            const activityId = await logCredentialSent({
                actorProfileId: profile.profileId,
                onBehalfOf: ctx.user.onBehalfOf,
                recipientType: 'profile',
                recipientIdentifier: targetProfile.profileId,
                recipientProfileId: targetProfile.profileId,
                source: 'sendCredential',
                metadata,
            });

            const credentialUri = await sendCredential(
                profile,
                targetProfile,
                credential,
                ctx.domain,
                metadata,
                activityId
            );

            // The send has succeeded and its response is decided. A structural, bounded,
            // synchronous lint of CLR / Open Badge credentials that never throws or changes
            // the response; it only logs codes for the sender organization.
            runSendConformanceLint({
                credential,
                senderProfileId: profile.profileId,
                recipientDids: [getDidWeb(ctx.domain, targetProfile.profileId), targetProfile.did],
                route: 'credential.send',
            });

            return credentialUri;
        }),

    acceptCredential: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/credential/accept',
                tags: ['Credentials'],
                summary: 'Accept a Credential',
                description: 'This endpoint accepts a credential',
            },
            requiredScope: 'credentials:write',
        })
        .input(
            z.object({
                uri: z.string(),
                options: z
                    .object({
                        skipNotification: z.boolean().default(false).optional(),
                        metadata: z.record(z.string(), z.unknown()).optional(),
                    })
                    .optional(),
            })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { profile } = ctx.user;
            const { uri } = input;

            return acceptCredential(profile, uri, input?.options ?? {}, ctx.tenant?.emailBranding);
        }),

    receivedCredentials: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/credentials/received',
                tags: ['Credentials'],
                summary: 'Get received credentials',
                description: "This endpoint returns the current user's received credentials",
            },
            requiredScope: 'credentials:read',
        })
        .input(
            z
                .object({
                    limit: z.number().int().positive().lt(100).default(25),
                    from: z.string().optional(),
                })
                .default({ limit: 25 })
        )
        .output(SentCredentialInfoValidator.array())
        .query(async ({ input: { limit, from }, ctx }) => {
            return getReceivedCredentialsForProfile(ctx.domain, ctx.user.profile, {
                limit,
                from: typeof from === 'string' ? [from] : from,
            });
        }),

    sentCredentials: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/credentials/sent',
                tags: ['Credentials'],
                summary: 'Get sent credentials',
                description: "This endpoint returns the current user's sent credentials",
            },
            requiredScope: 'credentials:read',
        })
        .input(
            z
                .object({
                    limit: z.number().int().positive().lt(100).default(25),
                    to: z.string().optional(),
                    endorsementRequestId: z
                        .string()
                        .regex(/^[a-f0-9]{64}$/)
                        .optional(),
                })
                .default({ limit: 25 })
        )
        .output(SentCredentialInfoValidator.array())
        .query(async ({ input: { limit, to, endorsementRequestId }, ctx }) => {
            if (endorsementRequestId) {
                if (!to) {
                    throw new TRPCError({
                        code: 'BAD_REQUEST',
                        message: 'An endorsement request lookup requires a recipient.',
                    });
                }
                return getSentEndorsementForRequest(
                    ctx.domain,
                    ctx.user.profile.profileId,
                    to,
                    endorsementRequestId
                );
            }
            return getSentCredentialsForProfile(ctx.domain, ctx.user.profile, {
                limit,
                to: typeof to === 'string' ? [to] : to,
            });
        }),

    incomingCredentials: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/credentials/incoming',
                tags: ['Credentials'],
                summary: 'Get incoming credentials',
                description: "This endpoint returns the current user's incoming credentials",
            },
            requiredScope: 'credentials:read',
        })
        .input(
            z
                .object({
                    limit: z.number().int().positive().lt(100).default(25),
                    from: z.string().optional(),
                })
                .default({ limit: 25 })
        )
        .output(SentCredentialInfoValidator.array())
        .query(async ({ input: { limit, from }, ctx }) => {
            const incomingCredentials = await getIncomingCredentialsForProfile(
                ctx.domain,
                ctx.user.profile,
                {
                    limit,
                    from: typeof from === 'string' ? [from] : from,
                }
            );

            return incomingCredentials.slice(0, limit);
        }),

    deleteCredential: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'DELETE',
                path: '/credential',
                tags: ['Credentials'],
                summary: 'Delete a credential',
                description: 'This endpoint deletes a credential',
            },
            requiredScope: 'credentials:delete',
        })
        .input(z.object({ uri: z.string() }))
        .output(z.boolean())
        .mutation(async ({ input: { uri }, ctx }) => {
            const credential = await getCredentialByUri(uri);

            if (!credential) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Credential not found' });
            }

            const owner = await getCredentialOwner(credential);

            if (owner?.profileId !== ctx.user.profile.profileId) {
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'Profile does not own credential',
                });
            }

            await Promise.all([deleteCredential(credential), deleteStorageForUri(uri)]);

            return true;
        }),

    /**
     * Get credentials that have been revoked for the current user.
     * This allows the frontend to sync and remove revoked credentials from their index.
     */
    getRevokedCredentials: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/credentials/revoked',
                tags: ['Credentials'],
                summary: 'Get revoked credentials',
                description:
                    'This endpoint returns credential URIs that have been revoked for the current user',
            },
            requiredScope: 'credentials:read',
        })
        .input(z.object({}).default({}))
        .output(z.array(z.string()))
        .query(async ({ ctx }) => {
            return getRevokedCredentialUrisForProfile(ctx.domain, ctx.user.profile);
        }),

    getHolderExportMetadata: profileRoute
        .meta({
            openapi: {
                protect: true,
                method: 'GET',
                path: '/holder-export/metadata',
                tags: ['Credentials'],
                summary: 'Get holder export metadata',
                description:
                    'Returns holder-owned continuity metadata such as consent records and transaction history',
            },
            requiredScope: 'credentials:read',
        })
        .input(z.object({}).default({}))
        .output(HolderExportMetadataValidator)
        .query(async ({ ctx }) => {
            return getHolderExportMetadataForProfile(ctx.user.profile, ctx.domain);
        }),
});
export type CredentialsRouter = typeof credentialsRouter;
