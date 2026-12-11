import { getClient, Client } from '@learncard/lca-api-client';
import { LearnCard } from '@learncard/core';
import pbkdf2Hmac from 'pbkdf2-hmac';

import { ThemeEnum } from './types';

import {
    LCAPluginDependentMethods,
    LCAPlugin,
    LCAEncryptionKeyCache,
    LCAPluginOptions,
} from './types';
import { JWKWithPrivateKey } from '@learncard/types';
import { toUint8Array } from 'hex-lite';
export * from './types';

const getNewClient = async (
    url: string,
    learnCard: LearnCard<any, 'id', LCAPluginDependentMethods>,
    extraHeaders?: Record<string, string>
) => {
    return getClient(
        url,
        async (challenge?: string) => {
            const jwt = await learnCard.invoke.getDidAuthVp({ proofFormat: 'jwt', challenge });

            if (typeof jwt !== 'string') throw new Error('Error getting DID-Auth-JWT!');

            return jwt;
        },
        extraHeaders
    );
};

/** The 32-byte key LCA API keeps for this DID, as hex. */
const fetchEncryptionKey = (client: Client): Promise<string> =>
    client.utilities.getEncryptionKey.query();

const toEncryptionJwk = async (
    key: string,
    learnCard: LearnCard<any, 'id', LCAPluginDependentMethods>
): Promise<JWKWithPrivateKey> => learnCard.invoke.generateEd25519KeyFromBytes(toUint8Array(key));

const ENCRYPTION_KEY_HEX = /^[0-9a-f]{64}$/i;

/** The wallet's own did:key, from its seed: known before the profile loads, unlike its did:web. */
const getAccountDidKey = (learnCard: Parameters<typeof toEncryptionJwk>[1]): string | undefined => {
    try {
        return learnCard.invoke.keyToDid('key', learnCard.id.keypair('ed25519'));
    } catch {
        return undefined;
    }
};

/** A cached key for this account and LCA API, or undefined. Any storage failure is a miss. */
const readCachedEncryptionKey = async (
    cache: LCAEncryptionKeyCache | undefined,
    url: string,
    didKey: string | undefined,
    currentDid: string
) => {
    if (!cache || !didKey) return undefined;
    try {
        const entry = await cache.get(url, didKey);
        if (!entry || !ENCRYPTION_KEY_HEX.test(entry.key) || !entry.didWeb.startsWith('did:web:'))
            return undefined;
        // Once the wallet knows its did:web, the entry has to be for that one.
        if (currentDid.startsWith('did:web:') && currentDid !== entry.didWeb) return undefined;
        return entry;
    } catch (error) {
        console.warn('[LCA Plugin] Encryption key cache unavailable', error);
        return undefined;
    }
};

const ensureKeyAgreement = async (
    jwk: JWKWithPrivateKey,
    learnCard: LearnCard<any, 'id', LCAPluginDependentMethods>
) => {
    if (!learnCard.id.did().includes('did:web')) return; // did is not LCN Profile

    const encryptionDid = learnCard.invoke.keyToDid('key', jwk);
    const encryptionDidDoc = await learnCard.invoke.resolveDid(encryptionDid);

    const userDidDoc = await learnCard.invoke.resolveDid(learnCard.id.did());

    if (
        userDidDoc.keyAgreement?.some(keyAgreement => {
            return encryptionDidDoc.keyAgreement?.some(eKeyAgreement => {
                if (typeof eKeyAgreement === 'string' || typeof keyAgreement === 'string')
                    return false;

                return eKeyAgreement.publicKeyBase58 === keyAgreement.publicKeyBase58;
            });
        })
    ) {
        return; // Profile has already added this encryption key
    }

    await learnCard.invoke.addDidMetadata({
        verificationMethod: encryptionDidDoc.verificationMethod,
        keyAgreement: encryptionDidDoc.keyAgreement,
    });
};

/**
 * @group Plugins
 */
export const getLCAPlugin = async (
    initialLearnCard: LearnCard<any, 'id', LCAPluginDependentMethods>,
    url: string,
    useCustomHash = false,
    extraHeaders?: Record<string, string>,
    { encryptionKeyCache, onEncryptionKeyReplaced }: LCAPluginOptions = {}
): Promise<LCAPlugin> => {
    let learnCard = initialLearnCard;
    let oldDid = learnCard.id.did();
    // The network plugin's profile lookup can flip id.did() to the did:web during the awaits
    // below, so decide which wallet this is from the DID it started with.
    const startingDid = oldDid;
    const accountDidKey = getAccountDidKey(initialLearnCard);
    // Wallets for a switched or managed profile start from that did:web with the same seed.
    // Only the account's own wallet, which starts from its did:key, writes the entry.
    const ownsCacheEntry = accountDidKey !== undefined && startingDid === accountDidKey;
    let encryptionJwk: JWKWithPrivateKey;
    /** Hex of the key encryptionJwk came from, the DID it's for, and where it came from. */
    let encryptionKey: { key: string; did: string; from: 'cache' | 'lca' } | undefined;

    // Don't break whole wallet if connection to LCA API can't be made.
    try {
        let client = await getNewClient(url, learnCard, extraHeaders);

        const updateLearnCard = async (
            _learnCard: LearnCard<any, 'id', LCAPluginDependentMethods>
        ) => {
            const newDid = _learnCard.id.did();

            if (oldDid !== newDid) {
                client = await getNewClient(url, _learnCard, extraHeaders);
                oldDid = newDid;
                const key = await fetchEncryptionKey(client);
                encryptionKey = { key, did: newDid, from: 'lca' };
                encryptionJwk = await toEncryptionJwk(key, _learnCard);
                await ensureKeyAgreement(encryptionJwk, _learnCard);
            }

            learnCard = _learnCard;
        };

        // A key cached by an earlier session lets hashing and decryption start before LCA API
        // answers (the profile and sign-in can take seconds on a cold start). The cache is per
        // account did:key and LCA API URL, and LCA API still checks it below every session.
        const cached = await readCachedEncryptionKey(
            encryptionKeyCache,
            url,
            accountDidKey,
            startingDid
        );
        if (cached) {
            encryptionKey = { key: cached.key, did: cached.didWeb, from: 'cache' };
            encryptionJwk = await toEncryptionJwk(cached.key, initialLearnCard);
        }
        /** Startup is over (LCA API answered or failed): reads stop using the cached key alone. */
        let settled = false;
        /** LCA API has confirmed (or replaced) the cached key, so writes can hash with it. */
        let confirmed = !cached;

        /** Fetches the key from LCA API, then saves, replaces or drops the cached entry. */
        const confirmEncryptionKey = async () => {
            const profile = await learnCard.invoke.getProfile();
            if (profile) await updateLearnCard(learnCard);
            // Without a profile, when the DID didn't change, or on a retry, fetch it with the
            // current client.
            if (encryptionKey?.from !== 'lca' || encryptionKey.did !== learnCard.id.did()) {
                const key = await fetchEncryptionKey(client);
                encryptionKey = { key, did: learnCard.id.did(), from: 'lca' };
                encryptionJwk = await toEncryptionJwk(key, learnCard);
            }

            const fetched = encryptionKey;
            confirmed = true;
            if (!encryptionKeyCache || !accountDidKey || fetched?.from !== 'lca') return;
            if (fetched.did === cached?.didWeb && fetched.key === cached.key) return;
            if (!ownsCacheEntry && !cached) return;
            try {
                // Only a profile's key is cached; anything else just drops a stale entry.
                if (ownsCacheEntry && fetched.did.startsWith('did:web:')) {
                    await encryptionKeyCache.set(url, accountDidKey, {
                        didWeb: fetched.did,
                        key: fetched.key,
                    });
                } else if (cached) {
                    await encryptionKeyCache.clear(url, accountDidKey);
                }
            } catch (error) {
                console.warn('[LCA Plugin] Unable to update cached encryption key', error);
            }
            // Hashes made with the old key don't match the index: those reads go again.
            if (cached) onEncryptionKeyReplaced?.();
        };

        const initialized = confirmEncryptionKey()
            .catch(error => {
                // Continue without encryption JWK if initialization fails
                // This allows the plugin methods to still work even if initial setup has issues
                const message = error instanceof Error ? error.message : String(error);
                console.warn(`[LCA Plugin] Initialization warning: ${message}`);
            })
            .finally(() => {
                settled = true;
            });

        let confirmRetry: Promise<void> | undefined;

        /**
         * Writes must not hash with a cached key LCA API never confirmed: if the check at startup
         * failed, try it again here and reject the write when it still fails.
         */
        const awaitVerifiedEncryptionKey = async () => {
            await initialized;
            if (confirmed) return;
            confirmRetry ??= confirmEncryptionKey().finally(() => {
                confirmRetry = undefined;
            });
            await confirmRetry;
        };

        /** Before hashing or decrypting: the cached key until LCA API has checked it. */
        const encryptionKeyReady = async (_learnCard: Parameters<typeof updateLearnCard>[0]) => {
            if (cached && !settled) return;
            await initialized;
            await updateLearnCard(_learnCard);
        };

        return {
            name: 'LearnCard App',
            isOffline: false,
            displayName: 'LearnCard App Plugin',
            description: 'Adds bespoke logic to the LearnCard App.',
            methods: {
                registerDeviceForPushNotifications: async (_learnCard, token) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.notifications.registerDeviceForPushNotifications.mutate({
                        token,
                    });
                },
                unregisterDeviceForPushNotifications: async (_learnCard, token) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.notifications.unregisterDeviceForPushNotifications.mutate({
                        token,
                    });
                },
                getNotifications: async (_learnCard, options, filters) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.notifications.notifications.query({
                        options,
                        filters,
                    }) as any;
                },
                queryNotifications: async (_learnCard, query, options = {}) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.notifications.queryNotifications.query({
                        query,
                        options: {
                            limit: options.limit ?? 20,
                            cursor: options.cursor,
                            sort: options.sort ?? 'REVERSE_CHRONOLOGICAL',
                        },
                    }) as any;
                },
                markAllNotificationsRead: async _learnCard => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.notifications.markAllNotificationsRead.mutate();
                },
                updateNotificationMeta: async (_learnCard, _id, meta) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.notifications.updateNotificationMeta.mutate({
                        _id,
                        meta,
                    });
                },
                createSigningAuthority: async (_learnCard, name, ownerDid) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.signingAuthority.createSigningAuthority.mutate({
                        name,
                        ownerDid,
                    });
                },
                getSigningAuthorities: async _learnCard => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.signingAuthority.signingAuthorities.query();
                },
                authorizeSigningAuthority: async (_learnCard, name, authorization) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.signingAuthority.authorizeSigningAuthority.mutate({
                        name,
                        authorization,
                    });
                },
                resetLCAClient: async _learnCard => {
                    await initialized;
                    client = await getNewClient(url, _learnCard);
                    learnCard = _learnCard;
                },
                generateBoostInfo: async (_learnCard, description, locale) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.ai.generateBoostInfo.query({
                        description,
                        locale,
                    });

                    return {
                        title: result.title,
                        description: result.description,
                        category: result.category,
                        type: result.type,
                        skills: (result as any).skills,
                        narrative: result.narrative ?? '',
                    };
                },
                generateImage: async (_learnCard, prompt) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return (await client.ai.generateImage.query({ prompt })).url;
                },
                generateBoostSkills: async (_learnCard, description: string) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.ai.generateBoostSkills.query({ description });

                    return result;
                },
                generateSkillIcons: async (_learnCard, names: string[]) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.ai.generateSkillIcons.query({ names });

                    return result;
                },
                createPin: async (_learnCard, pin) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.pins.createPin.mutate({ pin });

                    return result;
                },
                hasPin: async (_learnCard, did) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.pins.hasPin.query({ did });

                    return result;
                },
                verifyPin: async (_learnCard, pin, did) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.pins.verifyPin.query({ pin, did });

                    return result;
                },
                updatePin: async (_learnCard, currentPin, newPin) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.pins.updatePin.mutate({ currentPin, newPin });

                    return result;
                },
                generatePinUpdateToken: async _learnCard => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.pins.generatePinUpdateToken.mutate();

                    if (result?.token && result?.tokenExpire) {
                        return {
                            token: result.token,
                            tokenExpire: new Date(result.tokenExpire),
                        };
                    }

                    return null;
                },
                validatePinUpdateToken: async (_learnCard, token) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.pins.validatePinUpdateToken.query({ token });

                    return result;
                },
                updatePinWithToken: async (_learnCard, token, newPin) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.pins.updatePinWithToken.mutate({ token, newPin });

                    return result;
                },
                generateAnalyticsAccessToken: async (_learnCard, payload) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result =
                        await client.analytics.generateAnalyticsAccessToken.mutate(payload);

                    return result;
                },
                decryptDagJwe: async (_learnCard, jwe, jwks = []) => {
                    await encryptionKeyReady(_learnCard);

                    return initialLearnCard.invoke.decryptDagJwe(
                        jwe,
                        encryptionJwk ? [encryptionJwk, ...jwks] : jwks
                    );
                },
                awaitVerifiedEncryptionKey: async () => awaitVerifiedEncryptionKey(),
                hash: async (_learnCard, message, algorithm = 'PBKDF2-HMAC-SHA256') => {
                    await encryptionKeyReady(_learnCard);

                    if (!useCustomHash || algorithm !== 'PBKDF2-HMAC-SHA256' || !encryptionJwk) {
                        return undefined;
                    }

                    const crypto = learnCard.invoke.crypto();

                    const uint8Message = new TextEncoder().encode(message);

                    const pk = encryptionJwk.d;
                    const hmacKey = await pbkdf2Hmac(pk, 'salt', 1000, 32);
                    const cryptoKey = await crypto.subtle.importKey(
                        'raw',
                        hmacKey,
                        { name: 'HMAC', hash: 'SHA-256' },
                        false,
                        ['sign']
                    );

                    const digestBuffer = await crypto.subtle.sign('HMAC', cryptoKey, uint8Message);

                    const digestArray = Array.from(new Uint8Array(digestBuffer));

                    return digestArray
                        .map(byte => (byte as any).toString(16).padStart(2, '0'))
                        .join('');
                },
                getFirebaseUserByEmail: async (_learnCard, email) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.firebase.getFirebaseUserByEmail.query({ email });

                    return result?.userRecord || null;
                },
                authenticateWithKeycloak: async (_learnCard, token) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.firebase.authenticateWithKeycloak.mutate({
                        keycloakToken: token,
                    });

                    return result;
                },
                authenticateWithScoutsSSO: async (_learnCard, username, password) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.firebase.authenticateWithScoutsSSO.mutate({
                        username,
                        password,
                    });

                    return result || null;
                },
                sendLoginVerificationCode: async (_learnCard, email, locale) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.firebase.sendLoginVerificationCode.mutate({
                        email,
                        locale,
                    });

                    return result;
                },
                verifyLoginCode: async (_learnCard, email, code) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.firebase.verifyLoginCode.mutate({ email, code });

                    return result;
                },
                verifyNetworkHandoffToken: async (_learnCard, token) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.firebase.verifyNetworkHandoffToken.mutate({
                        token,
                    });

                    return result;
                },
                classlinkGetAuthorizeUrl: async (_learnCard, args) => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.classlink.getAuthorizeUrl.mutate(args);
                },
                classlinkGetPersonalEmail: async _learnCard => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.classlink.getPersonalEmail.query();
                },
                classlinkStartPersonalEmail: async (_learnCard, args) => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.classlink.startPersonalEmail.mutate(args);
                },
                classlinkVerifyPersonalEmail: async (_learnCard, args) => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.classlink.verifyPersonalEmail.mutate(args);
                },
                classlinkGetAccountContinuity: async _learnCard => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.classlink.getAccountContinuity.query();
                },
                classlinkRemovePersonalEmail: async (_learnCard, args) => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.classlink.removePersonalEmail.mutate(args);
                },
                classlinkReconcilePersonalEmail: async _learnCard => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.classlink.reconcilePersonalEmail.mutate();
                },
                classlinkRecordRecentSignIn: async (_learnCard, args) => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.classlink.recordRecentSignIn.mutate(args);
                },
                classlinkExchangeCode: async (_learnCard, args) => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.classlink.exchangeCode.mutate(args);
                },
                deleteMyClassLinkData: async _learnCard => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.classlink.deleteMyData.mutate();
                },
                classlinkGetConnection: async _learnCard => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.classlink.getConnection.query();
                },
                classlinkConnect: async (_learnCard, args) => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.classlink.connect.mutate(args);
                },
                transcriptsGetStatus: async _learnCard => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.transcripts.getStatus.query();
                },
                transcriptsRequest: async (_learnCard, args) => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.transcripts.request.mutate(args);
                },
                transcriptsMarkReceived: async (_learnCard, args) => {
                    await initialized;
                    await updateLearnCard(_learnCard);
                    return client.transcripts.markReceived.mutate(args);
                },
                getProofOfLoginVp: async (_learnCard, token) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.firebase.getProofOfLoginVp.mutate({ token });

                    return result;
                },
                createPreferences: async (_learnCard, preferences) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.preferences.createPreferences.mutate(preferences);

                    return result;
                },
                getPreferencesForDid: async _learnCard => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.preferences.getPreferencesForDid.query();

                    return result;
                },
                updatePreferences: async (_learnCard, preferences) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.preferences.updatePreferences.mutate(preferences);

                    return result;
                },
                sendEndorsementShareLink: async (
                    _learnCard,
                    email,
                    shareLink,
                    issuer,
                    credential,
                    message
                ) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    const result = await client.credentials.sendEndorsementShareLink.mutate({
                        email,
                        shareLink,
                        issuer,
                        credential,
                        message,
                    });

                    return result;
                },

                // SSS Key Management Methods
                getAuthShare: async (_learnCard, authToken, providerType) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.keys.getAuthShare.mutate({ authToken, providerType });
                },

                storeAuthShare: async (
                    _learnCard,
                    authToken,
                    providerType,
                    authShare,
                    primaryDid,
                    securityLevel
                ) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.keys.storeAuthShare.mutate({
                        authToken,
                        providerType,
                        authShare,
                        primaryDid,
                        securityLevel,
                    });
                },

                addRecoveryMethod: async (
                    _learnCard,
                    authToken,
                    providerType,
                    type,
                    encryptedShare,
                    credentialId
                ) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.keys.addRecoveryMethod.mutate({
                        authToken,
                        providerType,
                        type,
                        encryptedShare,
                        credentialId,
                    });
                },

                getRecoveryShare: async (
                    _learnCard,
                    authToken,
                    providerType,
                    type,
                    credentialId
                ) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.keys.getRecoveryShare.query({
                        authToken,
                        providerType,
                        type,
                        credentialId,
                    });
                },

                markMigrated: async (_learnCard, authToken, providerType) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.keys.markMigrated.mutate({ authToken, providerType });
                },

                deleteUserKey: async (_learnCard, authToken, providerType, challenge) => {
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return client.keys.deleteUserKey.mutate({ authToken, providerType, challenge });
                },
            },
        };
    } catch (e) {
        console.error(
            'Unable to initialize LCA API Connection. Starting plugin in offline mode...',
            e
        );
        return {
            name: 'LearnCard App',
            isOffline: true,
            displayName: 'LearnCard App Plugin (Offline)',
            description: 'Adds bespoke logic to the LearnCard App. (Unable to connect to LCA API)',
            methods: {
                registerDeviceForPushNotifications: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                unregisterDeviceForPushNotifications: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                getNotifications: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                queryNotifications: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                markAllNotificationsRead: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                updateNotificationMeta: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                createSigningAuthority: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                getSigningAuthorities: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                authorizeSigningAuthority: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                resetLCAClient: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                },
                generateBoostInfo: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return {
                        title: '',
                        description: '',
                        category: '',
                        type: '',
                        skills: [],
                        narrative: '',
                    };
                },
                generateImage: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return '';
                },
                generateBoostSkills: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return [];
                },
                generateSkillIcons: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return {};
                },
                createPin: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                hasPin: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                verifyPin: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                updatePin: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                generatePinUpdateToken: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return null;
                },
                validatePinUpdateToken: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                updatePinWithToken: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                generateAnalyticsAccessToken: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return null;
                },
                decryptDagJwe: async (_learnCard, jwe, jwks = []) =>
                    initialLearnCard.invoke.decryptDagJwe(jwe, jwks),
                hash: async () => undefined,
                awaitVerifiedEncryptionKey: async () => undefined,

                getFirebaseUserByEmail: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return null;
                },

                authenticateWithKeycloak: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return { firebaseToken: '' };
                },
                authenticateWithScoutsSSO: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return null;
                },
                sendLoginVerificationCode: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return { success: false, message: '' };
                },
                verifyLoginCode: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return { success: false, message: '' };
                },
                verifyNetworkHandoffToken: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return { success: false, message: '' };
                },
                classlinkGetAuthorizeUrl: async () => {
                    throw new Error('Unable to connect to LCA API.');
                },
                classlinkGetPersonalEmail: async () => {
                    throw new Error('Unable to connect to LCA API.');
                },
                classlinkStartPersonalEmail: async () => {
                    throw new Error('Unable to connect to LCA API.');
                },
                classlinkVerifyPersonalEmail: async () => {
                    throw new Error('Unable to connect to LCA API.');
                },
                classlinkGetAccountContinuity: async () => {
                    throw new Error('Unable to connect to LCA API.');
                },
                classlinkRemovePersonalEmail: async () => {
                    throw new Error('Unable to connect to LCA API.');
                },
                classlinkReconcilePersonalEmail: async () => {
                    throw new Error('Unable to connect to LCA API.');
                },
                classlinkRecordRecentSignIn: async () => {
                    throw new Error('Unable to connect to LCA API.');
                },
                classlinkExchangeCode: async () => {
                    throw new Error('Unable to connect to LCA API.');
                },
                classlinkGetConnection: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return {
                        available: false,
                        canConnect: false,
                        connected: false,
                        isStudent: false,
                    };
                },
                classlinkConnect: async () => {
                    throw new Error('Unable to connect to LCA API.');
                },
                transcriptsGetStatus: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return { eligible: false, stateDisplayName: '' };
                },
                transcriptsRequest: async () => {
                    throw new Error('Unable to connect to LCA API.');
                },
                transcriptsMarkReceived: async () => {
                    throw new Error('Unable to connect to LCA API.');
                },
                getProofOfLoginVp: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return { success: false, error: 'Offline' };
                },
                createPreferences: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                updatePreferences: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },
                getPreferencesForDid: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return { theme: ThemeEnum.Colorful };
                },
                sendEndorsementShareLink: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return false;
                },

                // SSS Key Management Methods (Offline)
                getAuthShare: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return null;
                },
                storeAuthShare: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return { success: false };
                },
                addRecoveryMethod: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return { success: false };
                },
                getRecoveryShare: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return null;
                },
                markMigrated: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return { success: false };
                },
                deleteUserKey: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return { success: false };
                },
                deleteMyClassLinkData: async () => {
                    console.error('Unable to connect to LCA API. Plugin must be re-added.');
                    return { deleted: 0 };
                },
            },
        };
    }
};
