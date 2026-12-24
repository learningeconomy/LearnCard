import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TRPCError } from '@trpc/server';
import { generateLearnCard } from '@learncard/core';
import { getDidKitPlugin, type DIDKitPlugin } from '@learncard/didkit-plugin';
import {
    JWEValidator,
    XWING_JWE_ALG,
    XWING_JWK_CRV,
    type DidDocument,
    type JWE,
    type JweRecipientKey,
    type VC,
    type VerificationMethod,
} from '@learncard/types';
import { base58btc } from 'multiformats/bases/base58';
import { createJWE, x25519Encrypter, type Encrypter } from 'did-jwt';
import { prepareCleartext } from 'dag-jose-utils';

type DidKitDagJweCard = {
    invoke: {
        createDagJweForKeys?: (
            cleartext: unknown,
            recipientKeys: JweRecipientKey[],
            recipientDids?: string[],
            exact?: boolean
        ) => Promise<JWE>;
    };
};

let cachedDidKitCardPromise: Promise<DidKitDagJweCard> | null = null;

const resolveDidKitWasmPath = (): string => {
    const colocated = join(__dirname, 'didkit_wasm_bg.wasm');

    if (existsSync(colocated)) return colocated;

    try {
        return require.resolve('@learncard/didkit-plugin/dist/didkit/didkit_wasm_bg.wasm');
    } catch {
        return require.resolve('@learncard/didkit-plugin/dist/didkit_wasm_bg.wasm');
    }
};

const getDidKitCard = async (): Promise<DidKitDagJweCard> => {
    if (cachedDidKitCardPromise) return cachedDidKitCardPromise;

    cachedDidKitCardPromise = (async () => {
        try {
            const nativeModule = await import('@learncard/didkit-plugin-node');
            const factory = (nativeModule as { getDidKitPlugin?: () => Promise<DIDKitPlugin> })
                .getDidKitPlugin;

            if (typeof factory === 'function') {
                const plugin = await factory();

                return (await generateLearnCard<[DIDKitPlugin]>({
                    plugins: [plugin],
                })) as unknown as DidKitDagJweCard;
            }
        } catch {
            // Fall through to DIDKit WASM when native addon is unavailable.
        }

        const plugin = await getDidKitPlugin(await readFile(resolveDidKitWasmPath()));

        return (await generateLearnCard<[DIDKitPlugin]>({
            plugins: [plugin],
        })) as unknown as DidKitDagJweCard;
    })();

    return cachedDidKitCardPromise;
};

type KeyMethod = Exclude<VerificationMethod, string>;

export type RecipientEncrypter = Encrypter & {
    readonly recipientKey?: JweRecipientKey;
};

const XWING_PUBLIC_KEY_BYTES = 1216;

let x25519FallbackCount = 0;

export const getRecipientEncryptionX25519FallbackCount = (): number => x25519FallbackCount;

export const resetRecipientEncryptionX25519FallbackCount = (): void => {
    x25519FallbackCount = 0;
};

const absoluteKeyId = (id: string, did: string): string => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(id)) return id;
    if (id.startsWith('#') || id.startsWith('?')) return `${did}${id}`;

    const path = new URL(id, 'https://did.invalid/');

    return `${did}${path.pathname}${path.search}${path.hash}`;
};

const getXWingPublicKey = (method: KeyMethod, kid: string): JweRecipientKey | undefined => {
    try {
        const jwk = method.publicKeyJwk;

        if (!jwk || jwk.kty !== 'OKP' || jwk.crv !== XWING_JWK_CRV || typeof jwk.x !== 'string') {
            return undefined;
        }

        if (!/^[A-Za-z0-9_-]+$/.test(jwk.x)) return undefined;

        const bytes = Buffer.from(jwk.x, 'base64url');

        if (bytes.length !== XWING_PUBLIC_KEY_BYTES) return undefined;

        return {
            kid,
            jwk: { kty: 'OKP', crv: XWING_JWK_CRV, x: jwk.x },
        };
    } catch {
        return undefined;
    }
};

const getX25519Bytes = (method: KeyMethod): Uint8Array | undefined => {
    try {
        if (method.publicKeyJwk) {
            const jwk = method.publicKeyJwk;

            if (jwk.kty !== 'OKP' || jwk.crv !== 'X25519' || typeof jwk.x !== 'string') return;
            if (!/^[A-Za-z0-9_-]+$/.test(jwk.x)) return;

            const bytes = Buffer.from(jwk.x, 'base64url');

            if (bytes.length === 32) return Uint8Array.from(bytes);
        } else if (method.publicKeyMultibase) {
            const bytes = base58btc.decode(method.publicKeyMultibase);

            if (bytes.length === 34 && bytes[0] === 0xec && bytes[1] === 0x01) {
                return bytes.slice(2);
            }
        } else if (method.publicKeyBase58 && method.type === 'X25519KeyAgreementKey2019') {
            const bytes = base58btc.baseDecode(method.publicKeyBase58);

            if (bytes.length === 32) return bytes.slice();
        }
    } catch {
        // A malformed/unsupported method must not prevent trying another agreement key.
    }

    return undefined;
};

const makeXWingEncrypter = (recipientKey: JweRecipientKey): RecipientEncrypter => ({
    alg: XWING_JWE_ALG,
    enc: 'XC20P',
    encrypt: async () => {
        throw new Error('X-Wing recipient encryption must run via DIDKit createDagJweForKeys');
    },
    encryptCek: async () => {
        throw new Error('X-Wing recipient encryption must run via DIDKit createDagJweForKeys');
    },
    recipientKey,
});

/**
 * Resolve once, then bind encryption to copies of these exact public keys.
 * Matches Rust DIDKit's per-DID selection rule: if a recipient DID document advertises one or
 * more valid X-Wing key-agreement keys, only those X-Wing keys are selected; otherwise falls
 * back to X25519 key-agreement keys.
 */
export const resolveRecipientEncrypters = async (
    recipients: string[],
    resolveDid: (did: string) => Promise<DidDocument>
): Promise<RecipientEncrypter[]> => {
    const groups = await Promise.all(
        [...new Set(recipients)].map(async did => {
            const doc = await resolveDid(did).catch(() => undefined);
            const xwingEncrypters: RecipientEncrypter[] = [];
            const x25519Encrypters: RecipientEncrypter[] = [];

            for (const agreement of doc?.keyAgreement ?? []) {
                const method =
                    typeof agreement === 'string'
                        ? [...(doc?.verificationMethod ?? []), ...(doc?.publicKey ?? [])].find(
                              (candidate): candidate is KeyMethod =>
                                  typeof candidate !== 'string' &&
                                  absoluteKeyId(candidate.id, doc!.id) ===
                                      absoluteKeyId(agreement, doc!.id)
                          )
                        : agreement;

                if (!method) continue;

                const kid = absoluteKeyId(method.id, doc!.id);
                const xwingKey = getXWingPublicKey(method, kid);

                if (xwingKey) {
                    xwingEncrypters.push(makeXWingEncrypter(xwingKey));
                    continue;
                }

                const x25519Bytes = getX25519Bytes(method);

                if (x25519Bytes) {
                    const encrypter = x25519Encrypter(x25519Bytes, kid) as RecipientEncrypter;

                    x25519Encrypters.push({
                        ...encrypter,
                        recipientKey: {
                            kid,
                            jwk: {
                                kty: 'OKP',
                                crv: 'X25519',
                                x: Buffer.from(x25519Bytes).toString('base64url'),
                            },
                        },
                    });
                }
            }

            if (xwingEncrypters.length > 0) return xwingEncrypters;

            if (x25519Encrypters.length > 0) {
                x25519FallbackCount += 1;
                console.debug(
                    `[pqc] recipient ${did} has no X-Wing keyAgreement; falling back to X25519`
                );

                return x25519Encrypters;
            }

            throw new TRPCError({
                code: 'BAD_REQUEST',
                message: `Recipient has no usable key-agreement key: ${did}`,
            });
        })
    );

    return groups.flat();
};

/**
 * DIDKit-compatible DAG-JWE encryption with no further DID resolution or kid matching.
 * Routes snapshotted keys through DIDKit's single canonical Rust `createDagJweForKeys`
 * implementation so X-Wing and X25519 share one cryptographic implementation (N8).
 */
export const encryptCredentialForRecipients = async (
    credential: VC,
    encrypters: RecipientEncrypter[]
): Promise<JWE> => {
    if (!encrypters.length) throw new Error('Encryption requires at least one recipient key');

    // Every encrypter is bound to one validated key. No recipient may be silently omitted.
    if (encrypters.some(encrypter => typeof encrypter.encryptCek !== 'function')) {
        throw new Error('Encryption did not cover every recipient key');
    }

    const recipientKeys = encrypters
        .map(encrypter => encrypter.recipientKey)
        .filter((key): key is JweRecipientKey => Boolean(key));

    const hasXWingRecipient = encrypters.some(encrypter => encrypter.alg === XWING_JWE_ALG);

    if (recipientKeys.length === encrypters.length) {
        const learnCard = await getDidKitCard();

        if (typeof learnCard.invoke.createDagJweForKeys === 'function') {
            const jwe = await learnCard.invoke.createDagJweForKeys(
                credential,
                recipientKeys,
                [],
                true
            );

            if (jwe.recipients?.length !== encrypters.length) {
                throw new Error('Encryption did not cover every recipient key');
            }

            return JWEValidator.parse(jwe);
        }

        if (hasXWingRecipient) {
            throw new Error(
                'DIDKit createDagJweForKeys is required for X-Wing recipient encryption'
            );
        }
    }

    const jwe = await createJWE(await prepareCleartext(credential), encrypters);

    if (jwe.recipients?.length !== encrypters.length) {
        throw new Error('Encryption did not cover every recipient key');
    }

    return JWEValidator.parse(jwe);
};
