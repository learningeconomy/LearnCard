import { z } from 'zod';
import type { JWTPayload } from 'jose';
import type { AccountContinuitySettings } from './accountContinuity';

/** Lowercase alphanumeric plus hyphens, 1-64 chars, starting with a letter or digit. */
export const TRANSCRIPT_ISSUER_KEY_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

export const TRANSCRIPT_RECORD_TYPES = ['official', 'unofficial'] as const;
export type TranscriptRecordType = (typeof TRANSCRIPT_RECORD_TYPES)[number];

export const TranscriptIssuerValidator = z
    .object({
        endpoint: z.string().url(),
        audience: z.string().trim().min(1),
        did: z
            .string()
            .trim()
            .regex(/^did:[a-z0-9]+:.+/),
        /**
         * The issuer's LearnCard Network profile ID, the one that sends transcripts to students.
         * The app only auto-accepts a transcript sent by this profile. The network rewrites every
         * profile's DID to its own `did:web:<network>:users:<profileId>`, so the sender can only be
         * authenticated by profile ID, never by comparing a profile DID to `did`.
         */
        profileId: z.string().trim().min(1).max(256).optional(),
        /**
         * What kind of record this issuer sends, so the app can label it before and after the
         * request. Unset means unknown, and the app uses neutral wording.
         */
        recordType: z.enum(TRANSCRIPT_RECORD_TYPES).optional(),
    })
    .strict();

export const TranscriptIssuersValidator = z.record(
    z.string().regex(TRANSCRIPT_ISSUER_KEY_PATTERN),
    TranscriptIssuerValidator
);

export type TranscriptIssuer = z.infer<typeof TranscriptIssuerValidator>;
export type TranscriptIssuers = z.infer<typeof TranscriptIssuersValidator>;

/**
 * A transcript issuer resolved from TRANSCRIPT_ISSUERS.
 * Every registry entry requires a DID (see TranscriptIssuerValidator).
 */
export type ResolvedTranscriptIssuer = {
    key: string;
    endpoint: string;
    audience: string;
    did?: string;
    profileId?: string;
    recordType?: TranscriptRecordType;
};

export const ClassLinkTenantConfigValidator = z.object({
    displayName: z.string().min(1),
    state: z.string().regex(/^[A-Z]{2}$/),
    stateStudentIdField: z.string().default(''),
    stateStudentIdSource: z
        .discriminatedUnion('type', [
            z.object({ type: z.literal('sourcedId') }).strict(),
            z.object({ type: z.literal('apiField'), field: z.string().min(1) }).strict(),
        ])
        .optional(),
    stateStudentIdPattern: z
        .string()
        .max(200)
        .refine(pattern => {
            try {
                new RegExp(`^(?:${pattern})$`);
                return true;
            } catch {
                return false;
            }
        }, 'Invalid regular expression')
        .optional(),
    allowedEmailDomains: z.array(z.string().min(1)),
    transcriptEnabled: z.boolean(),
    /** Selects a TRANSCRIPT_ISSUERS key for this district; falls back to `default` when unset. */
    transcriptIssuer: z.string().regex(TRANSCRIPT_ISSUER_KEY_PATTERN).optional(),
    /**
     * Test stages only: when the district sends no state ID, use a stable fake `TEST…` ID
     * per student so the transcript flow can be tested end to end. Ignored in production.
     */
    testStateStudentIds: z.boolean().optional(),
    /**
     * Account-continuity override (`AccountContinuityOverrideValidator`). Parsed per district by
     * `getClassLinkConfig`, so an invalid value turns personal email off for this district only
     * instead of failing the whole tenant map.
     */
    accountContinuity: z.unknown().optional(),
    /**
     * Days without a ClassLink sign-in after which the school email stops signing in (by
     * email code) to an account whose sign-in email is a promoted personal email (LC-2409).
     * Absent: `DEFAULT_SCHOOL_EMAIL_ALIAS_MAX_IDLE_DAYS`. `0` turns the alias off.
     */
    schoolEmailAliasMaxIdleDays: z.number().int().min(0).max(3650).optional(),
});

/** School-email alias idle limit for a district that does not set its own. */
export const DEFAULT_SCHOOL_EMAIL_ALIAS_MAX_IDLE_DAYS = 365;

export const ClassLinkTenantsValidator = z.record(z.string(), ClassLinkTenantConfigValidator);

export type ClassLinkTenantConfig = z.infer<typeof ClassLinkTenantConfigValidator>;

/**
 * Settings for any ClassLink district without an override in CLASSLINK_TENANTS.
 * Sign-in works; joining an existing email account and transcript requests stay off.
 */
export const DEFAULT_CLASSLINK_TENANT: ClassLinkTenantConfig = Object.freeze({
    displayName: '',
    state: '',
    stateStudentIdField: '',
    allowedEmailDomains: [],
    transcriptEnabled: false,
});
export type ClassLinkConfig = {
    clientId: string;
    clientSecret: string;
    discoveryUrl: string;
    redirectUris: string[];
    tenants: z.infer<typeof ClassLinkTenantsValidator>;
    maxAuthAgeSeconds: number;
    accountContinuity: AccountContinuitySettings;
};

export interface ClassLinkClaims extends JWTPayload {
    sub: string;
    iss: string;
    aud: string | string[];
    exp: number;
    iat: number;
    /** Absent on LaunchPad launch tokens, which this app did not request. */
    nonce?: string;
    classLink_tenant_id: string;
    classLink_sourcedId: string;
    classLink_role?: string;
    auth_time?: number;
    email?: string;
    or_email?: string;
    email_verified?: boolean;
    api_fields?: unknown;
}
