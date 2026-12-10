import { z } from 'zod';

export const READABLE_DELIVERY_DISCLOSURE_VERSION = '2' as const;
export const ReadableDeliveryDisclosureVersionValidator = z.enum([
    '1',
    READABLE_DELIVERY_DISCLOSURE_VERSION,
]);

export const ReadableDeliveryRecipientValidator = z.object({
    profileId: z.string().min(3).max(40),
    did: z.string(),
    displayName: z.string(),
    agentDid: z.string(),
    enabled: z.boolean(),
    disclosureVersion: ReadableDeliveryDisclosureVersionValidator,
});
export type ReadableDeliveryRecipient = z.infer<typeof ReadableDeliveryRecipientValidator>;

export const CreateReadableDeliveryRecipientValidator = z.object({
    /** Enable an existing directly managed organization before its first consent. */
    profileId: z.string().min(3).max(40).optional(),
    requestId: z.uuid(),
    displayName: z.string().trim().min(1).max(100),
    acceptDelegatedAuthority: z.literal(true),
    disclosureVersion: ReadableDeliveryDisclosureVersionValidator,
});
export type CreateReadableDeliveryRecipient = z.infer<
    typeof CreateReadableDeliveryRecipientValidator
>;

/**
 * Reuse the same provisioning request across retries, programs, the CLI and the portal.
 * Requires Web Crypto (`globalThis.crypto.subtle`), which may need a polyfill in React Native.
 */
export const getReferralReadableDeliveryRequestId = async (
    network: string,
    profileId: string
): Promise<string> => {
    const input = new TextEncoder().encode(
        JSON.stringify(['readable-delivery-v2', network, profileId])
    );
    const hash = await globalThis.crypto.subtle.digest('SHA-256', input);
    const hex = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join(
        ''
    );
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

export const ReadableDeliveryReadInputValidator = z.object({
    contractUri: z.string().min(1).max(2048),
    did: z.string().min(1).max(2048),
    limit: z.number().int().min(1).max(25).default(10),
    cursor: z
        .string()
        .regex(/^(?:\d{1,7}|rd1\.\d{1,9}\.[A-Za-z0-9_-]{43})$/)
        .optional(),
});
export type ReadableDeliveryReadInput = z.input<typeof ReadableDeliveryReadInputValidator>;

export const ReadableDeliveryCredentialValidator = z.object({
    uri: z.string(),
    category: z.string(),
    status: z.enum(['readable', 'unreadable', 'unavailable', 'invalid']),
    /** Original decrypted credential, including issuer-defined fields and any proof, for version 2 recipients. */
    fullCredential: z.record(z.string(), z.unknown()).optional(),
    credential: z
        .object({
            name: z.string().optional(),
            type: z.array(z.string()),
            issuer: z.string(),
            issuanceDate: z.string().optional(),
            expirationDate: z.string().optional(),
            validFrom: z.string().optional(),
            validUntil: z.string().optional(),
            boostUri: z.string().optional(),
            verification: z.object({
                proof: z.enum(['valid', 'invalid', 'unavailable']),
                status: z.enum(['valid', 'invalid', 'unavailable', 'not_applicable']),
                dates: z.enum(['valid', 'invalid']),
                label: z.enum([
                    'verified',
                    'recognized_issuer',
                    'signed_unknown_issuer',
                    'self_reported',
                    'unverified',
                ]),
                issuerName: z.string().optional(),
            }),
        })
        .optional(),
});
export type ReadableDeliveryCredential = z.infer<typeof ReadableDeliveryCredentialValidator>;

export const ReadableDeliveryPageValidator = z.object({
    records: z.array(ReadableDeliveryCredentialValidator),
    hasMore: z.boolean(),
    cursor: z.string().optional(),
});
export type ReadableDeliveryPage = z.infer<typeof ReadableDeliveryPageValidator>;
