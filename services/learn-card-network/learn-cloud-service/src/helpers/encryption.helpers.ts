import { createHash } from 'node:crypto';

import {
    LEGACY_X25519_JWE_ALG,
    XWING_JWK_CRV,
    countLegacyX25519Recipients,
    hasLegacyX25519Recipient,
    type DidDocument,
    type JWE,
    type JWK,
} from '@learncard/types';
import { canonicalizeCredentialJson } from '@learncard/helpers';

import { isPqcLazyReencryptXWingEnabled, isPqcWriteXWingEnabled } from '@environment';
import { getLearnCard } from '@helpers/learnCard.helpers';
import { isTest } from './test.helpers';

const shouldWriteXWing = (): boolean => isPqcWriteXWingEnabled();

const shouldLazyReencryptXWing = (): boolean => isPqcLazyReencryptXWingEnabled();

const serverXWingKeyCache = new Map<string, { jwk: JWK; thumbprintUrn: string }>();

const computeOkpThumbprintUrn = (jwk: JWK): string => {
    const canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x });
    const digest = createHash('sha256').update(canonical).digest('base64url');

    return `urn:ietf:params:oauth:jwk-thumbprint:sha-256:${digest}`;
};

const getServerXWingPublicKey = (
    learnCard: Awaited<ReturnType<typeof getLearnCard>>
): { jwk: JWK; thumbprintUrn: string } => {
    const keypair = learnCard.id.keypair();
    const cacheKey = `${keypair.crv}:${keypair.x}`;
    const cached = serverXWingKeyCache.get(cacheKey);

    if (cached) return cached;

    const { d: _private, ...publicJwk } = learnCard.invoke.deriveXWingKeyFromJwk(keypair);
    const entry = { jwk: publicJwk, thumbprintUrn: computeOkpThumbprintUrn(publicJwk) };

    serverXWingKeyCache.set(cacheKey, entry);

    return entry;
};

const expandVmId = (docId: string, id: string): string =>
    id.startsWith('#') ? `${docId}${id}` : id;

const isXWingJwk = (jwk: JWK | undefined): boolean =>
    Boolean(jwk && jwk.kty === 'OKP' && jwk.crv === XWING_JWK_CRV && typeof jwk.x === 'string');

const inspectKeyAgreements = (doc: DidDocument): { allIds: Set<string>; hasXWing: boolean } => {
    const allIds = new Set<string>();
    let hasXWing = false;

    const vmById = new Map<string, { publicKeyJwk?: JWK }>();

    for (const vm of doc.verificationMethod ?? []) {
        if (typeof vm === 'object' && vm && typeof vm.id === 'string') {
            vmById.set(expandVmId(doc.id, vm.id), vm);
        }
    }

    for (const entry of doc.keyAgreement ?? []) {
        if (typeof entry === 'string') {
            const fullId = expandVmId(doc.id, entry);

            allIds.add(fullId);

            if (isXWingJwk(vmById.get(fullId)?.publicKeyJwk)) hasXWing = true;
        } else if (entry && typeof entry === 'object' && typeof entry.id === 'string') {
            const fullId = expandVmId(doc.id, entry.id);

            allIds.add(fullId);

            if (isXWingJwk(entry.publicKeyJwk)) hasXWing = true;
        }
    }

    return { allIds, hasXWing };
};

export const encryptObject = async (
    object: any,
    domain: string,
    recipients: string[] = []
): Promise<JWE> => {
    const learnCard = await getLearnCard();

    if (shouldWriteXWing() && typeof learnCard.invoke.createDagJweForKeys === 'function') {
        const { jwk: serverXWingJwk } = getServerXWingPublicKey(learnCard);
        const serverDidKey = learnCard.id.did();
        const serverDidWeb = `did:web:${domain}`;
        const externalRecipients = [
            ...new Set(recipients.filter(did => did !== serverDidKey && did !== serverDidWeb)),
        ];

        return learnCard.invoke.createDagJweForKeys(
            object,
            [{ jwk: serverXWingJwk }],
            externalRecipients,
            externalRecipients.length === 0
        );
    }

    return learnCard.invoke.createDagJwe(object, [
        isTest ? learnCard.id.did() : `did:web:${domain}`,
        ...recipients,
    ]);
};

export const decryptObject = async <Output extends Record<string, any>>(
    jwe: JWE
): Promise<Output> => {
    const learnCard = await getLearnCard();

    return learnCard.invoke.decryptDagJwe(jwe, [learnCard.id.keypair()]);
};

/**
 * Safely re-encrypts a server-decryptable legacy JWE to X-Wing with a fresh CEK and IV.
 *
 * Performs structural and recipient-preservation checks BEFORE decrypting so already-optimal
 * records (e.g. `[server X-Wing thumbprint, user did:key X25519]`) incur zero wasted decrypts
 * and never drop an original recipient whose verification method is absent from its current DID
 * document.
 */
export const tryReencryptServerJwe = async (jwe: JWE, domain: string): Promise<JWE | undefined> => {
    if (!shouldLazyReencryptXWing() || !hasLegacyX25519Recipient(jwe)) return undefined;

    const learnCard = await getLearnCard();

    if (typeof learnCard.invoke.createDagJweForKeys !== 'function') return undefined;

    const serverDidKey = learnCard.id.did();
    const serverDidWeb = `did:web:${domain}`;
    const { jwk: serverXWingJwk, thumbprintUrn: serverThumbprint } =
        getServerXWingPublicKey(learnCard);

    let hasServerRecipient = false;
    let hasLegacyServerRecipient = false;
    const externalKidsByDid = new Map<string, Set<string>>();
    const externalLegacyDids = new Set<string>();

    for (const recipient of jwe.recipients ?? []) {
        const kid = recipient.header.kid;

        if (!kid) return undefined;

        if (kid === serverThumbprint) {
            hasServerRecipient = true;

            if (recipient.header.alg === LEGACY_X25519_JWE_ALG) hasLegacyServerRecipient = true;

            continue;
        }

        if (kid.startsWith('urn:ietf:params:oauth:jwk-thumbprint:')) {
            // Unknown non-server thumbprint recipient cannot be re-targeted safely.
            return undefined;
        }

        const did = kid.split('#')[0];

        if (!did || !did.startsWith('did:')) return undefined;

        if (did === serverDidKey || did === serverDidWeb) {
            hasServerRecipient = true;

            if (recipient.header.alg === LEGACY_X25519_JWE_ALG) hasLegacyServerRecipient = true;

            continue;
        }

        const kids = externalKidsByDid.get(did) ?? new Set<string>();

        kids.add(kid);
        externalKidsByDid.set(did, kids);

        if (recipient.header.alg === LEGACY_X25519_JWE_ALG) externalLegacyDids.add(did);
    }

    if (!hasServerRecipient) return undefined;

    const hasPotentiallyUpgradableExternalDid = [...externalLegacyDids].some(
        did => !did.startsWith('did:key:')
    );

    if (!hasLegacyServerRecipient && !hasPotentiallyUpgradableExternalDid) return undefined;

    // Verify every original external recipient key is still present in its current DID document
    // before decrypting or re-encrypting, so a transient manager/key omission never drops access.
    let hasUpgradedExternalDid = false;

    for (const [did, originalKids] of externalKidsByDid.entries()) {
        let doc: DidDocument | undefined;

        try {
            doc = await learnCard.invoke.resolveDid(did);
        } catch (error) {
            console.warn(`[pqc] Skipping lazy re-encryption: failed to resolve ${did}`, error);

            return undefined;
        }

        if (!doc) return undefined;

        const { allIds, hasXWing } = inspectKeyAgreements(doc);

        for (const originalKid of originalKids) {
            if (!allIds.has(originalKid)) {
                console.warn(
                    `[pqc] Skipping lazy re-encryption: original key ${originalKid} missing from ${did}`
                );

                return undefined;
            }
        }

        if (externalLegacyDids.has(did) && hasXWing) hasUpgradedExternalDid = true;
    }

    if (!hasLegacyServerRecipient && !hasUpgradedExternalDid) return undefined;

    let plaintext: Record<string, unknown>;

    try {
        plaintext = await decryptObject<Record<string, unknown>>(jwe);
    } catch (error) {
        // Server cannot decrypt this record — never re-encrypt on error.
        console.warn('[pqc] Skipping lazy re-encryption: server decrypt failed', error);

        return undefined;
    }

    const externalDids = [...externalKidsByDid.keys()];
    const candidate = await learnCard.invoke.createDagJweForKeys(
        plaintext,
        [{ jwk: serverXWingJwk }],
        externalDids,
        true
    );

    // Confirm every original non-server recipient DID is covered in the candidate.
    const candidateKids = (candidate.recipients ?? [])
        .map(recipient => recipient.header.kid)
        .filter((kid): kid is string => typeof kid === 'string');

    for (const did of externalDids) {
        if (!candidateKids.some(kid => kid === did || kid.startsWith(`${did}#`))) {
            return undefined;
        }
    }

    // Must strictly reduce legacy X25519 wraps so lazy re-encryption always terminates.
    if (countLegacyX25519Recipients(candidate) >= countLegacyX25519Recipients(jwe)) {
        return undefined;
    }

    const verified = await decryptObject<Record<string, unknown>>(candidate);

    if (canonicalizeCredentialJson(verified) !== canonicalizeCredentialJson(plaintext)) {
        throw new Error('LearnCloud X-Wing re-encryption verification failed');
    }

    return candidate;
};
