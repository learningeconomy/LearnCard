import init, {
    InitInput,
    generateEd25519KeyFromBytes,
    generateSecp256k1KeyFromBytes,
    deriveXWingKeyFromBytes,
    deriveXWingKeyFromJwk,
    keyToDID,
    keyToVerificationMethod,
    didToVerificationMethod,
    issueCredential,
    verifyCredential,
    issuePresentation,
    verifyPresentation,
    contextLoader,
    resolveDID,
    didResolver,
    createJwe,
    createJweExact,
    createJweForKeys,
    decryptJwe,
    createDagJwe,
    createDagJweExact,
    createDagJweForKeys,
    decryptDagJwe,
    clearCache,
} from './didkit/index';
import { getDocumentMap } from './helpers';
import {
    clearDidWebDocumentFetchCache,
    installDidWebDocumentFetchCache,
    invalidateDidWebDocument,
} from './didWebDocumentCache';

import { DIDKitPlugin, DidMethod } from './types';

/**
 * Starts (or joins) the single DIDKit WASM init without building a plugin. Hosts can call it
 * early so the first wallet build finds DIDKit warm. A rejection is safe to ignore: the next
 * `initDidKit` / `getDidKitPlugin` call retries.
 *
 * @group Plugins
 */
export const initDidKit = (input?: InitInput | Promise<InitInput>): Promise<void> => init(input);

/**
 * @group Plugins
 */
export const getDidKitPlugin = async (
    input?: InitInput | Promise<InitInput>,
    allowRemoteContexts = false
): Promise<DIDKitPlugin> => {
    // Deduplicate concurrent did:web document GETs (verify/resolve stampede) before WASM boots.
    // Generic SDK default (10s). App wallet boot raises TTL via installWalletDidWebDocumentFetchCache.
    installDidWebDocumentFetchCache();
    await init(input);

    const memoizedDids: Partial<Record<DidMethod, string>> = {};

    return {
        name: 'DIDKit',
        displayName: 'DIDKit',
        description:
            'Provides an interface to DIDKit, which allows for the generation of key material, as well as signing and verifying credentials and presentations',
        context: {
            resolveStaticDocument: async (_learnCard, url) => {
                // The WASM loader only accepts string URLs; anything else traps (LC-2380)
                if (typeof url !== 'string') return undefined;

                try {
                    return JSON.parse((await contextLoader(url)) ?? '') || undefined;
                } catch (error) {
                    _learnCard.debug?.(error);

                    return undefined;
                }
            },
        },
        methods: {
            generateEd25519KeyFromBytes: (_learnCard, bytes) =>
                JSON.parse(generateEd25519KeyFromBytes(bytes)),

            /**
             * Hazmat: uses `bytes` directly as the raw secp256k1 scalar. Do not pass a LearnCard
             * seed; use `learnCard.id.keypair('secp256k1')` or `deriveSecp256k1KeyBytesFromSeed`.
             */
            generateSecp256k1KeyFromBytes: (_learnCard, bytes) =>
                JSON.parse(generateSecp256k1KeyFromBytes(bytes)),

            deriveXWingKeyFromBytes: (_learnCard, bytes) =>
                JSON.parse(deriveXWingKeyFromBytes(bytes)),

            deriveXWingKeyFromJwk: (_learnCard, keypair) =>
                JSON.parse(deriveXWingKeyFromJwk(JSON.stringify(keypair))),

            keyToDid: (_learnCard, type, keypair) => {
                return keyToDID(type, JSON.stringify(keypair));
            },

            keyToVerificationMethod: async (_learnCard, type, keypair) =>
                keyToVerificationMethod(type, JSON.stringify(keypair)),

            didToVerificationMethod: async (_learnCard, did) => didToVerificationMethod(did),

            issueCredential: async (_learnCard, credential, options, keypair) => {
                return JSON.parse(
                    await issueCredential(
                        JSON.stringify(credential),
                        JSON.stringify(options),
                        JSON.stringify(keypair),
                        JSON.stringify(
                            await getDocumentMap(_learnCard, credential, allowRemoteContexts)
                        )
                    )
                );
            },

            verifyCredential: async (_learnCard, credential, options = {}) => {
                return JSON.parse(
                    await verifyCredential(
                        JSON.stringify(credential),
                        JSON.stringify(options),
                        JSON.stringify(
                            await getDocumentMap(_learnCard, credential, allowRemoteContexts)
                        )
                    )
                );
            },

            issuePresentation: async (_learnCard, presentation, options, keypair) => {
                const isJwt = options.proofFormat === 'jwt';

                const result = await issuePresentation(
                    JSON.stringify(presentation),
                    JSON.stringify(options),
                    JSON.stringify(keypair),
                    JSON.stringify(
                        await getDocumentMap(_learnCard, presentation, allowRemoteContexts)
                    )
                );

                return isJwt ? result : JSON.parse(result);
            },

            verifyPresentation: async (_learnCard, presentation, options = {}) => {
                const isJwt = typeof presentation === 'string';

                return JSON.parse(
                    await verifyPresentation(
                        isJwt ? presentation : JSON.stringify(presentation),
                        JSON.stringify(options),
                        isJwt
                            ? '{}'
                            : JSON.stringify(
                                  await getDocumentMap(
                                      _learnCard,
                                      presentation,
                                      allowRemoteContexts
                                  )
                              )
                    )
                );
            },

            contextLoader: async (_learnCard, url) => {
                if (typeof url !== 'string') return undefined;

                try {
                    return JSON.parse((await contextLoader(url)) ?? '') || undefined;
                } catch (error) {
                    _learnCard.debug?.(error);

                    return undefined;
                }
            },

            resolveDid: async (_learnCard, did, inputMetadata = {}) => {
                if (inputMetadata.noCache) invalidateDidWebDocument(did);
                return JSON.parse(await resolveDID(did, JSON.stringify(inputMetadata)));
            },

            didResolver: async (_learnCard, did, inputMetadata = {}) => {
                if (inputMetadata.noCache) invalidateDidWebDocument(did);
                return JSON.parse(await didResolver(did, JSON.stringify(inputMetadata)));
            },

            createJwe: async (_learnCard, cleartext, recipients) =>
                JSON.parse(await createJwe(cleartext, recipients)),

            createJweExact: async (_learnCard, cleartext, recipients) =>
                JSON.parse(await createJweExact(cleartext, recipients)),

            createJweForKeys: async (
                _learnCard,
                cleartext,
                recipientKeys,
                recipientDids = [],
                exact = true
            ) =>
                JSON.parse(
                    await createJweForKeys(
                        cleartext,
                        JSON.stringify(recipientKeys),
                        recipientDids,
                        exact
                    )
                ),

            decryptJwe: async (_learnCard, jwe, jwks) =>
                decryptJwe(
                    JSON.stringify(jwe),
                    jwks.map(jwk => JSON.stringify(jwk))
                ),

            createDagJwe: async (_learnCard, cleartext, recipients) =>
                JSON.parse(await createDagJwe(cleartext as any, recipients)),

            createDagJweExact: async (_learnCard, cleartext, recipients) =>
                JSON.parse(await createDagJweExact(cleartext, recipients)),

            createDagJweForKeys: async (
                _learnCard,
                cleartext,
                recipientKeys,
                recipientDids = [],
                exact = true
            ) =>
                JSON.parse(
                    await createDagJweForKeys(
                        cleartext,
                        JSON.stringify(recipientKeys),
                        recipientDids,
                        exact
                    )
                ),

            decryptDagJwe: async (_learnCard, jwe, jwks) => {
                // Didkit is serializing numbers as BigInts when crossing the WASM boundary, so we
                // need to convert them back to numbers
                const convertBigIntsToNumbers = (obj: any): any => {
                    if (obj === null || obj === undefined) return obj;

                    // Convert BigInt to Number
                    if (typeof obj === 'bigint') return Number(obj);

                    // Handle arrays
                    if (Array.isArray(obj)) return obj.map(convertBigIntsToNumbers);

                    // Return primitives as-is
                    if (typeof obj !== 'object') return obj;

                    // -- Handle objects --

                    // Quick check if the object has any nested objects that need conversion
                    const hasNestedObjects = Object.values(obj).some(
                        val => typeof val === 'bigint' || (typeof val === 'object' && val !== null)
                    );
                    if (!hasNestedObjects) return obj; // Fast path for simple objects

                    const result: Record<string, any> = {};
                    for (const key in obj) {
                        result[key] = convertBigIntsToNumbers(obj[key]);
                    }
                    return result;
                };

                return convertBigIntsToNumbers(
                    await decryptDagJwe(
                        JSON.stringify(jwe),
                        jwks.map(jwk => JSON.stringify(jwk))
                    )
                );
            },

            clearDidWebCache: async () => {
                clearDidWebDocumentFetchCache();
                await clearCache();
            },
        },
    };
};
