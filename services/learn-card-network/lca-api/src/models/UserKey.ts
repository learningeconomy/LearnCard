import { z } from 'zod';
import { escrowBlobIdentity } from '../services/escrow-enclave/blobIdentity';
import {
    AuthorityCommitValidator,
    AuthorityRecordValidator,
    type AuthorityMutationResult,
    type AuthorityRecord,
} from '../services/escrow-enclave/authorityContract';
import type { Filter } from 'mongodb';
import { ESCROW_PIN_MAX_ATTEMPTS } from '@learncard/sss-key-manager';
import { EscrowPinStatusValidator as SharedEscrowPinStatusValidator } from '@learncard/types';

import mongodb from '@mongo';
import { pruneOrphanedRecoveryMethods } from './pruneOrphanedRecoveryMethods';

export const USER_KEYS_COLLECTION = 'userkeys';

export const ContactMethodValidator = z.object({
    type: z.enum(['email', 'phone']),
    value: z.string(),
});

export const AuthProviderMappingValidator = z.object({
    type: z.enum(['firebase', 'supertokens', 'keycloak', 'oidc']),
    id: z.string(),
});

export const ServerEncryptedShareValidator = z.object({
    encryptedData: z.string(),
    encryptedDek: z.string(),
    iv: z.string(),
});

export const EncryptedShareValidator = z.object({
    encryptedData: z.string(),
    iv: z.string(),
    salt: z.string().optional(),
});

export const RecoveryMethodValidator = z.object({
    type: z.enum(['passkey', 'backup', 'phrase', 'email', 'escrow']),
    createdAt: z.date(),
    confirmationStatus: z.enum(['pending', 'confirmed']).optional(),
    confirmedAt: z.date().optional(),
    credentialId: z.string().optional(),
    encryptedShare: EncryptedShareValidator.optional(),
    shareVersion: z.number().optional(),
    confirmationCodeHash: z.string().optional(),
    confirmationCodeExpiresAt: z.date().optional(),
    confirmationAttempts: z.number().int().nonnegative().optional(),
    confirmationEmail: z.string().email().optional(),
});

export const PreviousAuthShareValidator = z.object({
    authShare: ServerEncryptedShareValidator,
    shareVersion: z.number(),
    createdAt: z.date(),
});

export const EscrowEnvelopeValidator = z
    .object({
        version: z.literal(1),
        algorithm: z.literal('P-256-HKDF-SHA256-AES-256-GCM'),
        keyId: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/),
        ephemeralPublicKey: z.string().min(1).max(256),
        salt: z.string().min(1).max(128),
        iv: z.string().min(1).max(64),
        ciphertext: z.string().min(1).max(16_384),
    })
    .strict();

export const EscrowBlobValidator = z.object({
    authorityGeneration: z.string().min(1).max(128).optional(),
    enrollmentVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
    commitReceipt: AuthorityCommitValidator.optional(),
    authorityStateProof: AuthorityRecordValidator.extend({
        kind: z.literal('snapshot'),
    }).optional(),
    enrollmentEpoch: z.number().int().positive(),
    blobHash: z.string().regex(/^[0-9a-f]{64}$/),
    envelope: EscrowEnvelopeValidator,
    enclaveKeyId: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/),
    enclaveMode: z.enum(['software', 'nitro']),
    measurements: z.object({
        imageSha384: z.string().optional(),
        pcr0: z.string().optional(),
        pcr1: z.string().optional(),
        pcr2: z.string().optional(),
    }),
    shareVersion: z.number().int().positive(),
    createdAt: z.date(),
});
export type EscrowBlob = z.infer<typeof EscrowBlobValidator>;

export const EscrowPinSaltValidator = z
    .string()
    .length(24)
    .refine(
        salt =>
            Buffer.from(salt, 'base64').length === 16 &&
            Buffer.from(salt, 'base64').toString('base64') === salt,
        'Expected a base64-encoded 16-byte salt.'
    );
export const EscrowPinValidator = z.object({
    salt: EscrowPinSaltValidator,
    // Legacy name: charged lifetime budget, including unresolved reservations.
    failedAttempts: z.number().int().nonnegative(),
    verifiedFailedAttempts: z.number().int().nonnegative().optional(),
    enabledAt: z.date(),
    disabledAt: z.date().optional(),
    shareVersion: z.number().int().positive(),
});

/**
 * PIN-operation lease TTL. A lease is held across exactly one authority call
 * (`applyEnrollmentIntent`), which the remote transport bounds at
 * `ESCROW_ENCLAVE_REMOTE_TIMEOUT_MS` (15 s default, 30 s max). Four times the maximum
 * leaves room for the Mongo writes around it, so a live request never outlives its
 * lease; an expired lease means a crash or a lost response, and is settled against
 * the authority's state by the next request that touches the account.
 */
export const ESCROW_ENROLLMENT_LEASE_TTL_MS = 120_000;
/** Same bound for a PIN compare: one `releaseEscrow` authority call per reservation. */
export const ESCROW_PIN_COMPARE_TTL_MS = 120_000;

/**
 * Per-account PIN-operation lease (remote/authority mode). Claimed before an
 * owner-signed enrollment intent is sent to the authority, and records what lca-api
 * must persist if the authority commits, so the result can be adopted even when the
 * request that sent it never finishes its own write. A security rotation (revoke,
 * wiping rebind) drops it with the escrow it guards; see `buildSecurityRotationUpdate`.
 */
export const EscrowEnrollmentLeaseValidator = z.object({
    id: z.string().min(1).max(128),
    expiresAt: z.date(),
    /** An owner-signed intent's action, or the delegated background `rewrap`. */
    action: z.enum(['enroll', 'replace', 'carry', 'disable', 'rewrap']),
    /** The signed intent's PIN action: anything but `keep` starts a new PIN generation. */
    pinAction: z.enum(['set', 'change', 'clear', 'keep']),
    /** `fresh`: new PIN record from `pinSalt`; `keep`: the current record; `clear`: none. */
    pin: z.enum(['fresh', 'keep', 'clear']),
    pinSalt: EscrowPinSaltValidator.optional(),
    optOut: z.boolean().optional(),
    shareVersion: z.number().int().positive(),
    authorityGeneration: z.string().min(1).max(128),
    /** Authority state read before the call; a commit advances both by exactly one. */
    expectedEnrollmentVersion: z.number().int().nonnegative(),
    /** Absent when the caller did not read the authority first (disable). */
    expectedPinGeneration: z.number().int().nonnegative().optional(),
    enrollmentEpoch: z.number().int().positive(),
    /** The Mongo blob identity the operation replaces (null: none). */
    sourceBlobHash: z.string().nullable(),
    measurements: EscrowBlobValidator.shape.measurements,
    /** `contactDigest` of the contact an `enroll`/`replace` seals (LC-2409); committed as `escrowContactDigest`. */
    contactDigest: z.string().optional(),
});
export type EscrowEnrollmentLease = z.infer<typeof EscrowEnrollmentLeaseValidator>;

/** One in-flight PIN compare: from its reservation until the authority answers. */
export const EscrowPinCompareValidator = z.object({
    id: z.string().min(1).max(128),
    expiresAt: z.date(),
});

export const EscrowPinStatusValidator = SharedEscrowPinStatusValidator.extend({
    salt: EscrowPinSaltValidator.optional(),
});

/**
 * Verified wrong entries only. `failedAttempts` is the charged budget (it also counts
 * successful releases and unresolved reservations), so it is used only when it is 0,
 * which proves no wrong entry. A legacy record with charges but no verified counter
 * omits the field rather than guessing.
 */
const getVerifiedWrongPinAttempts = (
    pin: NonNullable<MongoUserKeyType['escrowPin']>
): { wrongAttempts?: number } => {
    if (pin.verifiedFailedAttempts !== undefined)
        return { wrongAttempts: pin.verifiedFailedAttempts };
    return pin.failedAttempts === 0 ? { wrongAttempts: 0 } : {};
};

export const getEscrowPinStatus = (
    userKey: MongoUserKeyType
): z.infer<typeof EscrowPinStatusValidator> => {
    const pin = userKey.escrowPin;
    const enabled = !!pin && !pin.disabledAt && pin.shareVersion === userKey.shareVersion;
    return {
        state: !pin
            ? 'none'
            : pin.disabledAt
              ? 'locked'
              : pin.shareVersion !== userKey.shareVersion
                ? 'stale'
                : 'enabled',
        enabled,
        attemptsRemaining: pin ? Math.max(0, ESCROW_PIN_MAX_ATTEMPTS - pin.failedAttempts) : 0,
        ...(enabled ? { salt: pin.salt } : {}),
        ...(pin ? getVerifiedWrongPinAttempts(pin) : {}),
    };
};

const MongoUserKeyBaseValidator = z.object({
    escrowBlob: EscrowBlobValidator.optional(),
    escrowPin: EscrowPinValidator.optional(),
    escrowOptedOutAt: z.date().optional(),
    // Authority mode only: the PIN-operation lease and the in-flight PIN compares it
    // excludes (see claimEscrowEnrollmentLease).
    escrowEnrollmentLease: EscrowEnrollmentLeaseValidator.optional(),
    escrowPinCompares: z.array(EscrowPinCompareValidator).optional(),
    /**
     * `contactDigest` (helpers/escrowContactDigest.ts) of the recovery contact the current
     * escrow copy seals (remote mode only). A UX hint for `getAccountContinuity`, never a
     * security control. Removed with the copy.
     */
    escrowContactDigest: z.string().optional(),
    _id: z.string().optional(),

    contactMethod: ContactMethodValidator,

    authProviders: z.array(AuthProviderMappingValidator).default([]),

    primaryDid: z.string(),
    linkedDids: z.array(z.string()).default([]),

    keyProvider: z.enum(['web3auth', 'sss']).default('sss'),

    authShare: ServerEncryptedShareValidator.optional(),

    // Share versioning for optimistic locking and audit trail
    shareVersion: z.number().default(1),
    shareUpdatedAt: z.date().optional(),

    // Previous auth shares kept for cross-device and recovery compatibility.
    // Each entry preserves the auth share + its version so that device shares
    // and recovery methods from older splits can still reconstruct.
    // Capped at MAX_PREVIOUS_AUTH_SHARES entries.
    previousAuthShares: z.array(PreviousAuthShareValidator).default([]),

    securityLevel: z.enum(['basic', 'enhanced', 'advanced']).default('basic'),

    recoveryMethods: z.array(RecoveryMethodValidator).default([]),

    // Verified secondary email for email-based recovery.
    // The encrypted share is sent to this address during setup;
    // it is never stored server-side.
    recoveryEmail: z.string().email().optional(),
    recoveryEmailVerifiedAt: z.date().optional(),

    migratedFromWeb3Auth: z.boolean().default(false),
    migratedAt: z.date().optional(),
    /**
     * The login whose Web3Auth key this account was migrated from, recorded by
     * `/keys/migrate` only when that login is the account's sole login at security
     * epoch 0. Web3Auth derives a key from the login alone, so only this login
     * still derives the account's key: a Web3Auth-mode client may sign in an SSS
     * account only through it (see `isWeb3AuthLogin`). Absent means no login is
     * known to be safe; migrations from before this field was added have none.
     */
    web3AuthLogin: AuthProviderMappingValidator.optional(),

    sssActivationState: z.enum(['provisional', 'active']).optional(),
    provisionalCreatedAt: z.date().optional(),

    // Security epoch: incremented by every wiping rotation (identity rebind and
    // "Secure my account"). Every recovery-session token records it at mint, and the
    // rebind/re-link writes only land while it still matches, so a revoke or rebind
    // invalidates every older token. Absent on legacy records; read as 0.
    securityEpoch: z.number().int().nonnegative().optional(),

    createdAt: z.date(),
    updatedAt: z.date(),
});

export const MongoUserKeyValidator = MongoUserKeyBaseValidator.passthrough();

export type MongoUserKeyType = z.infer<typeof MongoUserKeyBaseValidator>;
export type ContactMethod = z.infer<typeof ContactMethodValidator>;
export type AuthProviderMapping = z.infer<typeof AuthProviderMappingValidator>;
export type ServerEncryptedShare = z.infer<typeof ServerEncryptedShareValidator>;
export type EncryptedShare = z.infer<typeof EncryptedShareValidator>;
export type RecoveryMethod = z.infer<typeof RecoveryMethodValidator>;
export type PreviousAuthShare = z.infer<typeof PreviousAuthShareValidator>;

export const MAX_PREVIOUS_AUTH_SHARES = 5;
export const PROVISIONAL_MIGRATION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export class UserKeyVersionConflictError extends Error {
    constructor() {
        super('User key share version changed during update');
        this.name = 'UserKeyVersionConflictError';
    }
}

/**
 * Records created before activation state tracking are grandfathered as active.
 * This preserves existing SSS users while new writes use the explicit state machine.
 */
export const getSssActivationState = (userKey: MongoUserKeyType): 'provisional' | 'active' =>
    userKey.sssActivationState ?? 'active';

/** New methods are pending until receipt is proved. Methods without confirmation
 * metadata on already-active records predate this protocol and are grandfathered. */
export const isRecoveryMethodConfirmed = (
    userKey: MongoUserKeyType,
    method: RecoveryMethod
): boolean => {
    if (method.confirmedAt) return true;
    if (method.confirmationStatus) return false;

    return getSssActivationState(userKey) === 'active';
};

export const hasActivatableRecoveryMethod = (userKey: MongoUserKeyType): boolean =>
    (userKey.recoveryMethods ?? []).some(
        method =>
            method.shareVersion === (userKey.shareVersion ?? 1) &&
            isRecoveryMethodConfirmed(userKey, method)
    );

/**
 * Whether the account holds escrow that `escrow.startRecovery` would accept: a stored
 * copy, no opt-out, and a confirmed escrow method at the copy's share version. Ignores
 * transient refusals (kill switch, an in-flight PIN operation, a pending cancellation).
 */
export const hasUsableEscrow = (userKey: MongoUserKeyType): boolean => {
    const blob = userKey.escrowBlob;
    if (!blob || userKey.escrowOptedOutAt) return false;
    return (userKey.recoveryMethods ?? []).some(
        method =>
            method.type === 'escrow' &&
            method.shareVersion === blob.shareVersion &&
            isRecoveryMethodConfirmed(userKey, method)
    );
};

export { pruneOrphanedRecoveryMethods };

export const getUserKeysCollection = () => {
    return mongodb.collection<MongoUserKeyType>(USER_KEYS_COLLECTION);
};

const getMongoErrorCode = (error: unknown): number | undefined => {
    if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;

    return typeof error.code === 'number' ? error.code : undefined;
};

const runIndexMigrationOperation = async (
    operationName: string,
    operation: () => Promise<unknown>,
    options: { duplicateRequiresManualDedupe?: boolean } = {}
): Promise<void> => {
    try {
        await operation();
    } catch (error) {
        const code = getMongoErrorCode(error);

        if (code === 11000) {
            if (options.duplicateRequiresManualDedupe) {
                console.error(
                    `[UserKey indexes] ${operationName} found duplicate provider identities; ` +
                        'manual dedupe is required before the unique index can be created.',
                    { code }
                );
            } else {
                console.error(
                    `[UserKey indexes] ${operationName} encountered duplicate data; continuing startup.`,
                    { code }
                );
            }

            return;
        }

        // IndexNotFound and index option/spec conflicts are expected when cold starts race.
        if (code === 27 || code === 85 || code === 86) {
            console.warn(
                `[UserKey indexes] ${operationName} raced another index migration; continuing startup.`,
                { code }
            );
            return;
        }

        throw error;
    }
};

export const createUserKeysIndexes = async (): Promise<void> => {
    const collection = getUserKeysCollection();

    const indexes = await collection
        .listIndexes()
        .toArray()
        .catch((error: unknown) => {
            const code = getMongoErrorCode(error);

            if (code === 26) return [];
            throw error;
        });

    const contactIndex = indexes.find(
        index => index.key?.['contactMethod.type'] === 1 && index.key?.['contactMethod.value'] === 1
    );

    // Contact methods are mutable and can be recycled. They remain searchable,
    // but are deliberately non-unique and never serve as account identity.
    if (contactIndex?.unique && contactIndex.name) {
        await runIndexMigrationOperation('drop unique contact-method index', () =>
            collection.dropIndex(contactIndex.name!)
        );
    }

    if (!contactIndex || contactIndex.unique) {
        await runIndexMigrationOperation('create contact-method lookup index', () =>
            collection.createIndex(
                { 'contactMethod.type': 1, 'contactMethod.value': 1 },
                { name: 'contact_method_lookup' }
            )
        );
    }

    const providerIndex = indexes.find(
        index => index.key?.['authProviders.type'] === 1 && index.key?.['authProviders.id'] === 1
    );

    if (providerIndex && !providerIndex.unique && providerIndex.name) {
        await runIndexMigrationOperation('drop non-unique provider identity index', () =>
            collection.dropIndex(providerIndex.name!)
        );
    }

    if (!providerIndex || !providerIndex.unique) {
        await runIndexMigrationOperation(
            'create unique provider identity index',
            () =>
                collection.createIndex(
                    { 'authProviders.type': 1, 'authProviders.id': 1 },
                    { name: 'auth_provider_identity_unique', unique: true }
                ),
            { duplicateRequiresManualDedupe: true }
        );
    }

    await runIndexMigrationOperation('create primary DID index', () =>
        collection.createIndex({ primaryDid: 1 })
    );
    // findUserKeyByDid ORs primaryDid with linkedDids; Mongo only uses indexes for an $or when
    // every clause is indexed, so without this the hot preferences lock lookup scans the collection.
    await runIndexMigrationOperation('create linked DID index', () =>
        collection.createIndex({ linkedDids: 1 }, { name: 'linked_dids_lookup' })
    );
    await runIndexMigrationOperation('create verified recovery email index', () =>
        collection.createIndex(
            { recoveryEmail: 1, recoveryEmailVerifiedAt: 1 },
            { name: 'verified_recovery_email_lookup' }
        )
    );
};

/** First writes require database-enforced provider uniqueness, not a process-local check. */
const ensureProviderIdentityUniqueForInsert = async (): Promise<void> => {
    const hasUniqueIndex = async (): Promise<boolean> => {
        const indexes = await getUserKeysCollection()
            .listIndexes()
            .toArray()
            .catch((error: unknown) => {
                if (getMongoErrorCode(error) === 26) return [];
                throw error;
            });

        return indexes.some(index => {
            const keys = Object.keys(index.key ?? {});
            return (
                index.unique === true &&
                !index.sparse &&
                !index.partialFilterExpression &&
                keys.length === 2 &&
                index.key?.['authProviders.type'] === 1 &&
                index.key?.['authProviders.id'] === 1
            );
        });
    };

    try {
        if (await hasUniqueIndex()) return;

        // The migration drops a legacy non-unique index before creating the unique one.
        // It logs and tolerates legacy duplicates, so verify the index actually exists.
        await createUserKeysIndexes();
        if (await hasUniqueIndex()) return;
    } catch (error) {
        console.error('[UserKey indexes] provider uniqueness unavailable for first write.', error);
    }

    throw new UserKeyVersionConflictError();
};

let userKeysIndexesPromise: Promise<void> | undefined;

/** Runs the production index migration at most once per warm process. */
export const ensureUserKeysIndexes = (): Promise<void> => {
    // Never let an index-migration failure take the API down: log it, and clear the
    // memo so the next request/boot retries instead of failing on a poisoned promise.
    userKeysIndexesPromise ??= createUserKeysIndexes().catch((error: unknown) => {
        console.error(
            '[UserKey indexes] migration failed; requests will proceed and the migration will retry.',
            error
        );
        userKeysIndexesPromise = undefined;
    });

    return userKeysIndexesPromise;
};

export const findUserKeyByContactMethod = async (
    contactMethod: ContactMethod
): Promise<MongoUserKeyType | null> => {
    const collection = getUserKeysCollection();
    return collection.findOne({
        'contactMethod.type': contactMethod.type,
        'contactMethod.value': contactMethod.value,
    });
};

export const findUserKeyByAuthProvider = async (
    providerType: string,
    providerId: string
): Promise<MongoUserKeyType | null> => {
    const collection = getUserKeysCollection();
    return collection.findOne({
        authProviders: {
            $elemMatch: {
                type: providerType,
                id: providerId,
            },
        },
    });
};

export const findUserKeyByDid = async (did: string): Promise<MongoUserKeyType | null> => {
    const collection = getUserKeysCollection();
    return collection.findOne({
        $or: [{ primaryDid: did }, { linkedDids: did }],
    });
};

/** Case-insensitive exact match on a verified recovery email. */
const verifiedRecoveryEmailFilter = (email: string) => {
    const escapedEmail = email.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return {
        recoveryEmail: { $regex: `^${escapedEmail}$`, $options: 'i' },
        recoveryEmailVerifiedAt: { $exists: true },
    };
};

/** Recovery email is a proof channel, never account identity. Ambiguous matches are rejected. */
export const findUniqueUserKeyByVerifiedRecoveryEmail = async (
    email: string
): Promise<MongoUserKeyType | null> => {
    const matches = await getUserKeysCollection()
        .find(verifiedRecoveryEmailFilter(email))
        .limit(2)
        .toArray();

    return matches.length === 1 ? matches[0]! : null;
};

/**
 * Look up a specific auth share version from the current or previous shares.
 * Returns the matching auth share, or null if the version is not found.
 */
export const findAuthShareByVersion = (
    userKey: MongoUserKeyType,
    version: number
): ServerEncryptedShare | null => {
    // Check current share first
    if (userKey.shareVersion === version) {
        return userKey.authShare ?? null;
    }

    // Search previous shares
    const prev = (userKey.previousAuthShares ?? []).find(p => p.shareVersion === version);

    return prev?.authShare ?? null;
};

export const upsertUserKey = async (
    contactMethod: ContactMethod,
    data: Partial<Omit<MongoUserKeyType, '_id' | 'contactMethod' | 'createdAt'>>
): Promise<MongoUserKeyType> => {
    const collection = getUserKeysCollection();
    const now = new Date();

    // Check if document exists to handle shareVersion correctly
    const existing = await collection.findOne({
        'contactMethod.type': contactMethod.type,
        'contactMethod.value': contactMethod.value,
    });

    if (existing) {
        // Update existing document
        const updateOps: Record<string, unknown> = {
            $set: {
                ...data,
                updatedAt: now,
            },
        };

        // When authShare changes: push the old share into history, increment version
        if (data.authShare && existing.authShare) {
            updateOps.$inc = { shareVersion: 1 };
            (updateOps.$set as Record<string, unknown>).shareUpdatedAt = now;

            // Push old auth share into previousAuthShares (capped)
            const oldEntry: PreviousAuthShare = {
                authShare: existing.authShare,
                shareVersion: existing.shareVersion ?? 1,
                createdAt: existing.shareUpdatedAt ?? existing.updatedAt ?? now,
            };

            const history = [...(existing.previousAuthShares ?? []), oldEntry];

            // Keep only the most recent MAX_PREVIOUS_AUTH_SHARES entries
            const trimmedHistory = history.slice(-MAX_PREVIOUS_AUTH_SHARES);
            (updateOps.$set as Record<string, unknown>).previousAuthShares = trimmedHistory;

            // The new current version after $inc
            const newCurrentVersion = (existing.shareVersion ?? 1) + 1;
            const survivingVersions = trimmedHistory.map(p => p.shareVersion);

            // Prune recovery methods whose auth share was evicted
            const prunedMethods = pruneOrphanedRecoveryMethods(
                existing.recoveryMethods ?? [],
                newCurrentVersion,
                survivingVersions
            );

            (updateOps.$set as Record<string, unknown>).recoveryMethods = prunedMethods;
            if (!prunedMethods.some(method => method.type === 'escrow')) {
                delete (updateOps.$set as Record<string, unknown>).escrowBlob;
                delete (updateOps.$set as Record<string, unknown>).escrowPin;
                updateOps.$unset = {
                    ...((updateOps.$unset as Record<string, unknown> | undefined) ?? {}),
                    escrowBlob: '',
                    escrowPin: '',
                    escrowContactDigest: '',
                };
            }
        } else if (data.authShare) {
            // First auth share — no history to push
            updateOps.$inc = { shareVersion: 1 };
            (updateOps.$set as Record<string, unknown>).shareUpdatedAt = now;
        }

        const result = await collection.findOneAndUpdate(
            {
                'contactMethod.type': contactMethod.type,
                'contactMethod.value': contactMethod.value,
            },
            updateOps,
            { returnDocument: 'after' }
        );

        return result!;
    } else {
        // Insert new document with shareVersion: 1
        const newDoc: MongoUserKeyType = {
            contactMethod,
            authProviders: data.authProviders ?? [],
            primaryDid: data.primaryDid ?? '',
            linkedDids: data.linkedDids ?? [],
            keyProvider: data.keyProvider ?? 'sss',
            authShare: data.authShare,
            shareVersion: 1,
            shareUpdatedAt: data.authShare ? now : undefined,
            securityLevel: data.securityLevel ?? 'basic',
            recoveryMethods: data.recoveryMethods ?? [],
            previousAuthShares: [],
            migratedFromWeb3Auth: data.migratedFromWeb3Auth ?? false,
            migratedAt: data.migratedAt,
            sssActivationState: data.sssActivationState,
            provisionalCreatedAt: data.provisionalCreatedAt,
            createdAt: now,
            updatedAt: now,
        };

        await collection.insertOne(newDoc);

        return newDoc;
    }
};

/**
 * Create or update a UserKey by immutable provider identity. A contact-method
 * collision intentionally creates a separate record; linking identities is an
 * explicit authenticated flow and never a side effect of lookup.
 */
export const upsertUserKeyByAuthProvider = async (
    contactMethod: ContactMethod,
    authProvider: AuthProviderMapping,
    data: Partial<Omit<MongoUserKeyType, '_id' | 'contactMethod' | 'createdAt' | 'authProviders'>>,
    expectedVersion?: number
): Promise<MongoUserKeyType> => {
    const collection = getUserKeysCollection();
    const now = new Date();
    const providerFilter: Filter<MongoUserKeyType> = {
        authProviders: { $elemMatch: authProvider },
    };
    const existing = await collection.findOne(providerFilter);

    if (existing) {
        const currentVersion = existing.authShare ? (existing.shareVersion ?? 1) : 0;

        if (expectedVersion != null && expectedVersion !== currentVersion) {
            throw new UserKeyVersionConflictError();
        }
        if (data.primaryDid !== undefined && data.primaryDid !== existing.primaryDid) {
            throw new UserKeyVersionConflictError();
        }

        const updateOps: Record<string, unknown> = {
            $set: {
                ...data,
                updatedAt: now,
            },
        };

        if (data.authShare && existing.authShare) {
            (updateOps.$set as Record<string, unknown>).shareVersion =
                (existing.shareVersion ?? 1) + 1;
            (updateOps.$set as Record<string, unknown>).shareUpdatedAt = now;

            const oldEntry: PreviousAuthShare = {
                authShare: existing.authShare,
                shareVersion: existing.shareVersion ?? 1,
                createdAt: existing.shareUpdatedAt ?? existing.updatedAt ?? now,
            };
            const history = [...(existing.previousAuthShares ?? []), oldEntry];
            const trimmedHistory = history.slice(-MAX_PREVIOUS_AUTH_SHARES);
            (updateOps.$set as Record<string, unknown>).previousAuthShares = trimmedHistory;

            const newCurrentVersion = (existing.shareVersion ?? 1) + 1;
            const survivingVersions = trimmedHistory.map(previous => previous.shareVersion);
            const prunedMethods = pruneOrphanedRecoveryMethods(
                existing.recoveryMethods ?? [],
                newCurrentVersion,
                survivingVersions
            );
            (updateOps.$set as Record<string, unknown>).recoveryMethods = prunedMethods;
            if (!prunedMethods.some(method => method.type === 'escrow')) {
                delete (updateOps.$set as Record<string, unknown>).escrowBlob;
                delete (updateOps.$set as Record<string, unknown>).escrowPin;
                updateOps.$unset = {
                    ...((updateOps.$unset as Record<string, unknown> | undefined) ?? {}),
                    escrowBlob: '',
                    escrowPin: '',
                    escrowContactDigest: '',
                };
            }
        } else if (data.authShare) {
            (updateOps.$set as Record<string, unknown>).shareVersion =
                (existing.shareVersion ?? 1) + 1;
            (updateOps.$set as Record<string, unknown>).shareUpdatedAt = now;
        }

        const result = await collection.findOneAndUpdate(
            {
                ...providerFilter,
                primaryDid: existing.primaryDid,
                shareVersion: existing.shareVersion ?? null,
                // Version 0 is a public sentinel, not necessarily the stored counter.
                ...(existing.authShare
                    ? { authShare: existing.authShare }
                    : {
                          $or: [
                              { authShare: { $exists: false } },
                              { authShare: { $type: 'null' } },
                          ],
                      }),
            },
            updateOps,
            {
                returnDocument: 'after',
            }
        );

        if (!result) throw new UserKeyVersionConflictError();

        return result;
    }

    if (expectedVersion !== undefined && expectedVersion !== 0) {
        throw new UserKeyVersionConflictError();
    }
    await ensureProviderIdentityUniqueForInsert();
    const newDoc: MongoUserKeyType = {
        contactMethod,
        authProviders: [authProvider],
        primaryDid: data.primaryDid ?? '',
        linkedDids: data.linkedDids ?? [],
        keyProvider: data.keyProvider ?? 'sss',
        authShare: data.authShare,
        shareVersion: 1,
        shareUpdatedAt: data.authShare ? now : undefined,
        securityLevel: data.securityLevel ?? 'basic',
        recoveryMethods: data.recoveryMethods ?? [],
        previousAuthShares: [],
        recoveryEmail: data.recoveryEmail,
        recoveryEmailVerifiedAt: data.recoveryEmailVerifiedAt,
        migratedFromWeb3Auth: data.migratedFromWeb3Auth ?? false,
        migratedAt: data.migratedAt,
        sssActivationState: data.sssActivationState,
        provisionalCreatedAt: data.provisionalCreatedAt,
        createdAt: now,
        updatedAt: now,
    };

    try {
        // auth_provider_identity_unique arbitrates concurrent first writes.
        await collection.insertOne(newDoc);
    } catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 11000) {
            throw new UserKeyVersionConflictError();
        }
        throw error;
    }

    return newDoc;
};

export const addAuthProviderToUserKey = async (
    contactMethod: ContactMethod,
    authProvider: AuthProviderMapping
): Promise<void> => {
    const collection = getUserKeysCollection();

    await collection.updateOne(
        {
            'contactMethod.type': contactMethod.type,
            'contactMethod.value': contactMethod.value,
        },
        {
            $addToSet: { authProviders: authProvider },
            $set: { updatedAt: new Date() },
        }
    );
};

export const addRecoveryMethodToUserKey = async (
    contactMethod: ContactMethod,
    recoveryMethod: RecoveryMethod
): Promise<void> => {
    await addRecoveryMethodWithFilter(
        {
            'contactMethod.type': contactMethod.type,
            'contactMethod.value': contactMethod.value,
        },
        recoveryMethod
    );
};

const getAuthProviderFilter = (authProvider: AuthProviderMapping): Filter<MongoUserKeyType> => ({
    authProviders: { $elemMatch: authProvider },
});

/**
 * Whether Web3Auth, signing in through `authProvider`, derives this account's key.
 * Web3Auth derives a key from the login alone, so this holds only for the login
 * the account's key came from; any other login (added by PIN sign-in, recovery or
 * a revoke) derives a different, empty identity. Web3Auth-mode clients stop every
 * existing account for which this is false.
 *
 * - A recorded `web3AuthLogin` decides it: true only for that login, on a record
 *   that is still Web3Auth (mid-migration) or finished migrating from it.
 * - Without one, only a still-Web3Auth record (e.g. a migration that started
 *   before logins were recorded) qualifies, and only through its sole login at
 *   security epoch 0: the same evidence `/keys/migrate` requires to record it.
 *   A migrated or SSS-native record without one is never confirmed.
 */
export const isWeb3AuthLogin = (
    userKey: Pick<
        MongoUserKeyType,
        'keyProvider' | 'migratedFromWeb3Auth' | 'web3AuthLogin' | 'authProviders' | 'securityEpoch'
    >,
    authProvider: AuthProviderMapping
): boolean => {
    const isThisLogin = (login: AuthProviderMapping | undefined): boolean =>
        login?.type === authProvider.type && login?.id === authProvider.id;
    const stillWeb3Auth = (userKey.keyProvider ?? 'sss') === 'web3auth';

    if (userKey.web3AuthLogin) {
        return (
            isThisLogin(userKey.web3AuthLogin) &&
            (stillWeb3Auth || userKey.migratedFromWeb3Auth === true)
        );
    }

    const logins = userKey.authProviders ?? [];
    return (
        stillWeb3Auth &&
        logins.length === 1 &&
        isThisLogin(logins[0]) &&
        getSecurityEpoch(userKey) === 0
    );
};

/** The account's security epoch; a legacy record without the field is at epoch 0. */
export const getSecurityEpoch = (userKey: Pick<MongoUserKeyType, 'securityEpoch'>): number =>
    userKey.securityEpoch ?? 0;

/**
 * Match only while the account is still at `epoch`. Epoch 0 also matches a legacy
 * record without the field (`$not: {$gt: 0}` matches 0 and a missing field). A
 * field-level condition, so it composes with any other filter, including `$or`.
 */
const getSecurityEpochFilter = (epoch: number): Filter<MongoUserKeyType> =>
    epoch === 0 ? { securityEpoch: { $not: { $gt: 0 } } } : { securityEpoch: epoch };

/** Pipeline expression: every non-escrow method, plus one confirmed escrow method. */
const confirmedEscrowMethodExpression = (now: Date, shareVersion: number) => ({
    $concatArrays: [
        {
            $filter: {
                input: { $ifNull: ['$recoveryMethods', []] },
                as: 'm',
                cond: { $ne: ['$$m.type', 'escrow'] },
            },
        },
        [
            {
                type: 'escrow',
                createdAt: now,
                confirmationStatus: 'confirmed',
                confirmedAt: now,
                shareVersion,
            },
        ],
    ],
});

/** Persist verified escrow and its confirmed descriptor atomically. */
export const setEscrowBlobByAuthProvider = async (
    authProvider: AuthProviderMapping,
    blob: Omit<EscrowBlob, 'enrollmentEpoch' | 'blobHash'>,
    expectedShareVersion: number,
    pin?: { salt: string },
    carryFrom?: { blob: EscrowBlob; pin: NonNullable<MongoUserKeyType['escrowPin']> },
    authority?: {
        enrollmentEpoch: number;
        expectedBlob?: EscrowBlob;
        expectedPin?: MongoUserKeyType['escrowPin'];
    },
    /**
     * Same-PIN budget refresh after a PIN sign-in (E): write only while the current PIN
     * still shows exactly these charges, so a guess reserved or resolved after the
     * client's check is never wiped by the fresh PIN generation.
     */
    expectedPinCharges?: { failedAttempts: number; verifiedFailedAttempts: number }
): Promise<MongoUserKeyType | null> => {
    const now = new Date();
    const parsed = EscrowBlobValidator.omit({ enrollmentEpoch: true, blobHash: true }).safeParse(
        blob
    );
    if (!parsed.success) throw new Error('Invalid escrow payload');
    const blobHash = escrowBlobIdentity(parsed.data.envelope);
    const assembled = EscrowBlobValidator.safeParse({
        ...parsed.data,
        blobHash,
        enrollmentEpoch: authority?.enrollmentEpoch ?? 1,
    });
    if (!assembled.success) throw new Error('Invalid escrow payload');
    const { enrollmentEpoch: _initialEpoch, ...validated } = assembled.data;
    if (
        validated.shareVersion !== expectedShareVersion ||
        validated.enclaveKeyId !== validated.envelope.keyId
    )
        return null;
    return getUserKeysCollection().findOneAndUpdate(
        {
            ...getAuthProviderFilter(authProvider),
            shareVersion: expectedShareVersion,
            escrowOptedOutAt: { $exists: false },
            ...(carryFrom ? { escrowBlob: carryFrom.blob, escrowPin: carryFrom.pin } : {}),
            ...(expectedPinCharges
                ? {
                      'escrowPin.failedAttempts': expectedPinCharges.failedAttempts,
                      'escrowPin.verifiedFailedAttempts': expectedPinCharges.verifiedFailedAttempts,
                      'escrowPin.disabledAt': { $exists: false },
                  }
                : {}),
            ...(authority
                ? {
                      escrowBlob: authority.expectedBlob ?? { $exists: false },
                      escrowPin: authority.expectedPin ?? { $exists: false },
                  }
                : {}),
        },
        [
            {
                $set: {
                    escrowBlob: {
                        $mergeObjects: [
                            { $literal: validated },
                            {
                                enrollmentEpoch: authority
                                    ? authority.enrollmentEpoch
                                    : {
                                          $add: [
                                              { $ifNull: ['$escrowBlob.enrollmentEpoch', 0] },
                                              1,
                                          ],
                                      },
                            },
                        ],
                    },
                    escrowPin: carryFrom
                        ? { $literal: { ...carryFrom.pin, shareVersion: expectedShareVersion } }
                        : pin
                          ? {
                                $literal: EscrowPinValidator.parse({
                                    salt: pin.salt,
                                    failedAttempts: 0,
                                    enabledAt: now,
                                    shareVersion: expectedShareVersion,
                                }),
                            }
                          : '$$REMOVE',
                    updatedAt: now,
                    recoveryMethods: confirmedEscrowMethodExpression(now, expectedShareVersion),
                },
            },
        ],
        { returnDocument: 'after' }
    );
};

/** No PIN compare reserved within its TTL (missing or all-expired markers). */
const noLiveEscrowPinCompare = (now: Date): Filter<MongoUserKeyType> => ({
    escrowPinCompares: { $not: { $elemMatch: { expiresAt: { $gt: now } } } },
});

export interface ClaimEscrowEnrollmentLeaseInput {
    lease: EscrowEnrollmentLease;
    /** The blob and PIN the caller read; any change since (a compare's charge) misses. */
    expectedBlob?: EscrowBlob;
    expectedPin?: MongoUserKeyType['escrowPin'];
    /** Enroll paths only: an opted-out account never gets a lease. */
    requireOptedIn: boolean;
}

/**
 * Claim the account's PIN-operation lease before an enrollment intent goes to the
 * authority. One atomic write, conditioned on: no other lease (an expired one must be
 * settled first, see the escrow router), no PIN compare in flight, and the exact blob
 * and PIN (so its charges) the caller validated. Returns null, with nothing sent to
 * the authority, when any of those changed. While the lease is held,
 * `reserveEscrowPinAttempt` refuses new compares, so the authority's operation
 * revision cannot move under the intent.
 */
export const claimEscrowEnrollmentLease = async (
    authProvider: AuthProviderMapping,
    input: ClaimEscrowEnrollmentLeaseInput
): Promise<MongoUserKeyType | null> => {
    const lease = EscrowEnrollmentLeaseValidator.parse(input.lease);
    const now = new Date();
    if (lease.expiresAt <= now) return null;
    return getUserKeysCollection().findOneAndUpdate(
        {
            ...getAuthProviderFilter(authProvider),
            shareVersion: lease.shareVersion,
            ...(input.requireOptedIn ? { escrowOptedOutAt: { $exists: false } } : {}),
            escrowBlob: input.expectedBlob ?? { $exists: false },
            escrowPin: input.expectedPin ?? { $exists: false },
            escrowEnrollmentLease: { $exists: false },
            ...noLiveEscrowPinCompare(now),
        },
        { $set: { escrowEnrollmentLease: lease, updatedAt: now } },
        { returnDocument: 'after' }
    );
};

/** Drop a lease the authority provably did not commit (or that cannot be adopted). */
export const releaseEscrowEnrollmentLease = async (
    authProvider: AuthProviderMapping,
    leaseId: string
): Promise<void> => {
    await getUserKeysCollection().updateOne(
        { ...getAuthProviderFilter(authProvider), 'escrowEnrollmentLease.id': leaseId },
        { $unset: { escrowEnrollmentLease: '' }, $set: { updatedAt: new Date() } }
    );
};

export interface EscrowAuthorityCommit {
    /** The authority's committed envelope; null for a disable. */
    envelope: EscrowBlob['envelope'] | null;
    authorityGeneration: string;
    enrollmentVersion: number;
    enrollmentEpoch: number;
    receipt?: AuthorityRecord;
    stateProof?: AuthorityRecord;
}

/**
 * Persist an authority commit made under `lease` and release the lease in the same
 * update. Conditioned on holding the lease (not on PIN charges: no compare can start
 * while it is held) and on the blob identity it replaced, so a concurrent compare can
 * no longer make the write miss after the authority committed. `adoptWithoutLease`
 * also accepts a lease that is already gone; only callers that verified the commit
 * against the authority's current state may set it.
 */
export const commitEscrowEnrollmentLease = async (
    authProvider: AuthProviderMapping,
    lease: EscrowEnrollmentLease,
    commit: EscrowAuthorityCommit,
    { adoptWithoutLease = false }: { adoptWithoutLease?: boolean } = {}
): Promise<MongoUserKeyType | null> => {
    const now = new Date();
    const filter: Filter<MongoUserKeyType> = {
        ...getAuthProviderFilter(authProvider),
        shareVersion: lease.shareVersion,
        ...(lease.sourceBlobHash
            ? { 'escrowBlob.blobHash': lease.sourceBlobHash }
            : { escrowBlob: { $exists: false } }),
        ...(adoptWithoutLease
            ? {
                  $or: [
                      { 'escrowEnrollmentLease.id': lease.id },
                      { escrowEnrollmentLease: { $exists: false } },
                  ],
              }
            : { 'escrowEnrollmentLease.id': lease.id }),
    };
    if (lease.action === 'disable') {
        if (commit.envelope) return null;
        return getUserKeysCollection().findOneAndUpdate(
            filter,
            {
                $unset: {
                    escrowBlob: '',
                    escrowPin: '',
                    escrowEnrollmentLease: '',
                    escrowContactDigest: '',
                },
                $pull: { recoveryMethods: { type: 'escrow' } },
                $set: { updatedAt: now, ...(lease.optOut ? { escrowOptedOutAt: now } : {}) },
            },
            { returnDocument: 'after' }
        );
    }
    if (!commit.envelope) return null;
    const blob = EscrowBlobValidator.safeParse({
        envelope: commit.envelope,
        enclaveKeyId: commit.envelope.keyId,
        enclaveMode: 'nitro',
        measurements: lease.measurements,
        shareVersion: lease.shareVersion,
        createdAt: now,
        authorityGeneration: commit.authorityGeneration,
        enrollmentVersion: commit.enrollmentVersion,
        enrollmentEpoch: commit.enrollmentEpoch,
        blobHash: escrowBlobIdentity(commit.envelope),
        ...(commit.receipt ? { commitReceipt: commit.receipt } : {}),
        ...(commit.stateProof ? { authorityStateProof: commit.stateProof } : {}),
    });
    if (!blob.success) throw new Error('Invalid escrow payload');
    if (lease.pin === 'fresh' && !lease.pinSalt) throw new Error('Invalid escrow payload');
    return getUserKeysCollection().findOneAndUpdate(
        { ...filter, escrowOptedOutAt: { $exists: false } },
        [
            {
                $set: {
                    escrowBlob: { $literal: blob.data },
                    escrowPin:
                        lease.pin === 'fresh'
                            ? {
                                  $literal: EscrowPinValidator.parse({
                                      salt: lease.pinSalt,
                                      failedAttempts: 0,
                                      enabledAt: now,
                                      shareVersion: lease.shareVersion,
                                  }),
                              }
                            : lease.pin === 'keep'
                              ? {
                                    $cond: [
                                        { $eq: [{ $type: '$escrowPin' }, 'object'] },
                                        {
                                            $mergeObjects: [
                                                '$escrowPin',
                                                { shareVersion: lease.shareVersion },
                                            ],
                                        },
                                        '$$REMOVE',
                                    ],
                                }
                              : '$$REMOVE',
                    escrowEnrollmentLease: '$$REMOVE',
                    // LC-2409: an enroll/replace seals the intent's contact (no digest: no
                    // contact, or unknown); a carry or rewrap keeps the sealed contact.
                    ...(lease.action === 'enroll' || lease.action === 'replace'
                        ? {
                              escrowContactDigest: lease.contactDigest
                                  ? { $literal: lease.contactDigest }
                                  : '$$REMOVE',
                          }
                        : {}),
                    updatedAt: now,
                    // A rewrap only re-seals the confirmed copy: its descriptor stands.
                    ...(lease.action === 'rewrap'
                        ? {}
                        : {
                              recoveryMethods: confirmedEscrowMethodExpression(
                                  now,
                                  lease.shareVersion
                              ),
                          }),
                },
            },
        ],
        { returnDocument: 'after' }
    );
};

/**
 * P9.3: migrates an escrow blob sealed under a previous enclave key onto the
 * current one. Atomic compare-and-swap against the OLD envelope/blob object
 * AND the unchanged `escrowPin` (read at the same time as `oldBlob`, so ANY
 * concurrent write to this account since — a re-enroll, a PIN change, an
 * opt-out — loses the race safely rather than overwriting a stale
 * assumption), even though this write never touches `escrowPin` itself.
 * Writes the new envelope under the CURRENT `enclaveKeyId`, a fresh
 * Rust-order `blobHash` (identical algorithm to `setEscrowBlobByAuthProvider`),
 * the SAME `enrollmentEpoch` and `shareVersion` — `escrowPin` is left
 * exactly as read. Lost race (version bump, opt-out, or any other change
 * since `oldBlob`/`oldPin` were read) -> null, no-op; callers retry on a
 * later job run rather than treating this as an error.
 */
export const rewrapEscrowBlobByAuthProvider = async (
    authProvider: AuthProviderMapping,
    oldBlob: EscrowBlob,
    oldPin: MongoUserKeyType['escrowPin'],
    newEnvelope: EscrowBlob['envelope'],
    identity: Pick<EscrowBlob, 'enclaveKeyId' | 'enclaveMode' | 'measurements'>,
    authority?: Pick<AuthorityMutationResult, 'authorityGeneration' | 'enrollmentVersion'> & {
        receipt?: AuthorityRecord;
        stateProof?: AuthorityRecord;
    }
): Promise<MongoUserKeyType | null> => {
    const now = new Date();
    const blobHash = escrowBlobIdentity(newEnvelope);
    const parsed = EscrowBlobValidator.safeParse({
        envelope: newEnvelope,
        enclaveKeyId: identity.enclaveKeyId,
        enclaveMode: identity.enclaveMode,
        measurements: identity.measurements,
        shareVersion: oldBlob.shareVersion,
        blobHash,
        enrollmentEpoch: oldBlob.enrollmentEpoch,
        createdAt: now,
        ...(authority
            ? {
                  authorityGeneration: authority.authorityGeneration,
                  enrollmentVersion: authority.enrollmentVersion,
                  commitReceipt: authority.receipt,
                  authorityStateProof: authority.stateProof,
              }
            : {}),
    });
    if (!parsed.success || parsed.data.enclaveKeyId !== parsed.data.envelope.keyId) return null;
    const filter: Filter<MongoUserKeyType> = {
        ...getAuthProviderFilter(authProvider),
        escrowBlob: oldBlob,
        escrowOptedOutAt: { $exists: false },
        ...(oldPin ? { escrowPin: oldPin } : { escrowPin: { $exists: false } }),
        // Never under a PIN-operation lease: its intent replaces this blob.
        escrowEnrollmentLease: { $exists: false },
    };
    return getUserKeysCollection().findOneAndUpdate(
        filter,
        { $set: { escrowBlob: parsed.data, updatedAt: now } },
        { returnDocument: 'after' }
    );
};

/**
 * P9.3 migration job candidates: escrow blobs still sealed under any of the
 * given (previous) enclave keys. Never returns opted-out accounts — escrow
 * is fully disabled for them, so there is nothing to migrate. Bounded by
 * `limit`, mirroring `findEscrowHoldsDueForReminder`'s own batch shape.
 */
export const findUserKeysWithEscrowBlobKeyId = async (
    keyIds: string[],
    limit: number
): Promise<MongoUserKeyType[]> =>
    getUserKeysCollection()
        .find({
            'escrowBlob.enclaveKeyId': { $in: keyIds },
            escrowOptedOutAt: { $exists: false },
        })
        .limit(limit)
        .toArray();

export const clearEscrowByAuthProvider = async (
    authProvider: AuthProviderMapping,
    {
        optOut,
        expected,
    }: { optOut: boolean; expected?: { blob?: EscrowBlob; pin?: MongoUserKeyType['escrowPin'] } }
): Promise<MongoUserKeyType | null> => {
    const now = new Date();
    return getUserKeysCollection().findOneAndUpdate(
        {
            ...getAuthProviderFilter(authProvider),
            ...(expected
                ? {
                      escrowBlob: expected.blob ?? { $exists: false },
                      escrowPin: expected.pin ?? { $exists: false },
                  }
                : {}),
        },
        {
            $unset: { escrowBlob: '', escrowPin: '', escrowContactDigest: '' },
            $pull: { recoveryMethods: { type: 'escrow' } },
            $set: { updatedAt: now, ...(optOut ? { escrowOptedOutAt: now } : {}) },
        },
        { returnDocument: 'after' }
    );
};

export const setEscrowOptInByAuthProvider = async (
    authProvider: AuthProviderMapping
): Promise<MongoUserKeyType | null> =>
    getUserKeysCollection().findOneAndUpdate(
        getAuthProviderFilter(authProvider),
        { $unset: { escrowOptedOutAt: '' }, $set: { updatedAt: new Date() } },
        { returnDocument: 'after' }
    );

/**
 * Reserve before claiming a hold or invoking the enclave; never read-then-increment.
 * Refused while a PIN-operation lease is held (an expired one too: the router settles
 * it first). With `compareId`, also records the compare as in flight until
 * `releaseEscrowPinCompare` (or its TTL), so no lease can be claimed under it.
 */
export const reserveEscrowPinAttempt = async (
    authProvider: AuthProviderMapping,
    shareVersion: number,
    expectedCiphertext?: string,
    compareId?: string
): Promise<MongoUserKeyType | null> => {
    const now = new Date();
    return getUserKeysCollection().findOneAndUpdate(
        {
            ...getAuthProviderFilter(authProvider),
            shareVersion,
            'escrowPin.shareVersion': shareVersion,
            'escrowPin.failedAttempts': { $lt: ESCROW_PIN_MAX_ATTEMPTS },
            'escrowPin.disabledAt': { $exists: false },
            escrowEnrollmentLease: { $exists: false },
            ...(expectedCiphertext === undefined
                ? {}
                : { 'escrowBlob.envelope.ciphertext': expectedCiphertext }),
        },
        [
            {
                $set: {
                    // Legacy charged history may include unresolved reservations. Keep
                    // its budget, but never infer verified mismatches from it.
                    'escrowPin.verifiedFailedAttempts': {
                        $ifNull: ['$escrowPin.verifiedFailedAttempts', 0],
                    },
                    'escrowPin.failedAttempts': { $add: ['$escrowPin.failedAttempts', 1] },
                    ...(compareId === undefined
                        ? {}
                        : {
                              escrowPinCompares: {
                                  $concatArrays: [
                                      {
                                          $filter: {
                                              input: { $ifNull: ['$escrowPinCompares', []] },
                                              as: 'c',
                                              cond: { $gt: ['$$c.expiresAt', now] },
                                          },
                                      },
                                      [
                                          {
                                              id: compareId,
                                              expiresAt: new Date(
                                                  now.getTime() + ESCROW_PIN_COMPARE_TTL_MS
                                              ),
                                          },
                                      ],
                                  ],
                              },
                          }),
                    updatedAt: now,
                },
            },
        ],
        { returnDocument: 'after' }
    );
};

/** The authority answered this compare (or it never reached it); it no longer blocks a lease. */
export const releaseEscrowPinCompare = async (
    authProvider: AuthProviderMapping,
    compareId: string
): Promise<void> => {
    await getUserKeysCollection().updateOne(getAuthProviderFilter(authProvider), {
        $pull: { escrowPinCompares: { id: compareId } },
    });
};

/** Refund infrastructure/claim failures without modifying a replacement PIN enrollment. */
export const refundEscrowPinAttempt = async (
    authProvider: AuthProviderMapping,
    shareVersion: number,
    expectedCiphertext: string
): Promise<void> => {
    await getUserKeysCollection().updateOne(
        {
            ...getAuthProviderFilter(authProvider),
            shareVersion,
            'escrowPin.shareVersion': shareVersion,
            'escrowPin.failedAttempts': { $gt: 0 },
            'escrowPin.disabledAt': { $exists: false },
            'escrowBlob.envelope.ciphertext': expectedCiphertext,
        },
        { $inc: { 'escrowPin.failedAttempts': -1 }, $set: { updatedAt: new Date() } }
    );
};

/** Only an enclave mismatch can advance verified failures and atomically disable a PIN. */
export const recordEscrowPinFailure = async (
    authProvider: AuthProviderMapping,
    shareVersion: number,
    expectedCiphertext: string
): Promise<MongoUserKeyType | null> =>
    getUserKeysCollection().findOneAndUpdate(
        {
            ...getAuthProviderFilter(authProvider),
            shareVersion,
            'escrowPin.shareVersion': shareVersion,
            'escrowBlob.envelope.ciphertext': expectedCiphertext,
            'escrowPin.disabledAt': { $exists: false },
        },
        [
            {
                $set: {
                    'escrowPin.verifiedFailedAttempts': {
                        $add: ['$escrowPin.verifiedFailedAttempts', 1],
                    },
                    updatedAt: new Date(),
                },
            },
            {
                $set: {
                    'escrowPin.disabledAt': {
                        $cond: [
                            {
                                $gte: [
                                    '$escrowPin.verifiedFailedAttempts',
                                    ESCROW_PIN_MAX_ATTEMPTS,
                                ],
                            },
                            '$$NOW',
                            '$$REMOVE',
                        ],
                    },
                },
            },
        ],
        { returnDocument: 'after' }
    );

export const disableEscrowPin = async (
    authProvider: AuthProviderMapping,
    shareVersion?: number,
    expectedCiphertext?: string
): Promise<boolean> => {
    const result = await getUserKeysCollection().updateOne(
        {
            ...getAuthProviderFilter(authProvider),
            escrowPin: { $exists: true },
            'escrowPin.verifiedFailedAttempts': { $gte: ESCROW_PIN_MAX_ATTEMPTS },
            ...(shareVersion === undefined ? {} : { 'escrowPin.shareVersion': shareVersion }),
            ...(expectedCiphertext === undefined
                ? {}
                : { 'escrowBlob.envelope.ciphertext': expectedCiphertext }),
        },
        { $set: { 'escrowPin.disabledAt': new Date(), updatedAt: new Date() } }
    );
    return result.matchedCount === 1;
};

const addRecoveryMethodWithFilter = async (
    filter: Filter<MongoUserKeyType>,
    recoveryMethod: RecoveryMethod
): Promise<void> => {
    const collection = getUserKeysCollection();
    const now = new Date();

    // For passkeys, scope the $pull by credentialId so multiple passkeys
    // (each with a unique credentialId) can coexist. For other types
    // (backup, phrase, email) there is at most one per type.
    const keepExistingMethod =
        recoveryMethod.type === 'passkey'
            ? {
                  $or: [
                      { $ne: ['$$method.type', recoveryMethod.type] },
                      {
                          $ne: [
                              { $ifNull: ['$$method.credentialId', null] },
                              recoveryMethod.credentialId ?? null,
                          ],
                      },
                  ],
              }
            : { $ne: ['$$method.type', recoveryMethod.type] };

    await collection.updateOne(filter, [
        {
            $set: {
                recoveryMethods: {
                    $concatArrays: [
                        {
                            $filter: {
                                input: { $ifNull: ['$recoveryMethods', []] },
                                as: 'method',
                                cond: keepExistingMethod,
                            },
                        },
                        [{ $literal: recoveryMethod }],
                    ],
                },
                updatedAt: now,
            },
        },
    ]);
};

export const addRecoveryMethodToUserKeyByAuthProvider = async (
    authProvider: AuthProviderMapping,
    recoveryMethod: RecoveryMethod
): Promise<void> => {
    await addRecoveryMethodWithFilter(getAuthProviderFilter(authProvider), recoveryMethod);
};

export const removeRecoveryMethodFromUserKeyByAuthProvider = async (
    authProvider: AuthProviderMapping,
    type: RecoveryMethod['type'],
    credentialId?: string
): Promise<void> => {
    const pullFilter: Record<string, unknown> = { type };

    if (type === 'passkey' && credentialId) pullFilter.credentialId = credentialId;

    await getUserKeysCollection().updateOne(getAuthProviderFilter(authProvider), {
        $pull: { recoveryMethods: pullFilter },
        ...(type === 'escrow'
            ? {
                  $unset: {
                      escrowBlob: '' as const,
                      escrowPin: '' as const,
                      escrowContactDigest: '' as const,
                  },
              }
            : {}),
        $set: { updatedAt: new Date() },
    });
};

const getRecoveryMethodSelector = (
    type: RecoveryMethod['type'],
    shareVersion: number,
    credentialId?: string
): Record<string, unknown> => ({
    type,
    shareVersion,
    confirmationStatus: 'pending',
    ...(type === 'passkey' && credentialId ? { credentialId } : {}),
});

export const incrementRecoveryConfirmationAttemptsByAuthProvider = async (
    authProvider: AuthProviderMapping,
    shareVersion: number
): Promise<boolean> => {
    const result = await getUserKeysCollection().updateOne(
        {
            ...getAuthProviderFilter(authProvider),
            recoveryMethods: {
                $elemMatch: getRecoveryMethodSelector('email', shareVersion),
            },
        },
        {
            $inc: { 'recoveryMethods.$.confirmationAttempts': 1 },
            $set: { updatedAt: new Date() },
        }
    );

    return result.modifiedCount === 1;
};

export const confirmRecoveryMethodByAuthProvider = async (
    authProvider: AuthProviderMapping,
    type: RecoveryMethod['type'],
    shareVersion: number,
    credentialId?: string
): Promise<boolean> => {
    const selector = getRecoveryMethodSelector(type, shareVersion, credentialId);
    const now = new Date();
    const result = await getUserKeysCollection().updateOne(
        {
            ...getAuthProviderFilter(authProvider),
            recoveryMethods: { $elemMatch: selector },
        },
        {
            $set: {
                'recoveryMethods.$.confirmationStatus': 'confirmed',
                'recoveryMethods.$.confirmedAt': now,
                updatedAt: now,
            },
            $unset: {
                'recoveryMethods.$.confirmationCodeHash': '',
                'recoveryMethods.$.confirmationCodeExpiresAt': '',
                'recoveryMethods.$.confirmationAttempts': '',
                'recoveryMethods.$.confirmationEmail': '',
            },
        }
    );

    return result.modifiedCount === 1;
};

export const markUserKeyMigrated = async (contactMethod: ContactMethod): Promise<void> => {
    const collection = getUserKeysCollection();

    await collection.updateOne(
        {
            'contactMethod.type': contactMethod.type,
            'contactMethod.value': contactMethod.value,
        },
        {
            $set: {
                migratedFromWeb3Auth: true,
                migratedAt: new Date(),
                keyProvider: 'sss',
                updatedAt: new Date(),
            },
        }
    );
};

export const markUserKeyMigratedByAuthProvider = async (
    authProvider: AuthProviderMapping
): Promise<void> => {
    await getUserKeysCollection().updateOne(getAuthProviderFilter(authProvider), {
        $set: {
            migratedFromWeb3Auth: true,
            migratedAt: new Date(),
            keyProvider: 'sss',
            updatedAt: new Date(),
        },
    });
};

export const markUserKeyMigrationProvisionalByAuthProvider = async (
    authProvider: AuthProviderMapping,
    provisionalCreatedAt: Date
): Promise<boolean> => {
    const result = await getUserKeysCollection().updateOne(
        {
            ...getAuthProviderFilter(authProvider),
            $or: [
                { keyProvider: 'web3auth' },
                { keyProvider: 'sss', sssActivationState: 'provisional' },
            ],
        },
        {
            $set: {
                // Preserve legacy fallback until recovery enrollment activates SSS.
                keyProvider: 'web3auth',
                sssActivationState: 'provisional',
                provisionalCreatedAt,
                updatedAt: new Date(),
            },
        }
    );
    const marked = result.modifiedCount > 0 || result.matchedCount > 0;

    if (marked) {
        // Record the login that derived the legacy key, but only when it provably
        // did: it is the account's sole login and no rebind/revoke has happened. A
        // second login (PIN sign-in) holding the account key could otherwise claim
        // it. Never replace a recorded login; when unsure, record nothing (Web3Auth
        // clients then stop the account: a false negative, never a split).
        await getUserKeysCollection().updateOne(
            {
                ...getAuthProviderFilter(authProvider),
                authProviders: { $size: 1, $elemMatch: authProvider },
                web3AuthLogin: { $exists: false },
                ...getSecurityEpochFilter(0),
            },
            { $set: { web3AuthLogin: authProvider } }
        );
    }

    return marked;
};

/**
 * Commit activation in one document update. The recovery-method predicate is
 * included in the update filter so a concurrent removal cannot violate the
 * activation invariant between validation and commit.
 */
export const activateUserKeyByAuthProvider = async (
    authProvider: AuthProviderMapping,
    shareVersion: number,
    isMigration: boolean
): Promise<boolean> => {
    const now = new Date();
    const migrationFields = isMigration ? { migratedFromWeb3Auth: true, migratedAt: now } : {};
    const result = await getUserKeysCollection().updateOne(
        {
            ...getAuthProviderFilter(authProvider),
            shareVersion,
            sssActivationState: 'provisional',
            recoveryMethods: { $elemMatch: { shareVersion, confirmedAt: { $exists: true } } },
        },
        {
            $set: {
                sssActivationState: 'active',
                keyProvider: 'sss',
                ...migrationFields,
                updatedAt: now,
            },
            $unset: { provisionalCreatedAt: '' },
        }
    );

    return result.modifiedCount === 1;
};

/**
 * Lazily discard abandoned migration shares after the P0-1 TTL. New-user
 * provisional records are excluded because their keyProvider is already SSS.
 *
 * A migration with a confirmed escrow enrollment is not abandoned: the user
 * skipped the PIN, but escrow can recover them, and staying provisional keeps
 * the faster Web3Auth re-derive on new devices. Such records stay until the
 * user activates (e.g. sets a PIN) or operators activate them before Web3Auth
 * is retired (Confluence LC: "Production Web3Auth SSS migration runbook").
 */
export const purgeExpiredProvisionalMigrationByAuthProvider = async (
    authProvider: AuthProviderMapping,
    now = new Date()
): Promise<boolean> => {
    const cutoff = new Date(now.getTime() - PROVISIONAL_MIGRATION_TTL_MS);
    const result = await getUserKeysCollection().updateOne(
        {
            ...getAuthProviderFilter(authProvider),
            keyProvider: 'web3auth',
            sssActivationState: 'provisional',
            provisionalCreatedAt: { $lte: cutoff },
            $nor: [
                {
                    escrowBlob: { $exists: true },
                    recoveryMethods: {
                        $elemMatch: { type: 'escrow', confirmationStatus: 'confirmed' },
                    },
                },
            ],
        },
        {
            $set: {
                recoveryMethods: [],
                previousAuthShares: [],
                updatedAt: now,
            },
            $unset: {
                authShare: '',
                escrowBlob: '',
                escrowPin: '',
                escrowContactDigest: '',
                shareUpdatedAt: '',
                sssActivationState: '',
                provisionalCreatedAt: '',
            },
        }
    );

    return result.modifiedCount === 1;
};

export const setRecoveryEmail = async (
    contactMethod: ContactMethod,
    email: string
): Promise<void> => {
    const collection = getUserKeysCollection();

    await collection.updateOne(
        {
            'contactMethod.type': contactMethod.type,
            'contactMethod.value': contactMethod.value,
        },
        {
            $set: {
                recoveryEmail: email.trim().toLowerCase(),
                recoveryEmailVerifiedAt: new Date(),
                updatedAt: new Date(),
            },
        }
    );
};

export const setRecoveryEmailByAuthProvider = async (
    authProvider: AuthProviderMapping,
    email: string
): Promise<void> => {
    await getUserKeysCollection().updateOne(getAuthProviderFilter(authProvider), {
        $set: {
            recoveryEmail: email.trim().toLowerCase(),
            recoveryEmailVerifiedAt: new Date(),
            updatedAt: new Date(),
        },
    });
};

/** Remove the account's recovery email only while it is still `email`. Idempotent. */
export const clearRecoveryEmailIfUnchanged = async (
    userKeyId: NonNullable<MongoUserKeyType['_id']>,
    email: string
): Promise<void> => {
    await getUserKeysCollection().updateOne(
        { _id: userKeyId, recoveryEmail: email },
        {
            $unset: { recoveryEmail: '', recoveryEmailVerifiedAt: '' },
            $set: { updatedAt: new Date() },
        }
    );
};

export const upgradeContactMethod = async (
    oldContactMethod: ContactMethod,
    newContactMethod: ContactMethod
): Promise<boolean> => {
    const collection = getUserKeysCollection();

    // Check that the new contact method isn't already in use by another UserKey
    const conflict = await collection.findOne({
        'contactMethod.type': newContactMethod.type,
        'contactMethod.value': newContactMethod.value,
    });

    if (conflict) {
        return false;
    }

    const result = await collection.updateOne(
        {
            'contactMethod.type': oldContactMethod.type,
            'contactMethod.value': oldContactMethod.value,
        },
        {
            $set: {
                contactMethod: newContactMethod,
                updatedAt: new Date(),
            },
        }
    );

    return result.modifiedCount > 0;
};

export const upgradeContactMethodByAuthProvider = async (
    authProvider: AuthProviderMapping,
    expectedOldContactMethod: ContactMethod,
    newContactMethod: ContactMethod
): Promise<boolean> => {
    const result = await getUserKeysCollection().updateOne(
        {
            ...getAuthProviderFilter(authProvider),
            'contactMethod.type': expectedOldContactMethod.type,
            'contactMethod.value': expectedOldContactMethod.value,
        },
        {
            $set: {
                contactMethod: newContactMethod,
                updatedAt: new Date(),
            },
        }
    );

    return result.modifiedCount > 0;
};

/**
 * Compare-and-set the contact method of one account by id: only while it still equals
 * `expected` (undefined: no contact method). Returns true when the contact now equals `next` (already equal included).
 */
export const setContactMethodIfUnchanged = async (
    userKeyId: NonNullable<MongoUserKeyType['_id']>,
    expected: ContactMethod | undefined,
    next: ContactMethod
): Promise<boolean> => {
    const result = await getUserKeysCollection().updateOne(
        expected
            ? {
                  _id: userKeyId,
                  'contactMethod.type': expected.type,
                  'contactMethod.value': expected.value,
              }
            : { _id: userKeyId, contactMethod: { $exists: false } },
        { $set: { contactMethod: next, updatedAt: new Date() } }
    );
    if (result.matchedCount > 0) return true;
    const current = await getUserKeysCollection().findOne(
        { _id: userKeyId },
        { projection: { contactMethod: 1 } }
    );
    return current?.contactMethod?.type === next.type && current.contactMethod.value === next.value;
};

export const deleteUserKey = async (contactMethod: ContactMethod): Promise<void> => {
    const collection = getUserKeysCollection();

    await collection.deleteOne({
        'contactMethod.type': contactMethod.type,
        'contactMethod.value': contactMethod.value,
    });
};

export const deleteUserKeyByAuthProvider = async (
    authProvider: AuthProviderMapping,
    keyId: string,
    primaryDid: string
): Promise<boolean> => {
    const result = await getUserKeysCollection().deleteOne({
        ...getAuthProviderFilter(authProvider),
        _id: keyId,
        primaryDid,
    });
    return result.deletedCount === 1;
};

export interface CompleteIdentityRebindInput {
    oldAuthProvider: AuthProviderMapping;
    newAuthProvider: AuthProviderMapping;
    newContactMethod: ContactMethod;
    primaryDid: string;
    authShare: ServerEncryptedShare;
    /**
     * Only commit if the account is still at this share version. Set for tokens minted
     * by a PIN release, so a stale token cannot undo a later "Secure my account".
     */
    expectedShareVersion?: number;
    /**
     * The security epoch the recovery token was minted at. Required: the write only
     * lands while the account is still at this epoch, so any token minted before a
     * revoke or another wiping rebind is rejected atomically.
     */
    expectedSecurityEpoch: number;
}

/**
 * The security rotation shared by identity rebind and "Secure my account": a new
 * auth share at `shareVersion + 1`, every historical auth share purged (so device
 * shares from the old split stop working), every recovery method kept only as an
 * unconfirmed descriptor (their external shares belong to the old split), and
 * escrow cleared (the client re-enrolls on the new split).
 */
const buildSecurityRotationUpdate = (
    existing: MongoUserKeyType,
    authShare: ServerEncryptedShare,
    now: Date
): {
    shareVersion: number;
    recoveryMethods: RecoveryMethod[];
    $set: Record<string, unknown>;
    $unset: Record<string, ''>;
    $inc: { securityEpoch: 1 };
} => {
    const shareVersion = (existing.shareVersion ?? 1) + 1;
    const recoveryMethods = (existing.recoveryMethods ?? []).map(method => ({
        type: method.type,
        createdAt: now,
        confirmationStatus: 'pending' as const,
        credentialId: method.credentialId,
        shareVersion,
    }));

    return {
        shareVersion,
        recoveryMethods,
        $set: {
            authShare,
            shareVersion,
            shareUpdatedAt: now,
            previousAuthShares: [],
            recoveryMethods,
            keyProvider: 'sss',
            // The new split has no confirmed recovery method yet. SSS records
            // are excluded from provisional migration cleanup (Web3Auth only).
            sssActivationState: 'provisional',
            updatedAt: now,
        },
        // The PIN-operation lease and compare markers go with the escrow they guard,
        // so the client's immediate re-enrollment on the new split is not refused as
        // busy. Nothing they cover can land here any more: every lease commit, settle
        // adoption and compare write is conditioned on the old `shareVersion` (bumped
        // above), and at the authority the re-enrollment's intent is a Replace of its
        // current copy at its current enrollment version, so a superseded intent that
        // lands first only makes it refuse and re-read, never diverge.
        $unset: {
            provisionalCreatedAt: '',
            escrowBlob: '',
            escrowPin: '',
            escrowContactDigest: '',
            escrowEnrollmentLease: '',
            escrowPinCompares: '',
        },
        // Every wiping rotation retires every recovery token minted before it.
        $inc: { securityEpoch: 1 },
    };
};

/**
 * Atomically bind a replacement login identity and commit a security rotation.
 * Historical auth shares are purged. Existing recovery methods are retained only
 * as unconfirmed descriptors because their external shares belong to the old split.
 */
export const completeIdentityRebind = async (
    input: CompleteIdentityRebindInput
): Promise<{
    shareVersion: number;
    methodsRequiringConfirmation: RecoveryMethod['type'][];
} | null> => {
    const collection = getUserKeysCollection();
    const existing = await collection.findOne({
        ...getAuthProviderFilter(input.oldAuthProvider),
        primaryDid: input.primaryDid,
    });

    if (!existing) return null;
    if (
        input.expectedShareVersion !== undefined &&
        (existing.shareVersion ?? 1) !== input.expectedShareVersion
    ) {
        return null;
    }
    if (getSecurityEpoch(existing) !== input.expectedSecurityEpoch) return null;

    const providerConflict = await collection.findOne({
        ...getAuthProviderFilter(input.newAuthProvider),
        ...(existing._id ? { _id: { $ne: existing._id } } : {}),
    });

    if (providerConflict) return null;

    const now = new Date();
    const remainingAuthProviders = (existing.authProviders ?? []).filter(
        provider =>
            provider.type !== input.oldAuthProvider.type || provider.id !== input.oldAuthProvider.id
    );
    const authProviders = remainingAuthProviders.some(
        provider =>
            provider.type === input.newAuthProvider.type && provider.id === input.newAuthProvider.id
    )
        ? remainingAuthProviders
        : [...remainingAuthProviders, input.newAuthProvider];
    const rotation = buildSecurityRotationUpdate(existing, input.authShare, now);
    const result = await collection.findOneAndUpdate(
        {
            ...getAuthProviderFilter(input.oldAuthProvider),
            primaryDid: input.primaryDid,
            shareVersion: existing.shareVersion ?? 1,
            ...getSecurityEpochFilter(input.expectedSecurityEpoch),
        },
        {
            $set: {
                ...rotation.$set,
                authProviders,
                contactMethod: input.newContactMethod,
            },
            $unset: rotation.$unset,
            $inc: rotation.$inc,
        },
        { returnDocument: 'after' }
    );

    if (!result) return null;

    return {
        shareVersion: rotation.shareVersion,
        methodsRequiringConfirmation: rotation.recoveryMethods.map(method => method.type),
    };
};

export interface LinkAuthProviderKeepingSharesInput {
    oldAuthProvider: AuthProviderMapping;
    newAuthProvider: AuthProviderMapping;
    primaryDid: string;
    /** The share version the PIN release unlocked; the link only lands at that version. */
    shareVersion: number;
    /** The security epoch the PIN-release token was minted at; enforced in the write. */
    securityEpoch: number;
}

/**
 * PIN sign-in with a different login (keep mode): add the new login to the account
 * without rotating. Shares, history, recovery methods, escrow, activation state and
 * the contact method are untouched, and the old login stays linked. Returns null
 * when the new login belongs to another account or the account moved past
 * `shareVersion` (a concurrent rotation or revoke), so a revoke is never undone.
 */
export const linkAuthProviderKeepingShares = async (
    input: LinkAuthProviderKeepingSharesInput
): Promise<{ shareVersion: number } | null> => {
    const collection = getUserKeysCollection();
    const existing = await collection.findOne({
        ...getAuthProviderFilter(input.oldAuthProvider),
        primaryDid: input.primaryDid,
    });

    if (!existing) return null;
    if (getSecurityEpoch(existing) !== input.securityEpoch) return null;

    const providerConflict = await collection.findOne({
        ...getAuthProviderFilter(input.newAuthProvider),
        ...(existing._id ? { _id: { $ne: existing._id } } : {}),
    });

    if (providerConflict) return null;

    const result = await collection.findOneAndUpdate(
        {
            ...getAuthProviderFilter(input.oldAuthProvider),
            primaryDid: input.primaryDid,
            shareVersion: input.shareVersion,
            ...getSecurityEpochFilter(input.securityEpoch),
        },
        {
            $addToSet: { authProviders: input.newAuthProvider },
            $set: { updatedAt: new Date() },
        },
        { returnDocument: 'after' }
    );

    return result ? { shareVersion: input.shareVersion } : null;
};

export interface RevokeOtherDeviceSharesInput {
    authProvider: AuthProviderMapping;
    primaryDid: string;
    /** The version the caller split from; any concurrent rotation makes the revoke miss. */
    expectedShareVersion: number;
    authShare: ServerEncryptedShare;
    /**
     * The exact login list the caller read (as stored). When set, a login linked or removed
     * concurrently makes the revoke miss instead of unlinking a login the caller never saw.
     */
    expectedAuthProviders?: AuthProviderMapping[];
}

/**
 * "Secure my account" / "Sign out of all other devices": the same security rotation
 * as an identity rebind, and every login except the caller's is unlinked (a login
 * added by a lost-login PIN sign-in must not survive the revoke). The contact method
 * is unchanged. One CAS document update on `{provider, primaryDid,
 * expectedShareVersion}`, so it either lands whole or not at all. Returns null on a
 * version miss.
 *
 * This rotates shares, not the key: a device that already holds the private key is
 * not evicted (SECURITY.md D19).
 */
export const revokeOtherDeviceShares = async (
    input: RevokeOtherDeviceSharesInput
): Promise<{
    shareVersion: number;
    methodsRequiringConfirmation: RecoveryMethod['type'][];
} | null> => {
    const collection = getUserKeysCollection();
    const filter = {
        $and: [
            getAuthProviderFilter(input.authProvider),
            { primaryDid: input.primaryDid, shareVersion: input.expectedShareVersion },
            // When the caller acted on a specific set of logins (e.g. pinned ClassLink
            // identities to them), only commit while that set is unchanged: a login linked in
            // between would otherwise be unlinked without that work. The miss surfaces as
            // CONFLICT; retry. Added to, never replacing, the caller-login check above.
            ...(input.expectedAuthProviders
                ? [{ authProviders: input.expectedAuthProviders }]
                : []),
        ],
    };
    const existing = await collection.findOne(filter);

    if (!existing) return null;

    const rotation = buildSecurityRotationUpdate(existing, input.authShare, new Date());
    const result = await collection.findOneAndUpdate(
        filter,
        {
            $set: { ...rotation.$set, authProviders: [input.authProvider] },
            $unset: rotation.$unset,
            $inc: rotation.$inc,
        },
        { returnDocument: 'after' }
    );

    if (!result) return null;

    return {
        shareVersion: rotation.shareVersion,
        methodsRequiringConfirmation: rotation.recoveryMethods.map(method => method.type),
    };
};
