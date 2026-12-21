import { z } from 'zod';
import {
    OrgManagedProfileValidator,
    OrgProfileIdValidator,
    OrgSigningAuthorityValidator,
    ReferralOrgSpecValidator,
} from '@learncard/types';
import { validateScope } from '../token';

export { OrgBrandingValidator as brandingSchema } from '@learncard/types';
export type { OrgBranding, ReferralProgram } from '@learncard/types';

const scopesSchema = z
    .array(z.string().min(1, 'must not be empty'))
    .min(1, 'must list at least one scope')
    .superRefine((scopes, ctx) => {
        try {
            validateScope(scopes.join(' '));
        } catch (error) {
            ctx.addIssue({
                code: 'custom',
                message: error instanceof Error ? error.message : 'Invalid scope',
            });
        }
    });

const isoDateSchema = z.string().refine(value => !Number.isNaN(Date.parse(value)), {
    message: 'must be a valid ISO date',
});

/** Normalize a service-account name to its shell-safe secrets-file key. */
export const toEnvKey = (name: string): string => name.replace(/-/g, '_').toUpperCase();

// Becomes the key in `--secrets-out`, so keep it shell-safe.
const SERVICE_ACCOUNT_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*$/;

const serviceAccountNameSchema = z
    .string()
    .regex(
        SERVICE_ACCOUNT_NAME_PATTERN,
        'must start with a letter or underscore and contain only letters, numbers, hyphens, and underscores'
    );

// '*' = any profile under profileManager.managed; a list is refined below against it.
const actAsSchema = z.union([
    z.literal('*'),
    z.array(OrgProfileIdValidator).min(1, 'must list at least one profileId'),
]);

const serviceAccountSchema = z
    .object({
        name: serviceAccountNameSchema,
        scopes: scopesSchema,
        expiresAt: isoDateSchema.optional(),
        actAs: actAsSchema.optional(),
    })
    .strict();

const webhookSchema = z
    .object({
        url: z
            .string()
            .url('must be a valid URL')
            .startsWith('https://', 'must be an https:// URL'),
    })
    .strict();

export const OrgSpecValidator = ReferralOrgSpecValidator.safeExtend({
    serviceAccounts: z
        .array(serviceAccountSchema)
        .superRefine((accounts, ctx) => {
            const keys = new Set<string>();
            accounts.forEach((account, index) => {
                const key = toEnvKey(account.name);
                if (keys.has(key))
                    ctx.addIssue({
                        code: 'custom',
                        path: [index, 'name'],
                        message: `Duplicate service-account secrets key "${key}" after normalizing names`,
                    });
                keys.add(key);
            });
        })
        .optional(),
    webhooks: z.array(webhookSchema).optional(),
}).superRefine((spec, ctx) => {
    const managedIds = new Set(spec.profileManager?.managed.map(entry => entry.profileId));
    spec.serviceAccounts?.forEach((account, index) => {
        if (!account.actAs) return;
        const path = ['serviceAccounts', index, 'actAs'];
        if (account.actAs === '*') {
            if (!spec.profileManager)
                ctx.addIssue({
                    code: 'custom',
                    path,
                    message: '"*" requires a profileManager in this spec',
                });
            return;
        }
        for (const profileId of account.actAs) {
            if (!managedIds.has(profileId))
                ctx.addIssue({
                    code: 'custom',
                    path,
                    message: `"${profileId}" is not a managed profile in this spec`,
                });
        }
    });
});

export type OrgSpec = z.infer<typeof OrgSpecValidator>;
export type OrgSigningAuthoritySpec = z.infer<typeof OrgSigningAuthorityValidator>;
export type OrgManagedProfileSpec = z.infer<typeof OrgManagedProfileValidator>;
export type OrgServiceAccountSpec = z.infer<typeof serviceAccountSchema>;
