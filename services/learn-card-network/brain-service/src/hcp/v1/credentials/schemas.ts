/** Wire shapes for `hcp.v1.credentials.*` (LC-2419). Context Subject only. */
import { z } from 'zod';

const Uri = z.string().min(1).max(2048);

export const HeldCredentialSchema = z.object({
    /** The credential's URI in the holder's wallet. */
    uri: Uri,
    credential: z.record(z.string(), z.unknown()),
});

const SourceKey = z.string().min(1).max(600);

/** Source keys only: the wallet maps credentials on the device and sends no claims here. */
export const LookupCredentialsInputSchema = z.object({
    sourceKeys: z.array(SourceKey).min(1).max(200),
});

export const LookupCredentialsResultSchema = z.object({
    items: z.array(
        z.object({
            sourceKey: z.string(),
            state: z.enum(['new', 'added', 'dismissed']),
            entryId: z.string().optional(),
        })
    ),
});

export const AddCredentialInputSchema = HeldCredentialSchema.extend({
    /** Required to add a credential that holds health information. */
    confirmSensitive: z.boolean().optional(),
});

export const AddCredentialResultSchema = z.object({
    status: z.enum(['added', 'already-added']),
    entryId: z.string(),
});

export const DismissCredentialInputSchema = z.object({
    sourceKey: SourceKey,
    uri: Uri,
});

export const DismissCredentialResultSchema = z.object({ status: z.literal('dismissed') });

export const CredentialStatusResultSchema = z.object({
    withdrawn: z.array(z.string()),
    suspended: z.array(z.string()),
});

export const ForgetCredentialsInputSchema = z.object({ uris: z.array(Uri).min(1).max(100) });

export const ForgetCredentialsResultSchema = z.object({ withdrawn: z.array(z.string()) });
