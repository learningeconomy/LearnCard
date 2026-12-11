/**
 * TenantConfig Zod Schema — single source of truth for:
 *   - Runtime validation of config from edge functions, localStorage, baked JSON
 *   - TypeScript type inference (TenantConfig = z.infer<typeof tenantConfigSchema>)
 *   - Default values (via .default()) replacing tenantDefaults.ts
 *
 * Use `.passthrough()` on all object schemas so newer config fields from the
 * server don't break older clients.
 */

import { profileSchemasValidator } from './profileFields';
import { z, type ZodIssue } from 'zod';

/**
 * Same as `ESCROW_AUTHORITY_TENANT_PATTERN` in `@learncard/sss-key-manager`. Copied, not
 * imported, so the Node config scripts that load this schema don't pull in the SDK;
 * `tenantConfigSchema.test.ts` asserts the two stay identical.
 */
export const ESCROW_AUTHORITY_TENANT_LABEL = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * URL string that also accepts `TODO_*` sentinel placeholders.
 *
 * Tenant configs under development use `TODO_BRAIN_SERVICE_URL` etc. as
 * placeholders. The validate-tenant-configs script flags these as warnings.
 * Using raw `.url()` would reject them at schema level, which is too strict
 * for draft configs.
 */
const urlOrPlaceholder = () =>
    z.string().refine(val => val.startsWith('TODO_') || z.string().url().safeParse(val).success, {
        message: 'Invalid URL (TODO_* placeholders are allowed)',
    });

// -----------------------------------------------------------------
// Sub-schemas
// -----------------------------------------------------------------

export const tenantApiConfigSchema = z
    .object({
        brainService: urlOrPlaceholder(),
        brainServiceApi: urlOrPlaceholder(),
        cloudService: urlOrPlaceholder(),
        lcaApi: urlOrPlaceholder(),
        xapi: urlOrPlaceholder().optional(),
        notificationsEndpoint: urlOrPlaceholder().optional(),
        aiService: urlOrPlaceholder().optional(),
        aiAgentService: urlOrPlaceholder().optional(),
        corsProxyApiKey: z.string().optional(),
    })
    .passthrough();

export const tenantFirebaseConfigSchema = z
    .object({
        apiKey: z.string(),
        authDomain: z.string(),
        projectId: z.string(),
        storageBucket: z.string(),
        messagingSenderId: z.string(),
        appId: z.string(),
        measurementId: z.string().optional(),
        redirectDomain: z.string().optional(),
        dynamicLinkDomain: z.string().optional(),
    })
    .passthrough();

/** 96 hex chars = 48-byte SHA-384 digest (both Nitro PCRs and imageSha384 use this length). */
const hex96 = z.string().regex(/^[0-9a-fA-F]{96}$/, 'Expected a 96-character hex string (SHA-384)');

/**
 * Nitro measurement pin. Two accepted shapes:
 *  - A full PCR0/1/2 tuple (the only shape that can ever match an attestation —
 *    see `verifyNitroAttestationDocument` in `@learncard/sss-key-manager`).
 *  - A legacy image-only pin (`{ imageSha384 }`), kept for backward compatibility with
 *    existing configs. These are accepted by the schema but map to NO nitro pins:
 *    `sss-key-manager` treats image-only pins as never-matching (see P4.3 / 7db56e2e5).
 */
const pcrTupleMeasurementSchema = z
    .object({
        pcr0: hex96,
        pcr1: hex96,
        pcr2: hex96,
        imageSha384: hex96.optional(),
    })
    .passthrough();

const legacyImageOnlyMeasurementSchema = z
    .object({
        imageSha384: hex96,
        pcr0: hex96.optional(),
        pcr1: hex96.optional(),
        pcr2: hex96.optional(),
    })
    .passthrough();

const escrowEnclaveMeasurementSchema = z.union([
    pcrTupleMeasurementSchema,
    legacyImageOnlyMeasurementSchema,
]);

export const tenantKeycloakConfigSchema = z
    .object({
        serverUrl: z.string().url(),
        realm: z.string().min(1),
        clientId: z.string().min(1),
        scopes: z.array(z.string()).default(['openid', 'profile', 'email', 'phone']),
        redirectUri: z.string().optional(),
        postLogoutRedirectUri: z.string().optional(),
        /**
         * Native only. Static page (apps/learn-card-app/public/auth/continue.html on the tenant web domain)
         * opened first in the system auth sheet so it shows a branded loader instead of blank redirects.
         * Omit to open the Keycloak authorize URL directly.
         */
        authBridgeUrl: z.string().url().optional(),
    })
    .passthrough();

export type TenantKeycloakConfig = z.infer<typeof tenantKeycloakConfigSchema>;

export const tenantSSSConfigSchema = z
    .object({
        serverUrl: urlOrPlaceholder().default('https://api.learncard.app/api'),
        escrowRelayPublicKey: z.string().default(''),
        escrowRelayKeyId: z.string().default(''),
        escrowEnclaveMode: z.enum(['off', 'software', 'nitro']).default('off'),
        escrowEnclavePublicKeys: z.array(z.string()).default([]),
        escrowEnclaveMeasurements: z.array(escrowEnclaveMeasurementSchema).default([]),
        /** SHA-256 (hex) of the pinned Nitro root certificate DER. Overrides the AWS default root. */
        escrowEnclaveRootSha256: z
            .string()
            .regex(/^[0-9a-f]{64}$/i, 'Expected a 64-character hex SHA-256 hash')
            .optional(),
        /** Max attestation age in ms. Nitro policy default is 300000 (5 min) when unset. */
        escrowEnclaveMaxAgeMs: z.number().int().positive().max(3_600_000).optional(),
        /**
         * The escrow enclave's measured authority tenant label (`ESCROW_AUTHORITY_TENANT`),
         * used for every value the enclave verifies or signs. Defaults to this tenant's
         * `tenantId`. Set it when this app shares another tenant's single-tenant enclave:
         * VetPass uses LearnCard's (`"learncard"`). Branding, emails, X-Tenant-Id and
         * rollout keep using `tenantId`.
         */
        escrowAuthorityTenant: z
            .string()
            .regex(ESCROW_AUTHORITY_TENANT_LABEL, 'Expected 1-128 letters, digits, "_" or "-"')
            .optional(),
        /**
         * D21: seal this app's `branding.name` into the escrow blob so the enclave's own
         * recovery emails (code, recovery started, release warning) carry this app's brand
         * instead of the authority tenant's. Default false. Turn on only after every live
         * enclave host runs the brand-aware image: an older image drops the sealed brand
         * whenever it re-encrypts a blob. See ROLLOUT.md.
         */
        escrowSealEmailBrand: z.boolean().optional(),
        /**
         * D21: `branding.name` of the other apps that share this app's DIDs and seal their own
         * brand (LearnCard lists `VetPass`). While `escrowSealEmailBrand` is on, the recovery
         * screens warn that enclave emails may carry one of these brands ("last writer wins"
         * on a shared DID). Ignored while sealing is off.
         */
        escrowSharedEmailBrands: z.array(z.string().trim().min(1).max(64)).optional(),
        enableEmailBackupShare: z.boolean().default(true),
        requireEmailForPhoneUsers: z.boolean().default(true),
    })
    .passthrough();

export const tenantWeb3AuthConfigSchema = z
    .object({
        clientId: z.string(),
        network: z.string(),
        verifierId: z.string(),
        rpcTarget: z.string().default('https://rpc.ankr.com/eth'),
    })
    .passthrough();

export const tenantAuthConfigSchema = z
    .object({
        // Open strings — must match a registered factory in providerRegistry.ts.
        provider: z.string().default('firebase'),
        keyDerivation: z.string().default('sss'),

        // Provider-specific config blocks — only the one matching `provider`
        // is used at runtime. Each block is self-contained with its own schema.
        // Unknown providers pass through via the parent .passthrough().
        firebase: tenantFirebaseConfigSchema.optional(),
        keycloak: tenantKeycloakConfigSchema.optional(),

        // Key-derivation strategy config blocks — only the one matching
        // `keyDerivation` is used at runtime.
        sss: tenantSSSConfigSchema.optional(),
        web3Auth: tenantWeb3AuthConfigSchema.optional(),
    })
    .passthrough()
    .superRefine((auth, context) => {
        if (auth.provider === 'keycloak' && !auth.keycloak) {
            context.addIssue({
                code: 'custom',
                path: ['keycloak'],
                message: 'Required when auth.provider is keycloak',
            });
        }

        if (auth.provider === 'firebase' && !auth.firebase) {
            context.addIssue({
                code: 'custom',
                path: ['firebase'],
                message: 'Required when auth.provider is firebase',
            });
        }

        if (auth.keyDerivation === 'sss' && !auth.sss) {
            context.addIssue({
                code: 'custom',
                path: ['sss'],
                message: 'Required when auth.keyDerivation is sss',
            });
        }

        if (auth.keyDerivation === 'web3auth' && !auth.web3Auth) {
            context.addIssue({
                code: 'custom',
                path: ['web3Auth'],
                message: 'Required when auth.keyDerivation is web3auth',
            });
        }
    });

export const tenantFilestackStorageConfigSchema = z
    .object({
        provider: z.literal('filestack'),
        apiKey: z.string().default('A7RsW3VzfSNO2TCsFJ6Eiz'),
        cdnDomain: z.string().default('cdn.filestackcontent.com'),
        apiDomain: z.string().default('www.filestackapi.com'),
    })
    .passthrough();

export const tenantS3StorageConfigSchema = z
    .object({
        provider: z.literal('s3'),
        uploadEndpoint: urlOrPlaceholder(),
        cdnDomain: z.string(),
        bucket: z.string().optional(),
    })
    .passthrough();

export const tenantStorageConfigSchema = z.discriminatedUnion('provider', [
    tenantFilestackStorageConfigSchema,
    tenantS3StorageConfigSchema,
]);

const deleteSuccessStylesSchema = z
    .object({
        containerClass: z.string(),
        statusBarColor: z.string(),
    })
    .passthrough();

export const tenantBrandingConfigSchema = z
    .object({
        name: z.string().default('LearnCard'),
        contractRequestLabel: z.string().optional(),
        shortName: z.string().optional(),
        logoUrl: z.string().optional(),
        faviconUrl: z.string().optional(),
        defaultTheme: z.string().default('colorful'),
        allowedThemes: z.array(z.string()).optional(),
        loginRedirectPath: z.string().default('/waitingsofa?loginCompleted=true'),
        brandingKey: z.string().optional(),
        headerText: z.string().optional(),
        homeRoute: z.string().optional(),

        // Asset URLs — when set, these override the bundled LearnCard images.
        // Relative paths resolve against the app's public directory; absolute
        // URLs (https://) are used as-is.
        textLogoUrl: z.string().optional(),
        textLogoDarkUrl: z.string().optional(),
        brandMarkUrl: z.string().optional(),
        brandMarkLightUrl: z.string().optional(),
        appIconUrl: z.string().optional(),
        desktopLoginBgUrl: z.string().optional(),
        desktopLoginBgAltUrl: z.string().optional(),
        fullLogoUrl: z.string().optional(),
        fullLogoDarkUrl: z.string().optional(),

        categoryLabels: z.record(z.string(), z.string()).optional(),
        categoryColors: z.record(z.string(), z.string()).optional(),
        navBarColors: z.record(z.string(), z.string()).optional(),
        statusBarColors: z.record(z.string(), z.string()).optional(),
        headerTextColors: z.record(z.string(), z.string()).optional(),
        defaultHeaderTextColor: z.string().optional(),

        iconPalettes: z
            .record(
                z.string(),
                z.object({
                    primary: z.string(),
                    primaryLight: z.string().optional(),
                    accent: z.string().optional(),
                    stroke: z.string().optional(),
                })
            )
            .optional(),

        deleteSuccessStyles: deleteSuccessStylesSchema.optional(),
    })
    .passthrough();

export const samplePersonaConfigSchema = z
    .object({
        id: z.string().min(1),
        contractUri: z.string().min(1),
        displayName: z.string().min(1).optional(),
        description: z.string().min(1).optional(),
    })
    .passthrough();

export const tenantFeatureConfigSchema = z
    .object({
        /** Generic referral UI. Requires the enableContractRequests LaunchDarkly flag too. */
        contractRequests: z.boolean().default(false),
        aiFeatures: z.boolean().default(true),
        appStore: z.boolean().default(true),
        analytics: z.boolean().default(true),
        themeSwitching: z.boolean().default(true),
        introSlides: z.boolean().default(true),
        launchPadQuickActions: z.boolean().default(true),

        /** Enable ClassLink single sign-on for the tenant. */
        classlinkSso: z.boolean().default(false),

        /** Allow the tenant to opt users into ClassLink transcript sharing. */
        classlinkTranscriptOptIn: z.boolean().default(false),

        /**
         * Let ClassLink-signed-in accounts add a verified personal email that becomes their
         * sign-in email, so they keep their account after leaving school. Requires
         * `classlinkSso`, and only matters together with `classlinkKeepAccount`, which is
         * where the app asks for it (onboarding, dashboard, School Connect). This is only the
         * app switch: lca-api decides who may add one (each district's account continuity
         * policy, which by default excludes students), and the app asks it first.
         */
        classlinkPersonalEmail: z.boolean().default(false),

        /**
         * Offer the "keep your account" step (a personal sign-in email, then a PIN, or a
         * passkey or recovery phrase without escrow) where ClassLink users already are:
         * onboarding, transcript arrival, School Connect and a dashboard banner. Requires
         * `classlinkPersonalEmail`; lca-api still decides who may.
         */
        classlinkKeepAccount: z.boolean().default(false),

        /**
         * Show "Left your school? Sign in with your personal email." on the login page.
         * Requires the keep-account flags. Separate from them because the login page can't
         * know a visitor's district, so it can't ask lca-api's per-district policy: turn it
         * on only once most districts on the tenant allow a personal email.
         */
        classlinkPersonalEmailLoginHint: z.boolean().default(false),

        /** Show the School Connect app, where users connect a school account (ClassLink today). */
        schoolConnect: z.boolean().default(false),

        /**
         * Pathways v2 — greenfield experimental feature at `/pathways`.
         * Default off. See `apps/learn-card-app/src/pages/pathways/docs/architecture.md`.
         */
        pathways: z.boolean().default(false),

        /**
         * Dashboard home — makes `/dashboard` the post-login landing route and the
         * first side-menu entry instead of the Passport (`/wallet`) home.
         */
        dashboardHome: z.boolean().default(false),

        /**
         * Fetch global skill frameworks from the backend's seeded fixtures instead
         * of LaunchDarkly flags. Only seeded backends (local + staging) host them,
         * so this MUST track `apis.brainService`: keep `false` for production configs,
         * set `true` in the `config.local.json` / `config.staging.json` overlays.
         */
        useSeededSkillFrameworks: z.boolean().default(false),

        /**
         * Staged rollout percentage (0-100) for AUTOMATIC escrow recovery enrollment.
         *
         * This narrows WHO gets silently auto-enrolled by `AuthCoordinator`'s background
         * `ensureEscrowEnrollment` call (see `config/escrowRollout.ts`). It does NOT gate
         * whether escrow exists for the tenant at all — `auth.sss.escrowEnclaveMode` is
         * the on/off switch for that — and it never affects users who are already
         * enrolled, nor a user who explicitly opts in via `enableEscrowRecovery()`.
         * Defaults to 0 so escrow stays internal-only until a tenant explicitly stages
         * a rollout (see the P7.3 runbook at `services/escrow-enclave-app/ROLLOUT.md`).
         */
        escrowRolloutPercent: z.number().int().min(0).max(100).default(0),

        /**
         * Allowlist of internal testers for automatic escrow enrollment, independent of
         * `escrowRolloutPercent` (an allowlisted user is enrolled at 0% too).
         *
         * Entries are lowercase hex SHA-256 hashes of the user's stable identifier
         * (their primary DID) — NEVER raw emails/DIDs. Compute one with:
         *   printf '%s' '<did>' | shasum -a 256 | cut -d' ' -f1
         * See `isEscrowRolloutEnabledFor` in `config/escrowRollout.ts`.
         */
        escrowRolloutAllowlist: z
            .array(z.string().regex(/^[0-9a-f]{64}$/i, 'Expected a 64-character hex SHA-256 hash'))
            .default([]),

        samplePersonas: z.array(samplePersonaConfigSchema).default([]),
        legacySamplePersonaContractUris: z.array(z.string().min(1)).default([]),
    })
    .passthrough();

export const tenantObservabilityConfigSchema = z
    .object({
        sentryDsn: z.string().optional(),
        sentryEnv: z.string().optional(),
        sentryTraceDomains: z.array(z.string()).optional(),
        launchDarklyClientId: z.string().default(''),
        googleMapsApiKey: z.string().optional(),

        analyticsProvider: z.enum(['posthog', 'firebase', 'noop']).default('noop'),
        posthogKey: z.string().optional(),
        posthogHost: urlOrPlaceholder().optional(),
    })
    .passthrough();

export const tenantLinksConfigSchema = z
    .object({
        appStoreUrl: urlOrPlaceholder().optional(),
        playStoreUrl: urlOrPlaceholder().optional(),
        externalAuthRedirectBase: urlOrPlaceholder().optional(),

        // Legal / informational links.
        // When omitted, the app auto-generates a dynamic branded URL:
        //   e.g. https://learncard.com/legal/<tenantId>/terms
        // Set explicitly to override with a fully custom page.
        termsOfServiceUrl: urlOrPlaceholder().optional(),
        privacyPolicyUrl: urlOrPlaceholder().optional(),
        contactUrl: urlOrPlaceholder().optional(),
        websiteUrl: urlOrPlaceholder().optional(),
        /** Where users can ask for help, e.g. to request that their school be added. */
        supportEmail: z.string().email().optional(),
    })
    .passthrough();

export const tenantNativeConfigSchema = z
    .object({
        bundleId: z.string(),
        displayName: z.string(),
        deepLinkDomains: z.array(z.string()),
        customSchemes: z.array(z.string()).optional(),
    })
    .passthrough();

/**
 * Email / SMS delivery branding.
 *
 * When present, the delivery adapters in brain-service and lca-api render
 * emails locally via @learncard/email-templates using these values.
 * Every field is optional — missing fields fall back to LearnCard defaults.
 */
export const tenantEmailConfigSchema = z
    .object({
        brandName: z.string().optional(),
        logoUrl: z.string().optional(),
        logoAlt: z.string().optional(),
        primaryColor: z.string().optional(),
        primaryTextColor: z.string().optional(),
        supportEmail: z.string().optional(),
        websiteUrl: z.string().optional(),
        appUrl: z.string().optional(),
        fromDomain: z.string().optional(),
        copyrightHolder: z.string().optional(),
    })
    .passthrough();

export const tenantI18nConfigSchema = z
    .object({
        defaultLanguage: z.string().default('en'),
        supportedLanguages: z.array(z.string()).default(['en']),
    })
    .passthrough();

/** @planned — ecosystem fields reserved for multi-tenant org hierarchy support */
export const tenantEcosystemConfigSchema = z
    .object({
        ecosystemId: z.string().optional(),
        rootOrgId: z.string().optional(),
    })
    .passthrough();

/**
 * External badge-pack registries a tenant pulls in. A badge pack is a single JSON
 * document of shape { categories: BadgeGroup[]; badges: LCAStylesPackRegistryEntry[] }.
 * `badgePackUrls` are remote JSON files; `badgePackAssets` are names of bundled files
 * shipped with the app (apps/learn-card-app/src/registries/badge-packs/<name>.json).
 * All sources merge (remote then bundled): badges deduped by category+type, categories
 * by id, later source wins per field.
 */
export const tenantRegistriesConfigSchema = z
    .object({
        badgePackUrls: z.array(z.string()).default([]),
        badgePackAssets: z.array(z.string()).default([]),
    })
    .passthrough();

// -----------------------------------------------------------------
// Schema version — bump when making breaking changes to the config shape.
// Used by resolveTenantConfig() to invalidate stale caches.
// -----------------------------------------------------------------

export const TENANT_CONFIG_SCHEMA_VERSION = 1;

// -----------------------------------------------------------------
// Root schema
// -----------------------------------------------------------------

export const tenantConfigSchema = z
    .object({
        schemaVersion: z.number().default(TENANT_CONFIG_SCHEMA_VERSION),
        tenantId: z.string(),
        domain: z.string(),
        devDomain: z.string().optional(),

        /**
         * The deploy stage this config was baked/served for — 'local', 'staging', or
         * 'production'. Written by `prepare-native-config.ts --stage <stage>` (learn-card-app)
         * and the equivalent `VITE_NODE_ENV`-driven overlay (scouts) at build time.
         *
         * This is deliberately distinct from the Vite build *mode* (`IS_PRODUCTION` /
         * `isProductionEnvironment()`), which is `'production'` for every deployed build
         * including staging. `stage` is the only signal that tells production-mode code
         * apart from a staging deploy — see `getEscrowStrategyConfig`'s software-enclave
         * guard in `authConfig.ts`.
         *
         * Defaults to `'production'` so a config that predates this field, or one served by
         * an edge function that doesn't set it, fails closed rather than accidentally
         * unlocking a staging-only behavior.
         */
        stage: z.enum(['local', 'staging', 'production']).default('production'),

        apis: tenantApiConfigSchema,
        auth: tenantAuthConfigSchema,
        storage: tenantStorageConfigSchema.default({
            provider: 'filestack',
            apiKey: 'A7RsW3VzfSNO2TCsFJ6Eiz',
            cdnDomain: 'cdn.filestackcontent.com',
            apiDomain: 'www.filestackapi.com',
        }),
        branding: tenantBrandingConfigSchema,
        features: tenantFeatureConfigSchema,
        observability: tenantObservabilityConfigSchema,
        links: tenantLinksConfigSchema,
        i18n: tenantI18nConfigSchema.optional(),

        email: tenantEmailConfigSchema.optional(),
        native: tenantNativeConfigSchema.optional(),
        ecosystem: tenantEcosystemConfigSchema.optional(),
        verifiableDataKeysByCategory: z.record(z.string(), z.string().min(1)).optional(),
        verifiableDataSchemas: profileSchemasValidator.optional(),
        verifiableDataConsentNotice: z.string().trim().min(1).optional(),
        // Parse an absent block so each registry field receives its declared default.
        registries: tenantRegistriesConfigSchema.prefault({}),
    })
    .passthrough();

// -----------------------------------------------------------------
// Inferred types
// -----------------------------------------------------------------

export type TenantConfig = z.infer<typeof tenantConfigSchema>;

export type TenantApiConfig = z.infer<typeof tenantApiConfigSchema>;
export type TenantAuthConfig = z.infer<typeof tenantAuthConfigSchema>;
export type TenantFirebaseConfig = z.infer<typeof tenantFirebaseConfigSchema>;
export type TenantWeb3AuthConfig = z.infer<typeof tenantWeb3AuthConfigSchema>;
export type TenantStorageConfig = z.infer<typeof tenantStorageConfigSchema>;
export type TenantFilestackStorageConfig = z.infer<typeof tenantFilestackStorageConfigSchema>;
export type TenantS3StorageConfig = z.infer<typeof tenantS3StorageConfigSchema>;
export type TenantBrandingConfig = z.infer<typeof tenantBrandingConfigSchema>;
export type SamplePersonaConfig = z.infer<typeof samplePersonaConfigSchema>;
export type TenantFeatureConfig = z.infer<typeof tenantFeatureConfigSchema>;
export type TenantObservabilityConfig = z.infer<typeof tenantObservabilityConfigSchema>;
export type TenantLinksConfig = z.infer<typeof tenantLinksConfigSchema>;
export type TenantNativeConfig = z.infer<typeof tenantNativeConfigSchema>;
export type TenantEmailConfig = z.infer<typeof tenantEmailConfigSchema>;
export type TenantI18nConfig = z.infer<typeof tenantI18nConfigSchema>;
export type TenantEcosystemConfig = z.infer<typeof tenantEcosystemConfigSchema>;

// -----------------------------------------------------------------
// Validation helpers
// -----------------------------------------------------------------

export class TenantConfigValidationError extends Error {
    readonly source: string;

    readonly issues: readonly ZodIssue[];

    constructor(source: string, issues: readonly ZodIssue[]) {
        const details = issues
            .map(issue => {
                const path = issue.path.length ? issue.path.map(String).join('.') : '(config)';

                return `${path}\n  ${issue.message}`;
            })
            .join('\n\n');

        super(`Invalid TenantConfig from ${source}\n\n${details}`);
        this.name = 'TenantConfigValidationError';
        this.source = source;
        this.issues = issues;
    }
}

const parseWithSource = <Schema extends z.ZodType>(
    schema: Schema,
    raw: unknown,
    source: string
): z.output<Schema> => {
    const result = schema.safeParse(raw);

    if (result.success) return result.data;

    throw new TenantConfigValidationError(source, result.error.issues);
};

/** Parse and validate a complete tenant config. Invalid explicit config throws. */
export const parseTenantConfig = (raw: unknown, source: string): TenantConfig =>
    parseWithSource(tenantConfigSchema, raw, source);

/**
 * A tenant config *overlay* — a sparse set of overrides that is deep-merged onto
 * a base (baked config or the LearnCard defaults) before full validation.
 *
 * Deliberately NOT `tenantConfigSchema.partial()`:
 *   - `.partial()` is shallow, so a partial `auth` block (e.g. only `web3Auth`)
 *     would run the full `tenantAuthConfigSchema` cross-field refinements
 *     against the overlay alone and fail ("Required when auth.provider is
 *     firebase") even though the merged result is valid.
 *   - `.default()`s would be materialized into the overlay and then clobber
 *     the base values during the merge.
 *
 * Only the shape needed by the resolver is checked here; everything else is
 * validated on the merged result via `parseTenantConfig`.
 */
const tenantConfigOverlaySchema = z
    .object({
        tenantId: z.string().optional(),
        domain: z.string().optional(),
    })
    .passthrough();

export type TenantConfigOverlay = z.infer<typeof tenantConfigOverlaySchema>;

/** Shape-check a root-level tenant overlay. Non-object payloads throw. */
export const parseTenantConfigOverlay = (raw: unknown, source: string): TenantConfigOverlay =>
    parseWithSource(tenantConfigOverlaySchema, raw, source);
