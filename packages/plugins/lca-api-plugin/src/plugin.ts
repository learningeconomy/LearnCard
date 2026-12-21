import { getClient, Client } from '@learncard/lca-api-client';
import { LearnCard, Plugin } from '@learncard/core';
import pbkdf2Hmac from 'pbkdf2-hmac';

import { ThemeEnum } from './types';

import { LCAPluginDependentMethods, LCAPlugin } from './types';
import { DidDocument, JWKWithPrivateKey, XWING_JWK_CRV, XWING_VM_TYPE } from '@learncard/types';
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

const getEncryptionJwk = async (
    client: Client,
    learnCard: LearnCard<any, 'id', LCAPluginDependentMethods>
): Promise<JWKWithPrivateKey> => {
    const key = await client.utilities.getEncryptionKey.query();
    return learnCard.invoke.generateEd25519KeyFromBytes(toUint8Array(key));
};

const ensureKeyAgreement = async (
    jwk: JWKWithPrivateKey,
    learnCard: LearnCard<Plugin[], 'id', LCAPluginDependentMethods>,
    publishXWingKeyAgreement = false
) => {
    const userDid = learnCard.id.did();

    if (!userDid.includes('did:web')) return; // did is not LCN Profile

    const encryptionDid = learnCard.invoke.keyToDid('key', jwk);
    const encryptionDidDoc = await learnCard.invoke.resolveDid(encryptionDid);
    const userDidDoc = await learnCard.invoke.resolveDid(userDid);
    const existingKA = userDidDoc.keyAgreement ?? [];

    const hasEncryptionX25519 = existingKA.some(keyAgreement =>
        encryptionDidDoc.keyAgreement?.some(eKeyAgreement => {
            if (typeof eKeyAgreement === 'string' || typeof keyAgreement === 'string') return false;

            return eKeyAgreement.publicKeyBase58 === keyAgreement.publicKeyBase58;
        })
    );

    const missingVerificationMethod: NonNullable<DidDocument['verificationMethod']> = [];
    const missingKeyAgreement: NonNullable<DidDocument['keyAgreement']> = [];

    if (!hasEncryptionX25519) {
        missingVerificationMethod.push(...(encryptionDidDoc.verificationMethod ?? []));
        missingKeyAgreement.push(...(encryptionDidDoc.keyAgreement ?? []));
    }

    if (publishXWingKeyAgreement && typeof learnCard.invoke.deriveXWingKeyFromJwk === 'function') {
        const maybeAddXWing = (sourceJwk: JWKWithPrivateKey | undefined, fragment: string) => {
            if (!sourceJwk?.d) return;

            const xwingJwk = learnCard.invoke.deriveXWingKeyFromJwk!(sourceJwk);
            const alreadyPublished = existingKA.some(
                ka =>
                    typeof ka !== 'string' &&
                    ka.publicKeyJwk?.kty === 'OKP' &&
                    ka.publicKeyJwk?.crv === XWING_JWK_CRV &&
                    ka.publicKeyJwk?.x === xwingJwk.x
            );

            if (alreadyPublished) return;

            missingKeyAgreement.push({
                id: `${userDid}#${fragment}`,
                type: XWING_VM_TYPE,
                controller: userDid,
                publicKeyJwk: {
                    kty: 'OKP',
                    crv: XWING_JWK_CRV,
                    x: xwingJwk.x,
                },
            });
        };

        if (typeof learnCard.id.keypair === 'function') {
            maybeAddXWing(learnCard.id.keypair(), 'xwing-owner');
        }

        maybeAddXWing(jwk, 'xwing-lca');
    }

    if (missingVerificationMethod.length === 0 && missingKeyAgreement.length === 0) return;

    await learnCard.invoke.addDidMetadata({
        ...(missingVerificationMethod.length > 0
            ? { verificationMethod: missingVerificationMethod }
            : {}),
        ...(missingKeyAgreement.length > 0 ? { keyAgreement: missingKeyAgreement } : {}),
    });

    await learnCard.invoke.clearDidWebCache?.();
};

/**
 * @group Plugins
 */
export const getLCAPlugin = async (
    initialLearnCard: LearnCard<any, 'id', LCAPluginDependentMethods>,
    url: string,
    useCustomHash = false,
    extraHeaders?: Record<string, string>,
    options: { publishXWingKeyAgreement?: boolean } = {}
): Promise<LCAPlugin> => {
    const publishXWingKeyAgreement = options.publishXWingKeyAgreement ?? false;
    let learnCard = initialLearnCard;
    let oldDid = learnCard.id.did();
    let encryptionJwk: JWKWithPrivateKey;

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
                encryptionJwk = await getEncryptionJwk(client, _learnCard);
                await ensureKeyAgreement(encryptionJwk, _learnCard, publishXWingKeyAgreement);
            }

            learnCard = _learnCard;
        };

        const initialized = learnCard.invoke
            .getProfile()
            .then(async profile => {
                if (profile) await updateLearnCard(learnCard);
                // A profile's did:web already fetched the key in updateLearnCard. Reuse that, and
                // the client it made, rather than signing in again for the same key: every hash
                // (and so every LearnCloud index query) waits on this.
                encryptionJwk ??= await getEncryptionJwk(client, learnCard);
            })
            .catch(error => {
                // Continue without encryption JWK if initialization fails
                // This allows the plugin methods to still work even if initial setup has issues
                const message = error instanceof Error ? error.message : String(error);
                console.warn(`[LCA Plugin] Initialization warning: ${message}`);
            });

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
                    await initialized;
                    await updateLearnCard(_learnCard);

                    return initialLearnCard.invoke.decryptDagJwe(
                        jwe,
                        encryptionJwk ? [encryptionJwk, ...jwks] : jwks
                    );
                },
                hash: async (_learnCard, message, algorithm = 'PBKDF2-HMAC-SHA256') => {
                    await initialized;
                    await updateLearnCard(_learnCard);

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
