import 'dotenv/config';

import { z } from 'zod';
import {
    environmentPort,
    optionalEnvironmentBoolean,
    optionalEnvironmentPort,
    optionalEnvironmentString,
    optionalEnvironmentUrl,
    parseEnvironment,
    requiredEnvironmentString,
} from '@learncard/helpers';

const DEFAULT_CLASSLINK_DISCOVERY_URL =
    'https://launchpad.classlink.com/.well-known/openid-configuration';

/**
 * Same as `ESCROW_AUTHORITY_TENANT_PATTERN` in `@learncard/sss-key-manager`; copied so loading
 * the environment doesn't import the SDK. `environment.test.ts` asserts the two stay identical.
 */
export const ESCROW_AUTHORITY_TENANT_LABEL = /^[A-Za-z0-9_-]{1,128}$/;

export const lcaApiEnvironmentShape = {
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LAMBDA_STAGE: optionalEnvironmentString,
    CONFIG_STAGE: optionalEnvironmentString,
    RUNTIME_SECRETS_ID: optionalEnvironmentString,
    PORT: environmentPort.default(3000),
    SEED: requiredEnvironmentString,
    SA_SEED_KMS_KEY_ARN: optionalEnvironmentString,
    LEGACY_KEY_ARCHIVE_ENABLED: optionalEnvironmentBoolean.transform(value => value ?? false),
    LEGACY_KEY_ARCHIVE_BUCKET: optionalEnvironmentString,
    LEGACY_KEY_ARCHIVE_KMS_KEY_ARN: optionalEnvironmentString,
    SA_SEED_LOCAL_KEK: optionalEnvironmentString,
    // Defaults depend on offline/test mode and are resolved below.
    SA_SEED_ENCRYPT_WRITES: optionalEnvironmentBoolean,
    SA_SEED_ALLOW_LEGACY_READ: optionalEnvironmentBoolean,
    MONGO_URI: requiredEnvironmentString,
    MONGO_DB_NAME: requiredEnvironmentString,
    DOMAIN_NAME: optionalEnvironmentString,
    AUTHORIZED_DIDS: optionalEnvironmentString,
    LEARN_CLOUD_URL: optionalEnvironmentUrl,
    NETWORK_BRAIN_SERVICE_URL: optionalEnvironmentUrl,
    GOOGLE_APPLICATION_CREDENTIAL: optionalEnvironmentString,
    OPENAI_API_KEY: optionalEnvironmentString,
    BEDROCK_BASE_URL: optionalEnvironmentString,
    IMAGE_PROVIDER: optionalEnvironmentString
        .transform(value => value ?? 'bedrock')
        .pipe(z.enum(['openai', 'bedrock'])),
    BEDROCK_IMAGE_REGION: optionalEnvironmentString
        .transform(value => value ?? 'us-west-2')
        .pipe(z.literal('us-west-2')),
    BEDROCK_IMAGE_MODEL_ID: optionalEnvironmentString
        .transform(value => value ?? 'stability.stable-image-core-v1:1')
        .pipe(z.literal('stability.stable-image-core-v1:1')),
    // Must finish inside the 29-second Lambda timeout (same 25-second ceiling as text generation).
    IMAGE_TIMEOUT_MS: optionalEnvironmentString
        .transform(value => (value === undefined ? 25_000 : Number(value)))
        .pipe(z.number().int().min(1_000).max(25_000)),
    METABASE_SECRET_KEY: optionalEnvironmentString,
    SCOUTS_SSO_CLIENT_SECRET: optionalEnvironmentString,
    CLASSLINK_CLIENT_ID: optionalEnvironmentString,
    CLASSLINK_CLIENT_SECRET: optionalEnvironmentString,
    CLASSLINK_DISCOVERY_URL: optionalEnvironmentString.transform(
        value => value ?? DEFAULT_CLASSLINK_DISCOVERY_URL
    ),
    CLASSLINK_REDIRECT_URIS: optionalEnvironmentString,
    CLASSLINK_TENANTS: optionalEnvironmentString,
    CLASSLINK_PII_KEY: optionalEnvironmentString,
    CLASSLINK_PII_KEY_PREVIOUS: optionalEnvironmentString,
    CLASSLINK_IDENTITY_KEY: optionalEnvironmentString,
    CLASSLINK_MAX_AUTH_AGE_SECONDS: optionalEnvironmentString
        .transform(value => (value === undefined ? 86_400 : Number(value)))
        .pipe(z.number().int().positive()),
    // Master switch for ClassLink personal email (LC-2409); off resolves every district to off.
    CLASSLINK_ACCOUNT_CONTINUITY_ENABLED: optionalEnvironmentBoolean.transform(
        value => value ?? false
    ),
    // JSON AccountContinuityPolicy layer over the code default; names no district.
    CLASSLINK_ACCOUNT_CONTINUITY_DEFAULT: optionalEnvironmentString,
    // JSON registry keyed by the tenant's transcriptIssuer (or "default").
    TRANSCRIPT_ISSUERS: optionalEnvironmentString,
    KEYCLOAK_ISSUERS: optionalEnvironmentString,
    KEYCLOAK_AUDIENCES: optionalEnvironmentString,
    KEYCLOAK_JWKS_URL_OVERRIDES: optionalEnvironmentString,
    OIDC_ISSUER: optionalEnvironmentString,
    OIDC_SIGNING_KEY_JWK: optionalEnvironmentString,
    OIDC_SIGNING_KEY_SECRET_ID: optionalEnvironmentString,
    OIDC_CLIENT_ID: optionalEnvironmentString,
    OIDC_CLIENT_SECRET: optionalEnvironmentString,
    OIDC_REDIRECT_URIS: optionalEnvironmentString,
    GOOGLE_OAUTH_CLIENT_IDS: optionalEnvironmentString,
    APPLE_OAUTH_CLIENT_IDS: optionalEnvironmentString,
    POSTMARK_SERVER_TOKEN: optionalEnvironmentString,
    POSTMARK_FROM_EMAIL: optionalEnvironmentString,
    POSTMARK_BRAND_NAME: optionalEnvironmentString,
    POSTMARK_LOGIN_CODE_TEMPLATE_ALIAS: optionalEnvironmentString,
    POSTMARK_ENDORSEMENT_REQUEST_TEMPLATE_ALIAS: optionalEnvironmentString,
    POSTMARK_RECOVERY_EMAIL_CODE_TEMPLATE_ALIAS: optionalEnvironmentString,
    POSTMARK_RECOVERY_KEY_TEMPLATE_ALIAS: optionalEnvironmentString,
    ESCROW_RELAY_URL: optionalEnvironmentUrl,
    ESCROW_RELAY_AUTH_TOKEN: optionalEnvironmentString,
    ESCROW_ENCLAVE_MODE: optionalEnvironmentString.pipe(z.enum(['software', 'remote']).optional()),
    ESCROW_ENCLAVE_SOFTWARE_PRIVATE_KEYS_JSON: optionalEnvironmentString,
    ESCROW_ENCLAVE_ACTIVE_KEY_ID: optionalEnvironmentString,
    ESCROW_ENCLAVE_REMOTE_URL: optionalEnvironmentUrl,
    ESCROW_ENCLAVE_REMOTE_TOKEN: optionalEnvironmentString,
    /** The remote enclave's measured authority tenant label (ESCROW_AUTHORITY_TENANT in its
     *  image). Every app tenant's escrow intents and authority state are checked against it,
     *  never against the client-supplied X-Tenant-Id: the enclave is single-tenant, so
     *  VetPass and LearnCard both use "learncard". Defaults to "learncard" (no infra change).
     *  The default also applies to the ScoutPass deployment (CONFIG_TENANT=scouts), whose app
     *  has escrow off: enabling ScoutPass escrow on its own enclave must set this in
     *  config.scouts.<stage>.json, or its escrow routes fail closed. */
    ESCROW_AUTHORITY_TENANT: optionalEnvironmentString
        .transform(value => value ?? 'learncard')
        .pipe(z.string().regex(ESCROW_AUTHORITY_TENANT_LABEL)),
    /** Operator-flipped, manual-only kill switch (P7.1). When true, startRecovery/completeRecovery
     *  refuse with a friendly message; hold cancellation and notifications keep working. Never
     *  auto-flipped by the escrow-ledger-monitor — a compromised monitor must not be able to
     *  silently DoS recovery. See services/escrow-ledger-monitor/README.md. */
    ESCROW_RELEASE_KILL_SWITCH: optionalEnvironmentBoolean,
    ESCROW_ENCLAVE_REMOTE_TIMEOUT_MS: optionalEnvironmentString
        .transform(value => (value === undefined ? 15_000 : Number(value)))
        .pipe(z.number().int().positive().max(30_000)),
    ESCROW_HOLD_DURATION_MS: optionalEnvironmentString
        .transform(value => (value === undefined ? 604_800_000 : Number(value)))
        .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER)),
    ESCROW_HOLD_RESTART_MIN_AGE_MS: optionalEnvironmentString
        .transform(value => (value === undefined ? 86_400_000 : Number(value)))
        .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER)),
    ANDROID_PUSH_ICON: optionalEnvironmentString,
    REDIS_HOST: optionalEnvironmentString,
    REDIS_PORT: optionalEnvironmentPort,
    NSO_DASHBOARD_ID: optionalEnvironmentPort,
    GLOBAL_DASHBOARD_ID: optionalEnvironmentPort,
    TROOP_DASHBOARD_ID: optionalEnvironmentPort,
    SENTRY_DSN: optionalEnvironmentUrl,
    SENTRY_ENV: optionalEnvironmentString,
    IS_OFFLINE: optionalEnvironmentBoolean.default(false),
    IS_CI: optionalEnvironmentBoolean.default(false),
    IS_E2E_TEST: optionalEnvironmentBoolean.default(false),
    SKIP_DIDKIT_NAPI: optionalEnvironmentBoolean.default(false),
    CI: optionalEnvironmentBoolean.default(false),
    /** Phase B PQC X-Wing DID key publication flag (default false). */
    PQC_PUBLISH_XWING_KEYS: optionalEnvironmentBoolean.default(false),
} satisfies z.ZodRawShape;

export const lcaApiEnvironmentSchema = z
    .object(lcaApiEnvironmentShape)
    .transform(environment => {
        const legacyLocalDefaults = environment.IS_OFFLINE && environment.NODE_ENV !== 'test';
        return {
            ...environment,
            SA_SEED_ENCRYPT_WRITES: environment.SA_SEED_ENCRYPT_WRITES ?? !legacyLocalDefaults,
            SA_SEED_ALLOW_LEGACY_READ: environment.SA_SEED_ALLOW_LEGACY_READ ?? legacyLocalDefaults,
        };
    })
    .superRefine((environment, context) => {
        if (
            environment.LEGACY_KEY_ARCHIVE_ENABLED &&
            (environment.IS_OFFLINE || environment.IS_E2E_TEST)
        ) {
            context.addIssue({
                code: 'custom',
                path: ['LEGACY_KEY_ARCHIVE_ENABLED'],
                message:
                    'The legacy key archive requires verified authentication, not offline or E2E mode',
            });
        }
        for (const field of [
            'LEGACY_KEY_ARCHIVE_BUCKET',
            'LEGACY_KEY_ARCHIVE_KMS_KEY_ARN',
        ] as const) {
            if (environment.LEGACY_KEY_ARCHIVE_ENABLED && !environment[field]) {
                context.addIssue({
                    code: 'custom',
                    path: [field],
                    message: 'Required when the legacy key archive is enabled',
                });
            }
        }
        if (
            environment.LEGACY_KEY_ARCHIVE_KMS_KEY_ARN &&
            !/^arn:aws[a-z-]*:kms:[a-z0-9-]+:\d{12}:key\/[a-zA-Z0-9-]+$/.test(
                environment.LEGACY_KEY_ARCHIVE_KMS_KEY_ARN
            )
        ) {
            context.addIssue({
                code: 'custom',
                path: ['LEGACY_KEY_ARCHIVE_KMS_KEY_ARN'],
                message: 'Must be a KMS key ARN (not an alias)',
            });
        }
        if (
            environment.KEYCLOAK_ISSUERS?.split(',').some(value => value.trim()) &&
            !environment.KEYCLOAK_AUDIENCES?.split(',').some(value => value.trim())
        ) {
            context.addIssue({
                code: 'custom',
                path: ['KEYCLOAK_AUDIENCES'],
                message: 'Required when KEYCLOAK_ISSUERS is configured',
            });
        }
        if (environment.SA_SEED_KMS_KEY_ARN) {
            if (
                !/^arn:aws[a-z-]*:kms:[a-z0-9-]+:\d{12}:key\/[a-zA-Z0-9-]+$/.test(
                    environment.SA_SEED_KMS_KEY_ARN
                )
            ) {
                context.addIssue({
                    code: 'custom',
                    path: ['SA_SEED_KMS_KEY_ARN'],
                    message: 'Must be a KMS key ARN (not an alias)',
                });
            }
        } else if (!environment.IS_OFFLINE && environment.NODE_ENV !== 'test') {
            context.addIssue({
                code: 'custom',
                path: ['SA_SEED_KMS_KEY_ARN'],
                message: 'Required outside offline/test environments',
            });
        } else if (
            (environment.SA_SEED_ENCRYPT_WRITES || environment.SA_SEED_LOCAL_KEK !== undefined) &&
            !/^[a-fA-F0-9]{64}$/.test(environment.SA_SEED_LOCAL_KEK ?? '')
        ) {
            context.addIssue({
                code: 'custom',
                path: ['SA_SEED_LOCAL_KEK'],
                message: 'A 32-byte hex key is required for local seed encryption',
            });
        }
        if (!environment.SA_SEED_ENCRYPT_WRITES && !environment.SA_SEED_ALLOW_LEGACY_READ) {
            context.addIssue({
                code: 'custom',
                path: ['SA_SEED_ENCRYPT_WRITES'],
                message: 'Plaintext writes require the compatibility reader',
            });
        }

        if (environment.ESCROW_ENCLAVE_MODE === 'software') {
            try {
                const keys = parseEscrowPrivateKeys(
                    environment.ESCROW_ENCLAVE_SOFTWARE_PRIVATE_KEYS_JSON ?? ''
                );
                if (
                    !environment.ESCROW_ENCLAVE_ACTIVE_KEY_ID ||
                    !Object.hasOwn(keys, environment.ESCROW_ENCLAVE_ACTIVE_KEY_ID)
                ) {
                    context.addIssue({
                        code: 'custom',
                        path: ['ESCROW_ENCLAVE_ACTIVE_KEY_ID'],
                        message: 'Software escrow requires an active key ID present in the key map',
                    });
                }
            } catch {
                context.addIssue({
                    code: 'custom',
                    path: ['ESCROW_ENCLAVE_SOFTWARE_PRIVATE_KEYS_JSON'],
                    message:
                        'Software escrow requires a valid nonempty key ID to private key JSON map',
                });
            }
        }
        // Format-only: absence at 'remote' mode is intentionally NOT a parse-time
        // failure. getEscrowEnclave() fails closed per-request instead, so a
        // misconfigured remote backend degrades that one feature rather than
        // crashing the whole service at boot (see escrow-enclave/index.ts).
        if (environment.ESCROW_ENCLAVE_REMOTE_URL) {
            const { protocol, hostname } = new URL(environment.ESCROW_ENCLAVE_REMOTE_URL);
            const isLocalhost = ['localhost', '127.0.0.1', '::1'].includes(hostname);
            if (protocol !== 'https:' && environment.NODE_ENV !== 'test' && !isLocalhost) {
                context.addIssue({
                    code: 'custom',
                    path: ['ESCROW_ENCLAVE_REMOTE_URL'],
                    message: 'Must use https:// outside tests or localhost',
                });
            }
        }
        if (
            environment.ESCROW_ENCLAVE_REMOTE_TOKEN &&
            environment.ESCROW_ENCLAVE_REMOTE_TOKEN.length < 32
        ) {
            context.addIssue({
                code: 'custom',
                path: ['ESCROW_ENCLAVE_REMOTE_TOKEN'],
                message: 'Must be at least 32 characters',
            });
        }
        if (
            environment.NODE_ENV === 'production' &&
            !environment.IS_OFFLINE &&
            !environment.DOMAIN_NAME
        ) {
            context.addIssue({
                code: 'custom',
                path: ['DOMAIN_NAME'],
                message: 'Required for a non-offline production deployment',
            });
        }

        const hasPostmarkToken = Boolean(environment.POSTMARK_SERVER_TOKEN);
        const hasPostmarkSender = Boolean(environment.POSTMARK_FROM_EMAIL);

        if (hasPostmarkToken !== hasPostmarkSender) {
            context.addIssue({
                code: 'custom',
                path: [hasPostmarkToken ? 'POSTMARK_FROM_EMAIL' : 'POSTMARK_SERVER_TOKEN'],
                message:
                    'POSTMARK_SERVER_TOKEN and POSTMARK_FROM_EMAIL must be configured together',
            });
        }
    });

export type LcaApiEnvironment = z.output<typeof lcaApiEnvironmentSchema>;

export const parseLcaApiEnvironment = (
    raw: Record<string, unknown>,
    source = 'process environment'
): LcaApiEnvironment => {
    const testDefaults =
        raw.NODE_ENV === 'test'
            ? {
                  SEED: 'a'.repeat(64),
                  SA_SEED_LOCAL_KEK: 'f'.repeat(64),
                  MONGO_URI: 'mongodb://localhost:27017',
                  MONGO_DB_NAME: 'lca-api-test',
              }
            : {};

    return parseEnvironment(
        lcaApiEnvironmentSchema,
        { ...testDefaults, ...raw },
        {
            project: 'lca-api',
            source,
            examplePath: 'services/learn-card-network/lca-api/.env.example',
        }
    );
};

// Read live from process.env (not the frozen `environment` snapshot below) so an
// operator's flip takes effect on the next request without a full restart, and so
// tests can toggle it per-case. The escrow-ledger-monitor must never set this itself
// — see services/escrow-ledger-monitor/README.md.
export const isEscrowReleaseKillSwitchEnabled = (): boolean =>
    optionalEnvironmentBoolean.parse(process.env.ESCROW_RELEASE_KILL_SWITCH) ?? false;

/** Parse configuration without exposing secret values in validation errors. */
export const parseEscrowPrivateKeys = (serialized: string): Record<string, string> => {
    try {
        const parsed: unknown = JSON.parse(serialized);
        return z
            .record(z.string().regex(/^[A-Za-z0-9._-]{1,128}$/), z.string().trim().min(1))
            .refine(keys => Object.keys(keys).length > 0)
            .parse(parsed);
    } catch {
        throw new Error('Invalid escrow private key configuration');
    }
};

/** Live reader for PQC X-Wing DID key publication flag (so flips and tests take effect without restart). */
export const isPqcPublishXWingKeysEnabled = (): boolean =>
    optionalEnvironmentBoolean.parse(process.env.PQC_PUBLISH_XWING_KEYS) ?? false;

export const environment = parseLcaApiEnvironment(process.env);
