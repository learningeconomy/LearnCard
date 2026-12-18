import { JWE, EncryptedRecord } from '@learncard/types';
import stringify from 'json-stringify-deterministic';
import pbkdf2Hmac from 'pbkdf2-hmac';
import { deriveSecp256k1KeyBytesFromSeed } from '@learncard/didkey-plugin';

import { LearnCloudDependentLearnCard } from './types';

const HEX_SEED = /^[0-9a-f]{1,64}$/i;

const bytesToBase64Url = (bytes: Uint8Array): string =>
    btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');

const hexSeedToBytes = (seed: string): Uint8Array => {
    const hex = seed.padStart(64, '0');
    const bytes = new Uint8Array(32);

    for (let i = 0; i < 32; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);

    return bytes;
};

/**
 * Frozen PBKDF2 input for LearnCloud index hashes. It must stay byte-identical to what
 * origin/main used, the active `id.keypair('secp256k1').d`, or existing index lookups stop
 * matching.
 *
 * On main the DIDKey plugin used the raw seed as its secp256k1 key, so that `d` was
 * base64url(seed bytes). The DIDKey plugin now derives secp256k1 via labelled HKDF. We use the
 * seed from `getKey` only when the active secp256k1 key is exactly the key the DIDKey plugin
 * derives from that seed. The seed is read from the provider that owns the active key (see
 * `activeSecp256k1Provider`), never from the global `invoke.getKey`, which a later plugin can
 * override.
 * Then we feed base64url of the seed bytes (left-padded to 32 bytes the same way the DIDKey
 * plugin pads short seeds), i.e. main's raw-seed `d`. In every other case (no `getKey`, an
 * unrelated `getKey`, imported or custom keys) we read the active secp256k1.d exactly as main
 * did.
 *
 * Do not copy this pattern for new keys; use the labelled HKDF registry in
 * @learncard/didkey-plugin instead.
 */
type IdPlugin = {
    id?: { did?: unknown; keypair?: (learnCard: unknown, algorithm: string) => unknown };
    methods?: { getKey?: (learnCard: unknown) => unknown };
};

/**
 * The plugin that answers `learnCard.id.keypair('secp256k1')`, found the same way core routes
 * the ID plane: the first plugin implementing `id` whose `keypair` returns without throwing.
 * Invoke methods are last-plugin-wins, so `learnCard.invoke.getKey` may belong to a different
 * plugin; reading the owner's own `methods.getKey` avoids that.
 */
const activeSecp256k1Provider = (learnCard: LearnCloudDependentLearnCard): IdPlugin | undefined =>
    (learnCard.plugins as IdPlugin[]).find(plugin => {
        if (!plugin.id || !('did' in plugin.id) || !plugin.id.keypair) return false;

        try {
            return plugin.id.keypair(learnCard, 'secp256k1') !== undefined;
        } catch {
            return false;
        }
    });

/**
 * The owning provider's seed, or undefined when it has no `getKey` or seed export is
 * unavailable (`getKey` throws). Only the `getKey` call is guarded: main never called it, so a
 * provider that can't export its seed must keep main's `secp256k1.d` input instead of failing.
 */
const readOwnerSeed = (learnCard: LearnCloudDependentLearnCard): unknown => {
    const owner = activeSecp256k1Provider(learnCard);

    try {
        return owner?.methods?.getKey?.(learnCard);
    } catch {
        return undefined;
    }
};

const legacyIndexKeyInput = (learnCard: LearnCloudDependentLearnCard): string => {
    const secp256k1 = learnCard.id.keypair('secp256k1');
    const seed = readOwnerSeed(learnCard);

    if (typeof seed !== 'string' || !HEX_SEED.test(seed)) return secp256k1.d;

    const seedBytes = hexSeedToBytes(seed);
    const ownsActiveKey =
        bytesToBase64Url(deriveSecp256k1KeyBytesFromSeed(seedBytes)) === secp256k1.d;

    return ownsActiveKey ? bytesToBase64Url(seedBytes) : secp256k1.d;
};

export const hash = async (
    learnCard: LearnCloudDependentLearnCard,
    message: string
): Promise<string> => {
    const lcHash = await learnCard.invoke.hash?.(message, 'PBKDF2-HMAC-SHA256');

    if (lcHash) return lcHash;

    const crypto = learnCard.invoke.crypto();

    const uint8Message = new TextEncoder().encode(message);

    const pk = legacyIndexKeyInput(learnCard);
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

    return digestArray.map(byte => (byte as any).toString(16).padStart(2, '0')).join('');
};

export const generateJWE = async (
    learnCard: LearnCloudDependentLearnCard,
    learnCloudDid: string,
    item: any
): Promise<JWE> => {
    return learnCard.invoke.createDagJwe(item, [learnCloudDid]);
};

export const decryptJWE = async <T>(
    learnCard: LearnCloudDependentLearnCard,
    jwe: JWE
): Promise<T> => {
    return learnCard.invoke.decryptDagJwe<T>(jwe);
};

export const generateEncryptedFieldsArray = async (
    learnCard: LearnCloudDependentLearnCard,
    record: Record<string, any>,
    unencryptedFields: string[] = []
): Promise<string[]> => {
    const entries = Object.entries(record);

    return (
        await Promise.all(
            entries.map(async ([key, value]) => {
                if (!unencryptedFields.includes(key)) {
                    const result = await hash(learnCard, `${key}:${stringify(value)}`);

                    return result;
                }

                return '';
            })
        )
    ).filter(Boolean);
};

export const generateEncryptedRecord = async (
    learnCard: LearnCloudDependentLearnCard,
    record: Record<string, any>,
    unencryptedFields: string[] = []
): Promise<EncryptedRecord> => {
    const encryptedRecord = await learnCard.invoke.createDagJwe(record);

    const fields = await generateEncryptedFieldsArray(learnCard, record, unencryptedFields);

    const unencryptedEntries = Object.fromEntries(
        Object.entries(record).filter(([key]) => unencryptedFields.includes(key))
    );

    return { ...unencryptedEntries, encryptedRecord, fields };
};

const isOperatorValue = (value: unknown): value is Record<string, unknown> =>
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value as object).length > 0 &&
    Object.keys(value as object).every(key => ['$ne', '$nin', '$in'].includes(key));

/**
 * Builds the server filter for an index query. Encrypted fields are matched by hash, so
 * `$ne`/`$nin` become `fields.$nin` and `$in` becomes a `fields.$in` clause; unencrypted
 * fields keep the plain operator. Equality-only queries produce exactly the filter they
 * always have (`fields.$in` over every equality hash), so existing callers are unchanged.
 */
export const generateIndexQuery = async (
    learnCard: LearnCloudDependentLearnCard,
    query: Record<string, unknown>,
    unencryptedFields: string[] = []
): Promise<Record<string, unknown>> => {
    const equality: Record<string, unknown> = {};
    const unencrypted: Record<string, unknown> = {};
    const excluded: string[] = [];
    const anyOf: string[][] = [];

    for (const [key, value] of Object.entries(query)) {
        if (unencryptedFields.includes(key)) {
            unencrypted[key] = value;
            continue;
        }
        if (!isOperatorValue(value)) {
            equality[key] = value;
            continue;
        }
        const notEqual = [
            ...('$ne' in value ? [value.$ne] : []),
            ...('$nin' in value && Array.isArray(value.$nin) ? value.$nin : []),
        ];
        excluded.push(
            ...(await Promise.all(
                notEqual.map(item => hash(learnCard, `${key}:${stringify(item)}`))
            ))
        );
        if ('$in' in value && Array.isArray(value.$in)) {
            anyOf.push(
                await Promise.all(
                    value.$in.map(item => hash(learnCard, `${key}:${stringify(item)}`))
                )
            );
        }
    }

    const fields = await generateEncryptedFieldsArray(learnCard, equality);
    const fieldFilter = {
        ...(fields.length > 0 ? { $in: fields } : {}),
        ...(excluded.length > 0 ? { $nin: excluded } : {}),
    };

    return {
        ...unencrypted,
        ...(Object.keys(fieldFilter).length > 0 ? { fields: fieldFilter } : {}),
        ...(anyOf.length > 0 ? { $and: anyOf.map(hashes => ({ fields: { $in: hashes } })) } : {}),
    };
};
