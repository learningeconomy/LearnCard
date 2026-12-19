/**
 * `hcp.v1.credentials.*` (LC-2419): the Context Subject drawing entries from the
 * credentials they hold. The v1 router mounts these with its own route builder, so
 * this file needs no brain imports.
 */
import { z } from 'zod';

import type { HcpRoute } from '../router';
import type { HcpV1Caller, HcpV1Deps } from '../service/deps';
import { scopeDenied } from '../service/errors';
import {
    AddCredentialInputSchema,
    AddCredentialResultSchema,
    CredentialStatusResultSchema,
    DismissCredentialInputSchema,
    DismissCredentialResultSchema,
    ForgetCredentialsInputSchema,
    ForgetCredentialsResultSchema,
    LookupCredentialsInputSchema,
    LookupCredentialsResultSchema,
} from './schemas';
import {
    addCredential,
    credentialSourceStatus,
    dismissCredential,
    forgetCredentials,
    lookupCredentials,
    type CredentialHolder,
    type CredentialSources,
} from './service';

type User = { did: string; profile: { did: string; profileId: string } | null };

export type CredentialsParts = {
    deps: () => HcpV1Deps;
    sources: CredentialSources;
    callerOf: (user: User) => HcpV1Caller;
    /** The profile's LearnCard did:web on this brain. */
    didWebOf: (domain: string, profileId: string) => string;
};

const TAGS = ['HCP v1'];
const READ = 'hcp:read' as const;
const WRITE = 'hcp:write' as const;

const meta = (
    path: string,
    summary: string,
    description: string,
    requiredScope: typeof READ | typeof WRITE
): Parameters<HcpRoute['meta']>[0] => ({
    openapi: {
        protect: true,
        method: 'POST' as const,
        path: `/hcp/v1/credentials/${path}`,
        tags: TAGS,
        summary,
        description,
    },
    requiredScope,
});

export const credentialsProcedures = (
    route: HcpRoute,
    { deps, sources, callerOf, didWebOf }: CredentialsParts
) => {
    const holderOf = (ctx: { user: User; domain: string }): CredentialHolder => {
        const profile = ctx.user.profile;
        if (!profile) throw scopeDenied();
        return {
            profileId: profile.profileId,
            didWeb: didWebOf(ctx.domain, profile.profileId),
            domain: ctx.domain,
        };
    };

    return {
        lookup: route
            .meta(
                meta(
                    'lookup',
                    'Look up credentials by source key',
                    'Context Subject only. Whether each credential, named only by its source key, is already in My info or was dismissed. The wallet builds suggestions on the device, so no claims are sent. Writes nothing.',
                    READ
                )
            )
            .input(LookupCredentialsInputSchema)
            .output(LookupCredentialsResultSchema)
            .mutation(async ({ ctx, input }) => {
                holderOf(ctx);
                return {
                    items: await lookupCredentials(deps(), callerOf(ctx.user), input.sourceKeys),
                };
            }),

        add: route
            .meta(
                meta(
                    'add',
                    'Add a credential to My info',
                    'Context Subject only. Verifies the credential and that it was issued to the caller, ties it to the wallet credential it came from, then adds one person-declared entry drawn from it, with no credential in its evidence. Idempotent per credential.',
                    WRITE
                )
            )
            .input(AddCredentialInputSchema)
            .output(AddCredentialResultSchema)
            .mutation(({ ctx, input }) =>
                addCredential(deps(), sources, callerOf(ctx.user), holderOf(ctx), input)
            ),

        dismiss: route
            .meta(
                meta(
                    'dismiss',
                    'Dismiss a suggested credential',
                    'Context Subject only. The credential is not suggested again.',
                    WRITE
                )
            )
            .input(DismissCredentialInputSchema)
            .output(DismissCredentialResultSchema)
            .mutation(({ ctx, input }) =>
                dismissCredential(deps(), sources, callerOf(ctx.user), holderOf(ctx), input)
            ),

        status: route
            .meta(
                meta(
                    'status',
                    'Settle entries drawn from credentials',
                    'Context Subject only. Withdraws entries whose credential was revoked and lists those whose credential is suspended.',
                    WRITE
                )
            )
            .input(z.void())
            .output(CredentialStatusResultSchema)
            .mutation(({ ctx }) => {
                holderOf(ctx);
                return credentialSourceStatus(deps(), sources, callerOf(ctx.user));
            }),

        forget: route
            .meta(
                meta(
                    'forget',
                    'Withdraw entries from deleted credentials',
                    'Context Subject only. The holder deleted these credentials from their wallet: withdraws the entries drawn from them.',
                    WRITE
                )
            )
            .input(ForgetCredentialsInputSchema)
            .output(ForgetCredentialsResultSchema)
            .mutation(({ ctx, input }) => forgetCredentials(deps(), callerOf(ctx.user), input)),
    };
};
