import { waitForInboxCredentialBatch } from './inbox-batch';
import { getClient, getApiTokenClient, getAnonymousClient } from '@learncard/network-brain-client';
import {
    JWEValidator,
    MyCampaignValidator,
    LCNProfile,
    LCNVisibleProfile,
    UnsignedVCValidator,
    VCValidator,
    VPValidator,
    Profile,
    ConsentFlowContractValidator,
    ConsentFlowTermsValidator,
    JWE,
    UnsignedVC,
    VC,
    BitstringCredentialStatusEntry,
    type BitstringStatusListEntry,
    BitstringStatusListEntryValidator,
    BitstringCredentialStatusPurpose,
    AllocateCredentialRefreshResult,
    ManagedCredentialRefreshReceipt,
    ManagedCredentialRefreshService,
    ManagedCredentialRefreshBindingValidator,
    StoredCredentialEnvelope,
    StoredCredentialEnvelopeValidator,
    isStoredCredentialEnvelope,
    MISSING_BOOST_ID_WARNING,
    ACT_AS_HEADER,
    HolderEncryptedHandoffValidator,
    type HolderEncryptedHandoff,
    type SendHolderEncryptedRefreshableInput,
    type PublishHolderEncryptedRefreshInput,
    type GetEncryptionRecipientsInput,
    type EncryptionRecipientsResult,
    type PublishCredentialRefreshResult,
    type ContractSentRequest,
    type PaginatedContractSentRequests,
} from '@learncard/types';
import { LearnCard } from '@learncard/core';
import { VerifyExtension } from '@learncard/vc-plugin';
import {
    getCredentialIssuerId,
    getCredentialStatusArray,
    injectManagedRefreshService as injectSharedManagedRefreshService,
    prepareManagedRefreshContext,
    isDisplayOnlyAnchorTemplate,
    isVC2Format,
    materializeCredentialFields,
    isEncrypted,
    resolveStorageReadResult,
    assertExactJweRecipients,
    assertManagedCredentialBinding,
} from '@learncard/helpers';
import Mustache from 'mustache';
import { loadTrustedBoostRegistry } from './trustedBoostRegistry';

import {
    type BoostAuthenticity,
    LearnCardNetworkPluginDependentMethods,
    LearnCardNetworkPlugin,
    VerifyBoostPlugin,
    TrustedBoostRegistryEntry,
} from './types';

/**
 * Trusted LearnCard domain suffixes for federation.
 * Only dotted suffixes - the isLearnCardDomain check handles apex domains via
 * `host === suffix.replace(/^\./, '')`. Bare entries would allow bypass
 * (e.g., 'evillearncard.com'.endsWith('learncard.com') === true).
 */
const LEARNCARD_DOMAIN_SUFFIXES = ['.learncard.com', '.learncard.app', '.learncard.ai'];

/**
 * Configuration for federation URL validation.
 */
export interface FederationConfig {
    /**
     * Explicit list of trusted hosts. If not provided, federation is open (any HTTPS host allowed).
     * This is safe for client-side code where SSRF doesn't apply.
     * Server-side code should provide an explicit allowlist.
     */
    trustedFederationHosts?: string[];
    /**
     * Allow localhost/127.0.0.1 for development.
     * Auto-detected: defaults to true when serviceUrl is localhost, false otherwise.
     */
    allowLocalhostFederation?: boolean;
    /**
     * The origin of this plugin's service URL. When set, endpoints matching this origin
     * skip validation (they're self-generated, not from external DID documents).
     */
    serviceOrigin?: string;
}

/**
 * Checks if a hostname matches any LearnCard domain suffix.
 */
const isLearnCardDomain = (host: string): boolean => {
    return LEARNCARD_DOMAIN_SUFFIXES.some(
        suffix => host === suffix.replace(/^\./, '') || host.endsWith(suffix)
    );
};

/**
 * Checks if a hostname is localhost or loopback.
 */
const isLocalhostHost = (host: string): boolean => {
    const lower = host.toLowerCase();
    return lower === 'localhost' || lower === '127.0.0.1';
};

/**
 * Validates and normalizes a federation URL.
 *
 * This runs in the CLIENT plugin where SSRF risk is lower (the browser's same-origin
 * policy provides protection). By default, federation is open to any HTTPS host.
 * Server-side code should provide an explicit trustedFederationHosts list.
 *
 * Note: For local-service recipients, getInboxEndpointForDid returns a fixed
 * `/api/inbox/receive` path. Only external DID doc serviceEndpoints preserve
 * their original path.
 *
 * @param userProvidedUrl - The inbox endpoint URL (from DID doc or local service)
 * @param config - Federation configuration with trusted hosts
 * @returns The validated URL
 * @throws Error if the URL is invalid or host is not trusted
 */
const validateFederationUrl = (userProvidedUrl: string, config: FederationConfig): string => {
    let parsed: URL;
    try {
        parsed = new URL(userProvidedUrl);
    } catch {
        throw new Error(`Invalid federation endpoint URL: ${userProvidedUrl}`);
    }

    // If this endpoint matches our own service origin, skip validation entirely.
    // These URLs are self-generated (e.g., from getInboxEndpointForDid when the recipient
    // resolves to our local service), not from external DID documents.
    if (config.serviceOrigin) {
        const endpointOrigin = parsed.origin;
        if (endpointOrigin === config.serviceOrigin) {
            // Self-referential URL - return parsed.href so CodeQL sees URL sanitization
            return parsed.href;
        }
    }

    const host = parsed.hostname.toLowerCase();
    const isLocalhost = isLocalhostHost(host);

    // Handle localhost: check allowLocalhostFederation and convert https->http
    if (isLocalhost) {
        if (!config.allowLocalhostFederation) {
            throw new Error(
                `Localhost federation is disabled. Set allowLocalhostFederation: true for development.`
            );
        }
        // Local dev typically doesn't have TLS - convert https to http
        if (parsed.protocol === 'https:') {
            parsed.protocol = 'http:';
        }
        // Return the validated/normalized URL
        return parsed.href;
    }

    // Validate protocol - require HTTPS for non-localhost
    if (parsed.protocol !== 'https:') {
        throw new Error(`Federation requires HTTPS for non-localhost hosts: ${userProvidedUrl}`);
    }

    // If trustedFederationHosts is provided, use explicit allowlist mode
    if (config.trustedFederationHosts !== undefined) {
        const trustedHosts = new Set(config.trustedFederationHosts);
        const allowAnyHost = trustedHosts.has('*');

        // Check explicit list, LearnCard domains, or wildcard.
        // Note: LearnCard domains are always trusted even with an explicit allowlist -
        // this is intentional to ensure core federation always works.
        if (!allowAnyHost && !isLearnCardDomain(host) && !trustedHosts.has(host)) {
            throw new Error(
                `Federation host '${host}' is not trusted. ` +
                    `Add it to trustedFederationHosts or use '*' to allow any host.`
            );
        }
    }
    // If trustedFederationHosts is not provided, allow any HTTPS host (client-side default)
    // This enables third-party did:web federation without requiring explicit opt-in

    // Return the validated URL - CodeQL: at this point the URL has been validated
    // as either matching our service origin, being localhost with permission, or
    // being HTTPS with a trusted/allowed host
    return parsed.href;
};

const uint8ArrayToBase64Url = (bytes: Uint8Array): string => {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]!);
    const base64 =
        typeof btoa === 'function'
            ? btoa(binary)
            : Buffer.from(binary, 'binary').toString('base64');
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

type WireEnvelope = StoredCredentialEnvelope & { data: string };

const normalizeEnvelopeForTransport = <T>(
    value: T
): Exclude<T, StoredCredentialEnvelope> | WireEnvelope => {
    if (!isStoredCredentialEnvelope(value)) {
        return value as Exclude<T, StoredCredentialEnvelope>;
    }
    if (typeof value.data === 'string') return value as WireEnvelope;
    return { ...value, data: uint8ArrayToBase64Url(value.data) };
};

/* -------------------------------------------------------------------------- *
 * Boost template rendering helpers
 * -------------------------------------------------------------------------- *
 *
 * A "boost" is stored on the server as a JSON string that may contain Mustache
 * variables (e.g. `{{recipient_name}}`, `{{#evidence}}...{{/evidence}}`). When
 * we send a boost to a recipient, we substitute those variables with values
 * from `templateData` BEFORE the JSON is parsed back into a credential object.
 *
 * Because substitution happens against a raw JSON string, any user-supplied
 * value (names, titles, descriptions, etc.) must be escaped so that control
 * characters do not corrupt the JSON. The helpers below implement that
 * escape-then-render pipeline, plus a small evidence-merging step for template
 * data that carries an `evidence` field.
 *
 * The same behavior is implemented server-side in
 * `brain-service/src/helpers/template.helpers.ts`. If you change the escaping
 * rules here, mirror the change there (and vice versa) so that client-side
 * and server-side rendering produce identical output.
 * -------------------------------------------------------------------------- */

/**
 * Escapes a single scalar value so it can be safely inlined inside a JSON
 * string literal.
 *
 * The order of replacements matters: backslashes MUST be escaped first,
 * otherwise subsequent replacements (which themselves introduce backslashes)
 * would be double-escaped and produce invalid JSON.
 *
 * Null / undefined coerce to an empty string so Mustache renders nothing
 * rather than the literal text "null" / "undefined" inside the JSON.
 *
 * @param value - Any scalar value to be rendered into a JSON string position
 * @returns A string whose characters are valid inside a JSON string literal
 */
const escapeJsonStringValue = (value: unknown): string => {
    if (value === null || value === undefined) return '';

    return String(value)
        .replace(/\\/g, '\\\\') // backslash — must run first
        .replace(/"/g, '\\"') // double quote — would close the JSON string
        .replace(/\n/g, '\\n') // newline
        .replace(/\r/g, '\\r') // carriage return
        .replace(/\t/g, '\\t') // tab
        .replace(/\f/g, '\\f') // form feed
        .replace(/[\b]/g, '\\b'); // backspace (character class to dodge \b word-boundary)
};

/**
 * Recursively walks a template-data value and escapes every string leaf for
 * JSON safety, while preserving the original array / object shape.
 *
 * Keeping the structure intact is important because Mustache sections such as
 * `{{#evidence}}...{{/evidence}}` iterate over arrays and read properties off
 * the objects inside them — we cannot simply flatten everything to strings.
 *
 * Non-string primitives (numbers, booleans) are passed through untouched so
 * that the template author can decide whether to render them quoted or bare.
 */
const prepareTemplateValue = (value: unknown): unknown => {
    if (value === null || value === undefined) return '';
    if (Array.isArray(value)) return value.map(prepareTemplateValue);
    if (typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value as Record<string, unknown>).map(([key, nestedValue]) => [
                key,
                prepareTemplateValue(nestedValue),
            ])
        );
    }
    if (typeof value === 'string') return escapeJsonStringValue(value);

    return value;
};

/**
 * Top-level wrapper around {@link prepareTemplateValue} that returns a new
 * object with every leaf string escaped for JSON safety.
 *
 * Only the direct top-level entries are enumerated here; deeper recursion is
 * delegated to {@link prepareTemplateValue}.
 */
const prepareTemplateData = (templateData: Record<string, unknown>): Record<string, unknown> => {
    const prepared: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(templateData)) {
        prepared[key] = prepareTemplateValue(value);
    }

    return prepared;
};

/**
 * Renders a Mustache-templated JSON string using `templateData`, with two
 * LearnCard-specific adjustments on top of stock Mustache:
 *
 * 1. `templateData` is pre-escaped via {@link prepareTemplateData} so that
 *    user-supplied strings do not break the surrounding JSON.
 * 2. Plain `{{var}}` tags are rewritten to triple-mustache `{{{var}}}` to
 *    disable Mustache's built-in HTML escaping. We want our own JSON escaping
 *    (from step 1), not `&amp;` / `&quot;` HTML entities.
 *
 * Section / comment / partial / unescaped tags — anything starting with
 * `#`, `^`, `/`, `!`, `>`, `&`, or `=` — are left alone; Mustache already
 * handles those correctly.
 *
 * @param jsonString - The raw boost JSON string containing `{{variables}}`
 * @param templateData - Values to substitute, keyed by variable name
 * @returns The rendered JSON string, ready to be `JSON.parse`'d
 */
const renderTemplateJson = (jsonString: string, templateData: Record<string, unknown>): string => {
    const preparedData = prepareTemplateData(templateData);

    // Rewrite `{{var}}` → `{{{var}}}` so Mustache skips its HTML escaping.
    // Anything with a control sigil (#, ^, /, !, >, &, =) is a section /
    // comment / partial / unescaped tag and must be passed through verbatim.
    const unescapedTemplate = jsonString.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (match, tag) => {
        const trimmedTag = tag.trim();

        return /^[#^/!>&=]/.test(trimmedTag) ? match : `{{{${trimmedTag}}}}`;
    });

    return Mustache.render(unescapedTemplate, preparedData);
};

/**
 * Returns `true` if the boost template itself already references `evidence`
 * as a Mustache variable / section (e.g. `{{evidence}}`, `{{#evidence}}`,
 * `{{evidence.id}}`).
 *
 * The trailing `[.\s}]|$` boundary prevents false positives on tokens that
 * merely START with the word `evidence`, such as `{{evidenceList}}` or
 * `{{evidenceItem.foo}}` — those should NOT count as the author handling
 * evidence themselves.
 *
 * When this returns `true` the caller should skip the auto-append step in
 * {@link appendTemplateEvidence} to avoid duplicating entries (the template
 * author is already placing evidence wherever they want it in the output).
 */
const hasDynamicEvidenceTemplate = (jsonString: string): boolean => {
    return /\{\{\s*[#^/]?\s*evidence(?:[.\s}]|$)/.test(jsonString);
};

/**
 * Merges any `evidence` entries supplied in `templateData` onto the boost's
 * top-level `evidence` array.
 *
 * This exists because not every boost template opts into rendering evidence
 * via a `{{evidence}}` section. For those templates we still want evidence
 * supplied at send-time (e.g. a recipient-specific media attachment) to land
 * on the final credential — so we append it as a post-render step.
 *
 * Behavior:
 * - Skipped entirely when `allowAutoAppend` is `false`. The caller typically
 *   derives that flag from {@link hasDynamicEvidenceTemplate} — if the
 *   template renders evidence itself, we must NOT also append it here, or the
 *   recipient would see the same evidence twice.
 * - Accepts either a single evidence object or an array of them under
 *   `templateData.evidence` and normalizes to an array.
 * - Strips the internal `last` marker used by upstream list-rendering code;
 *   that field is a rendering hint and should never land on the credential.
 * - Preserves any evidence already present on the boost and appends the new
 *   entries after it.
 *
 * @param boost - The parsed credential object produced by `JSON.parse`
 * @param templateData - The same template data used for rendering; may contain an `evidence` field
 * @param allowAutoAppend - Set to `false` when the template already renders evidence itself
 * @returns A new boost object (or the original reference when nothing changed)
 */
const appendTemplateEvidence = (
    boost: any,
    templateData?: Record<string, unknown>,
    allowAutoAppend: boolean = true
) => {
    if (!allowAutoAppend) return boost;

    const templateEvidence = templateData?.evidence;

    if (!templateEvidence) return boost;

    // Accept either a single evidence object or an array; drop the `last`
    // marker that upstream rendering code uses for iteration hints.
    const normalizedTemplateEvidence = (
        Array.isArray(templateEvidence) ? templateEvidence : [templateEvidence]
    ).map(evidenceItem => {
        if (evidenceItem && typeof evidenceItem === 'object' && 'last' in evidenceItem) {
            const { last, ...rest } = evidenceItem as Record<string, unknown>;

            return rest;
        }

        return evidenceItem;
    });

    if (normalizedTemplateEvidence.length === 0) return boost;

    // Preserve any evidence the template already baked in, normalizing a
    // single-object shape to an array so we can spread it.
    const existingEvidence = boost.evidence
        ? Array.isArray(boost.evidence)
            ? boost.evidence
            : [boost.evidence]
        : [];

    return {
        ...boost,
        evidence: [...existingEvidence, ...normalizedTemplateEvidence],
    };
};

const hasDid = (profile: LCNProfile | LCNVisibleProfile | undefined): profile is LCNProfile => {
    return (
        !!profile && 'did' in profile && typeof profile.did === 'string' && profile.did.length > 0
    );
};

const appendNetworkCredentialStatus = async (
    client: any,
    credential: UnsignedVC,
    statusPurposes: BitstringCredentialStatusPurpose[] = ['revocation']
): Promise<UnsignedVC> => {
    if (!isVC2Format(credential)) return credential;

    const existingStatuses = getCredentialStatusArray(credential);
    const missingPurposes = statusPurposes.filter(statusPurpose => {
        return !existingStatuses.some(
            status =>
                status.type === 'BitstringStatusListEntry' && status.statusPurpose === statusPurpose
        );
    });

    if (missingPurposes.length === 0) return credential;

    const entries = (await client.boost.allocateCredentialStatus.mutate({
        statusPurposes: missingPurposes,
    })) as BitstringCredentialStatusEntry[];

    const credentialStatuses = [...existingStatuses, ...entries];
    credential.credentialStatus = (
        credentialStatuses.length === 1 ? credentialStatuses[0] : credentialStatuses
    ) as UnsignedVC['credentialStatus'];

    return credential;
};

const issueCredentialWithNetworkStatus = async (
    learnCard: LearnCard<any, any, LearnCardNetworkPluginDependentMethods>,
    client: any,
    credential: UnsignedVC,
    statusPurposes?: BitstringCredentialStatusPurpose[],
    statusEntries?: BitstringStatusListEntry[]
): Promise<VC> => {
    if (statusEntries) {
        const prepared = UnsignedVCValidator.parse({
            ...materializeCredentialFields(credential),
            credentialStatus:
                statusEntries.length === 1 && !Array.isArray(credential.credentialStatus)
                    ? statusEntries[0]
                    : statusEntries,
        });
        return learnCard.invoke.issueCredential(prepareManagedRefreshContext(prepared));
    }
    return learnCard.invoke.issueCredential(
        await appendNetworkCredentialStatus(
            client,
            materializeCredentialFields(credential) as UnsignedVC,
            statusPurposes
        )
    );
};

/**
 * Injects an allocated managed refresh service into an unsigned credential so the
 * service (and its required inline JSON-LD context) becomes part of the signed
 * payload.
 *
 * Thin re-export of the shared {@link injectSharedManagedRefreshService} helper
 * (LC-2198 Task 1): validates the service, rejects a second/different managed
 * service, and prepares the inline context idempotently — replacing this plugin's
 * former private copy that could silently overwrite an existing service and only
 * checked context presence by key existence.
 */
const injectManagedRefreshService = (
    credential: UnsignedVC,
    refreshService: ManagedCredentialRefreshService
): UnsignedVC => injectSharedManagedRefreshService(credential, refreshService);

const getCredentialSubjectIds = (vc: VC): string[] => {
    const subject = (vc as Record<string, unknown>).credentialSubject;
    const subjects = Array.isArray(subject) ? subject : subject ? [subject] : [];

    return subjects.flatMap(entry => {
        const id = (entry as Record<string, unknown> | undefined)?.id;

        return typeof id === 'string' && id.length > 0 ? [id] : [];
    });
};

/**
 * Builds the metadata-only managed-refresh issuance receipt (LC-2198 decision 2)
 * from the actual signed version-1 credential plus the allocation used to send it.
 *
 * Deliberately excludes all credential claims, subject bodies, plaintext VC
 * content, and JWE payloads: the issuer keeps its own template/claims and retains
 * this receipt to publish future versions (including the exact `credentialStatus`
 * descriptor, so publishing never allocates another one).
 */
const buildManagedRefreshReceipt = (
    vc: VC,
    allocation: AllocateCredentialRefreshResult,
    credentialId: string,
    fallbackHolderDid: string,
    fallbackIssuerDid: string
): ManagedCredentialRefreshReceipt => {
    const issuerDid = getCredentialIssuerId(vc) ?? fallbackIssuerDid;
    const holderDid = getCredentialSubjectIds(vc)[0] ?? fallbackHolderDid;
    const rawStatus = (vc as Record<string, unknown>).credentialStatus;

    // Skip empty status collections (e.g. a VC2 credential whose status allocation
    // returned no entries) — only a real descriptor round-trips for publication.
    const hasStatus =
        rawStatus !== undefined &&
        rawStatus !== null &&
        !(Array.isArray(rawStatus) && rawStatus.length === 0);

    return {
        refreshId: allocation.refreshId,
        refreshService: ManagedCredentialRefreshBindingValidator.parse(vc.refreshService),
        credentialId: typeof vc.id === 'string' && vc.id.length > 0 ? vc.id : credentialId,
        issuerDid,
        holderDid,
        ...(hasStatus
            ? {
                  credentialStatus:
                      rawStatus as ManagedCredentialRefreshReceipt['credentialStatus'],
              }
            : {}),
    };
};

/**
 * Narrow local view of the LC-2345 holder-mode credential-refresh routes, typed
 * directly from the committed `@learncard/types` wire contracts. Kept separate from
 * the generated `LCNClient` type so this plugin compiles against the contract
 * regardless of router rollout order.
 */
type HolderEncryptionClient = {
    sendHolderEncryptedRefreshable: {
        mutate: (input: SendHolderEncryptedRefreshableInput) => Promise<{
            uri: string;
            activityId: string;
            statusManagement?: 'network' | 'external' | 'mixed' | 'none';
        }>;
    };
    publishHolderEncryptedRefreshable: {
        mutate: (
            input: PublishHolderEncryptedRefreshInput
        ) => Promise<PublishCredentialRefreshResult>;
    };
    getEncryptionRecipients: {
        query: (input: GetEncryptionRecipientsInput) => Promise<EncryptionRecipientsResult>;
    };
};

/** Thrown when `encryption: 'holder'` was requested but the server prepare response has no `recipientKeyIds`. */
const HOLDER_MODE_PREPARE_UNSUPPORTED =
    'Server does not support holder-mode encryption (missing recipientKeyIds from prepareRefreshableSend); refusing to fall back to network-mode plaintext delivery.';

/**
 * Reads `recipientKeyIds` off a `prepareRefreshableSend` result through a local type
 * widening: the wire contract (`@learncard/types`) already carries this field (A3
 * step 6), but a given resolved build of the generated brain client may not yet
 * reflect it.
 */
const getPreparedRecipientKeyIds = (prepared: unknown): string[] | undefined =>
    (prepared as { recipientKeyIds?: string[] }).recipientKeyIds;

/**
 * True only for the server's holder-mode manager-set conflict (`CONFLICT` paired
 * with the literal `RECIPIENTS_CHANGED` message the send/publish/recipients routes
 * throw when the manager set changed since prepare).
 */
const isRecipientsChangedError = (error: unknown): boolean => {
    const code = (error as { data?: { code?: string } } | undefined)?.data?.code;
    const message = (error as { message?: unknown } | undefined)?.message;

    return code === 'CONFLICT' && message === 'RECIPIENTS_CHANGED';
};

/** Extracts the DID from a key-agreement verification-method id (`did:...#fragment`). */
const didFromRecipientKeyId = (keyId: string): string => {
    const [did] = keyId.split('#');

    if (!did) throw new Error(`Invalid recipient key id: ${keyId}`);

    return did;
};

/**
 * Encrypts an already-signed managed-refresh credential exactly to `recipientKeyIds`
 * and returns the ciphertext-only handoff. Carries no credential content,
 * templateData, or display-derived claim value outside the JWE itself — only the
 * public bindings `HolderEncryptedHandoffValidator` allows.
 */
/** The public bindings of a holder handoff; validated with the JWE by HolderEncryptedHandoffValidator. */
type HolderEncryptedHandoffBindings = Omit<HolderEncryptedHandoff, 'jwe'>;

const buildHolderEncryptedHandoff = async (
    learnCard: { invoke: Pick<LearnCardNetworkPluginDependentMethods, 'createDagJweExact'> },
    signedCredential: VC,
    bindings: HolderEncryptedHandoffBindings,
    recipientKeyIds: string[]
): Promise<HolderEncryptedHandoff> => {
    const recipientDids = recipientKeyIds.map(didFromRecipientKeyId);
    const jwe = await learnCard.invoke.createDagJweExact?.(signedCredential, recipientDids);

    if (!jwe) {
        throw new Error(
            'encryption: "holder" requires the Encryption plugin (createDagJweExact), which this wallet does not have.'
        );
    }

    assertExactJweRecipients(jwe, recipientKeyIds);

    return HolderEncryptedHandoffValidator.parse({ ...bindings, jwe });
};

/**
 * Delivers a holder-encrypted handoff, retrying exactly once with a freshly fetched
 * recipient set on `RECIPIENTS_CHANGED`. Any other failure, or a second
 * `RECIPIENTS_CHANGED`, propagates without a further retry.
 */
const deliverHolderEncryptedHandoff = async <T>(
    holderClient: HolderEncryptionClient,
    refreshId: string,
    recipientKeyIds: string[],
    buildHandoff: (recipientKeyIds: string[]) => Promise<HolderEncryptedHandoff>,
    deliver: (handoff: HolderEncryptedHandoff) => Promise<T>
): Promise<T> => {
    const handoff = await buildHandoff(recipientKeyIds);

    try {
        return await deliver(handoff);
    } catch (error) {
        if (!isRecipientsChangedError(error)) throw error;

        const fresh = await holderClient.getEncryptionRecipients.query({ refreshId });
        const retryHandoff = await buildHandoff(fresh.recipientKeyIds);

        return deliver(retryHandoff);
    }
};

export * from './types';

export type GuardianApprovalGetter = () => string | undefined | Promise<string | undefined>;

export { ACT_AS_HEADER };

// Must match the message resolveActAs throws for a missing target
// (services/learn-card-network/brain-service/src/routes/index.ts).
const ACT_AS_TARGET_NOT_FOUND_MESSAGE = 'Act-as target profile not found';

/**
 * True only for errors the server's act-as resolver throws when denying the delegation
 * itself (FORBIDDEN: not a manager / policy denies; BAD_REQUEST: malformed header;
 * NOT_FOUND: the target profile). Any other error — including a NOT_FOUND from elsewhere —
 * is unrelated and must surface unchanged.
 */
const isActAsDenial = (error: unknown): boolean => {
    const code = (error as { data?: { code?: string } } | undefined)?.data?.code;
    if (code === 'FORBIDDEN' || code === 'BAD_REQUEST') return true;
    if (code === 'NOT_FOUND') {
        return (
            (error as { message?: unknown } | undefined)?.message ===
            ACT_AS_TARGET_NOT_FOUND_MESSAGE
        );
    }
    return false;
};

const isSentRequestPageUnavailable = (error: unknown): boolean => {
    const failure = error as {
        message?: unknown;
        data?: { code?: unknown; path?: unknown; httpStatus?: unknown };
    } | null;
    const path = 'contracts.getPaginatedContractSentRequests';
    return (
        failure?.data?.code === 'NOT_FOUND' &&
        failure.data.httpStatus === 404 &&
        failure.data.path === path &&
        failure.message === `No procedure found on path "${path}"`
    );
};
const getInboxFailureReason = (reason: unknown): string =>
    reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);

/**
 * @group Plugins
 */
/** Options for the LearnCard Network Plugin */
export interface LearnCardNetworkPluginOptions extends FederationConfig {
    guardianApprovalGetter?: GuardianApprovalGetter;
    extraHeaders?: Record<string, string>;
    /**
     * Profile ID (or managed `did:web`) to act as for every request made by this plugin
     * instance. Sent as the `X-LearnCard-Act-As` header ({@link ACT_AS_HEADER}). The server
     * swaps the acting profile for the duration of the request without changing token scope;
     * it responds `403` if the caller doesn't manage the target profile, or if an API token's
     * grant doesn't allow acting as it. Works for both API-token and seed/DID-auth clients,
     * since seed-based users may also manage — and act as — other profiles.
     */
    actAs?: string;
}

/**
 * Mirrors the server's `normalizePublicDisplay` (accesslayer/boost/create.ts) so wire
 * payloads already carry the category explicitly; the server still normalizes
 * independently since direct API/REST callers bypass the SDK entirely. Only
 * `category` may fall back to the inline template — consent-flow authorization keys
 * off it, and a dropped category reads as unrestricted. `name`/`image` are never
 * inferred from the template.
 */
const normalizePublicDisplay = (input: {
    display?: { name?: string; category?: string; image?: string };
    template?: { category?: string | null };
}): { name?: string; category?: string; image?: string } | undefined => {
    const category = input.display?.category ?? input.template?.category?.slice(0, 280);
    if (!input.display && !category) return undefined;
    return { ...input.display, ...(category ? { category } : {}) };
};

export async function getLearnCardNetworkPlugin(
    learnCard: LearnCard<any, 'id', LearnCardNetworkPluginDependentMethods>,
    url: string,
    apiTokenOrOptions?: LearnCardNetworkPluginOptions
): Promise<LearnCardNetworkPlugin>;
export async function getLearnCardNetworkPlugin(
    learnCard: LearnCard<any, any, LearnCardNetworkPluginDependentMethods>,
    url: string,
    apiToken: string,
    options?: LearnCardNetworkPluginOptions
): Promise<LearnCardNetworkPlugin>;
export async function getLearnCardNetworkPlugin(
    learnCard: LearnCard<any, any, LearnCardNetworkPluginDependentMethods>,
    url: string,
    apiTokenOrOptions?: string | LearnCardNetworkPluginOptions,
    options?: LearnCardNetworkPluginOptions
): Promise<LearnCardNetworkPlugin> {
    const apiToken = typeof apiTokenOrOptions === 'string' ? apiTokenOrOptions : undefined;
    const resolvedOptions: LearnCardNetworkPluginOptions =
        (typeof apiTokenOrOptions === 'object' ? apiTokenOrOptions : options) ?? {};

    const {
        guardianApprovalGetter,
        extraHeaders,
        trustedFederationHosts,
        allowLocalhostFederation,
        actAs,
    } = resolvedOptions;

    // Only allocate a new headers object when actAs is actually set, so behavior/identity
    // of `extraHeaders` is unchanged for existing callers that don't use actAs.
    const mergedExtraHeaders = actAs ? { ...extraHeaders, [ACT_AS_HEADER]: actAs } : extraHeaders;

    // Parse service URL to determine origin and auto-detect localhost
    const serviceUrl = new URL(url);
    const serviceIsLocalhost = isLocalhostHost(serviceUrl.hostname);

    // Federation config for URL validation
    // - serviceOrigin: skip validation for self-referential URLs
    // - allowLocalhostFederation: auto-detect from service URL if not explicitly set
    const federationConfig: FederationConfig = {
        trustedFederationHosts,
        allowLocalhostFederation: allowLocalhostFederation ?? serviceIsLocalhost,
        serviceOrigin: serviceUrl.origin,
    };
    // Initialize DID safely: in API-key mode there may be no local ID plane provider
    let did = '';
    try {
        const idPlane = (learnCard as any)?.id;
        if (idPlane && typeof idPlane.did === 'function') {
            did = idPlane.did();
        }
    } catch {
        learnCard?.debug?.('LCN: no local DID available at init; will fetch from profile');
    }

    learnCard?.debug?.('Adding LearnCardNetwork Plugin');
    const client = apiToken
        ? await getApiTokenClient(url, apiToken, guardianApprovalGetter, mergedExtraHeaders)
        : await getClient(
              url,
              async challenge => {
                  const jwt = await learnCard.invoke.getDidAuthVp({
                      proofFormat: 'jwt',
                      challenge,
                  });

                  if (typeof jwt !== 'string') throw new Error('Error getting DID-Auth-JWT!');

                  return jwt;
              },
              guardianApprovalGetter,
              mergedExtraHeaders
          );

    let userData: LCNProfile | undefined;
    // Share concurrent profile lookups within this client only. Completed results
    // are not retained, so later explicit reads still see profile updates.
    const profileLookups = new Map<
        string,
        ReturnType<typeof client.profile.getOtherProfile.query>
    >();

    learnCard?.debug?.('LCN: initial getProfile query starting', { apiToken: !!apiToken });
    const initialQuery = client.profile.getProfile
        .query()
        .then((result: LCNProfile | undefined) => {
            userData = result;

            if (userData?.did) did = userData.did;

            learnCard?.debug?.('LCN: initial getProfile success', { did });
            return result;
        })
        .catch((error: any) => {
            // Non-fatal: API-key tokens may not have profiles:read; avoid unhandled rejection
            learnCard?.debug?.('LCN: getProfile failed (non-fatal)', error);
            return undefined;
        });

    // Ensure profile context is loaded (if available) before enforcing user presence.
    // Prevents races where methods run before initial profile query resolves.
    const ensureUser = async (): Promise<LCNProfile> => {
        try {
            await initialQuery;
        } catch {
            // ignore; initialQuery errors are non-fatal in API-key mode
        }

        // Retry once in case the initial query raced with method calls or failed transiently
        if (!userData) {
            try {
                learnCard?.debug?.('LCN ensureUser: retrying getProfile', {
                    hasApiToken: !!apiToken,
                });
                const res = await client.profile.getProfile.query();
                userData = res;
                if (userData?.did) did = userData.did;
                learnCard?.debug?.('LCN ensureUser: retry success', { did });
            } catch (e) {
                learnCard?.debug?.('LCN ensureUser: retry failed', e);
            }
        }

        if (!userData) throw new Error('Please make an account first!');

        return userData;
    };

    // Prefer authenticated boost retrieval for issuance flows.
    // Falls back to storage resolve for backwards compatibility.
    const getBoostTemplateForIssuance = async (_learnCard: any, boostUri: string) => {
        try {
            const boostRecord = await client.boost.getBoost.query({ uri: boostUri });
            return boostRecord.boost;
        } catch (error) {
            learnCard?.debug?.(
                'LCN: getBoost failed for template retrieval, falling back to resolveFromLCN',
                error
            );
            return _learnCard.invoke.resolveFromLCN(boostUri);
        }
    };

    /**
     * Display-only anchors (created by a prior managed/signed-only send that had no
     * explicit credential) store a minimal placeholder VC — valid-looking, but with
     * no real claims — marked via `isDisplayOnlyAnchorTemplate` (the same marker the
     * server's `prepareCredentialFromBoost` guard checks for; a plain top-level
     * `display` key is NOT a safe marker, since ordinary Boosts commonly have their
     * own `display` object too). Reusing such an anchor's uri as a template would
     * sign and deliver that empty placeholder instead of real content, bypassing the
     * equivalent server-side guard, since a locally-signed credential never reaches it.
     */
    const assertIssuableBoostTemplate = (boost: unknown): void => {
        if (isDisplayOnlyAnchorTemplate(boost)) {
            throw new Error(
                'This Boost is a display-only anchor and has no issuance credential. Pass `template` or `signedCredential` instead of reusing its uri as a templateUri.'
            );
        }
    };

    const getInboxEndpointForDid = async (
        _learnCard: any,
        recipientDid: string
    ): Promise<string> => {
        const serviceUrl = new URL(url);
        const serviceDomain = `${serviceUrl.hostname}${
            serviceUrl.port ? `%3A${serviceUrl.port}` : ''
        }`;
        const localServiceDid = `did:web:${serviceDomain}`;

        const getInferredServiceDid = (did: string): string | null => {
            if (!did.startsWith('did:web:')) return null;

            const parts = did.split(':');
            if (parts.length < 3) return null;

            const pathMarkerIndex = parts.findIndex((part, index) => {
                if (index < 3) return false;
                return part === 'users' || part === 'app' || part === 'manager';
            });

            if (pathMarkerIndex === -1) {
                return did;
            }

            return `did:web:${parts.slice(2, pathMarkerIndex).join(':')}`;
        };

        const getInboxService = (didDoc: {
            service?: Array<{
                type: string | string[];
                serviceEndpoint?: string;
                serviceDid?: string;
            }>;
        }) =>
            didDoc.service?.find(service => {
                const type = Array.isArray(service.type) ? service.type[0] : service.type;
                return type === 'UniversalInboxService' || type === 'LearnCardInboxService';
            });

        const inferredServiceDid = getInferredServiceDid(recipientDid);

        if (inferredServiceDid === localServiceDid) {
            return `${serviceUrl.origin}/api/inbox/receive`;
        }

        const didDoc = await _learnCard.invoke.resolveDid(recipientDid);
        const inboxService = getInboxService(didDoc);

        if ((inboxService?.serviceDid || inferredServiceDid) === localServiceDid) {
            return `${serviceUrl.origin}/api/inbox/receive`;
        }

        if (!inboxService?.serviceEndpoint) {
            throw new Error(
                `Recipient DID ${recipientDid} does not have a UniversalInboxService endpoint in its DID document`
            );
        }

        return inboxService.serviceEndpoint;
    };

    return {
        name: 'LearnCard Network',
        displayName: 'LearnCard Network',
        description: 'LearnCard Network Integration',
        id: {
            did: (_learnCard, method) => {
                if (!method || method === 'web') return did;

                return (learnCard as any).id?.did?.(method);
            },
            keypair: (_learnCard, algorithm) => (learnCard as any).id?.keypair?.(algorithm),
        },
        read: {
            get: async (_learnCard, vcUri) => {
                _learnCard.debug?.("learnCard.read['LearnCard Network'].get");

                if (!vcUri) return undefined;

                const parts = vcUri.split(':');

                if (parts.length !== 5) return undefined;

                const [lc, method] = parts as [string, string, string, string, string];

                if (lc !== 'lc' || method !== 'network') return undefined;

                try {
                    let result = await client.storage.resolve.query({ uri: vcUri });

                    if ('ciphertext' in result) {
                        try {
                            const kp = _learnCard.id.keypair();
                            result = await _learnCard.invoke.decryptDagJwe(result as JWE, [kp]);
                        } catch (e) {
                            _learnCard.debug?.(
                                'LCN read.get: skipping decryption (no keypair?)',
                                e
                            );
                            return undefined;
                        }
                    }

                    const parsed = await VCValidator.or(VPValidator)
                        .or(StoredCredentialEnvelopeValidator)
                        .parseAsync(result);
                    return resolveStorageReadResult(parsed);
                } catch (error) {
                    _learnCard.debug?.(error);
                    return undefined;
                }
            },
        },
        store: {
            upload: async (_learnCard, credential) => {
                _learnCard.debug?.("learnCard.store['LearnCard Network'].upload");

                return client.storage.store.mutate({
                    item: normalizeEnvelopeForTransport(credential),
                });
            },
            uploadEncrypted: async (
                _learnCard,
                credential,
                { recipients = [] } = { recipients: [] }
            ) => {
                _learnCard.debug?.("learnCard.store['LearnCard Network'].upload");
                await ensureUser();

                // Use known DID if available (from init or loaded profile)
                const selfDid = did || userData?.did || '';
                const recipientsList = [selfDid, ...recipients].filter(Boolean);

                if (recipientsList.length === 0) {
                    throw new Error(
                        'No recipients specified for encrypted upload; provide at least one DID'
                    );
                }

                const jwe = await _learnCard.invoke.createDagJwe(
                    normalizeEnvelopeForTransport(credential),
                    recipientsList
                );

                return client.storage.store.mutate({ item: jwe });
            },
            delete: async (_learnCard, uri) => {
                await ensureUser();

                return client.credential.deleteCredential.mutate({ uri });
            },
        },
        methods: {
            createProfile: async (_learnCard, profile) => {
                try {
                    await ensureUser();
                } catch {
                    // ignore; This is to prevent a race condition but we are expecting the profile
                    // to not exist yet here.
                }

                if (userData) throw new Error('Account already exists!');

                const newDid = await client.profile.createProfile.mutate(profile);

                userData = await client.profile.getProfile.query();
                did = newDid;

                return newDid;
            },
            createServiceProfile: async (_learnCard, profile) => {
                try {
                    await ensureUser();
                } catch {
                    // ignore; This is to prevent a race condition but we are expecting the profile
                    // to not exist yet here.
                }

                const newDid = await client.profile.createServiceProfile.mutate(profile);

                userData = await client.profile.getProfile.query();
                did = newDid;

                return newDid;
            },
            createManagedProfile: async (_learnCard, profile) => {
                const newDid = await client.profileManager.createManagedProfile.mutate(profile);

                return newDid;
            },
            createProfileManager: async (_learnCard, profile) => {
                await ensureUser();

                const newDid = await client.profileManager.createProfileManager.mutate(profile);

                return newDid;
            },
            createChildProfileManager: async (_learnCard, parentUri, profile) => {
                await ensureUser();

                const newDid = await client.profileManager.createChildProfileManager.mutate({
                    parentUri,
                    profile,
                });

                return newDid;
            },
            createManagedServiceProfile: async (_learnCard, profile) => {
                await ensureUser();

                const newDid = await client.profile.createManagedServiceProfile.mutate(profile);

                return newDid;
            },
            getAvailableProfiles: async (_learnCard, options = {}) => {
                await ensureUser();

                return client.profile.getAvailableProfiles.query(options);
            },
            getManagedProfiles: async (_learnCard, options = {}) => {
                return client.profileManager.getManagedProfiles.query(options);
            },
            actAs: async (_learnCard, profileId) => {
                const actingOptions: LearnCardNetworkPluginOptions = {
                    ...resolvedOptions,
                    actAs: profileId,
                };

                const actingPlugin = apiToken
                    ? await getLearnCardNetworkPlugin(_learnCard, url, apiToken, actingOptions)
                    : await getLearnCardNetworkPlugin(_learnCard, url, actingOptions);

                // The plugin's own initial getProfile is non-fatal by design, so an act-as
                // denial would otherwise only surface later as "Please make an account first!".
                try {
                    await actingPlugin.methods.getLCNClient(_learnCard).profile.getProfile.query();
                } catch (error) {
                    if (isActAsDenial(error)) {
                        const message =
                            error instanceof Error ? error.message : 'Act-as request was denied.';
                        throw new Error(message, { cause: error });
                    }
                    _learnCard.debug?.('LCN actAs: getProfile failed (non-fatal)', error);
                }

                return _learnCard.addPlugin(actingPlugin);
            },
            claimPendingGuardianLinks: async () => {
                await ensureUser();
                return client.inbox.claimPendingGuardianLinks.mutate({});
            },
            getMyManagedChildren: async () => {
                await ensureUser();
                return client.profileManager.getMyManagedChildren.query();
            },
            getMyGuardians: async () => {
                await ensureUser();
                return client.profileManager.getMyGuardians.query();
            },
            removeManagesRelationship: async (_learnCard, profileId) => {
                await ensureUser();
                return client.profileManager.removeManagesRelationship.mutate({ profileId });
            },
            getManagedServiceProfiles: async (_learnCard, options = {}) => {
                await ensureUser();

                return client.profile.getManagedServiceProfiles.query(options);
            },
            updateProfile: async (_learnCard, profile) => {
                await ensureUser();

                const result = await client.profile.updateProfile.mutate(profile);

                if (result) {
                    userData = await client.profile.getProfile.query();

                    return true;
                }

                return false;
            },
            updateProfileManagerProfile: async (_learnCard, manager) => {
                return client.profileManager.updateProfileManager.mutate(manager);
            },
            deleteProfile: async () => {
                // Settle initialization before deletion so it cannot repopulate userData later.
                await initialQuery;
                // API tokens may grant profiles:delete without profiles:read. The server
                // validates the profile and scope; a local read must not gate deletion.
                if (!apiToken) await ensureUser();

                const result = await client.profile.deleteProfile.mutate();

                if (result) {
                    userData = undefined;

                    return true;
                }

                return false;
            },
            getProfile: async (_learnCard, profileId) => {
                try {
                    await ensureUser();
                } catch {}

                // If no profileId is provided, return whatever we have cached locally.
                if (!profileId) return userData;

                let lookup = profileLookups.get(profileId);
                if (!lookup) {
                    lookup = client.profile.getOtherProfile.query({ profileId });
                    profileLookups.set(profileId, lookup);
                }
                try {
                    return await lookup;
                } finally {
                    if (profileLookups.get(profileId) === lookup) profileLookups.delete(profileId);
                }
            },
            getProfileManagerProfile: async (_learnCard, id) => {
                if (!id) return client.profileManager.getProfileManager.query();

                return client.profileManager.getOtherProfileManager.query({ id });
            },
            searchProfiles: async (
                _learnCard,
                input = '',
                {
                    limit = 25,
                    includeSelf = false,
                    includeConnectionStatus = false,
                    includeServiceProfiles = false,
                } = {}
            ) => {
                return client.profile.searchProfiles.query({
                    input,
                    limit,
                    includeSelf,
                    includeConnectionStatus,
                    includeServiceProfiles,
                });
            },
            connectWith: async (_learnCard, profileId) => {
                await ensureUser();

                return client.profile.connectWith.mutate({ profileId });
            },
            connectWithExpiredInvite: async (_learnCard, profileId) => {
                await ensureUser();

                return client.profile.connectWithExpiredInvite.mutate({ profileId });
            },
            cancelConnectionRequest: async (_learnCard, profileId) => {
                await ensureUser();

                return client.profile.cancelConnectionRequest.mutate({ profileId });
            },
            connectWithInvite: async (_learnCard, profileId, challenge) => {
                await ensureUser();

                return client.profile.connectWithInvite.mutate({ profileId, challenge });
            },
            disconnectWith: async (_learnCard, profileId) => {
                await ensureUser();

                return client.profile.disconnectWith.mutate({ profileId });
            },
            acceptConnectionRequest: async (_learnCard, profileId) => {
                await ensureUser();

                return client.profile.acceptConnectionRequest.mutate({ profileId });
            },
            getPendingConnectionPrompts: async _learnCard => {
                await ensureUser();

                return client.profile.pendingConnectionPrompts.query();
            },
            getConnectionPromptStatus: async (_learnCard, promptId) => {
                await ensureUser();

                return client.profile.connectionPromptStatus.query({ promptId });
            },
            skipConnectionPrompt: async (_learnCard, promptId) => {
                await ensureUser();

                return client.profile.skipConnectionPrompt.mutate({ promptId });
            },
            connectWithConnectionPrompt: async (_learnCard, promptId) => {
                await ensureUser();

                return client.profile.connectWithConnectionPrompt.mutate({ promptId });
            },
            getConnections: async _learnCard => {
                console.warn(
                    'The getConnections method is deprecated! Please use getPaginatedConnections instead!'
                );

                await ensureUser();

                return client.profile.connections.query();
            },
            getPaginatedConnections: async (_learnCard, options) => {
                await ensureUser();

                return client.profile.paginatedConnections.query(options);
            },
            getPendingConnections: async _learnCard => {
                console.warn(
                    'The getPendingConnections method is deprecated! Please use getPaginatedPendingConnections instead!'
                );

                await ensureUser();

                return client.profile.pendingConnections.query();
            },
            getPaginatedPendingConnections: async (_learnCard, options) => {
                await ensureUser();

                return client.profile.paginatedPendingConnections.query(options);
            },
            getConnectionRequests: async _learnCard => {
                console.warn(
                    'The getConnectionRequests method is deprecated! Please use getPaginatedConnectionRequests instead!'
                );

                await ensureUser();

                return client.profile.connectionRequests.query();
            },
            getPaginatedConnectionRequests: async (_learnCard, options) => {
                await ensureUser();

                return client.profile.paginatedConnectionRequests.query(options);
            },

            generateInvite: async (_learnCard, challenge, expiration, maxUses) => {
                await ensureUser();

                return client.profile.generateInvite.mutate({ challenge, expiration, maxUses });
            },

            listInvites: async () => {
                await ensureUser();

                return client.profile.listInvites.query();
            },

            invalidateInvite: async (_learnCard, challenge) => {
                await ensureUser();

                return client.profile.invalidateInvite.mutate({ challenge });
            },

            publishCredentialSharePreview: async (_learnCard, preview) => {
                await ensureUser();
                return client.credentialSharePreviews.publish.mutate(preview);
            },
            deleteCredentialSharePreview: async (_learnCard, id) => {
                await ensureUser();
                return client.credentialSharePreviews.delete.mutate({ id });
            },
            createShareLink: async (_learnCard, input) => {
                await ensureUser();

                return client.shareLinks.create.mutate(input);
            },
            putShareLinkAttachmentChunk: async (_learnCard, input) => {
                await ensureUser();
                return client.shareLinks.putAttachmentChunk.mutate(input);
            },
            deleteShareLinkAttachmentChunks: async (_learnCard, input) => {
                await ensureUser();
                return client.shareLinks.deleteAttachmentChunks.mutate(input);
            },
            getShareLinkAttachmentChunk: async (_learnCard, input) =>
                client.publicShareLinks.attachmentChunk.mutate(input),
            updateShareLink: async (_learnCard, input) => {
                await ensureUser();

                return client.shareLinks.update.mutate(input);
            },
            revokeShareLink: async (_learnCard, input) => {
                await ensureUser();

                return client.shareLinks.revoke.mutate(input);
            },
            getShareLink: async (_learnCard, id) => {
                await ensureUser();

                return client.shareLinks.get.query({ id });
            },
            getShareLinkOperationStatus: async (_learnCard, input) => {
                await ensureUser();

                return client.shareLinks.getOperationStatus.query(input);
            },
            retryShareLinkOperation: async (_learnCard, input) => {
                await ensureUser();

                return client.shareLinks.retry.mutate(input);
            },
            getShareLinkRecovery: async (_learnCard, id) => {
                await ensureUser();

                return client.shareLinks.getRecovery.query({ id });
            },
            getShareLinkOwnerContent: async (_learnCard, id) => {
                await ensureUser();

                return client.shareLinks.getContent.query({ id });
            },
            listShareLinks: async (_learnCard, input) => {
                await ensureUser();

                return client.shareLinks.list.query(input);
            },

            // Anonymous public methods: deliberately NO `ensureUser()`. A viewer
            // has no account and must not need one.
            // POST keeps an optional passcode in the request body and out of URLs,
            // access logs, browser history and referrers.
            resolveShareLink: async (_learnCard, id, passcode) =>
                client.publicShareLinks.resolve.mutate({ id, passcode }),
            getShareLinkContent: async (_learnCard, id, passcode) =>
                client.publicShareLinks.content.mutate({ id, passcode }),
            acknowledgeShareLinkView: async (_learnCard, receipt) =>
                client.publicShareLinks.acknowledgeView.mutate({ receipt }),
            registerClrEndorsementShare: async (_learnCard, input) => {
                await ensureUser();
                return client.clrChildEndorsements.register.mutate(input);
            },
            setClrEndorsementVisibility: async (_learnCard, input) => {
                await ensureUser();
                return client.clrChildEndorsements.setVisibility.mutate(input);
            },
            getVisibleClrEndorsements: async (_learnCard, input) =>
                client.publicShareLinks.clrEndorsements.mutate(input),
            getVisibleClrEndorsementCounts: async (_learnCard, input) =>
                client.publicShareLinks.clrEndorsementCounts.mutate(input),
            getOwnedClrEndorsementVisibility: async (_learnCard, targetId) => {
                await ensureUser();
                return client.clrChildEndorsements.getOwnedVisibility.mutate({ targetId });
            },

            blockProfile: async (_learnCard, profileId) => {
                await ensureUser();

                return client.profile.blockProfile.mutate({ profileId });
            },
            unblockProfile: async (_learnCard, profileId) => {
                await ensureUser();

                return client.profile.unblockProfile.mutate({ profileId });
            },
            getBlockedProfiles: async () => {
                await ensureUser();

                return client.profile.blocked.query();
            },

            sendCredential: async (_learnCard, profileId, vc, metadataOrEncrypt, encrypt) => {
                await ensureUser();

                if (profileId.startsWith('did:web:')) {
                    const inboxEndpoint = await getInboxEndpointForDid(_learnCard, profileId);

                    // Handle metadata parameter
                    let metadata: Record<string, unknown> | undefined;
                    if (typeof metadataOrEncrypt === 'object') {
                        metadata = metadataOrEncrypt;
                    }

                    const myProfile = await client.profile.getProfile.query();
                    const issuerDid = myProfile?.did || (await client.utilities.getDid.query());
                    const issuerDisplayName = myProfile?.displayName || 'Unknown Issuer';
                    const signedCredential = await issueCredentialWithNetworkStatus(
                        _learnCard,
                        client,
                        vc
                    );
                    const didAuthJwt = await _learnCard.invoke.getDidAuthVp({
                        proofFormat: 'jwt',
                        challenge: `inbox-federation-${crypto.randomUUID()}`,
                    });

                    // Validate the federation URL. For external DIDs, inboxEndpoint comes
                    // from the DID doc's serviceEndpoint; for local-service DIDs, it's
                    // a fixed /api/inbox/receive path from getInboxEndpointForDid.
                    const receiveUrl = validateFederationUrl(inboxEndpoint, federationConfig);

                    const response = await fetch(receiveUrl, {
                        // A redirect must not bypass endpoint validation or forward credentials.
                        redirect: 'error',
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${didAuthJwt}`,
                        },
                        body: JSON.stringify({
                            recipientDid: profileId,
                            credential: signedCredential,
                            issuerDid,
                            issuerDisplayName,
                            configuration: {
                                ...metadata,
                                federatedFrom: issuerDid,
                            },
                        }),
                        signal: AbortSignal.timeout(30000),
                    });

                    if (!response.ok) {
                        const error = await response.text();
                        throw new Error(`Federation failed: ${error}`);
                    }

                    const result = await response.json();
                    return result.issuanceId;
                }

                // Handle backward compatibility: if metadataOrEncrypt is a boolean, it's the encrypt flag
                let metadata: Record<string, unknown> | undefined;
                let shouldEncrypt = true;

                if (typeof metadataOrEncrypt === 'boolean') {
                    shouldEncrypt = metadataOrEncrypt;
                } else if (metadataOrEncrypt !== undefined) {
                    metadata = metadataOrEncrypt;
                    shouldEncrypt = encrypt ?? true;
                } else {
                    shouldEncrypt = encrypt ?? true;
                }

                if (!shouldEncrypt) {
                    return client.credential.sendCredential.mutate({
                        profileId,
                        credential: vc,
                        metadata,
                    });
                }

                const target = await _learnCard.invoke.getProfile(profileId);

                if (!target) throw new Error('Could not find target account');
                if (!hasDid(target)) throw new Error('Could not find target DID');

                const credential = await _learnCard.invoke.createDagJwe(vc, [
                    _learnCard.id.did(),
                    target.did,
                ]);

                return client.credential.sendCredential.mutate({
                    profileId,
                    credential,
                    metadata,
                });
            },
            acceptCredential: async (_learnCard, uri, options) => {
                await ensureUser();

                return client.credential.acceptCredential.mutate({ uri, options });
            },
            getReceivedCredentials: async (_learnCard, from) => {
                await ensureUser();

                return client.credential.receivedCredentials.query({ from });
            },
            getRevokedCredentials: async () => {
                await ensureUser();

                return client.credential.getRevokedCredentials.query();
            },
            getSentCredentials: async (_learnCard, to, endorsementRequestId) => {
                await ensureUser();

                return client.credential.sentCredentials.query({ to, endorsementRequestId });
            },
            getIncomingCredentials: async (_learnCard, from) => {
                await ensureUser();

                return client.credential.incomingCredentials.query({ from });
            },
            deleteCredential: async (_learnCard, uri) => {
                await ensureUser();

                return client.credential.deleteCredential.mutate({ uri });
            },

            sendPresentation: async (_learnCard, profileId, vp, metadataOrEncrypt, encrypt) => {
                await ensureUser();

                const metadata =
                    typeof metadataOrEncrypt === 'object' ? metadataOrEncrypt : undefined;
                const shouldEncrypt =
                    typeof metadataOrEncrypt === 'boolean' ? metadataOrEncrypt : (encrypt ?? true);

                if (!shouldEncrypt) {
                    return client.presentation.sendPresentation.mutate({
                        profileId,
                        presentation: vp,
                        metadata,
                    });
                }

                const target = await _learnCard.invoke.getProfile(profileId);

                if (!target) throw new Error('Could not find target account');
                if (!hasDid(target)) throw new Error('Could not find target DID');

                const presentation = await _learnCard.invoke.createDagJwe(vp, [
                    _learnCard.id.did(),
                    target.did,
                ]);

                return client.presentation.sendPresentation.mutate({
                    profileId,
                    presentation,
                    metadata,
                });
            },
            acceptPresentation: async (_learnCard, uri) => {
                await ensureUser();

                return client.presentation.acceptPresentation.mutate({ uri });
            },
            getReceivedPresentations: async (_learnCard, from) => {
                await ensureUser();

                return client.presentation.receivedPresentations.query({ from });
            },
            getSentPresentations: async (_learnCard, to) => {
                await ensureUser();

                return client.presentation.sentPresentations.query({ to });
            },
            getIncomingPresentations: async (_learnCard, from) => {
                await ensureUser();

                return client.presentation.incomingPresentations.query({ from });
            },
            deletePresentation: async (_learnCard, uri) => {
                await ensureUser();

                return client.presentation.deletePresentation.mutate({ uri });
            },

            createBoost: async (_learnCard, credential, metadata) => {
                await ensureUser();
                const { skills, ...rest } = metadata ?? {};

                const payload: any = { credential, ...rest };
                if (Array.isArray(skills) && skills.length > 0) payload.skills = skills;

                return client.boost.createBoost.mutate(payload);
            },
            createChildBoost: async (_learnCard, parentUri, credential, metadata) => {
                await ensureUser();
                const { skills, ...restMetadata } = metadata || {};

                const payload: any = { parentUri, boost: { credential, ...restMetadata } };
                if (Array.isArray(skills) && skills.length > 0) payload.skills = skills;

                return client.boost.createChildBoost.mutate(payload);
            },
            getBoost: async (_learnCard, uri) => {
                await ensureUser();

                return client.boost.getBoost.query({ uri });
            },
            getBoostSkills: async (_learnCard, uri) => {
                await ensureUser();

                return client.boost.getBoostSkills.query({ uri });
            },
            getBoostFrameworks: async (_learnCard, uri, options = {}) => {
                if (!userData) throw new Error('Please make an account first!');

                const { limit, cursor, query } = options ?? {};

                return client.boost.getBoostFrameworks.query({ uri, limit, cursor, query });
            },
            getSkillsAvailableForBoost: async (_learnCard, uri) => {
                if (!userData) throw new Error('Please make an account first!');

                return client.boost.getSkillsAvailableForBoost.query({ uri });
            },
            searchSkillsAvailableForBoost: async (_learnCard, uri, query, options = {}) => {
                if (!userData) throw new Error('Please make an account first!');

                return client.boost.searchSkillsAvailableForBoost.query({ uri, query, ...options });
            },
            getBoosts: async (_learnCard, query) => {
                console.warn(
                    'The getBoosts method is deprecated! Please use getPaginatedBoosts instead!'
                );

                await ensureUser();

                return client.boost.getBoosts.query({ query });
            },
            countBoosts: async (_learnCard, query) => {
                await ensureUser();

                return client.boost.countBoosts.query({ query });
            },
            getPaginatedBoosts: async (_learnCard, options) => {
                await ensureUser();

                return client.boost.getPaginatedBoosts.query(options);
            },
            getBoostChildren: async (_learnCard, uri, options) => {
                await ensureUser();

                return client.boost.getBoostChildren.query({ uri, ...options });
            },
            countBoostChildren: async (_learnCard, uri, options) => {
                await ensureUser();

                return client.boost.countBoostChildren.query({ uri, ...options });
            },
            getBoostSiblings: async (_learnCard, uri, options) => {
                await ensureUser();

                return client.boost.getBoostSiblings.query({ uri, ...options });
            },
            countBoostSiblings: async (_learnCard, uri, options) => {
                await ensureUser();

                return client.boost.countBoostSiblings.query({ uri, ...options });
            },
            getFamilialBoosts: async (_learnCard, uri, options) => {
                await ensureUser();

                return client.boost.getFamilialBoosts.query({ uri, ...options });
            },
            countFamilialBoosts: async (_learnCard, uri, options) => {
                await ensureUser();

                return client.boost.countFamilialBoosts.query({ uri, ...options });
            },
            getBoostParents: async (_learnCard, uri, options) => {
                await ensureUser();

                return client.boost.getBoostParents.query({ uri, ...options });
            },
            countBoostParents: async (_learnCard, uri, options) => {
                await ensureUser();

                return client.boost.countBoostParents.query({ uri, ...options });
            },
            makeBoostParent: async (_learnCard, uris) => {
                await ensureUser();

                return client.boost.makeBoostParent.mutate(uris);
            },
            removeBoostParent: async (_learnCard, uris) => {
                await ensureUser();

                return client.boost.removeBoostParent.mutate(uris);
            },
            getBoostRecipients: async (
                _learnCard,
                uri,
                limit = 25,
                skip = undefined,
                includeUnacceptedBoosts = true
            ) => {
                console.warn(
                    'The getBoostRecipients method is deprecated! Please use getPaginatedBoostRecipients instead!'
                );

                await ensureUser();

                return client.boost.getBoostRecipients.query({
                    uri,
                    limit,
                    skip,
                    includeUnacceptedBoosts,
                });
            },
            getPaginatedBoostRecipients: async (
                _learnCard,
                uri,
                limit = 25,
                cursor = undefined,
                includeUnacceptedBoosts = true,
                query
            ) => {
                await ensureUser();

                return client.boost.getPaginatedBoostRecipients.query({
                    uri,
                    limit,
                    cursor,
                    includeUnacceptedBoosts,
                    query,
                });
            },
            getPaginatedBoostRecipientsWithChildren: async (
                _learnCard,
                uri,
                limit = 25,
                cursor = undefined,
                includeUnacceptedBoosts = true,
                boostQuery,
                profileQuery,
                numberOfGenerations = 1
            ) => {
                await ensureUser();

                return client.boost.getPaginatedBoostRecipientsWithChildren.query({
                    uri,
                    limit,
                    cursor,
                    includeUnacceptedBoosts,
                    boostQuery,
                    profileQuery,
                    numberOfGenerations,
                });
            },
            countBoostRecipientsWithChildren: async (
                _learnCard,
                uri,
                includeUnacceptedBoosts = true,
                boostQuery,
                profileQuery,
                numberOfGenerations = 1
            ) => {
                if (!userData) throw new Error('Please make an account first!');

                return client.boost.getBoostRecipientsWithChildrenCount.query({
                    uri,
                    includeUnacceptedBoosts,
                    boostQuery,
                    profileQuery,
                    numberOfGenerations,
                });
            },
            countBoostRecipients: async (_learnCard, uri, includeUnacceptedBoosts = true) => {
                await ensureUser();

                return client.boost.getBoostRecipientCount.query({ uri, includeUnacceptedBoosts });
            },
            getConnectedBoostRecipients: async (
                _learnCard,
                uri,
                { limit = 25, cursor = undefined, includeUnacceptedBoosts = true, query } = {}
            ) => {
                await ensureUser();

                return client.boost.getConnectedBoostRecipients.query({
                    uri,
                    limit,
                    cursor,
                    includeUnacceptedBoosts,
                    query,
                });
            },
            countConnectedBoostRecipients: async (
                _learnCard,
                uri,
                includeUnacceptedBoosts = true
            ) => {
                await ensureUser();

                return client.boost.getConnectedBoostRecipientCount.query({
                    uri,
                    includeUnacceptedBoosts,
                });
            },
            getBoostChildrenProfileManagers: async (_learnCard, uri, options) => {
                await ensureUser();

                return client.boost.getChildrenProfileManagers.query({ uri, ...options });
            },
            updateBoost: async (_learnCard, uri, updates, credential) => {
                await ensureUser();

                // Allow passing skills similar to createBoost; send them at top-level, not inside updates
                const { skills, ...restUpdates } = (updates as any) ?? {};

                const payload: any = {
                    uri,
                    updates: { ...(credential && { credential }), ...restUpdates },
                };

                if (Array.isArray(skills)) payload.skills = skills;

                return client.boost.updateBoost.mutate(payload);
            },
            attachFrameworkToBoost: async (_learnCard, boostUri, frameworkId) => {
                if (!userData) throw new Error('Please make an account first!');

                return client.boost.attachFrameworkToBoost.mutate({ boostUri, frameworkId });
            },
            detachFrameworkFromBoost: async (_learnCard, boostUri, frameworkId) => {
                if (!userData) throw new Error('Please make an account first!');

                return client.boost.detachFrameworkFromBoost.mutate({ boostUri, frameworkId });
            },
            alignBoostSkills: async (_learnCard, boostUri, skills) => {
                if (!userData) throw new Error('Please make an account first!');

                return client.boost.alignBoostSkills.mutate({ boostUri, skills } as any);
            },
            getBoostAdmins: async (_learnCard, uri, options = {}) => {
                await ensureUser();

                return client.boost.getBoostAdmins.query({ uri, ...options });
            },
            getBoostPermissions: async (_learnCard, uri, profileId) => {
                await ensureUser();

                if (!profileId) return client.boost.getBoostPermissions.query({ uri });

                return client.boost.getOtherBoostPermissions.query({ uri, profileId });
            },
            updateBoostPermissions: async (_learnCard, uri, updates, profileId) => {
                await ensureUser();

                if (!profileId) return client.boost.updateBoostPermissions.query({ uri, updates });

                const result = await client.boost.updateOtherBoostPermissions.query({
                    uri,
                    profileId,
                    updates,
                });

                if (result) await _learnCard.invoke.clearDidWebCache?.();

                return result;
            },
            addBoostAdmin: async (_learnCard, uri, profileId) => {
                await ensureUser();

                const result = await client.boost.addBoostAdmin.mutate({ uri, profileId });

                if (result) await _learnCard.invoke.clearDidWebCache?.();

                return result;
            },
            removeBoostAdmin: async (_learnCard, uri, profileId) => {
                await ensureUser();

                const result = await client.boost.removeBoostAdmin.mutate({ uri, profileId });

                if (result) await _learnCard.invoke.clearDidWebCache?.();

                return result;
            },
            allocateCredentialStatus: async (_learnCard, options = {}) => {
                await ensureUser();

                return client.boost.allocateCredentialStatus.mutate(options);
            },
            allocateCredentialRefresh: async (_learnCard, input) => {
                await ensureUser();

                return client.credentialRefresh.allocateCredentialRefresh.mutate(input);
            },
            sendRefreshableCredential: async (
                _learnCard,
                refreshId,
                credential,
                boostUri,
                skipNotification
            ) => {
                await ensureUser();

                return client.credentialRefresh.sendRefreshableCredential.mutate({
                    refreshId,
                    credential,
                    boostUri,
                    ...(skipNotification ? { skipNotification: true } : {}),
                });
            },
            publishCredentialRefresh: async (_learnCard, input) => {
                await ensureUser();

                return client.credentialRefresh.publishCredentialRefresh.mutate(input);
            },
            getCredentialRefreshHistory: async (_learnCard, input) => {
                await ensureUser();

                return client.credentialRefresh.getCredentialRefreshHistory.query(input);
            },
            getCredentialRefreshReceipt: async (_learnCard, input) => {
                await ensureUser();
                return client.credentialRefresh.getReceipt.query(input);
            },
            publishHolderEncryptedRefreshable: async (_learnCard, receipt, credential, options) => {
                await ensureUser();

                if (!('issueCredential' in _learnCard.invoke)) {
                    throw new Error(
                        'Holder-mode publishing requires local signing capability, which this wallet does not have.'
                    );
                }

                if (!('createDagJweExact' in _learnCard.invoke)) {
                    throw new Error(
                        'Holder-mode publishing requires the Encryption plugin (createDagJweExact), which this wallet does not have.'
                    );
                }

                if (receipt.credentialStatus === undefined) {
                    throw new Error(
                        "Holder-mode publishing requires the original send receipt's credentialStatus binding."
                    );
                }

                // Publishing reuses version 1's exact status entries (A1): no new
                // allocation. Narrowed via the validator so the signing step below gets a
                // real `BitstringStatusListEntry[]`, not the looser generic `CredentialStatus`.
                const boundCredentialStatus = BitstringStatusListEntryValidator.array().parse(
                    Array.isArray(receipt.credentialStatus)
                        ? receipt.credentialStatus
                        : [receipt.credentialStatus]
                );

                // Clone before preparation so template rendering never mutates the
                // caller's claims.
                let boost: UnsignedVC = JSON.parse(JSON.stringify(credential));
                const boostString = JSON.stringify(boost);
                const allowAutoAppendEvidence = !hasDynamicEvidenceTemplate(boostString);

                if (options.templateData && Object.keys(options.templateData).length > 0) {
                    try {
                        const rendered = renderTemplateJson(boostString, options.templateData);
                        boost = JSON.parse(rendered);
                        boost = appendTemplateEvidence(
                            boost,
                            options.templateData,
                            allowAutoAppendEvidence
                        );
                    } catch (error) {
                        throw new Error(
                            `Failed to apply template data: ${
                                error instanceof Error ? error.message : 'Unknown error'
                            }`,
                            { cause: error }
                        );
                    }
                }

                if (isVC2Format(boost)) {
                    boost.validFrom = new Date().toISOString();
                } else {
                    boost.issuanceDate = new Date().toISOString();
                }

                boost.issuer = receipt.issuerDid;
                boost.id = receipt.credentialId;

                if (Array.isArray(boost.credentialSubject)) {
                    boost.credentialSubject = boost.credentialSubject.map(subject => ({
                        ...subject,
                        id: receipt.holderDid,
                    }));
                } else {
                    boost.credentialSubject = { ...boost.credentialSubject, id: receipt.holderDid };
                }

                if (
                    receipt.refreshServiceBinding === 'managed-entry' &&
                    !credential.refreshService
                ) {
                    throw new Error(
                        'This legacy receipt does not include the original refresh service descriptor. Repair the receipt or reissue the credential before publishing.'
                    );
                }

                boost = prepareManagedRefreshContext({
                    ...boost,
                    refreshService:
                        receipt.refreshServiceBinding === 'managed-entry'
                            ? credential.refreshService
                            : receipt.refreshService,
                });
                boost.credentialStatus = receipt.credentialStatus;
                assertManagedCredentialBinding(boost, { ...receipt, encryptionMode: 'holder' });

                const signedCredential = await issueCredentialWithNetworkStatus(
                    _learnCard,
                    client,
                    boost,
                    undefined,
                    boundCredentialStatus
                );

                const holderBindings: HolderEncryptedHandoffBindings = {
                    refreshId: receipt.refreshId,
                    credentialId: receipt.credentialId,
                    holderDid: receipt.holderDid,
                    issuerDid: receipt.issuerDid,
                    refreshService: ManagedCredentialRefreshBindingValidator.parse(
                        boost.refreshService
                    ),
                    credentialStatus: BitstringStatusListEntryValidator.or(
                        BitstringStatusListEntryValidator.array()
                    ).parse(receipt.credentialStatus),
                };

                assertManagedCredentialBinding(signedCredential, {
                    ...holderBindings,
                    refreshService: ManagedCredentialRefreshBindingValidator.parse(
                        boost.refreshService
                    ),
                    encryptionMode: 'holder',
                });

                const holderClient = client.credentialRefresh as unknown as HolderEncryptionClient;
                const { recipientKeyIds } = await holderClient.getEncryptionRecipients.query({
                    refreshId: receipt.refreshId,
                });

                return deliverHolderEncryptedHandoff(
                    holderClient,
                    receipt.refreshId,
                    recipientKeyIds,
                    keyIds =>
                        buildHolderEncryptedHandoff(
                            _learnCard,
                            signedCredential,
                            holderBindings,
                            keyIds
                        ),
                    handoff =>
                        holderClient.publishHolderEncryptedRefreshable.mutate({
                            handoff,
                            notify: options.notify,
                            ...(options.updateSummary !== undefined
                                ? { updateSummary: options.updateSummary }
                                : {}),
                            ...(options.updateReason !== undefined
                                ? { updateReason: options.updateReason }
                                : {}),
                            ...(options.idempotencyKey !== undefined
                                ? { idempotencyKey: options.idempotencyKey }
                                : {}),
                        })
                );
            },
            revokeBoostRecipient: async (
                _learnCard,
                boostUri,
                recipientProfileId,
                credentialUri
            ) => {
                await ensureUser();

                const input = { boostUri, recipientProfileId };
                if (credentialUri !== undefined) Object.assign(input, { credentialUri });

                return client.boost.revokeBoostRecipient.mutate(input);
            },
            suspendBoostRecipient: async (
                _learnCard,
                boostUri,
                recipientProfileId,
                credentialUri
            ) => {
                await ensureUser();

                const input = { boostUri, recipientProfileId };
                if (credentialUri !== undefined) Object.assign(input, { credentialUri });

                return client.boost.suspendBoostRecipient.mutate(input);
            },
            unsuspendBoostRecipient: async (
                _learnCard,
                boostUri,
                recipientProfileId,
                credentialUri
            ) => {
                await ensureUser();

                const input = { boostUri, recipientProfileId };
                if (credentialUri !== undefined) Object.assign(input, { credentialUri });

                return client.boost.unsuspendBoostRecipient.mutate(input);
            },
            deleteBoost: async (_learnCard, uri) => {
                await ensureUser();

                return client.boost.deleteBoost.mutate({ uri });
            },
            sendBoost: async (
                _learnCard,
                profileId,
                boostUri,
                options = { encrypt: true, skipNotification: false, templateData: {} }
            ) => {
                await ensureUser();

                const result = await getBoostTemplateForIssuance(_learnCard, boostUri);
                assertIssuableBoostTemplate(result);
                const data = await UnsignedVCValidator.spa(result);

                if (!data.success) throw new Error('Did not get a valid boost from URI');

                const targetProfile = await _learnCard.invoke.getProfile(profileId);

                if (!targetProfile) throw new Error('Target profile not found');
                if (!hasDid(targetProfile)) throw new Error('Target profile has no DID');

                let boost = data.data;

                if (isVC2Format(boost)) {
                    boost.validFrom = new Date().toISOString();
                } else {
                    boost.issuanceDate = new Date().toISOString();
                }
                boost.issuer = _learnCard.id.did();

                if (Array.isArray(boost.credentialSubject)) {
                    boost.credentialSubject = boost.credentialSubject.map(subject => ({
                        ...subject,
                        id: targetProfile.did,
                    }));
                } else {
                    boost.credentialSubject.id = targetProfile.did;
                }

                // Embed the boostURI into the boost credential for verification purposes.
                if (boost?.type?.includes('BoostCredential')) boost.boostId = boostUri;

                // Apply templateData if provided (Mustache templating)
                if (
                    typeof options === 'object' &&
                    options.templateData &&
                    Object.keys(options.templateData).length > 0
                ) {
                    const boostString = JSON.stringify(boost);
                    const allowAutoAppendEvidence = !hasDynamicEvidenceTemplate(boostString);

                    try {
                        const rendered = renderTemplateJson(boostString, options.templateData);
                        boost = JSON.parse(rendered);
                        boost = appendTemplateEvidence(
                            boost,
                            options.templateData,
                            allowAutoAppendEvidence
                        );
                    } catch (error) {
                        throw new Error(
                            `Template substitution failed: ${
                                error instanceof Error ? error.message : 'Unknown error'
                            }. ` +
                                `Please check your templateData variables and ensure the rendered output is valid JSON.`
                        );
                    }
                }

                if (typeof options === 'object' && options.overideFn) {
                    boost = options.overideFn(boost);
                }

                const enableRefresh = typeof options === 'object' && options.enableRefresh === true;

                let refreshAllocation: AllocateCredentialRefreshResult | undefined;

                if (enableRefresh) {
                    // Generate a stable UUID credential ID when the template has none;
                    // the allocation is permanently bound to this ID.
                    if (!boost.id) boost.id = `urn:uuid:${crypto.randomUUID()}`;

                    // Allocate BEFORE signing: the refresh service must be part of the
                    // signed payload, so it is injected before proof creation. The
                    // allocation descriptor is retained through signing so the receipt
                    // can be returned alongside the issued credential URI.
                    refreshAllocation =
                        await client.credentialRefresh.allocateCredentialRefresh.mutate({
                            holder: { profileId, did: targetProfile.did },
                            credentialId: boost.id,
                        });

                    boost = injectManagedRefreshService(boost, refreshAllocation.refreshService);
                }

                const statusPurposes =
                    typeof options === 'object' ? options.statusPurposes : undefined;
                const vc = await issueCredentialWithNetworkStatus(
                    _learnCard,
                    client,
                    boost,
                    statusPurposes
                );

                if (refreshAllocation) {
                    // Dedicated managed send: brain-service verifies the proof and
                    // persists ONLY a holder-encrypted JWE. Legacy credential storage
                    // (issuer/LCN-readable JWE or plaintext) is intentionally bypassed —
                    // managed encryption is mandatory even when `encrypt: false`.
                    // The boost URI is forwarded so the credential stays linked
                    // INSTANCE_OF the boost for canonical recipient management.
                    const credentialUri =
                        await client.credentialRefresh.sendRefreshableCredential.mutate({
                            refreshId: refreshAllocation.refreshId,
                            credential: vc,
                            boostUri,
                            ...(typeof options === 'object' && options.skipNotification
                                ? { skipNotification: true }
                                : {}),
                        });

                    // Refresh-enabled callers get the issuance receipt needed to publish
                    // future versions, populated from the actual signed version 1
                    // (LC-2198 decision 4). Non-opt-in callers still receive a plain URI
                    // string.
                    return {
                        credentialUri,
                        refresh: buildManagedRefreshReceipt(
                            vc,
                            refreshAllocation,
                            boost.id ?? '',
                            targetProfile.did,
                            _learnCard.id.did()
                        ),
                    };
                }

                // options is allowed to be a boolean to maintain backwards compatibility
                if ((typeof options === 'object' && !options.encrypt) || !options) {
                    return client.boost.sendBoost.mutate({
                        profileId,
                        uri: boostUri,
                        credential: vc,
                        options: {
                            skipNotification:
                                typeof options === 'object' && options.skipNotification,
                        },
                    });
                }

                const lcnDid = await client.utilities.getDid.query();

                const credential = await _learnCard.invoke.createDagJwe(vc, [
                    _learnCard.id.did(),
                    targetProfile.did,
                    lcnDid,
                ]);

                return client.boost.sendBoost.mutate({
                    profileId,
                    uri: boostUri,
                    credential,
                    options: {
                        skipNotification: typeof options === 'object' && options.skipNotification,
                    },
                });
            },

            registerSigningAuthority: async (_learnCard, endpoint, name, _did) => {
                await ensureUser();

                return client.profile.registerSigningAuthority.mutate({
                    endpoint,
                    name,
                    did: _did,
                });
            },
            getRegisteredSigningAuthorities: async _learnCard => {
                await ensureUser();

                return client.profile.signingAuthorities.query();
            },
            getRegisteredSigningAuthority: async (_learnCard, endpoint, name) => {
                await ensureUser();

                return client.profile.signingAuthority.query({ endpoint, name });
            },
            setPrimaryRegisteredSigningAuthority: async (_learnCard, endpoint, name) => {
                await ensureUser();

                return client.profile.setPrimarySigningAuthority.mutate({ endpoint, name });
            },
            getPrimaryRegisteredSigningAuthority: async _learnCard => {
                await ensureUser();

                return client.profile.primarySigningAuthority.query();
            },

            generateClaimLink: async (_learnCard, boostUri, claimLinkSA, options, challenge) => {
                await ensureUser();

                return client.boost.generateClaimLink.mutate({
                    boostUri,
                    claimLinkSA,
                    options,
                    challenge,
                });
            },

            claimBoostWithLink: async (_learnCard, boostUri, challenge, requestId) => {
                await ensureUser();

                return client.boost.claimBoostWithLink.mutate({ boostUri, challenge, requestId });
            },
            getClaimBoostWithLinkStatus: async (_learnCard, boostUri, challenge, requestId) => {
                await ensureUser();

                return client.boost.claimBoostWithLinkStatus.mutate({
                    boostUri,
                    challenge,
                    requestId,
                });
            },

            send: async (_learnCard, input) => {
                await ensureUser();

                if (
                    input.type === 'boost' &&
                    input.encryption === 'holder' &&
                    input.refresh !== true
                ) {
                    throw new Error(
                        'encryption: "holder" requires refresh: true; holder-mode encryption is only defined for managed refresh sends.'
                    );
                }

                if (input.type === 'boost' && input.refresh === true) {
                    // LC-2198: dedicated managed-refresh branch — evaluated BEFORE the
                    // ordinary local-signing / remote-DID / federation shortcuts so a
                    // refresh request can never fall back to a non-refresh delivery.
                    // Inbox credentials stay unsigned until a verified claimant binds their DID.
                    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.recipient);
                    const isPhone = /^\+?[\d\s-]{10,}$/.test(input.recipient.replace(/[\s-]/g, ''));
                    // LC-2345: holder (student-only) encryption is rejected client-side for
                    // the two cases the server also rejects, so neither case ever reaches
                    // the network — an inbox claimant isn't known yet to encrypt to, and a
                    // caller-supplied signedCredential bypasses the local signing this mode
                    // requires.
                    const isHolderEncryption = input.encryption === 'holder';

                    if (isHolderEncryption && (isEmail || isPhone)) {
                        throw new Error(
                            'encryption: "holder" does not support inbox (email or phone) recipients; use a profile ID or DID recipient instead.'
                        );
                    }

                    if (isHolderEncryption && input.signedCredential) {
                        throw new Error(
                            'encryption: "holder" does not support signedCredential; the SDK must sign locally so the server never receives plaintext.'
                        );
                    }

                    const request = {
                        type: 'boost' as const,
                        recipient: input.recipient,
                        templateUri: input.templateUri,
                        template: input.template,
                        signedCredential: input.signedCredential,
                        display: normalizePublicDisplay(input),
                        statusPurposes: input.statusPurposes,
                        contractUri: input.contractUri,
                        templateData: input.templateData,
                        integrationId: input.integrationId,
                        options: input.options,
                        idempotencyKey: input.idempotencyKey,
                        refresh: true,
                    };
                    if (isEmail || isPhone) return client.boost.send.mutate(request);

                    const canIssueLocally = 'issueCredential' in _learnCard.invoke;

                    if (isHolderEncryption && !canIssueLocally) {
                        throw new Error(
                            'encryption: "holder" requires local signing capability, which this wallet does not have.'
                        );
                    }

                    if (isHolderEncryption && !('createDagJweExact' in _learnCard.invoke)) {
                        throw new Error(
                            'encryption: "holder" requires the Encryption plugin (createDagJweExact), which this wallet does not have.'
                        );
                    }

                    if (
                        canIssueLocally &&
                        !input.signedCredential &&
                        (input.templateUri || input.template)
                    ) {
                        // Local signing. Load the template first (read-only) so a template-
                        // supplied credential ID is honored, then let the server run every
                        // managed-send guard, create/reuse the boost and allocate the refresh
                        // in ONE step. With an idempotencyKey that step also makes the whole
                        // call retryable; `completed` means this key already delivered.
                        let boost: UnsignedVC;

                        if (input.template?.status === 'DRAFT') {
                            throw new Error(
                                'Draft Boosts cannot be sent. Publish the template first.'
                            );
                        }

                        if (input.templateUri) {
                            const result = await getBoostTemplateForIssuance(
                                _learnCard,
                                input.templateUri
                            );
                            assertIssuableBoostTemplate(result);
                            const data = await UnsignedVCValidator.spa(result);

                            if (!data.success)
                                throw new Error('Did not get a valid boost from URI');

                            boost = data.data;
                        } else {
                            // Clone before preparation so template rendering never
                            // mutates the caller's claims.
                            boost = JSON.parse(
                                JSON.stringify(input.template!.credential)
                            ) as UnsignedVC;
                        }

                        const prepared = await client.boost.prepareRefreshableSend.mutate({
                            ...(boost.credentialStatus ? {} : { statusBinding: 'server' as const }),
                            ...(input.statusPurposes
                                ? { statusPurposes: input.statusPurposes }
                                : {}),
                            recipient: input.recipient,
                            templateUri: input.templateUri,
                            display: normalizePublicDisplay(input),
                            ...(input.contractUri ? { contractUri: input.contractUri } : {}),
                            ...(input.integrationId ? { integrationId: input.integrationId } : {}),
                            ...(boost.id ? { credentialId: boost.id } : {}),
                            ...(input.idempotencyKey
                                ? { idempotencyKey: input.idempotencyKey }
                                : {}),
                            ...(isHolderEncryption ? { encryption: 'holder' as const } : {}),
                        });

                        if (prepared.completed) return prepared.completed;

                        if (isHolderEncryption && !getPreparedRecipientKeyIds(prepared)) {
                            throw new Error(HOLDER_MODE_PREPARE_UNSUPPORTED);
                        }

                        const boostString = JSON.stringify(boost);
                        const allowAutoAppendEvidence = !hasDynamicEvidenceTemplate(boostString);

                        if (input.templateData && Object.keys(input.templateData).length > 0) {
                            try {
                                const rendered = renderTemplateJson(
                                    boostString,
                                    input.templateData
                                );
                                boost = JSON.parse(rendered);
                                boost = appendTemplateEvidence(
                                    boost,
                                    input.templateData,
                                    allowAutoAppendEvidence
                                );
                            } catch (error) {
                                throw new Error(
                                    `Failed to apply template data: ${
                                        error instanceof Error ? error.message : 'Unknown error'
                                    }`,
                                    { cause: error }
                                );
                            }
                        }

                        if (isVC2Format(boost)) {
                            boost.validFrom = new Date().toISOString();
                        } else {
                            boost.issuanceDate = new Date().toISOString();
                        }

                        boost.issuer = _learnCard.id.did();

                        if (Array.isArray(boost.credentialSubject)) {
                            boost.credentialSubject = boost.credentialSubject.map(subject => ({
                                ...subject,
                                id: prepared.holderDid,
                            }));
                        } else {
                            boost.credentialSubject = {
                                ...boost.credentialSubject,
                                id: prepared.holderDid,
                            };
                        }

                        // The refresh aggregate is permanently bound to this ID.
                        boost.id = prepared.credentialId;

                        if (boost.type?.includes('BoostCredential'))
                            boost.boostId = prepared.boostUri;

                        boost = injectManagedRefreshService(boost, prepared.refreshService);

                        if (
                            isHolderEncryption &&
                            !prepared.statusEntries?.length &&
                            !boost.credentialStatus
                        ) {
                            throw new Error(
                                'Server did not bind status entries for this holder-mode send; refusing to send a managed credential without a public status binding.'
                            );
                        }

                        // Signing goes through the vc-plugin boundary, which prepares the
                        // managed inline JSON-LD context — the service and its terms are
                        // signed in one proof, never mutated afterwards.
                        const signedCredential = boost.credentialStatus
                            ? await _learnCard.invoke.issueCredential(
                                  prepareManagedRefreshContext(
                                      UnsignedVCValidator.parse(materializeCredentialFields(boost))
                                  )
                              )
                            : await issueCredentialWithNetworkStatus(
                                  _learnCard,
                                  client,
                                  boost,
                                  input.statusPurposes
                                      ? [
                                            ...new Set<BitstringCredentialStatusPurpose>([
                                                'revocation',
                                                ...input.statusPurposes,
                                            ]),
                                        ]
                                      : undefined,
                                  prepared.statusEntries
                              );

                        if (!isHolderEncryption) {
                            // Validated handoff: the server re-derives the refresh ID from
                            // the signed service, re-validates ownership/holder/proof,
                            // records the idempotency intent, and returns the canonical
                            // receipt.
                            return client.boost.send.mutate({
                                type: 'boost',
                                recipient: input.recipient,
                                display: normalizePublicDisplay(input),
                                statusPurposes: input.statusPurposes,
                                contractUri: input.contractUri,
                                integrationId: input.integrationId,
                                idempotencyKey: input.idempotencyKey,
                                templateUri: prepared.boostUri,
                                signedCredential,
                                refresh: true,
                            });
                        }

                        // LC-2345 holder mode: the signed credential never leaves this
                        // process in plaintext from here on. Only its ciphertext (exactly
                        // to the current holder + managers) and the public bindings already
                        // disclosed by `prepared` cross the wire.
                        //
                        // `recipientKeyIds` is captured into a local immediately after the
                        // guard (rather than re-reading `prepared.recipientKeyIds` below) so
                        // the non-optional type holds across the later `await` calls.
                        const initialRecipientKeyIds = getPreparedRecipientKeyIds(prepared);

                        if (!initialRecipientKeyIds) {
                            throw new Error(HOLDER_MODE_PREPARE_UNSUPPORTED);
                        }

                        const boundCredentialStatus = BitstringStatusListEntryValidator.or(
                            BitstringStatusListEntryValidator.array()
                        ).parse(signedCredential.credentialStatus);
                        const holderBindings = {
                            refreshId: prepared.refreshId,
                            credentialId: prepared.credentialId,
                            holderDid: prepared.holderDid,
                            issuerDid: _learnCard.id.did(),
                            credentialStatus: boundCredentialStatus,
                            refreshService: ManagedCredentialRefreshBindingValidator.parse(
                                signedCredential.refreshService
                            ),
                        };

                        assertManagedCredentialBinding(signedCredential, {
                            ...holderBindings,
                            encryptionMode: 'holder',
                        });

                        const holderClient =
                            client.credentialRefresh as unknown as HolderEncryptionClient;
                        const delivered = await deliverHolderEncryptedHandoff(
                            holderClient,
                            prepared.refreshId,
                            initialRecipientKeyIds,
                            recipientKeyIds =>
                                buildHolderEncryptedHandoff(
                                    _learnCard,
                                    signedCredential,
                                    holderBindings,
                                    recipientKeyIds
                                ),
                            handoff =>
                                holderClient.sendHolderEncryptedRefreshable.mutate({
                                    handoff,
                                    boostUri: prepared.boostUri,
                                    idempotencyKey: input.idempotencyKey,
                                })
                        );

                        return {
                            type: 'boost' as const,
                            uri: prepared.boostUri,
                            credentialUri: delivered.uri,
                            activityId: delivered.activityId,
                            statusManagement: delivered.statusManagement,
                            refresh: holderBindings,
                        };
                    }

                    // No local signing capability (or caller-supplied signedCredential,
                    // which is forwarded untouched — its proof is never mutated):
                    // delegate the unchanged refresh request to the server signing
                    // authority path.
                    return client.boost.send.mutate(request);
                }

                if (input.type === 'boost') {
                    const recipient = input.recipient;
                    const isDid = recipient.startsWith('did:');
                    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient);
                    const isPhone = /^\+?[\d\s-]{10,}$/.test(recipient.replace(/[\s-]/g, ''));
                    const serviceUrl = new URL(url);
                    const serviceDomain = `${serviceUrl.hostname}${
                        serviceUrl.port ? `%3A${serviceUrl.port}` : ''
                    }`;
                    const recipientDomain = recipient.startsWith('did:web:')
                        ? recipient.split(':')[2]
                        : undefined;
                    const isRemoteDidWebRecipient =
                        recipient.startsWith('did:web:') && recipientDomain !== serviceDomain;

                    if (isRemoteDidWebRecipient && input.templateUri) {
                        const boostRecord = await _learnCard.invoke.getBoost(input.templateUri);
                        assertIssuableBoostTemplate(boostRecord.boost);
                        let boost = boostRecord.boost;
                        const boostString = JSON.stringify(boost);
                        const allowAutoAppendEvidence = !hasDynamicEvidenceTemplate(boostString);

                        if (input.templateData && Object.keys(input.templateData).length > 0) {
                            const rendered = renderTemplateJson(boostString, input.templateData);
                            boost = JSON.parse(rendered);
                            boost = appendTemplateEvidence(
                                boost,
                                input.templateData,
                                allowAutoAppendEvidence
                            );
                        }

                        if (isVC2Format(boost)) {
                            boost.validFrom = new Date().toISOString();
                        } else {
                            boost.issuanceDate = new Date().toISOString();
                        }

                        boost.issuer = _learnCard.id.did();

                        if (Array.isArray(boost.credentialSubject)) {
                            boost.credentialSubject = boost.credentialSubject.map(subject => ({
                                ...subject,
                                id: recipient,
                            }));
                        } else {
                            boost.credentialSubject = {
                                ...boost.credentialSubject,
                                id: recipient,
                            };
                        }

                        if (boost.type?.includes('BoostCredential')) {
                            boost.boostId = input.templateUri;
                        }

                        const signedCredential = await issueCredentialWithNetworkStatus(
                            _learnCard,
                            client,
                            boost
                        );
                        const credentialUri = await _learnCard.invoke.sendCredential(
                            recipient,
                            signedCredential,
                            {
                                boostUri: input.templateUri,
                                templateData: input.templateData,
                                integrationId: input.integrationId,
                            }
                        );

                        return {
                            type: 'boost' as const,
                            credentialUri,
                            uri: input.templateUri,
                            activityId: '',
                        };
                    }

                    const canIssueLocally = 'issueCredential' in _learnCard.invoke;
                    const isDirectRecipient = isDid || (!isEmail && !isPhone);

                    if (canIssueLocally && isDirectRecipient && input.templateUri) {
                        const result = await getBoostTemplateForIssuance(
                            _learnCard,
                            input.templateUri
                        );
                        assertIssuableBoostTemplate(result);
                        const data = await UnsignedVCValidator.spa(result);

                        if (data.success) {
                            let targetDid: string;

                            if (isDid) {
                                targetDid = recipient;
                            } else {
                                const targetProfile = await _learnCard.invoke.getProfile(recipient);

                                if (!hasDid(targetProfile)) return client.boost.send.mutate(input);

                                targetDid = targetProfile.did;
                            }

                            let boost = data.data;
                            const boostString = JSON.stringify(boost);
                            const allowAutoAppendEvidence =
                                !hasDynamicEvidenceTemplate(boostString);

                            // Apply templateData if provided
                            if (input.templateData && Object.keys(input.templateData).length > 0) {
                                try {
                                    const rendered = renderTemplateJson(
                                        boostString,
                                        input.templateData
                                    );
                                    boost = JSON.parse(rendered);
                                    boost = appendTemplateEvidence(
                                        boost,
                                        input.templateData,
                                        allowAutoAppendEvidence
                                    );
                                } catch (error) {
                                    throw new Error(
                                        `Failed to apply template data: ${
                                            error instanceof Error ? error.message : 'Unknown error'
                                        }`
                                    );
                                }
                            }

                            if (isVC2Format(boost)) {
                                boost.validFrom = new Date().toISOString();
                            } else {
                                boost.issuanceDate = new Date().toISOString();
                            }

                            boost.issuer = _learnCard.id.did();

                            if (Array.isArray(boost.credentialSubject)) {
                                boost.credentialSubject = boost.credentialSubject.map(subject => ({
                                    ...subject,
                                    id: targetDid,
                                }));
                            } else {
                                boost.credentialSubject = {
                                    ...boost.credentialSubject,
                                    id: targetDid,
                                };
                            }

                            if (boost?.type?.includes('BoostCredential'))
                                boost.boostId = input.templateUri;

                            const signedCredential = await issueCredentialWithNetworkStatus(
                                _learnCard,
                                client,
                                boost
                            );

                            if (isDid && recipient.startsWith('did:web:')) {
                                const credentialUri = await _learnCard.invoke.sendCredential(
                                    recipient,
                                    signedCredential,
                                    {
                                        boostUri: input.templateUri,
                                        templateData: input.templateData,
                                        integrationId: input.integrationId,
                                    }
                                );

                                return {
                                    type: 'boost' as const,
                                    credentialUri,
                                    uri: input.templateUri,
                                    activityId: '',
                                };
                            }

                            return client.boost.send.mutate({
                                ...input,
                                signedCredential,
                            });
                        }
                    }
                }

                // Let the brain service handle all routing (email/phone → inbox, profileId/DID → direct)
                return client.boost.send.mutate(input);
            },

            createContract: async (_learnCard, contract) => {
                await ensureUser();

                return client.contracts.createConsentFlowContract.mutate(contract);
            },

            updateContract: async (_learnCard, uri, changes, options = {}) => {
                const { read, write, contract, ...details } = changes;
                if ((read && contract?.read) || (write && contract?.write)) {
                    throw new Error(
                        'Contract read/write updates must use either the top-level or nested contract shape, not both.'
                    );
                }
                await ensureUser();
                return client.contracts.updateConsentFlowContract.mutate({
                    uri,
                    changes: {
                        ...details,
                        ...((contract || read || write) && {
                            contract: {
                                ...contract,
                                ...(read && { read }),
                                ...(write && { write }),
                            },
                        }),
                    },
                    ...options,
                });
            },

            reconcileReferralAudience: async (_learnCard, input) => {
                await ensureUser();
                return client.contracts.reconcileReferralAudience.mutate(input);
            },
            addContractRecipient: async (_learnCard, contractUri, recipient) => {
                await ensureUser();
                return client.contracts.addContractRecipient.mutate({ contractUri, recipient });
            },
            removeContractRecipient: async (_learnCard, contractUri, recipient) => {
                await ensureUser();
                return client.contracts.removeContractRecipient.mutate({ contractUri, recipient });
            },
            getContract: async (_learnCard, uri) => {
                return client.contracts.getConsentFlowContract.query({ uri });
            },
            getContractVersions: async (_learnCard, uri) => {
                await ensureUser();
                return client.contracts.getContractVersions.query({ uri });
            },

            getConsentStatus: async (_learnCard, uri, profileId) => {
                await ensureUser();
                return client.contracts.getConsentStatus.query({ uri, profileId });
            },

            getContracts: async (_learnCard, options) => {
                await ensureUser();

                return client.contracts.getConsentFlowContracts.query(options);
            },

            deleteContract: async (_learnCard, uri) => {
                await ensureUser();

                return client.contracts.deleteConsentFlowContract.mutate({ uri });
            },

            getConsentFlowData: async (_learnCard, uri, options = {}) => {
                await ensureUser();

                return client.contracts.getConsentedDataForContract.query({ uri, ...options });
            },

            createReadableDeliveryRecipient: async (_learnCard, input) => {
                return client.readableDelivery.createRecipient.mutate(input);
            },
            disableReadableDelivery: async (_learnCard, profileId) => {
                return client.readableDelivery.disable.mutate({ profileId });
            },
            getReadableDeliveryData: async (_learnCard, input) => {
                return client.readableDelivery.read.mutate(input);
            },
            getConsentFlowDataForDid: async (_learnCard, did, options = {}) => {
                await ensureUser();

                return client.contracts.getConsentedDataForDid.query({ did, ...options });
            },

            getAllConsentFlowData: async (_learnCard, query = {}, options = {}) => {
                await ensureUser();

                return client.contracts.getConsentedData.query({ query, ...options });
            },

            writeCredentialToContract: async (
                _learnCard,
                did,
                contractUri,
                credential,
                boostUri,
                options
            ) => {
                await ensureUser();

                return client.contracts.writeCredentialToContract.mutate({
                    did,
                    contractUri,
                    credential,
                    boostUri,
                    ...(options?.mode ? { mode: options.mode } : {}),
                    ...(options?.expectedExternalGrant !== undefined
                        ? { expectedExternalGrant: options.expectedExternalGrant }
                        : {}),
                });
            },

            consentToContract: async (
                _learnCard,
                contractUri,
                { terms, expiresAt, oneTime, audienceVersion, expectedRequestId },
                recipientToken
            ) => {
                await ensureUser();

                return client.contracts.consentToContract.mutate({
                    contractUri,
                    terms,
                    expiresAt,
                    oneTime,
                    audienceVersion,
                    expectedRequestId,
                    recipientToken, // for SmartResume
                });
            },

            getConsentedContracts: async (_learnCard, options) => {
                await ensureUser();

                return client.contracts.getConsentedContracts.query(options);
            },

            updateContractTerms: async (
                _learnCard,
                uri,
                { terms, expiresAt, oneTime, audienceVersion }
            ) => {
                await ensureUser();

                return client.contracts.updateConsentedContractTerms.mutate({
                    uri,
                    terms,
                    expiresAt,
                    oneTime,
                    audienceVersion,
                });
            },
            acceptContractUpdate: async (_learnCard, uri, { version, terms, audienceVersion }) => {
                await ensureUser();
                return client.contracts.updateConsentedContractTerms.mutate({
                    uri,
                    terms,
                    acceptVersion: version,
                    audienceVersion,
                });
            },

            withdrawConsent: async (_learnCard, uri) => {
                await ensureUser();

                return client.contracts.withdrawConsent.mutate({ uri });
            },

            getConsentFlowTransactions: async (_learnCard, uri, options) => {
                await ensureUser();

                return client.contracts.getTermsTransactionHistory.query({ uri, ...options });
            },

            getHolderExportMetadata: async _learnCard => {
                await ensureUser();

                return client.credential.getHolderExportMetadata.query({});
            },

            getCredentialsForContract: async (_learnCard, termsUri, options = {}) => {
                await ensureUser();

                return client.contracts.getCredentialsForContract.query({ termsUri, ...options });
            },

            getConsentFlowCredentials: async (_learnCard, options = {}) => {
                await ensureUser();

                return client.contracts.getAllCredentialsForTerms.query(options);
            },

            dismissContractSuggestion: async (_learnCard, credentialUri) => {
                await ensureUser();

                return client.contracts.dismissContractSuggestion.mutate({ credentialUri });
            },

            verifyConsent: async (_learnCard, uri, profileId) => {
                await ensureUser();

                return client.contracts.verifyConsent.query({ uri, profileId });
            },

            reserveProfileFieldRevision: async () => {
                await ensureUser();
                return client.contracts.reserveProfileFieldRevision.mutate();
            },

            syncCredentialsToContract: async (
                _learnCard,
                termsUri,
                categories,
                audienceVersion,
                automatic,
                fieldGenerations?: Record<string, string>
            ) => {
                await ensureUser();

                return client.contracts.syncCredentialsToContract.mutate({
                    termsUri,
                    categories,
                    audienceVersion,
                    automatic,
                    fieldGenerations,
                });
            },
            attachReferralOutcome: async (_learnCard, termsUri, uri, audienceVersion) => {
                await ensureUser();
                return client.contracts.updateReferralOutcome.mutate({
                    termsUri,
                    uri,
                    audienceVersion,
                    remove: false,
                });
            },
            detachReferralOutcome: async (_learnCard, termsUri, uri, audienceVersion) => {
                await ensureUser();
                return client.contracts.updateReferralOutcome.mutate({
                    termsUri,
                    uri,
                    audienceVersion,
                    remove: true,
                });
            },

            deleteCredentialFromAllContracts: async (_learnCard, deletedUris) => {
                await ensureUser();

                return client.contracts.deleteCredentialFromAllContracts.mutate({
                    deletedUris,
                });
            },

            sendContractRequest: async (_learnCard, request) => {
                await ensureUser();
                return client.contracts.sendContractRequest.mutate(request);
            },
            getContractRequest: async (_learnCard, contractUri, requestId) => {
                await ensureUser();
                return client.contracts.getContractRequest.query({ contractUri, requestId });
            },
            denyContractRequest: async (_learnCard, contractUri, requestId) => {
                await ensureUser();
                return client.contracts.denyContractRequest.mutate({ contractUri, requestId });
            },
            sendAiInsightsContractRequest: async (
                _learnCard,
                contractUri,
                targetProfileId,
                shareLink
            ) => {
                await ensureUser();

                return client.contracts.sendAiInsightsContractRequest.mutate({
                    contractUri,
                    targetProfileId,
                    shareLink,
                });
            },

            sendAiInsightShareRequest: async (
                _learnCard,
                targetProfileId,
                shareLink,
                childProfileId
            ) => {
                await ensureUser();

                return client.contracts.sendAiInsightShareRequest.mutate({
                    targetProfileId,
                    shareLink,
                    childProfileId,
                });
            },

            getContractSentRequests: async (_learnCard, contractUri) => {
                await ensureUser();
                const records: ContractSentRequest[] = [];
                const requestIds = new Set<string>();
                const cursors = new Set<string>();
                let cursor: string | undefined;
                do {
                    let page: PaginatedContractSentRequests;
                    try {
                        page = await client.contracts.getPaginatedContractSentRequests.query({
                            contractUri,
                            limit: 200,
                            cursor,
                        });
                    } catch (error) {
                        // Older servers have only the array procedure. Never restart a partial
                        // traversal or mistake a missing contract/failed request for a missing API.
                        if (
                            cursor === undefined &&
                            records.length === 0 &&
                            isSentRequestPageUnavailable(error)
                        )
                            return client.contracts.getContractSentRequests.query({ contractUri });
                        throw error;
                    }
                    for (const record of page.records) {
                        // An email invitation can attach between pages and move past the
                        // cursor under a new storage key. Keep its first-seen position.
                        if (record.requestId) {
                            if (requestIds.has(record.requestId)) continue;
                            requestIds.add(record.requestId);
                        }
                        records.push(record);
                    }
                    if (!page.hasMore) return records;
                    if (!page.cursor || cursors.has(page.cursor))
                        throw new Error('Invalid sent-request pagination cursor');
                    cursors.add(page.cursor);
                    cursor = page.cursor;
                } while (cursor);
                return records;
            },

            getPaginatedContractSentRequests: async (_learnCard, contractUri, options = {}) => {
                await ensureUser();
                return client.contracts.getPaginatedContractSentRequests.query({
                    contractUri,
                    ...options,
                });
            },

            getRequestStatusForProfile: async (
                _learnCard,
                targetProfileId,
                contractId,
                contractUri,
                requestId
            ) => {
                await ensureUser();

                return client.contracts.getRequestStatusForProfile.query({
                    targetProfileId,
                    contractId: contractId ?? null,
                    contractUri: contractUri ?? null,
                    requestId,
                });
            },

            getAllContractRequestsForProfile: async (_learnCard, targetProfileId) => {
                await ensureUser();

                return client.contracts.getAllContractRequestsForProfile.query({
                    targetProfileId,
                });
            },

            getSharedInsightsRequestsForProfile: async (_learnCard, targetProfileId) => {
                await ensureUser();

                return client.contracts.getSharedInsightsRequestsForProfile.query({
                    targetProfileId,
                });
            },

            forwardContractRequestToProfile: async (
                _learnCard,
                parentProfileId,
                targetProfileId,
                contractUri
            ) => {
                await ensureUser();

                return client.contracts.forwardContractRequestToProfile.mutate({
                    parentProfileId,
                    targetProfileId,
                    contractUri,
                });
            },

            markContractRequestAsSeen: async (
                _learnCard,
                contractUri,
                targetProfileId,
                requestId
            ) => {
                await ensureUser();

                return client.contracts.markContractRequestAsSeen.mutate({
                    contractUri,
                    targetProfileId,
                    requestId,
                });
            },

            cancelContractRequest: async (_learnCard, contractUri, target) => {
                await ensureUser();

                return client.contracts.cancelContractRequest.mutate(
                    typeof target === 'string'
                        ? { contractUri, targetProfileId: target }
                        : { contractUri, requestId: target.requestId }
                );
            },

            getContractConnections: async (_learnCard, contractUri, options = {}) => {
                await ensureUser();

                return client.contracts.getContractConnections.query({ contractUri, ...options });
            },

            addDidMetadata: async (_learnCard, metadata) => {
                await ensureUser();

                const result = await client.didMetadata.addDidMetadata.mutate(metadata);

                if (result) await _learnCard.invoke.clearDidWebCache?.();

                return result;
            },

            getDidMetadata: async (_learnCard, id) => {
                await ensureUser();

                return client.didMetadata.getDidMetadata.query({ id });
            },

            getMyDidMetadata: async () => {
                await ensureUser();

                return client.didMetadata.getMyDidMetadata.query();
            },

            updateDidMetadata: async (_learnCard, id, updates) => {
                await ensureUser();

                const result = await client.didMetadata.updateDidMetadata.mutate({ id, updates });

                if (result) await _learnCard.invoke.clearDidWebCache?.();

                return result;
            },

            deleteDidMetadata: async (_learnCard, id) => {
                await ensureUser();

                const result = await client.didMetadata.deleteDidMetadata.mutate({ id });

                if (result) await _learnCard.invoke.clearDidWebCache?.();

                return result;
            },

            createClaimHook: async (_learnCard, hook) => {
                await ensureUser();

                return client.claimHook.createClaimHook.mutate({ hook });
            },

            getClaimHooksForBoost: async (_learnCard, options) => {
                await ensureUser();

                return client.claimHook.getClaimHooksForBoost.query(options);
            },

            deleteClaimHook: async (_learnCard, id) => {
                await ensureUser();

                return client.claimHook.deleteClaimHook.mutate({ id });
            },

            addAuthGrant: async (_learnCard, authGrant) => {
                await ensureUser();

                return client.authGrants.addAuthGrant.mutate(authGrant);
            },

            revokeAuthGrant: async (_learnCard, id) => {
                await ensureUser();

                return client.authGrants.revokeAuthGrant.mutate({ id });
            },
            deleteAuthGrant: async (_learnCard, id) => {
                await ensureUser();

                return client.authGrants.deleteAuthGrant.mutate({ id });
            },
            updateAuthGrant: async (_learnCard, id, updates) => {
                await ensureUser();

                return client.authGrants.updateAuthGrant.mutate({ id, updates });
            },
            getAuthGrant: async (_learnCard, id) => {
                await ensureUser();

                return client.authGrants.getAuthGrant.query({ id });
            },
            getAuthGrants: async (_learnCard, options) => {
                await ensureUser();

                return client.authGrants.getAuthGrants.query(options);
            },
            getAPITokenForAuthGrant: async (_learnCard, id) => {
                await ensureUser();

                const authGrant = await client.authGrants.getAuthGrant.query({ id });
                if (!authGrant) throw new Error('Auth grant not found');
                if (authGrant.status !== 'active') throw new Error('Auth grant is not active');
                if (!authGrant.challenge) throw new Error('Auth grant has no challenge');
                if (!authGrant.scope) throw new Error('Auth grant has no scope');
                if (authGrant.expiresAt && new Date(authGrant.expiresAt) < new Date())
                    throw new Error('Auth grant is expired');

                const apiToken = (await _learnCard.invoke.getDidAuthVp({
                    challenge: authGrant.challenge,
                    proofFormat: 'jwt',
                })) as string;

                if (!apiToken) throw new Error('Failed to get API Token for auth grant');

                return apiToken;
            },

            draftRecognition: async (_learnCard, input) =>
                client.recognition.draftRecognition.mutate(input),

            listRecognitionTemplates: async (_learnCard, input) =>
                client.recognition.listRecognitionTemplates.query(input),

            getRecognitionScheduleApprovalSettings: async (_learnCard, input, signal) =>
                client.recognition.getScheduleApprovalPolicy.query(
                    input,
                    signal ? { signal } : undefined
                ),

            setRecognitionScheduleApprovalPolicy: async (_learnCard, input) =>
                client.recognition.setScheduleApprovalPolicy.mutate(input),

            sendCredentialViaInbox: async (_learnCard, issueInboxCredential) => {
                await ensureUser();

                return client.inbox.issue.mutate(issueInboxCredential);
            },
            sendCredentialsViaInbox: async (_learnCard, batch) => {
                await ensureUser();
                return client.inbox.issueBatch.mutate(batch);
            },
            sendCredentialBatchViaInbox: async (_learnCard, batch) => {
                await ensureUser();
                return client.inbox.issueBatch.mutate(batch);
            },
            waitForInboxCredentialBatch: async (_learnCard, batchId, options) => {
                await ensureUser();
                return waitForInboxCredentialBatch(
                    signal => client.inbox.getBatch.query({ batchId }, { signal }),
                    options
                );
            },
            sendCredentialsViaInboxAndWait: async (_learnCard, batch, options) => {
                await ensureUser();
                if (options?.signal?.aborted) throw options.signal.reason;
                const receipt = await client.inbox.issueBatch.mutate(batch, {
                    signal: options?.signal,
                });
                await options?.onSubmitted?.(receipt);
                return waitForInboxCredentialBatch(
                    signal => client.inbox.getBatch.query({ batchId: receipt.batchId }, { signal }),
                    options
                );
            },
            getInboxCredentialBatch: async (_learnCard, batchId) => {
                await ensureUser();
                return client.inbox.getBatch.query({ batchId });
            },
            getMySentInboxCredentials: async (_learnCard, options) => {
                await ensureUser();

                return client.inbox.getMyIssuedCredentials.query(options);
            },
            getInboxCredential: async (_learnCard, id) => {
                await ensureUser();

                return client.inbox.getInboxCredential.query({ credentialId: id });
            },
            finalizeInboxCredentials: async learnCard => {
                await ensureUser();
                const result = await client.inbox.finalize.mutate();
                const results = await Promise.allSettled(
                    result.deliveries.map(async delivery => ({
                        ...delivery,
                        credential: VCValidator.parse(
                            isEncrypted(delivery.credential)
                                ? await learnCard.invoke.decryptDagJwe(delivery.credential, [
                                      learnCard.id.keypair(),
                                  ])
                                : delivery.credential
                        ),
                    }))
                );
                const deliveries = results.flatMap((delivery, index) => {
                    if (delivery.status === 'fulfilled') return [delivery.value];
                    console.warn(
                        `Failed to finalize inbox delivery ${result.deliveries[index].id}: ${getInboxFailureReason(delivery.reason)}`
                    );
                    return [];
                });
                return {
                    ...result,
                    deliveries,
                    verifiableCredentials: deliveries.map(delivery => delivery.credential),
                    errors: result.errors + results.length - deliveries.length,
                };
            },
            recoverInboxCredentials: async (learnCard, options = {}) => {
                const result = await client.inbox.getMyInboxDeliveries.query(options);
                const results = await Promise.allSettled(
                    result.records.map(async record => ({
                        ...record,
                        credential: VCValidator.parse(
                            await learnCard.invoke.decryptDagJwe(record.credential, [
                                learnCard.id.keypair(),
                            ])
                        ),
                    }))
                );
                const records = results.flatMap((record, index) => {
                    if (record.status === 'fulfilled') return [record.value];
                    console.warn(
                        `Failed to recover inbox delivery ${result.records[index].id}: ${getInboxFailureReason(record.reason)}`
                    );
                    return [];
                });
                const { cursor, ...page } = result;
                return {
                    ...page,
                    ...(cursor === undefined ? {} : { cursor }),
                    records,
                    failed: results.length - records.length,
                };
            },
            sendGuardianApprovalEmail: async (_learnCard, options) => {
                await ensureUser();

                return client.inbox.sendGuardianApprovalEmail.mutate(options);
            },
            getGuardianApprovalStatus: async () => {
                await ensureUser();

                return client.inbox.getGuardianApprovalStatus.query();
            },
            approveGuardianRequest: async (_learnCard, token) => {
                // Open route; no auth required
                return client.inbox.approveGuardianRequest.mutate({ token });
            },
            approveGuardianRequestByPath: async (_learnCard, token) => {
                // Open route; no auth required
                return client.inbox.approveGuardianRequestByPath.query({ token });
            },
            getGuardianPendingCredential: async (_learnCard, token) => {
                // Open route; no auth required
                return client.inbox.getGuardianPendingCredential.query({ token });
            },
            sendGuardianChallenge: async (_learnCard, token) => {
                // Open route; no auth required
                return client.inbox.sendGuardianChallenge.mutate({ token });
            },
            approveGuardianCredential: async (_learnCard, token, otpCode) => {
                // Open route; no auth required
                return client.inbox.approveGuardianCredential.mutate({ token, otpCode });
            },
            rejectGuardianCredential: async (_learnCard, token, otpCode) => {
                // Open route; no auth required
                return client.inbox.rejectGuardianCredential.mutate({ token, otpCode });
            },
            approveGuardianCredentialInApp: async (_learnCard, inboxCredentialId) => {
                await ensureUser();
                return client.inbox.approveGuardianCredentialInApp.mutate({ inboxCredentialId });
            },
            rejectGuardianCredentialInApp: async (_learnCard, inboxCredentialId) => {
                await ensureUser();
                return client.inbox.rejectGuardianCredentialInApp.mutate({ inboxCredentialId });
            },
            addContactMethod: async (_learnCard, contactMethod) => {
                await ensureUser();

                return client.contactMethods.addContactMethod.mutate(contactMethod);
            },
            getMyContactMethods: async _learnCard => {
                await ensureUser();

                return client.contactMethods.getMyContactMethods.query();
            },
            setPrimaryContactMethod: async (_learnCard, contactMethodId) => {
                await ensureUser();

                return client.contactMethods.setPrimaryContactMethod.mutate({ contactMethodId });
            },
            verifyContactMethod: async (_learnCard, token) => {
                await ensureUser();

                return client.contactMethods.verifyContactMethod.mutate({ token });
            },
            verifyContactMethodWithCredential: async (_learnCard, proofOfLoginJwt) => {
                await ensureUser();

                return client.contactMethods.verifyWithCredential.mutate({ proofOfLoginJwt });
            },
            removeContactMethod: async (_learnCard, id) => {
                await ensureUser();

                return client.contactMethods.removeContactMethod.mutate({ id });
            },

            // Skills & Skill Frameworks
            syncFrameworkSkills: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skills.syncFrameworkSkills.mutate(input);
            },
            listSkillTags: async (_learnCard, frameworkId, skillId) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skills.listSkillTags.query({ frameworkId, id: skillId } as any);
            },
            addSkillTag: async (_learnCard, frameworkId, skillId, tag) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skills.addSkillTag.mutate({ frameworkId, id: skillId, tag } as any);
            },
            removeSkillTag: async (_learnCard, frameworkId, skillId, slug) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skills.removeSkillTag.mutate({
                    frameworkId,
                    id: skillId,
                    slug,
                } as any);
            },
            createManagedSkillFramework: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.createManaged.mutate(input);
            },
            createManagedSkillFrameworks: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.createManagedBatch.mutate(input);
            },
            createSkillFramework: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.create.mutate(input);
            },
            listMySkillFrameworks: async _learnCard => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.listMine.query();
            },
            getAllAvailableFrameworks: async (_learnCard, options = {}) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.getAllAvailableFrameworks.query(options);
            },
            getSkillFrameworkById: async (_learnCard, id, options = {}) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.getById.query({ id, ...options });
            },
            getBoostsThatUseFramework: async (_learnCard, frameworkId, options = {}) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.getBoostsThatUseFramework.query({
                    id: frameworkId,
                    ...options,
                });
            },
            countBoostsThatUseFramework: async (_learnCard, frameworkId, options = {}) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.countBoostsThatUseFramework.query({
                    id: frameworkId,
                    ...options,
                });
            },
            getFrameworkSkillTree: async (_learnCard, frameworkId, options = {}) => {
                if (!userData) throw new Error('Please make an account first!');

                return client.skills.getFrameworkSkillTree.query({ id: frameworkId, ...options });
            },
            getSkillChildren: async (_learnCard, frameworkId, skillId, options = {}) => {
                if (!userData) throw new Error('Please make an account first!');

                return client.skills.getSkillChildrenTree.query({
                    frameworkId,
                    id: skillId,
                    ...options,
                });
            },
            searchFrameworkSkills: async (_learnCard, frameworkId, query, options = {}) => {
                if (!userData) throw new Error('Please make an account first!');

                return client.skills.searchFrameworkSkills.query({
                    id: frameworkId,
                    query,
                    ...options,
                });
            },
            semanticSearchSkills: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');

                return client.skills.semanticSearchSkills.query(input);
            },
            updateSkillFramework: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.update.mutate(input);
            },
            deleteSkillFramework: async (_learnCard, id) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.delete.mutate({ id });
            },
            replaceSkillFrameworkSkills: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.replaceSkills.mutate(input);
            },
            countSkills: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skills.countSkills.query(input);
            },
            getFullSkillTree: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skills.getFullSkillTree.query(input);
            },
            getSkillPath: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skills.getSkillPath.query(input);
            },
            getSkillFrameworkAdmins: async (_learnCard, frameworkId) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.listFrameworkAdmins.query({ frameworkId });
            },
            addSkillFrameworkAdmin: async (_learnCard, frameworkId, profileId) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.addFrameworkAdmin.mutate({ frameworkId, profileId });
            },
            removeSkillFrameworkAdmin: async (_learnCard, frameworkId, profileId) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skillFrameworks.removeFrameworkAdmin.mutate({
                    frameworkId,
                    profileId,
                });
            },
            getSkill: async (_learnCard, frameworkId, skillId) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skills.getSkill.query({ frameworkId, id: skillId });
            },
            createSkill: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skills.create.mutate(input);
            },
            createSkills: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skills.createMany.mutate(input);
            },
            updateSkill: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skills.update.mutate(input);
            },
            deleteSkill: async (_learnCard, input) => {
                if (!userData) throw new Error('Please make an account first!');
                return client.skills.delete.mutate(input);
            },

            // Integrations
            addIntegration: async (_learnCard, integration) => {
                await ensureUser();

                return client.integrations.addIntegration.mutate(integration);
            },
            getIntegration: async (_learnCard, id) => {
                await ensureUser();

                return client.integrations.getIntegration.query({ id });
            },
            getIntegrations: async (_learnCard, options = {}) => {
                await ensureUser();

                return client.integrations.getIntegrations.query(options);
            },
            countIntegrations: async (_learnCard, options = {}) => {
                await ensureUser();

                return client.integrations.countIntegrations.query(options);
            },
            updateIntegration: async (_learnCard, id, updates) => {
                await ensureUser();

                return client.integrations.updateIntegration.mutate({ id, updates });
            },
            deleteIntegration: async (_learnCard, id) => {
                await ensureUser();

                return client.integrations.deleteIntegration.mutate({ id });
            },
            setIntegrationWebhook: async (_learnCard, id, webhookUrl, expected) => {
                await ensureUser();

                return client.integrations.setIntegrationWebhook.mutate({
                    id,
                    webhookUrl,
                    ...(expected && { expected }),
                });
            },
            getIntegrationWebhook: async (_learnCard, id) => {
                await ensureUser();

                return client.integrations.getIntegrationWebhook.query({ id });
            },
            rotateIntegrationWebhookSecret: async (_learnCard, id, expected) => {
                await ensureUser();

                return client.integrations.rotateIntegrationWebhookSecret.mutate({
                    id,
                    ...(expected && { expected }),
                });
            },
            sendIntegrationTestEvent: async (_learnCard, id) => {
                await ensureUser();

                return client.integrations.sendIntegrationTestEvent.mutate({ id });
            },
            getIntegrationEventDelivery: async (_learnCard, id, eventId) => {
                await ensureUser();

                return client.integrations.getIntegrationEventDelivery.query({ id, eventId });
            },
            issueReferralPromotionReceipt: async (_learnCard, input) => {
                await ensureUser();
                return client.referralPromotion.issue.mutate(input);
            },
            verifyReferralPromotionReceipt: async (_learnCard, input) => {
                await ensureUser();
                return client.referralPromotion.verify.mutate(input);
            },
            getIntegrationEvents: async (_learnCard, id, options = {}) => {
                await ensureUser();

                return client.integrations.getIntegrationEvents.query({ id, ...options });
            },

            // App Store
            createAppStoreListing: async (_learnCard, integrationId, listing) => {
                await ensureUser();

                return client.appStore.createListing.mutate({ integrationId, listing });
            },
            associateListingWithSigningAuthority: async (
                _learnCard,
                listingId,
                endpoint,
                name,
                did,
                isPrimary
            ) => {
                await ensureUser();

                return client.appStore.associateListingWithSigningAuthority.mutate({
                    listingId,
                    endpoint,
                    name,
                    did,
                    isPrimary,
                });
            },
            getListingSigningAuthority: async (_learnCard, listingId) => {
                await ensureUser();

                return client.appStore.getListingSigningAuthority.query({ listingId });
            },
            getIntegrationForListing: async (_learnCard, listingId) => {
                await ensureUser();

                return client.appStore.getIntegrationForListing.query({ listingId });
            },

            getAppStoreListing: async (_learnCard, listingId) => {
                await ensureUser();

                return client.appStore.getListing.query({ listingId });
            },

            updateAppStoreListing: async (_learnCard, listingId, updates) => {
                await ensureUser();

                return client.appStore.updateListing.mutate({ listingId, updates });
            },

            deleteAppStoreListing: async (_learnCard, listingId) => {
                await ensureUser();

                return client.appStore.deleteListing.mutate({ listingId });
            },

            submitAppStoreListingForReview: async (_learnCard, listingId) => {
                await ensureUser();

                return client.appStore.submitForReview.mutate({ listingId });
            },

            unsubmitAppStoreListing: async (_learnCard, listingId) => {
                await ensureUser();

                return client.appStore.unsubmitForReview.mutate({ listingId });
            },

            submitAppStoreListingUpdate: async (_learnCard, listingId) => {
                await ensureUser();

                return client.appStore.submitListingUpdate.mutate({ listingId });
            },

            withdrawAppStoreListingUpdate: async (_learnCard, listingId) => {
                await ensureUser();

                return client.appStore.withdrawListingUpdate.mutate({ listingId });
            },

            discardAppStoreListingUpdate: async (_learnCard, listingId) => {
                await ensureUser();

                return client.appStore.discardListingUpdate.mutate({ listingId });
            },

            getListingsForIntegration: async (_learnCard, integrationId, options = {}) => {
                await ensureUser();

                return client.appStore.getListingsForIntegration.query({
                    integrationId,
                    ...options,
                });
            },

            countListingsForIntegration: async (_learnCard, integrationId) => {
                await ensureUser();

                return client.appStore.countListingsForIntegration.query({ integrationId });
            },

            submitAppManifest: async (_learnCard, integrationId, manifest) => {
                await ensureUser();
                return client.appStore.submitAppManifest.mutate({ integrationId, manifest });
            },

            getManifestVersions: async (_learnCard, integrationId, options) => {
                await ensureUser();
                return client.appStore.getManifestVersions.query({ integrationId, ...options });
            },

            getManifestVersion: async (_learnCard, integrationId, version) => {
                await ensureUser();
                return client.appStore.getManifestVersion.query({ integrationId, version });
            },

            getManifestDiff: async (_learnCard, integrationId, toVersion, fromVersion) => {
                await ensureUser();
                return client.appStore.getManifestDiff.query({
                    integrationId,
                    toVersion,
                    fromVersion,
                });
            },

            applyManifestVersion: async (_learnCard, integrationId, version, listingId) => {
                await ensureUser();
                return client.appStore.applyManifestVersion.mutate({
                    integrationId,
                    version,
                    listingId,
                });
            },

            browseAppStore: async (_learnCard, options) => {
                return client.appStore.browseListedApps.query(options);
            },

            getPublicAppStoreListing: async (_learnCard, listingId) => {
                return client.appStore.getPublicListing.query({ listingId });
            },

            getPublicAppStoreListingBySlug: async (_learnCard, slug) => {
                return client.appStore.getPublicListingBySlug.query({ slug });
            },

            getAppStoreListingInstallCount: async (_learnCard, listingId) => {
                return client.appStore.getListingInstallCount.query({ listingId });
            },

            installApp: async (_learnCard, listingId) => {
                await ensureUser();

                return client.appStore.installApp.mutate({ listingId });
            },

            uninstallApp: async (_learnCard, listingId) => {
                await ensureUser();

                return client.appStore.uninstallApp.mutate({ listingId });
            },

            getInstalledApps: async (_learnCard, options = {}) => {
                await ensureUser();

                return client.appStore.getInstalledApps.query(options);
            },

            countInstalledApps: async _learnCard => {
                await ensureUser();

                return client.appStore.countInstalledApps.query();
            },

            isAppInstalled: async (_learnCard, listingId) => {
                await ensureUser();

                return client.appStore.isAppInstalled.query({ listingId });
            },

            getMyCredentialsFromApp: async (_learnCard, listingId, options = {}) => {
                await ensureUser();

                return client.appStore.getMyCredentialsFromApp.query({ listingId, ...options });
            },

            isAppStoreAdmin: async _learnCard => {
                await ensureUser();

                return client.appStore.isAdmin.query();
            },

            getAnnouncementPreferences: async _learnCard => {
                await ensureUser();
                return client.campaigns.getAnnouncementPreferences.query();
            },
            updateAnnouncementPreferences: async (_learnCard, updates) => {
                await ensureUser();
                return client.campaigns.updateAnnouncementPreferences.mutate(updates);
            },
            unsubscribeFromAnnouncements: async (_learnCard, token) => {
                return getAnonymousClient(url).campaigns.unsubscribe.mutate({ token });
            },
            campaignsIsAdmin: async _learnCard => {
                await ensureUser();
                return client.campaigns.isAdmin.query();
            },
            campaignsSendTestToMe: async (_learnCard, campaignId) => {
                await ensureUser();
                return client.campaigns.sendTestToMe.mutate({ campaignId });
            },
            campaignsPreviewDispatch: async (_learnCard, campaignId) => {
                await ensureUser();
                return client.campaigns.previewDispatch.query({ campaignId });
            },
            campaignsDispatch: async (_learnCard, campaignId, options = {}) => {
                await ensureUser();
                return client.campaigns.dispatch.mutate({ campaignId, ...options });
            },
            campaignsCreate: async (_learnCard, input) => {
                await ensureUser();
                return client.campaigns.create.mutate(input);
            },
            campaignsUpdate: async (_learnCard, input) => {
                await ensureUser();
                return client.campaigns.update.mutate(input);
            },
            campaignsGet: async (_learnCard, campaignId) => {
                await ensureUser();
                return client.campaigns.get.query({ campaignId });
            },
            campaignsList: async (_learnCard, input = {}) => {
                await ensureUser();
                return client.campaigns.list.query(input);
            },
            campaignsDelete: async (_learnCard, campaignId) => {
                await ensureUser();
                return client.campaigns.delete.mutate({ campaignId });
            },
            campaignsSetStatus: async (_learnCard, campaignId, status) => {
                await ensureUser();
                return client.campaigns.setStatus.mutate({ campaignId, status });
            },
            campaignsPreviewAudience: async (_learnCard, input) => {
                await ensureUser();
                return client.campaigns.previewAudience.query(input);
            },
            campaignsAddAudience: async (_learnCard, input) => {
                await ensureUser();
                return client.campaigns.addAudience.mutate(input);
            },
            campaignsPageAudience: async (_learnCard, input) => {
                await ensureUser();
                return client.campaigns.pageAudience.query(input);
            },
            campaignsGetStats: async (_learnCard, campaignId) => {
                await ensureUser();
                return client.campaigns.getStats.query({ campaignId });
            },
            getMyCampaigns: async _learnCard => {
                await ensureUser();
                const response = await client.campaigns.getMyCampaigns.query();
                if (!Array.isArray(response))
                    throw new Error('Invalid campaigns response: expected an array');
                return response.flatMap(item => {
                    const result = MyCampaignValidator.safeParse(item);
                    return result.success ? [result.data] : [];
                });
            },
            recordCampaignEvent: async (_learnCard, campaignId, event, testId) => {
                await ensureUser();
                return client.campaigns.recordEvent.mutate({
                    campaignId,
                    event,
                    ...(testId ? { testId } : {}),
                });
            },
            enrollInCampaign: async (_learnCard, campaignId) => {
                await ensureUser();
                return client.campaigns.enroll.mutate({ campaignId });
            },

            adminUpdateListingStatus: async (_learnCard, listingId, status) => {
                await ensureUser();

                return client.appStore.adminUpdateListingStatus.mutate({ listingId, status });
            },

            adminUpdatePromotionLevel: async (_learnCard, listingId, promotionLevel) => {
                await ensureUser();

                return client.appStore.adminUpdatePromotionLevel.mutate({
                    listingId,
                    promotionLevel,
                });
            },

            adminGetAllListings: async (_learnCard, options) => {
                await ensureUser();

                return client.appStore.adminGetAllListings.query(options);
            },

            adminReviewListingUpdate: async (_learnCard, listingId, approve) => {
                await ensureUser();

                return client.appStore.adminReviewListingUpdate.mutate({ listingId, approve });
            },

            // App Store Boost Management
            addBoostToApp: async (_learnCard, listingId, boostUri, templateAlias) => {
                await ensureUser();

                return client.appStore.addBoostToListing.mutate({
                    listingId,
                    boostUri,
                    templateAlias,
                });
            },

            associateBoostWithListing: async (_learnCard, listingId, boostUri, templateAlias) => {
                await ensureUser();

                return client.appStore.addBoostToListing.mutate({
                    listingId,
                    boostUri,
                    templateAlias,
                });
            },

            removeBoostFromApp: async (_learnCard, listingId, templateAlias) => {
                await ensureUser();

                return client.appStore.removeBoostFromListing.mutate({ listingId, templateAlias });
            },

            getAppBoosts: async (_learnCard, listingId) => {
                await ensureUser();

                return client.appStore.getBoostsForListing.query({ listingId });
            },

            // Generic App Event
            sendAppEvent: async (_learnCard, listingId, event) => {
                await ensureUser();

                return client.appStore.appEvent.mutate({ listingId, event });
            },

            resolveFromLCN: async (_learnCard, uri) => {
                const result = await client.storage.resolve.query({ uri });

                return UnsignedVCValidator.or(VCValidator)
                    .or(VPValidator)
                    .or(JWEValidator)
                    .or(ConsentFlowContractValidator)
                    .or(ConsentFlowTermsValidator)
                    .parseAsync(result);
            },

            getHcpClient: async () => {
                await ensureUser();
                return client.hcp.v1;
            },
            getLCNClient: () => client,

            // Activity
            getMyActivities: async (_learnCard, options = {}) => {
                await ensureUser();

                return client.activity.getMyActivities.query(options);
            },

            getMyCredentialLifecycleStatuses: async (_learnCard, options) => {
                await ensureUser();

                return client.activity.getMyCredentialLifecycleStatuses.query(options);
            },

            getActivityStats: async (_learnCard, options = {}) => {
                await ensureUser();

                return client.activity.getActivityStats.query(options);
            },

            getActivity: async (_learnCard, options) => {
                await ensureUser();

                return client.activity.getActivity.query(options);
            },

            getActivityChain: async (_learnCard, options) => {
                await ensureUser();

                return client.activity.getActivityChain.query(options);
            },

            isServiceTrusted: async (_learnCard, serviceDid) => {
                const trustedServices = await client.federation.getTrustedServices.query({});
                return trustedServices.some(
                    (service: { did: string }) => service.did === serviceDid
                );
            },

            getTrustedServices: async () => {
                return client.federation.getTrustedServices.query({});
            },
        },
    };
}

/**
 * @group Plugins
 */
export const getVerifyBoostPlugin = async (
    learnCard: LearnCard<any, any, VerifyExtension>,
    trustedBoostRegistryUrl?: string
): Promise<VerifyBoostPlugin> => {
    const getIssuerDID = (issuer: string | Profile | undefined): string | undefined => {
        if (!issuer) return;
        if (typeof issuer === 'string') {
            return issuer;
        } else if ('id' in issuer && typeof issuer.id === 'string') {
            return issuer.id;
        } else {
            return;
        }
    };
    const getTrustedBoostVerifier = (
        boostRegistry: readonly TrustedBoostRegistryEntry[],
        issuer: string | Profile | undefined
    ): TrustedBoostRegistryEntry | undefined => {
        const issuerDID = getIssuerDID(issuer);
        if (!issuerDID) return;
        return boostRegistry.find(o => o.did === issuerDID);
    };
    const getTrustedBoostNetwork = (
        boostRegistry: readonly TrustedBoostRegistryEntry[],
        boostId: unknown
    ): TrustedBoostRegistryEntry | undefined => {
        if (typeof boostId !== 'string') return;
        const match = /^lc:network:([^?#\s]+)\/(?:trpc:)?boost:([^/?#\s]+)$/.exec(boostId);
        if (!match) return;
        const networkDid = `did:web:${match[1]!.replace(/\//g, ':')}`;
        return boostRegistry.find(entry => entry.did === networkDid);
    };
    const checkBoostAuthenticity = async (
        credential: VC
    ): Promise<BoostAuthenticity | undefined> => {
        const inner = credential?.boostCredential;
        if (!inner && !credential?.boostId && !credential?.type?.includes('BoostCredential'))
            return undefined;
        const boostId = inner?.boostId ?? credential.boostId;
        if (!boostId) return { state: 'missing-id' };
        if (inner && inner.boostId !== credential.boostId) return { state: 'mismatched-id' };

        // A legacy wrapper identifies the certifier by its issuer. A direct Boost
        // identifies its network by the signed URI, not by the signing authority.
        const { entries, incomplete } = await loadTrustedBoostRegistry(trustedBoostRegistryUrl);
        const trusted = inner
            ? getTrustedBoostVerifier(entries, credential.issuer)
            : getTrustedBoostNetwork(entries, boostId);
        return trusted
            ? { state: 'trusted', registry: trusted }
            : { state: incomplete ? 'unavailable' : 'unlisted' };
    };

    return {
        name: 'VerifyBoost',
        displayName: 'Verify Boost Extension',
        description: 'Adds a check for validating Boost Credentials.',
        methods: {
            checkBoostAuthenticity: (_learnCard, credential) => checkBoostAuthenticity(credential),
            verifyCredential: async (_learnCard, credential, options) => {
                const verificationCheck = await learnCard.invoke.verifyCredential(
                    credential,
                    options
                );
                const hasOuterVerificationErrors = Boolean(verificationCheck.errors?.length);
                const boostCredential = credential?.boostCredential;
                try {
                    // Legacy credentials contain a separately signed inner VC. New
                    // credentials are the issuer-signed VC itself with boostId metadata.
                    const boostId = boostCredential?.boostId ?? credential?.boostId;
                    if (
                        boostCredential ||
                        credential?.boostId ||
                        credential?.type?.includes('BoostCredential')
                    ) {
                        const verifyBoostCredential = boostCredential
                            ? await learnCard.invoke.verifyCredential(boostCredential)
                            : verificationCheck;
                        const boostCredentialErrors = boostCredential
                            ? (verifyBoostCredential.errors ?? [])
                            : [];
                        if (boostCredential && verifyBoostCredential.status?.length) {
                            verificationCheck.status = [
                                ...(verificationCheck.status ?? []),
                                ...verifyBoostCredential.status,
                            ];
                        }

                        if (!boostId) {
                            verificationCheck.warnings.push(MISSING_BOOST_ID_WARNING);
                        }

                        if (boostCredentialErrors.length > 0) {
                            if (
                                boostCredentialErrors.some(error =>
                                    /revoked|suspend|status/i.test(error)
                                )
                            ) {
                                verificationCheck.checks = verificationCheck.checks.filter(
                                    check => check !== 'status'
                                );
                            }

                            verificationCheck.errors = [
                                ...boostCredentialErrors,
                                ...(verificationCheck.errors || []),
                                'Boost Credential could not be verified.',
                            ];
                        } else if (hasOuterVerificationErrors) {
                            verificationCheck.warnings.push(
                                'Boost Authenticity could not be verified: Credential verification failed.'
                            );
                        } else if (boostId) {
                            const authenticity = await checkBoostAuthenticity(credential);
                            if (authenticity?.state === 'mismatched-id') {
                                verificationCheck.errors.push(
                                    'Boost Authenticity could not be verified: Boost ID metadata is mismatched.'
                                );
                            } else if (authenticity?.state === 'trusted') {
                                verificationCheck.checks.push(
                                    `Boost is Authentic. Verified by ${authenticity.registry.id}.`
                                );
                            } else if (
                                authenticity?.state === 'unlisted' ||
                                authenticity?.state === 'unavailable'
                            ) {
                                verificationCheck.warnings.push(
                                    boostCredential
                                        ? `Boost Authenticity could not be verified. Issuer is outside of trust network: ${getIssuerDID(
                                              credential.issuer
                                          )}`
                                        : `Boost Authenticity could not be verified. Boost ID does not identify a trusted network: ${boostId}`
                                );
                            }
                        }
                    }
                } catch {
                    verificationCheck.errors.push('Boost authenticity could not be verified.');
                }
                return verificationCheck;
            },
        },
    };
};
