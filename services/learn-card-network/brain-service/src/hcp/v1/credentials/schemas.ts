/** Wire shapes for `hcp.v1.credentials.*` (LC-2419). Context Subject only. */
import { z } from 'zod';

import { CategorySchema } from '../schemas';

const Uri = z.string().min(1).max(2048);

export const HeldCredentialSchema = z.object({
    /** The credential's URI in the holder's wallet. */
    uri: Uri,
    credential: z.record(z.string(), z.unknown()),
});

export const PreviewCredentialsInputSchema = z.object({
    credentials: z.array(HeldCredentialSchema).min(1).max(50),
});

export const PreviewCredentialsResultSchema = z.object({
    items: z.array(
        z.object({
            uri: z.string(),
            state: z.enum(['new', 'added', 'dismissed', 'skipped']),
            sourceKey: z.string().optional(),
            reason: z.enum(['endorsement', 'self-declared', 'malformed', 'not-yours']).optional(),
            name: z.string().optional(),
            category: CategorySchema.optional(),
            statement: z.string().optional(),
            autoSuggest: z.boolean().optional(),
            sensitive: z.boolean().optional(),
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
    sourceKey: z.string().min(1).max(600),
    uri: Uri,
});

export const DismissCredentialResultSchema = z.object({ status: z.literal('dismissed') });

export const CredentialStatusResultSchema = z.object({
    withdrawn: z.array(z.string()),
    suspended: z.array(z.string()),
});

export const ForgetCredentialsInputSchema = z.object({ uris: z.array(Uri).min(1).max(100) });

export const ForgetCredentialsResultSchema = z.object({ withdrawn: z.array(z.string()) });
