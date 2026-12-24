import type { JweRecipientKey, JWKWithPrivateKey } from '@learncard/types';

import type {
    EncryptionPluginType,
    EncryptionDependentLearnCard,
    EncryptionPluginOptions,
} from './types';

export * from './types';

type CallerIdentity = {
    id: {
        did: () => string;
        keypair?: () => JWKWithPrivateKey;
    };
    debug?: (...args: unknown[]) => void;
};

const getSelfXWingPublicKey = (
    learnCard: EncryptionDependentLearnCard,
    caller: CallerIdentity,
    cache: Map<string, JweRecipientKey>
): JweRecipientKey | undefined => {
    const selfDid = caller.id.did();

    if (
        !selfDid.startsWith('did:key:') ||
        typeof caller.id.keypair !== 'function' ||
        typeof learnCard.invoke.deriveXWingKeyFromJwk !== 'function'
    ) {
        return undefined;
    }

    try {
        const keypair = caller.id.keypair();

        if (!keypair?.d) return undefined;

        const cacheKey = `${keypair.crv}:${keypair.x}`;
        const cached = cache.get(cacheKey);

        if (cached) return cached;

        const { d: _private, ...publicJwk } = learnCard.invoke.deriveXWingKeyFromJwk(keypair);
        const recipientKey: JweRecipientKey = { jwk: publicJwk };

        cache.set(cacheKey, recipientKey);

        return recipientKey;
    } catch (error) {
        caller.debug?.('[pqc] Failed to derive self X-Wing key; falling back to X25519', error);

        return undefined;
    }
};

/**
 * @group Plugins
 */
export const getEncryptionPlugin = async (
    learnCard: EncryptionDependentLearnCard,
    options: EncryptionPluginOptions = {}
): Promise<EncryptionPluginType> => {
    const enableXWingSelfEncryption = options.enableXWingSelfEncryption ?? false;
    const selfXWingKeyCache = new Map<string, JweRecipientKey>();

    return {
        name: 'Encryption',
        displayName: 'Encryption Plugin',
        description: 'Exposes basic encryption methods',
        methods: {
            createJwe: async (_learnCard, cleartext, recipients = []) => {
                const selfDid = _learnCard.id.did();

                if (
                    enableXWingSelfEncryption &&
                    typeof learnCard.invoke.createJweForKeys === 'function'
                ) {
                    const selfKey = getSelfXWingPublicKey(learnCard, _learnCard, selfXWingKeyCache);

                    if (selfKey) {
                        const otherDids = [...new Set(recipients.filter(did => did !== selfDid))];

                        return learnCard.invoke.createJweForKeys(
                            cleartext,
                            [selfKey],
                            otherDids,
                            otherDids.length === 0
                        );
                    }
                }

                return learnCard.invoke.createJwe(cleartext, [selfDid, ...recipients]);
            },

            decryptJwe: async (_learnCard, jwe, jwks = []) =>
                learnCard.invoke.decryptJwe(jwe, [_learnCard.id.keypair(), ...jwks]),

            createDagJwe: async (_learnCard, cleartext, recipients = []) => {
                const selfDid = _learnCard.id.did();

                if (
                    enableXWingSelfEncryption &&
                    typeof learnCard.invoke.createDagJweForKeys === 'function'
                ) {
                    const selfKey = getSelfXWingPublicKey(learnCard, _learnCard, selfXWingKeyCache);

                    if (selfKey) {
                        const otherDids = [...new Set(recipients.filter(did => did !== selfDid))];

                        return learnCard.invoke.createDagJweForKeys(
                            cleartext,
                            [selfKey],
                            otherDids,
                            otherDids.length === 0
                        );
                    }
                }

                return learnCard.invoke.createDagJwe(cleartext, [selfDid, ...recipients]);
            },

            createDagJweExact: async (_learnCard, cleartext, recipients) => {
                if (recipients.length === 0 || new Set(recipients).size !== recipients.length) {
                    throw new Error('Explicit encryption recipients must be nonempty and unique');
                }

                if (typeof learnCard.invoke.createDagJweExact === 'function') {
                    return learnCard.invoke.createDagJweExact(cleartext, recipients);
                }

                return learnCard.invoke.createDagJwe(cleartext, recipients);
            },

            decryptDagJwe: async (_learnCard, jwe, jwks = []) =>
                learnCard.invoke.decryptDagJwe(jwe, [_learnCard.id.keypair(), ...jwks]),
        },
    };
};
