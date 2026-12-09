import { hasLegacyX25519Recipient, type JWE } from '@learncard/types';

import type { AgentNetworkWallet } from '../helpers/learnCard.helpers';

export type EncryptedJsonEnvelopeV1 = {
    __learnCardAiAgentEncrypted: true;
    version: 1;
    format: 'dag-jwe';
    kid: string;
    recipientDid: string;
    jwe: JWE;
};

export type EncryptedPayloadV1<T> = { aad: string; value: T };

export type EncryptionService = {
    encryptJson: <T>(value: T, aad: string) => Promise<EncryptedJsonEnvelopeV1>;
    decryptJson: <T>(value: EncryptedJsonEnvelopeV1, aad: string) => Promise<T>;
    decryptLegacyOrEnvelope: <T>(
        value: T | EncryptedJsonEnvelopeV1,
        aad: string
    ) => Promise<{ value: T; legacyPlaintext: boolean }>;
    reencryptEnvelopeToXWing?: <T>(
        value: EncryptedJsonEnvelopeV1,
        aad: string
    ) => Promise<{ value: T; reencrypted?: EncryptedJsonEnvelopeV1 }>;
};

const shouldWriteXWing = (): boolean => process.env.PQC_WRITE_XWING === 'true';

const shouldLazyReencryptXWing = (): boolean => process.env.PQC_LAZY_REENCRYPT_XWING === 'true';

const canonicalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonicalize);

    if (value !== null && typeof value === 'object') {
        const source = value as Record<string, unknown>;
        const sorted: Record<string, unknown> = {};

        for (const key of Object.keys(source).sort()) sorted[key] = canonicalize(source[key]);

        return sorted;
    }

    return value;
};

export const isEncryptedEnvelope = (value: unknown): value is EncryptedJsonEnvelopeV1 =>
    Boolean(
        value &&
        typeof value === 'object' &&
        '__learnCardAiAgentEncrypted' in value &&
        value.__learnCardAiAgentEncrypted === true &&
        'version' in value &&
        value.version === 1 &&
        'format' in value &&
        value.format === 'dag-jwe' &&
        'kid' in value &&
        typeof value.kid === 'string' &&
        'recipientDid' in value &&
        typeof value.recipientDid === 'string' &&
        'jwe' in value &&
        value.jwe &&
        typeof value.jwe === 'object'
    );

export const needsXWingEnvelopeReencryption = (value: unknown): value is EncryptedJsonEnvelopeV1 =>
    shouldLazyReencryptXWing() && isEncryptedEnvelope(value) && hasLegacyX25519Recipient(value.jwe);

export const createFieldAad = ({
    collectionName,
    ownerDid,
    stableRecordId,
    fieldPath,
}: {
    collectionName: string;
    ownerDid: string;
    stableRecordId: string;
    fieldPath: string;
}): string =>
    `collection:${collectionName}:owner:${ownerDid}:id:${stableRecordId}:field:${fieldPath}:v1`;

export const createLearnCardDagJweEncryptionService = ({
    keyId,
    getWallet,
}: {
    keyId: string;
    getWallet: () => Promise<AgentNetworkWallet>;
}): EncryptionService => {
    const encryptToXWing = async <T>(
        value: T,
        aad: string
    ): Promise<EncryptedJsonEnvelopeV1 | undefined> => {
        const wallet = await getWallet();

        if (
            typeof wallet.invoke.deriveXWingKeyFromJwk !== 'function' ||
            typeof wallet.invoke.createDagJweForKeys !== 'function'
        ) {
            return undefined;
        }

        const recipientDid = wallet.id.did('key');
        const { d: _private, ...publicXWingJwk } = wallet.invoke.deriveXWingKeyFromJwk(
            wallet.id.keypair()
        );
        const jwe = await wallet.invoke.createDagJweForKeys(
            { aad, value },
            [{ jwk: publicXWingJwk }],
            [],
            true
        );

        return {
            __learnCardAiAgentEncrypted: true,
            version: 1,
            format: 'dag-jwe',
            kid: keyId,
            recipientDid,
            jwe,
        };
    };

    const service: EncryptionService = {
        encryptJson: async (value, aad) => {
            if (shouldWriteXWing()) {
                const xwingEnvelope = await encryptToXWing(value, aad);

                if (xwingEnvelope) return xwingEnvelope;
            }

            const wallet = await getWallet();
            const recipientDid = wallet.id.did('key');
            const jwe = await wallet.invoke.createDagJwe({ aad, value }, [recipientDid]);

            return {
                __learnCardAiAgentEncrypted: true,
                version: 1,
                format: 'dag-jwe',
                kid: keyId,
                recipientDid,
                jwe,
            };
        },
        decryptJson: async <T>(envelope: EncryptedJsonEnvelopeV1, aad: string): Promise<T> => {
            const wallet = await getWallet();
            const decrypted = await wallet.invoke.decryptDagJwe<EncryptedPayloadV1<T>>(
                envelope.jwe
            );

            if (decrypted.aad !== aad) {
                throw new Error('Encrypted AI Agent field metadata mismatch.');
            }

            return decrypted.value;
        },
        decryptLegacyOrEnvelope: async (value, aad) => {
            if (!isEncryptedEnvelope(value)) return { value, legacyPlaintext: true };

            return {
                value: await service.decryptJson(value, aad),
                legacyPlaintext: false,
            };
        },
        reencryptEnvelopeToXWing: async <T>(
            envelope: EncryptedJsonEnvelopeV1,
            aad: string
        ): Promise<{ value: T; reencrypted?: EncryptedJsonEnvelopeV1 }> => {
            const value = await service.decryptJson<T>(envelope, aad);

            if (!needsXWingEnvelopeReencryption(envelope)) return { value };

            const candidate = await encryptToXWing(value, aad);

            if (!candidate || hasLegacyX25519Recipient(candidate.jwe)) return { value };

            const verified = await service.decryptJson<T>(candidate, aad);

            if (JSON.stringify(canonicalize(verified)) !== JSON.stringify(canonicalize(value))) {
                throw new Error('AI Agent X-Wing re-encryption verification failed.');
            }

            return { value, reencrypted: candidate };
        },
    };

    return service;
};
