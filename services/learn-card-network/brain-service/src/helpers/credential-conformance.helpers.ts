/**
 * Non-blocking conformance lint for credentials sent over the network.
 *
 * When an issuer sends a plaintext CLR (`ClrCredential`) or Open Badge
 * (`AchievementCredential` / `OpenBadgeCredential`), a cheap structural check flags data
 * problems that make wallets refuse or mis-show it (a start date in the future, a subject
 * that is not the recipient, unsigned nested records, contexts wallets do not bundle...).
 * It never verifies signatures, never fetches anything, and never blocks or alters a send:
 * {@link runSendConformanceLint} swallows every failure. The result is one structured log
 * line with the sender profile ID (an issuing organization), the credential type, and the
 * codes with counts. It never includes the recipient, the credential URI or any content.
 */

/** What each code means is documented for partners in docs/apps/learn-card-app/transcript-request.md. */
export const CONFORMANCE_CODES = [
    'valid_from_in_future',
    'valid_until_past',
    'subject_id_missing',
    'subject_id_not_recipient',
    'proof_missing',
    'issuer_missing',
    'context_unrecognized',
    'nested_proof_missing',
    'type_missing_clr_or_ob',
] as const;
export type ConformanceCode = (typeof CONFORMANCE_CODES)[number];

/**
 * - `clean`: linted, no codes.
 * - `issues`: linted, at least one code.
 * - `incomplete`: traversal omitted nested records; codes only cover inspected records.
 * - `encrypted_skipped`: a JWE; its content cannot be read.
 * - `lint_failed`: the lint itself threw; the send was unaffected.
 */
export type ConformanceOutcome =
    'clean' | 'issues' | 'incomplete' | 'encrypted_skipped' | 'lint_failed';

export type ConformanceCredentialType =
    'ClrCredential' | 'AchievementCredential' | 'OpenBadgeCredential' | 'unknown';

export type ConformanceReport = {
    outcome: Exclude<ConformanceOutcome, 'lint_failed'>;
    credentialType?: ConformanceCredentialType;
    codes: ConformanceCode[];
    /** How many credentials (outer plus nested) or entries each code was found on. */
    counts: Partial<Record<ConformanceCode, number>>;
    nestedCredentialCount: number;
};

/**
 * Remote JSON-LD contexts the network and wallets bundle, so they resolve without a fetch.
 * Mirrors the static `context_loader` in
 * `packages/plugins/didkit-plugin-node/native/src/lib.rs` (the source of truth), limited to
 * contexts a credential can reasonably carry. A context outside this set needs a network
 * fetch, which strict verifiers refuse, so verification of the credential can fail.
 */
export const BUNDLED_CREDENTIAL_CONTEXTS: ReadonlySet<string> = new Set([
    'https://www.w3.org/2018/credentials/v1',
    'https://w3.org/2018/credentials/v1',
    'https://www.w3.org/ns/credentials/v2',
    'https://www.w3.org/2018/credentials/examples/v1',
    'https://www.w3.org/ns/credentials/examples/v2',
    'https://www.w3.org/ns/odrl.jsonld',
    'https://schema.org/',
    'https://w3id.org/security/v1',
    'https://w3id.org/security/v2',
    'https://w3id.org/security/suites/secp256k1recovery-2020/v2',
    'https://w3c-ccg.github.io/lds-jws2020/contexts/lds-jws2020-v1.json',
    'https://w3id.org/security/suites/jws-2020/v1',
    'https://w3id.org/security/suites/ed25519-2020/v1',
    'https://w3id.org/security/multikey/v1',
    'https://w3id.org/security/data-integrity/v1',
    'https://w3id.org/security/data-integrity/v2',
    'https://w3id.org/security/suites/blockchain-2021/v1',
    'https://w3id.org/security/bbs/v1',
    'https://w3id.org/vc-revocation-list-2020/v1',
    'https://w3id.org/vc/status-list/2021/v1',
    'https://w3id.org/vc/status-list/v1',
    'https://w3c-ccg.github.io/vc-ed/plugfest-1-2022/jff-vc-edu-plugfest-1-context.json',
    'https://openbadgespec.org/v2/context.json',
    'https://purl.imsglobal.org/spec/ob/v3p0/context.json',
    'https://imsglobal.github.io/openbadges-specification/context.json',
    'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.1.json',
    'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.2.json',
    'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
    'https://purl.imsglobal.org/spec/ob/v3p0/extensions.json',
    'https://purl.imsglobal.org/spec/clr/v2p0/context.json',
    'https://ctx.learncard.com/boosts/1.0.0.json',
    'https://ctx.learncard.com/boosts/1.0.1.json',
    'https://ctx.learncard.com/boosts/1.0.2.json',
    'https://ctx.learncard.com/boosts/1.0.3.json',
    'https://ctx.learncard.com/boostIDs/1.0.0.json',
    'https://ctx.learncard.com/delegates/1.0.0.json',
    'https://ctx.learncard.com/qa/1.0.0.json',
]);

/** CLR and Open Badges context prefixes: a credential carrying one is meant to be CLR/OB. */
const CLR_OB_CONTEXT_PREFIXES = [
    'https://purl.imsglobal.org/spec/clr/',
    'https://purl.imsglobal.org/spec/ob/',
    'https://imsglobal.github.io/openbadges-specification/',
];

/** Allowance for clock differences between the issuer and the network. */
export const CONFORMANCE_CLOCK_SKEW_MS = 5 * 60_000;
/** Bounds on nested-credential traversal, so a hostile payload stays cheap to lint. */
const MAX_NESTED_DEPTH = 4;
const MAX_NESTED_CREDENTIALS = 500;

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
    value !== null && typeof value === 'object' && !Array.isArray(value);

const asArray = (value: unknown): unknown[] =>
    Array.isArray(value) ? value : value === undefined ? [] : [value];

const typesOf = (credential: JsonObject): string[] =>
    asArray(credential.type).filter((type): type is string => typeof type === 'string');

const stringContextsOf = (credential: JsonObject): string[] =>
    asArray(credential['@context']).filter(
        (context): context is string => typeof context === 'string'
    );

/** A compact JWE (`a.b.c.d.e`) or a JSON JWE (`protected` + `ciphertext`). */
export const isEncryptedCredential = (credential: unknown): boolean => {
    if (typeof credential === 'string') return credential.split('.').length === 5;
    return isObject(credential) && 'ciphertext' in credential && 'protected' in credential;
};

const lintedTypeOf = (credential: JsonObject): ConformanceCredentialType | undefined => {
    const types = typesOf(credential);
    if (types.includes('ClrCredential')) return 'ClrCredential';
    if (types.includes('AchievementCredential')) return 'AchievementCredential';
    if (types.includes('OpenBadgeCredential')) return 'OpenBadgeCredential';
    return undefined;
};

const hasClrOrObContext = (credential: JsonObject): boolean =>
    stringContextsOf(credential).some(context =>
        CLR_OB_CONTEXT_PREFIXES.some(prefix => context.startsWith(prefix))
    );

const dateMs = (value: unknown): number | undefined => {
    if (typeof value !== 'string') return undefined;
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? undefined : ms;
};

/** No usable proof: absent, `null`, or an empty proof set all count as unsigned. */
const isUnsigned = (credential: JsonObject): boolean =>
    credential.proof == null || (Array.isArray(credential.proof) && credential.proof.length === 0);

const subjectsOf = (credential: JsonObject): JsonObject[] =>
    asArray(credential.credentialSubject).filter(isObject);

/** Nested credentials embedded in a CLR's subject (`credentialSubject.verifiableCredential`). */
function* nestedCredentialsOf(credential: JsonObject): Generator<JsonObject> {
    for (const subject of asArray(credential.credentialSubject)) {
        if (!isObject(subject)) continue;
        for (const nested of asArray(subject.verifiableCredential)) {
            // Compact JWT credentials are not inspected.
            if (isObject(nested)) yield nested;
        }
    }
}

const issuerIdOf = (credential: JsonObject): string | undefined => {
    const issuer = credential.issuer;
    if (typeof issuer === 'string') return issuer || undefined;
    return isObject(issuer) && typeof issuer.id === 'string' && issuer.id ? issuer.id : undefined;
};

/**
 * Structural conformance codes for one credential, or `undefined` when it is not a CLR or
 * Open Badge (nothing to lint). Pure and synchronous; never fetches or verifies.
 *
 * @param recipientDids DIDs that identify the recipient (their network did:web, and the
 * profile's own DID when it differs); the outer subject ID must be one of them.
 */
export const lintCredentialConformance = (
    credential: unknown,
    { recipientDids, now = Date.now() }: { recipientDids: string[]; now?: number }
): ConformanceReport | undefined => {
    if (isEncryptedCredential(credential)) {
        return { outcome: 'encrypted_skipped', codes: [], counts: {}, nestedCredentialCount: 0 };
    }
    if (!isObject(credential)) return undefined;

    const lintedType = lintedTypeOf(credential);
    if (!lintedType && !hasClrOrObContext(credential)) return undefined;

    const counts: Partial<Record<ConformanceCode, number>> = {};
    const add = (code: ConformanceCode, count = 1): void => {
        if (count > 0) counts[code] = (counts[code] ?? 0) + count;
    };

    if (!lintedType) add('type_missing_clr_or_ob');

    // Outer-only checks: who it is for, who issued it, and whether it is signed.
    const [subject] = subjectsOf(credential);
    const subjectId = typeof subject?.id === 'string' && subject.id ? subject.id : undefined;
    if (!subjectId) add('subject_id_missing');
    else if (!recipientDids.includes(subjectId)) add('subject_id_not_recipient');
    if (!issuerIdOf(credential)) add('issuer_missing');
    if (isUnsigned(credential)) add('proof_missing');

    // Checks on the outer credential and every nested one, within bounds.
    let nestedCredentialCount = 0;
    let incomplete = false;
    const visit = (current: JsonObject, depth: number): void => {
        const validFrom = dateMs(current.validFrom ?? current.issuanceDate);
        if (validFrom !== undefined && validFrom > now + CONFORMANCE_CLOCK_SKEW_MS) {
            add('valid_from_in_future');
        }
        const validUntil = dateMs(current.validUntil ?? current.expirationDate);
        if (validUntil !== undefined && validUntil < now - CONFORMANCE_CLOCK_SKEW_MS) {
            add('valid_until_past');
        }
        add(
            'context_unrecognized',
            stringContextsOf(current).filter(context => !BUNDLED_CREDENTIAL_CONTEXTS.has(context))
                .length
        );
        if (depth > 0 && isUnsigned(current)) add('nested_proof_missing');
        for (const nested of nestedCredentialsOf(current)) {
            // Mark only when an actual credential is skipped, not merely when a
            // leaf sits at the depth limit or the last record meets the size limit.
            if (depth >= MAX_NESTED_DEPTH || nestedCredentialCount >= MAX_NESTED_CREDENTIALS) {
                incomplete = true;
                return;
            }
            nestedCredentialCount += 1;
            visit(nested, depth + 1);
        }
    };
    visit(credential, 0);

    const codes = CONFORMANCE_CODES.filter(code => counts[code] !== undefined);
    return {
        outcome: incomplete ? 'incomplete' : codes.length > 0 ? 'issues' : 'clean',
        credentialType: lintedType ?? 'unknown',
        codes,
        counts,
        nestedCredentialCount,
    };
};

/** The structured log line; every field is safe to log (no recipient, URI or content). */
export type ConformanceLogEvent = {
    type: 'CREDENTIAL_CONFORMANCE';
    route: string;
    senderProfileId: string;
    outcome: ConformanceOutcome;
    credentialType?: ConformanceCredentialType;
    codes: ConformanceCode[];
    counts: Partial<Record<ConformanceCode, number>>;
    nestedCredentialCount: number;
    /** For `lint_failed`: the error's class name only, never its message. */
    errorName?: string;
};

const defaultLog = (event: ConformanceLogEvent): void => {
    // One JSON line, like the JSON tracing provider, so log ingestion can count codes.
    // eslint-disable-next-line no-console
    console.info(JSON.stringify(event));
};

/**
 * Lints a credential that was just sent and logs the result. Call it after the send has
 * succeeded and its response is decided. It is synchronous and bounded (structural checks
 * only), and it never throws: a lint failure is logged as `lint_failed` and swallowed, so
 * it can never block, delay meaningfully or change a send. Credentials that are neither CLR
 * nor Open Badge produce no log line.
 */
export const runSendConformanceLint = ({
    credential,
    senderProfileId,
    recipientDids,
    route,
    now,
    log = defaultLog,
}: {
    credential: unknown;
    senderProfileId: string;
    recipientDids: Array<string | undefined>;
    route: string;
    now?: number;
    log?: (event: ConformanceLogEvent) => void;
}): void => {
    let event: ConformanceLogEvent | undefined;
    try {
        const report = lintCredentialConformance(credential, {
            recipientDids: recipientDids.filter((did): did is string => Boolean(did)),
            now,
        });
        if (!report) return;
        event = { type: 'CREDENTIAL_CONFORMANCE', route, senderProfileId, ...report };
    } catch (error) {
        event = {
            type: 'CREDENTIAL_CONFORMANCE',
            route,
            senderProfileId,
            outcome: 'lint_failed',
            codes: [],
            counts: {},
            nestedCredentialCount: 0,
            errorName: error instanceof Error ? error.name : typeof error,
        };
    }
    try {
        log(event);
    } catch {
        // Logging must never affect a send either.
    }
};
