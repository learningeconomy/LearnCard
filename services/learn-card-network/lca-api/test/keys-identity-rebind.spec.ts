import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'crypto';

import {
    encryptEscrowBlob,
    generateEscrowKeyPair,
    openEscrowRelease,
    reconstructPrivateKey,
    splitPrivateKey,
} from '@learncard/sss-key-manager';
import { client } from '@mongo';
import { environment } from '@environment';
import { encryptAuthShare } from '@helpers/shareEncryption.helpers';
import cache from '@cache';
import {
    createRecoverySession,
    getRecoveryOtpAttemptsCacheKey,
    getRecoveryOtpCacheKey,
    getRecoveryOtpLockCacheKey,
    getRecoverySessionCacheKey,
    MAX_RECOVERY_OTP_ATTEMPTS,
} from '@cache/recoverySessions';
import {
    createUserKeysIndexes,
    getEscrowHoldsCollection,
    getUserKeysCollection,
    purgeExpiredProvisionalMigrationByAuthProvider,
    revokeOtherDeviceShares,
    upsertUserKeyByAuthProvider,
    type MongoUserKeyType,
} from '@models';
import * as delivery from '../src/services/delivery';
import { __setEscrowEnclaveForTests } from '../src/services/escrow-enclave';
import { Collection } from 'mongodb';
import {
    getClassLinkIdentitiesCollection,
    upsertClassLinkIdentity,
} from '../src/models/ClassLinkIdentity';
import { getAuthSubjectsCollection } from '../src/models/AuthSubject';
import { getClassLinkConfig } from '../src/helpers/classlink.config';
import { e2eAdminAuth } from '../src/helpers/firebaseAdminAuth.helpers';

vi.mock('../src/helpers/classlink.config', async importOriginal => {
    const actual = await importOriginal<typeof import('../src/helpers/classlink.config')>();
    return { ...actual, getClassLinkConfig: vi.fn(actual.getClassLinkConfig) };
});

import { getClient, getUser } from './helpers/getClient';

const makeMockToken = (email: string, uid: string): string => {
    const payload = Buffer.from(JSON.stringify({ sub: uid, email })).toString('base64url');

    return `header.${payload}.signature`;
};

const makeRecoverableUser = (
    loginEmail: string,
    recoveryEmail: string,
    uid: string,
    primaryDid: string
): MongoUserKeyType => {
    const now = new Date();

    return {
        contactMethod: { type: 'email', value: loginEmail },
        authProviders: [{ type: 'firebase', id: uid }],
        primaryDid,
        linkedDids: [],
        keyProvider: 'sss',
        authShare: { encryptedData: 'version-one-auth-share', encryptedDek: '', iv: '' },
        shareVersion: 2,
        shareUpdatedAt: now,
        previousAuthShares: [
            {
                authShare: { encryptedData: 'version-one-auth-share', encryptedDek: '', iv: '' },
                shareVersion: 1,
                createdAt: now,
            },
        ],
        securityLevel: 'enhanced',
        recoveryMethods: [
            {
                type: 'phrase',
                createdAt: now,
                confirmationStatus: 'confirmed',
                confirmedAt: now,
                shareVersion: 1,
            },
        ],
        recoveryEmail,
        recoveryEmailVerifiedAt: now,
        migratedFromWeb3Auth: false,
        sssActivationState: 'active',
        createdAt: now,
        updatedAt: now,
    };
};

beforeAll(async () => {
    process.env.IS_E2E_TEST = 'true';
    process.env.SEED ||= 'a'.repeat(64);
    await client.connect();
    await createUserKeysIndexes();
});

afterAll(async () => {
    await client.close();
});

describe('P0-3 lost-identity recovery sessions', () => {
    const startAndReadCode = async (recoveryEmail: string): Promise<string> => {
        const send = vi.fn().mockResolvedValue(undefined);
        vi.spyOn(delivery, 'getDeliveryService').mockReturnValue({ send });

        await getClient().keys.startRecoverySession({ email: recoveryEmail });

        const call = send.mock.calls[0]?.[0] as
            { templateModel?: { verificationCode?: string } } | undefined;
        const code = call?.templateModel?.verificationCode;

        if (!code) throw new Error('Recovery OTP was not delivered in the test');

        return code;
    };

    it('locks the OTP after five incorrect attempts', async () => {
        const suffix = `${Date.now()}-${randomUUID()}`;
        const recoveryEmail = `recovery-lock-${suffix}@example.com`;
        const loginEmail = `old-lock-${suffix}@example.edu`;
        const { learnCard } = await getUser('b'.repeat(64));
        const collection = getUserKeysCollection();

        await collection.insertOne(
            makeRecoverableUser(loginEmail, recoveryEmail, `old-${suffix}`, learnCard.id.did())
        );

        try {
            const correctCode = await startAndReadCode(recoveryEmail);

            for (let attempt = 1; attempt <= 4; attempt += 1) {
                await expect(
                    getClient().keys.verifyRecoverySession({ email: recoveryEmail, code: '000000' })
                ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
            }

            await expect(
                getClient().keys.verifyRecoverySession({ email: recoveryEmail, code: '000000' })
            ).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
            await expect(
                getClient().keys.verifyRecoverySession({ email: recoveryEmail, code: correctCode })
            ).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
        } finally {
            vi.restoreAllMocks();
            await collection.deleteMany({ recoveryEmail });
        }
    });

    it('atomically caps concurrent incorrect OTP attempts and engages the lock', async () => {
        const suffix = `${Date.now()}-${randomUUID()}`;
        const recoveryEmail = `recovery-concurrent-lock-${suffix}@example.com`;
        const loginEmail = `old-concurrent-lock-${suffix}@example.edu`;
        const { learnCard } = await getUser(`0${'f'.repeat(63)}`);
        const collection = getUserKeysCollection();

        await collection.insertOne(
            makeRecoverableUser(loginEmail, recoveryEmail, `old-${suffix}`, learnCard.id.did())
        );

        try {
            await startAndReadCode(recoveryEmail);

            const guesses = await Promise.allSettled(
                Array.from({ length: 10 }, () =>
                    getClient().keys.verifyRecoverySession({
                        email: recoveryEmail,
                        code: '000000',
                    })
                )
            );
            const errorCodes = guesses.map(result =>
                result.status === 'rejected'
                    ? (result.reason as { code?: string }).code
                    : 'fulfilled'
            );
            const attempts = Number(
                await cache.node.get(getRecoveryOtpAttemptsCacheKey(recoveryEmail))
            );

            expect(errorCodes).not.toContain('fulfilled');
            expect(errorCodes).toContain('TOO_MANY_REQUESTS');
            expect(attempts).toBe(MAX_RECOVERY_OTP_ATTEMPTS);
            expect(attempts).toBeLessThanOrEqual(MAX_RECOVERY_OTP_ATTEMPTS);
            await expect(cache.node.get(getRecoveryOtpLockCacheKey(recoveryEmail))).resolves.toBe(
                'locked'
            );
            await expect(cache.node.get(getRecoveryOtpCacheKey(recoveryEmail))).resolves.toBeNull();
        } finally {
            vi.restoreAllMocks();
            await collection.deleteMany({ recoveryEmail });
            await cache.node.flushall();
        }
    });

    it('does not count or lock incorrect guesses when no OTP exists', async () => {
        const recoveryEmail = `recovery-no-otp-${Date.now()}-${randomUUID()}@example.com`;
        const guesses = await Promise.allSettled(
            Array.from({ length: 10 }, () =>
                getClient().keys.verifyRecoverySession({
                    email: recoveryEmail,
                    code: '000000',
                })
            )
        );

        expect(
            guesses.every(
                result =>
                    result.status === 'rejected' &&
                    (result.reason as { code?: string }).code === 'BAD_REQUEST'
            )
        ).toBe(true);
        await expect(
            cache.node.get(getRecoveryOtpAttemptsCacheKey(recoveryEmail))
        ).resolves.toBeNull();
        await expect(cache.node.get(getRecoveryOtpLockCacheKey(recoveryEmail))).resolves.toBeNull();
    });

    it('enforces token expiry, one-use replay protection, and route scope', async () => {
        const suffix = `${Date.now()}-${randomUUID()}`;
        const recoveryEmail = `recovery-token-${suffix}@example.com`;
        const loginEmail = `old-token-${suffix}@example.edu`;
        const { learnCard } = await getUser('c'.repeat(64));
        const collection = getUserKeysCollection();

        await collection.insertOne(
            makeRecoverableUser(loginEmail, recoveryEmail, `old-${suffix}`, learnCard.id.did())
        );

        try {
            const code = await startAndReadCode(recoveryEmail);
            const verified = await getClient().keys.verifyRecoverySession({
                email: recoveryEmail,
                code,
            });

            await expect(
                getClient({
                    did: learnCard.id.did(),
                    isChallengeValid: true,
                }).keys.completeRecoveryRebind({
                    recoverySessionToken: verified.recoverySessionToken,
                    newAuthToken: makeMockToken(`new-${suffix}@example.com`, `new-${suffix}`),
                    providerType: 'firebase',
                    primaryDid: learnCard.id.did(),
                    authShare: { encryptedData: 'new-share', encryptedDek: '', iv: '' },
                })
            ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
            await expect(
                getClient().keys.useRecoverySession({
                    recoverySessionToken: verified.recoverySessionToken,
                    type: 'phrase',
                })
            ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
        } finally {
            vi.restoreAllMocks();
            await collection.deleteMany({ recoveryEmail });
            await cache.node.flushall();
        }
    });

    it('rebinds a new UID, purges history, and invalidates old recovery methods', async () => {
        const suffix = `${Date.now()}-${randomUUID()}`;
        const recoveryEmail = `recovery-happy-${suffix}@example.com`;
        const oldLoginEmail = `old-happy-${suffix}@example.edu`;
        const newLoginEmail = `new-happy-${suffix}@example.com`;
        const oldUid = `old-${suffix}`;
        const newUid = `new-${suffix}`;
        const { learnCard } = await getUser('d'.repeat(64));
        const collection = getUserKeysCollection();

        await collection.insertOne(
            makeRecoverableUser(oldLoginEmail, recoveryEmail, oldUid, learnCard.id.did())
        );

        try {
            const code = await startAndReadCode(recoveryEmail);
            const verified = await getClient().keys.verifyRecoverySession({
                email: recoveryEmail,
                code,
            });
            const recovered = await getClient().keys.useRecoverySession({
                recoverySessionToken: verified.recoverySessionToken,
                type: 'phrase',
            });

            expect(recovered.authShare.encryptedData).toBe('version-one-auth-share');
            expect(recovered.shareVersion).toBe(1);
            await expect(
                getClient().keys.useRecoverySession({
                    recoverySessionToken: verified.recoverySessionToken,
                    type: 'phrase',
                })
            ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

            const result = await getClient({
                did: learnCard.id.did(),
                isChallengeValid: true,
            }).keys.completeRecoveryRebind({
                recoverySessionToken: recovered.rebindSessionToken,
                newAuthToken: makeMockToken(newLoginEmail, newUid),
                providerType: 'firebase',
                primaryDid: learnCard.id.did(),
                authShare: { encryptedData: 'rotated-auth-share', encryptedDek: '', iv: '' },
            });

            expect(result.shareVersion).toBe(3);
            expect(result.recoveryMethodsRequireConfirmation).toEqual(['phrase']);

            const stored = await collection.findOne({ primaryDid: learnCard.id.did() });
            expect(stored?.authProviders).toContainEqual({ type: 'firebase', id: newUid });
            expect(stored?.authProviders).not.toContainEqual({ type: 'firebase', id: oldUid });
            expect(stored?.previousAuthShares).toEqual([]);
            expect(stored?.recoveryMethods[0]).toMatchObject({
                type: 'phrase',
                shareVersion: 3,
                confirmationStatus: 'pending',
            });
            expect(stored?.recoveryMethods[0]?.confirmedAt).toBeUndefined();

            const oldStatus = await getClient().keys.getAuthShare({
                authToken: makeMockToken(oldLoginEmail, oldUid),
                providerType: 'firebase',
            });
            const newStatus = await getClient().keys.getAuthShare({
                authToken: makeMockToken(newLoginEmail, newUid),
                providerType: 'firebase',
            });

            expect(oldStatus).toBeNull();
            expect(newStatus?.authShare?.encryptedData).toBe('rotated-auth-share');
            expect(newStatus?.recoveryMethods).toEqual([]);
            expect(newStatus?.sssActivationState).toBe('provisional');
            expect(stored?.keyProvider).toBe('sss');
            expect(stored?.provisionalCreatedAt).toBeUndefined();

            // Even after the migration TTL, a rebound SSS account must retain its key.
            const afterTtl = new Date(Date.now() + 31 * 24 * 60 * 60 * 1000);
            await expect(
                purgeExpiredProvisionalMigrationByAuthProvider(
                    { type: 'firebase', id: newUid },
                    afterTtl
                )
            ).resolves.toBe(false);
            const afterCleanup = await collection.findOne({ primaryDid: learnCard.id.did() });
            expect(afterCleanup?.authShare).toEqual(stored?.authShare);
            expect(afterCleanup?.sssActivationState).toBe('provisional');

            const caller = getClient({ did: learnCard.id.did(), isChallengeValid: true });
            const auth = {
                authToken: makeMockToken(newLoginEmail, newUid),
                providerType: 'firebase' as const,
            };
            await expect(caller.keys.activate(auth)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
            await caller.keys.addRecoveryMethod({ ...auth, type: 'phrase', shareVersion: 3 });
            await expect(caller.keys.activate(auth)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
            await caller.keys.confirmRecoveryMethod({ ...auth, type: 'phrase' });
            await expect(caller.keys.activate(auth)).resolves.toEqual({ success: true });
            const activated = await collection.findOne({ primaryDid: learnCard.id.did() });
            expect(activated?.sssActivationState).toBe('active');
            expect(activated?.recoveryMethods[0]).toMatchObject({
                shareVersion: 3,
                confirmationStatus: 'confirmed',
                confirmedAt: expect.any(Date),
            });
        } finally {
            vi.restoreAllMocks();
            await collection.deleteMany({ recoveryEmail });
            await cache.node.flushall();
        }
    });

    /** Recover an account through a phrase and return the rebind token. */
    const recoverToRebind = async (recoveryEmail: string): Promise<string> => {
        const code = await startAndReadCode(recoveryEmail);
        const verified = await getClient().keys.verifyRecoverySession({
            email: recoveryEmail,
            code,
        });
        const recovered = await getClient().keys.useRecoverySession({
            recoverySessionToken: verified.recoverySessionToken,
            type: 'phrase',
        });
        return recovered.rebindSessionToken;
    };

    it.each([
        ['pins the ClassLink identity to the account DID before removing the old uid', false],
        ['stops the rebind, keeping the old uid, when the ClassLink pin fails', true],
    ])('%s', async (_name, pinFails) => {
        const suffix = `${Date.now()}-${randomUUID()}`;
        const recoveryEmail = `recovery-pin-${suffix}@example.com`;
        const oldUid = `old-pin-${suffix}`;
        const newUid = `new-pin-${suffix}`;
        const identityKey = `classlink:pin-test:${suffix}`;
        const { learnCard } = await getUser('e'.repeat(64));
        const did = learnCard.id.did();
        const collection = getUserKeysCollection();
        await collection.insertOne(
            makeRecoverableUser(`old-pin-${suffix}@example.edu`, recoveryEmail, oldUid, did)
        );
        // First ClassLink sign-in created the identity before any DID was recorded.
        await getClassLinkIdentitiesCollection().insertOne({
            identityKey,
            firebaseUid: oldUid,
            subject: `subject-${suffix}`,
            tenantId: 'pin-test',
            sub: 'sub',
            role: 'student',
            createdAt: new Date(),
            updatedAt: new Date(),
        } as never);

        try {
            const rebindSessionToken = await recoverToRebind(recoveryEmail);
            if (pinFails) {
                const original = Collection.prototype.updateMany;
                vi.spyOn(Collection.prototype, 'updateMany').mockImplementation(function (
                    this: Collection,
                    ...args: Parameters<Collection['updateMany']>
                ) {
                    if (this.collectionName === 'classlinkidentities')
                        return Promise.reject(new Error('transient write failure'));
                    return original.apply(this, args);
                } as never);
            }
            const doRebind = () =>
                getClient({ did, isChallengeValid: true }).keys.completeRecoveryRebind({
                    recoverySessionToken: rebindSessionToken,
                    newAuthToken: makeMockToken(`new-pin-${suffix}@example.com`, newUid),
                    providerType: 'firebase',
                    primaryDid: did,
                    authShare: { encryptedData: 'rotated-auth-share', encryptedDek: '', iv: '' },
                });
            const rebind = doRebind();
            const stored = async () => collection.findOne({ primaryDid: did });
            const identity = async () =>
                getClassLinkIdentitiesCollection().findOne({ identityKey });

            if (pinFails) {
                await expect(rebind).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
                // Nothing was removed: the old login still owns the account.
                expect((await stored())?.authProviders).toContainEqual({
                    type: 'firebase',
                    id: oldUid,
                });
                expect((await stored())?.authProviders).not.toContainEqual({
                    type: 'firebase',
                    id: newUid,
                });
                expect((await identity())?.primaryDid).toBeUndefined();
                // The token was not spent: once storage recovers, the same token completes it.
                vi.restoreAllMocks();
                await expect(doRebind()).resolves.toMatchObject({ success: true });
                expect((await identity())?.primaryDid).toBe(did);
                expect((await stored())?.authProviders).not.toContainEqual({
                    type: 'firebase',
                    id: oldUid,
                });
            } else {
                await expect(rebind).resolves.toMatchObject({ success: true });
                expect((await stored())?.authProviders).not.toContainEqual({
                    type: 'firebase',
                    id: oldUid,
                });
                expect((await identity())?.primaryDid).toBe(did);
            }
        } finally {
            vi.restoreAllMocks();
            await collection.deleteMany({ recoveryEmail });
            await getClassLinkIdentitiesCollection().deleteMany({ identityKey });
            await cache.node.flushall();
        }
    });

    it('misses the revoke when a login was linked after the caller read (and pinned) the logins', async () => {
        const suffix = `${Date.now()}-${randomUUID()}`;
        const recoveryEmail = `recovery-revoke-${suffix}@example.com`;
        const callerUid = `caller-${suffix}`;
        const did = `did:key:revoke-${suffix}`;
        const collection = getUserKeysCollection();
        await collection.insertOne(
            makeRecoverableUser(`revoke-${suffix}@example.edu`, recoveryEmail, callerUid, did)
        );
        try {
            const read = (await collection.findOne({ primaryDid: did }))!;
            // A login is linked between the read/pin and the commit.
            await collection.updateOne(
                { primaryDid: did },
                { $addToSet: { authProviders: { type: 'firebase', id: `late-${suffix}` } } }
            );
            const revoke = (expectedAuthProviders: MongoUserKeyType['authProviders']) =>
                revokeOtherDeviceShares({
                    authProvider: { type: 'firebase', id: callerUid },
                    primaryDid: did,
                    expectedShareVersion: 2,
                    authShare: { encryptedData: 'rotated', encryptedDek: '', iv: '' },
                    expectedAuthProviders,
                });
            await expect(revoke(read.authProviders)).resolves.toBeNull();
            expect((await collection.findOne({ primaryDid: did }))?.authProviders).toHaveLength(2);
            // Re-reading the current logins (as a retry would) lets it commit.
            const current = (await collection.findOne({ primaryDid: did }))!;
            await expect(revoke(current.authProviders)).resolves.not.toBeNull();
            expect((await collection.findOne({ primaryDid: did }))?.authProviders).toEqual([
                { type: 'firebase', id: callerUid },
            ]);
        } finally {
            await collection.deleteMany({ recoveryEmail });
        }
    });

    it('removes the exact old mapping during a cross-provider rebind', async () => {
        const suffix = `${Date.now()}-${randomUUID()}`;
        const recoveryEmail = `recovery-cross-provider-${suffix}@example.com`;
        const oldLoginEmail = `old-cross-provider-${suffix}@example.edu`;
        const newLoginEmail = `new-cross-provider-${suffix}@example.com`;
        const oldProviderId = `oidc-${suffix}`;
        const newProviderId = `firebase-${suffix}`;
        const { learnCard } = await getUser('2'.repeat(64));
        const collection = getUserKeysCollection();
        const userKey = makeRecoverableUser(
            oldLoginEmail,
            recoveryEmail,
            oldProviderId,
            learnCard.id.did()
        );

        userKey.authProviders = [
            { type: 'oidc', id: oldProviderId },
            { type: 'firebase', id: `preserved-${suffix}` },
        ];
        await collection.insertOne(userKey);

        try {
            const code = await startAndReadCode(recoveryEmail);
            const verified = await getClient().keys.verifyRecoverySession({
                email: recoveryEmail,
                code,
            });
            const recovered = await getClient().keys.useRecoverySession({
                recoverySessionToken: verified.recoverySessionToken,
                type: 'phrase',
            });

            await getClient({
                did: learnCard.id.did(),
                isChallengeValid: true,
            }).keys.completeRecoveryRebind({
                recoverySessionToken: recovered.rebindSessionToken,
                newAuthToken: makeMockToken(newLoginEmail, newProviderId),
                providerType: 'firebase',
                primaryDid: learnCard.id.did(),
                authShare: { encryptedData: 'cross-provider-share', encryptedDek: '', iv: '' },
            });

            const stored = await collection.findOne({ primaryDid: learnCard.id.did() });

            expect(stored?.authProviders).not.toContainEqual({
                type: 'oidc',
                id: oldProviderId,
            });
            expect(stored?.authProviders).toContainEqual({
                type: 'firebase',
                id: newProviderId,
            });
            expect(stored?.authProviders).toContainEqual({
                type: 'firebase',
                id: `preserved-${suffix}`,
            });
        } finally {
            vi.restoreAllMocks();
            await collection.deleteMany({ recoveryEmail });
            await cache.node.flushall();
        }
    });

    it('rejects an expired recovery token and a recovery token used as provider auth', async () => {
        const suffix = `${Date.now()}-${randomUUID()}`;
        const recoveryEmail = `recovery-expiry-${suffix}@example.com`;
        const loginEmail = `old-expiry-${suffix}@example.edu`;
        const { learnCard } = await getUser('e'.repeat(64));
        const collection = getUserKeysCollection();

        await collection.insertOne(
            makeRecoverableUser(loginEmail, recoveryEmail, `old-${suffix}`, learnCard.id.did())
        );

        try {
            const code = await startAndReadCode(recoveryEmail);
            const verified = await getClient().keys.verifyRecoverySession({
                email: recoveryEmail,
                code,
            });

            await cache.delete([getRecoverySessionCacheKey(verified.recoverySessionToken)]);
            await expect(
                getClient().keys.useRecoverySession({
                    recoverySessionToken: verified.recoverySessionToken,
                    type: 'phrase',
                })
            ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
            await expect(
                getClient().keys.getAuthShare({
                    authToken: verified.recoverySessionToken,
                    providerType: 'firebase',
                })
            ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
        } finally {
            vi.restoreAllMocks();
            await collection.deleteMany({ recoveryEmail });
            await cache.node.flushall();
        }
    });
});

describe('ClassLink account continuity (LC-2409)', () => {
    const tenantId = 'tenant-keep';
    const now = new Date();
    const confirmed = (type: 'passkey' | 'escrow', credentialId?: string) => ({
        type,
        createdAt: now,
        confirmationStatus: 'confirmed' as const,
        confirmedAt: now,
        shareVersion: 1,
        ...(credentialId ? { credentialId } : {}),
    });
    const captureSend = () => {
        const send = vi.fn().mockResolvedValue(undefined);
        vi.spyOn(delivery, 'getDeliveryService').mockReturnValue({ send });
        return send;
    };
    const lastCode = (send: ReturnType<typeof vi.fn>): string =>
        String(
            (send.mock.calls.at(-1)?.[0] as { templateModel?: { verificationCode?: string } })
                ?.templateModel?.verificationCode
        );

    afterEach(async () => {
        vi.restoreAllMocks();
        vi.mocked(getClassLinkConfig).mockReset();
        await cache.node.flushall();
    });

    const continuityConfig = () =>
        vi.mocked(getClassLinkConfig).mockReturnValue({
            clientId: 'test',
            clientSecret: 'test',
            discoveryUrl: 'https://example.edu/discovery',
            redirectUris: [],
            maxAuthAgeSeconds: 86400,
            tenants: {},
            accountContinuity: {
                enabled: true,
                defaultPolicy: { personalEmail: 'all', approval: 'none' },
                tenants: {},
            },
        });
    const lockKeyFor = (did: string) =>
        `classlink:lock:personal-email:${createHash('sha256').update(did).digest('hex')}`;

    /** A placeholder ClassLink student with a passkey and a separate verified recovery email. */
    const seedPromotedStudent = async (suffix: string, pk: string) => {
        const uid = `classlink_${suffix}`;
        const personal = `personal-${suffix}@example.com`;
        const recovery = `recovery-${suffix}@example.com`;
        const { learnCard } = await getUser(pk);
        const did = learnCard.id.did();
        const student = makeRecoverableUser(`${uid}@users.classlink.invalid`, recovery, uid, did);
        student.recoveryMethods = [confirmed('passkey', `cred-${suffix}`)];
        await getUserKeysCollection().insertOne(student);
        e2eAdminAuth.setUser({ uid, email: `${uid}@users.classlink.invalid` });
        await upsertClassLinkIdentity({
            identityKey: `classlink:${tenantId}:${suffix}`,
            tenantId,
            sub: 'upstream',
            role: 'student',
            isMinorHint: true,
            sealedStateStudentId: null,
            state: 'XX',
            firebaseUid: uid,
            subject: `subject-${suffix}`,
            primaryDid: did,
            lastAuthTime: now,
        });
        continuityConfig();
        const owner = getClient({ did, isChallengeValid: true });
        const send = captureSend();
        const session = {
            provider: 'firebase' as const,
            idToken: e2eAdminAuth.issueIdToken({
                uid,
                signInProvider: 'password',
                authTime: new Date(),
            }),
        };
        await owner.classlink.startPersonalEmail({ email: personal, session });
        await expect(
            owner.classlink.verifyPersonalEmail({ email: personal, session, code: lastCode(send) })
        ).resolves.toEqual({
            success: true,
            verified: true,
            primary: true,
            primaryUid: uid,
            customToken: `e2e-custom-token-${uid}`,
        });
        return { uid, personal, recovery, did, owner };
    };
    /** Lost-login recovery through the separate recovery email and the passkey. */
    const recoverWithPasskey = async (recovery: string, suffix: string): Promise<string> => {
        const send = captureSend();
        await getClient().keys.startRecoverySession({ email: recovery });
        const verified = await getClient().keys.verifyRecoverySession({
            email: recovery,
            code: lastCode(send),
        });
        const recovered = await getClient().keys.useRecoverySession({
            recoverySessionToken: verified.recoverySessionToken,
            type: 'passkey',
            credentialId: `cred-${suffix}`,
        });
        return recovered.rebindSessionToken;
    };

    it('a promoted personal email is the sign-in email, not a recovery address', async () => {
        const suffix = `${Date.now()}-${randomUUID()}`;
        const collection = getUserKeysCollection();
        const { uid, personal, did } = await seedPromotedStudent(suffix, '3'.repeat(64));
        try {
            expect(e2eAdminAuth.peek(uid)?.email).toBe(personal);
            expect((await collection.findOne({ primaryDid: did }))?.contactMethod).toEqual({
                type: 'email',
                value: personal,
            });
            // Lost-login recovery only finds a separate verified recovery email.
            const send = captureSend();
            await getClient().keys.startRecoverySession({ email: personal });
            expect(send).not.toHaveBeenCalled();
        } finally {
            await collection.deleteMany({ primaryDid: did });
            await getClassLinkIdentitiesCollection().deleteMany({ tenantId });
            await getAuthSubjectsCollection().deleteMany({ identityKey: `email:${personal}` });
        }
    });

    it('wiping rebind demotes; a busy lock sets demotePending', async () => {
        const collection = getUserKeysCollection();
        for (const busy of [false, true]) {
            const suffix = `${Date.now()}-${randomUUID()}`;
            const { uid, personal, recovery, did, owner } = await seedPromotedStudent(
                suffix,
                busy ? '5'.repeat(64) : '6'.repeat(64)
            );
            try {
                const rebindToken = await recoverWithPasskey(recovery, suffix);
                if (busy) await cache.node.set(lockKeyFor(did), 'another-change', 'EX', 60);
                const newUid = `new-${suffix}`;
                await expect(
                    owner.keys.completeRecoveryRebind({
                        recoverySessionToken: rebindToken,
                        newAuthToken: makeMockToken(`new-${suffix}@example.com`, newUid),
                        providerType: 'firebase',
                        primaryDid: did,
                        authShare: { encryptedData: 'rotated', encryptedDek: '', iv: '' },
                    })
                ).resolves.toMatchObject({ success: true });
                const identity = await getClassLinkIdentitiesCollection().findOne({
                    firebaseUid: uid,
                });
                // The rebind sets the new login's contact, so only T's email is restored.
                expect((await collection.findOne({ primaryDid: did }))?.contactMethod).toEqual({
                    type: 'email',
                    value: `new-${suffix}@example.com`,
                });
                if (busy) {
                    expect(identity?.primaryEmail).toMatchObject({ email: personal });
                    expect(identity?.demotePending).toMatchObject({ reason: 'rebind' });
                    expect(e2eAdminAuth.peek(uid)?.email).toBe(personal);
                } else {
                    expect(identity?.primaryEmail).toBeUndefined();
                    expect(e2eAdminAuth.peek(uid)?.email).toBe(`${uid}@users.classlink.invalid`);
                }
            } finally {
                await cache.node.del(lockKeyFor(did));
                await collection.deleteMany({ primaryDid: did });
                await getClassLinkIdentitiesCollection().deleteMany({ tenantId });
                await getAuthSubjectsCollection().deleteMany({ identityKey: `email:${personal}` });
            }
        }
    });

    it('PIN sign-in that adds a uid keeps the promotion (escrow-only account, email code + PIN)', async () => {
        const suffix = `${Date.now()}-${randomUUID()}`;
        const uid = `classlink_${suffix}`;
        const schoolEmail = `student-${suffix}@example.edu`;
        const personal = `personal-pin-${suffix}@example.com`;
        const recovery = `recovery-pin-${suffix}@example.com`;
        const pk = '3c'.repeat(32);
        const keyId = 'keep-account-pin-test';
        const pinProof = 'ef'.repeat(32);
        const enclaveKeys = await generateEscrowKeyPair();
        const recipient = await generateEscrowKeyPair();
        const shares = await splitPrivateKey(pk);
        const did = (await getUser(pk)).learnCard.id.did();
        const collection = getUserKeysCollection();
        const enclaveEnv = {
            ESCROW_ENCLAVE_MODE: 'software',
            ESCROW_ENCLAVE_SOFTWARE_PRIVATE_KEYS_JSON: JSON.stringify({
                [keyId]: enclaveKeys.privateKey,
            }),
            ESCROW_ENCLAVE_ACTIVE_KEY_ID: keyId,
            ESCROW_HOLD_DURATION_MS: '60000',
        };
        const savedEnv = Object.fromEntries(
            Object.keys(enclaveEnv).map(name => [name, process.env[name]])
        );
        Object.assign(process.env, enclaveEnv);
        __setEscrowEnclaveForTests(undefined);
        const schoolLogin = {
            authToken: makeMockToken(schoolEmail, uid),
            providerType: 'firebase' as const,
        };

        await upsertUserKeyByAuthProvider(
            { type: 'email', value: schoolEmail },
            { type: 'firebase', id: uid },
            {
                primaryDid: did,
                authShare: encryptAuthShare(
                    { encryptedData: shares.authShare, encryptedDek: '', iv: '' },
                    environment.SEED
                ),
            }
        );
        await upsertClassLinkIdentity({
            identityKey: `classlink:${tenantId}:${suffix}`,
            tenantId,
            sub: 'upstream',
            role: 'student',
            isMinorHint: true,
            sealedStateStudentId: null,
            state: 'XX',
            firebaseUid: uid,
            subject: `subject-${suffix}`,
            lastAuthTime: now,
        });
        vi.mocked(getClassLinkConfig).mockReturnValue({
            clientId: 'test',
            clientSecret: 'test',
            discoveryUrl: 'https://example.edu/discovery',
            redirectUris: [],
            maxAuthAgeSeconds: 86400,
            tenants: {},
            accountContinuity: {
                enabled: true,
                defaultPolicy: { personalEmail: 'all', approval: 'none' },
                tenants: {},
            },
        });

        try {
            const owner = getClient({ did, isChallengeValid: true });
            // Escrow with a PIN, and no passkey, phrase or backup.
            await owner.escrow.enroll({
                ...schoolLogin,
                envelope: await encryptEscrowBlob(
                    {
                        recoveryShare: shares.recoveryShare,
                        did,
                        shareVersion: 1,
                        pinVerifier: pinProof,
                    },
                    enclaveKeys.publicKey,
                    keyId
                ),
                shareVersion: 1,
                enclaveKeyId: keyId,
                pinSalt: Buffer.alloc(16, 3).toString('base64'),
            });
            await expect(owner.classlink.getAccountContinuity()).resolves.toMatchObject({
                hasUserRecoveryMethod: false,
                pinState: 'enabled',
                pinRecoverable: true,
                nextStep: 'email',
            });

            let send = captureSend();
            const session = {
                provider: 'firebase' as const,
                idToken: e2eAdminAuth.issueIdToken({
                    uid,
                    signInProvider: 'password',
                    authTime: new Date(),
                }),
            };
            await owner.classlink.startPersonalEmail({ email: personal, session });
            await expect(
                owner.classlink.verifyPersonalEmail({
                    email: personal,
                    session,
                    code: lastCode(send),
                })
            ).resolves.toMatchObject({ verified: true, primary: true, primaryUid: uid });
            await expect(owner.classlink.getAccountContinuity()).resolves.toMatchObject({
                emailPrimary: true,
                hasUserRecoveryMethod: false,
                pinRecoverable: true,
                nextStep: 'done',
            });
            expect(e2eAdminAuth.peek(uid)?.email).toBe(personal);

            // A lost-login recovery through a separate recovery email, then the PIN.
            await collection.updateOne(
                { primaryDid: did },
                { $set: { recoveryEmail: recovery, recoveryEmailVerifiedAt: new Date() } }
            );
            send = captureSend();
            await getClient().keys.startRecoverySession({ email: recovery });
            expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: recovery }));
            const verified = await getClient().keys.verifyRecoverySession({
                email: recovery,
                code: lastCode(send),
            });
            expect(verified.recoveryMethods.map(method => method.type)).toEqual(['escrow']);
            expect(verified.escrowPin).toMatchObject({ state: 'enabled', enabled: true });
            expect(verified.primaryDid).toBe(did);

            const hold = await getClient().escrow.startRecovery({
                recoverySessionToken: verified.recoverySessionToken,
                clientEphemeralPublicKey: recipient.publicKey,
                releasePolicy: 'pin',
            });
            expect(hold.releasePolicy).toBe('pin');
            if (!hold.resumeToken) throw new Error('Expected a new PIN recovery request');
            const released = await getClient().escrow.completeRecovery({
                holdId: hold.holdId,
                resumeToken: hold.resumeToken,
                pinProof,
            });
            const { recoveryShare } = await openEscrowRelease(
                released.sealedShare,
                recipient.privateKey
            );
            expect(recoveryShare).toBe(shares.recoveryShare);

            const newUid = `new-${suffix}`;
            const newLogin = makeMockToken(`new-${suffix}@example.com`, newUid);
            await expect(
                owner.keys.completePinSignIn({
                    recoverySessionToken: released.rebindSessionToken,
                    newAuthToken: newLogin,
                    providerType: 'firebase',
                    primaryDid: did,
                })
            ).resolves.toEqual({ success: true, shareVersion: 1, linked: true });

            // The new login opens the same account, and the key rebuilds from its shares.
            const status = await getClient().keys.getAuthShare({
                authToken: newLogin,
                providerType: 'firebase',
            });
            expect(status?.primaryDid).toBe(did);
            expect(status?.escrowPin.enabled).toBe(true);
            expect(
                await reconstructPrivateKey(status!.authShare!.encryptedData, recoveryShare)
            ).toBe(pk);
            // Adding a login leaves the promotion alone: T still signs in with the personal email.
            expect(
                (await getClassLinkIdentitiesCollection().findOne({ firebaseUid: uid }))
                    ?.primaryEmail
            ).toMatchObject({ state: 'active', email: personal, uid });
            expect(e2eAdminAuth.peek(uid)?.email).toBe(personal);
        } finally {
            for (const [name, value] of Object.entries(savedEnv)) {
                if (value === undefined) delete process.env[name];
                else process.env[name] = value;
            }
            __setEscrowEnclaveForTests(undefined);
            await collection.deleteMany({ primaryDid: did });
            await getEscrowHoldsCollection().deleteMany({ primaryDid: did });
            await getClassLinkIdentitiesCollection().deleteMany({ tenantId });
            await getAuthSubjectsCollection().deleteMany({ identityKey: `email:${personal}` });
        }
    });

    it('refuses a recover token earned by any proof other than the email OTP', async () => {
        const suffix = `${Date.now()}-${randomUUID()}`;
        const recoveryEmail = `recovery-proof-${suffix}@example.com`;
        const uid = `old-${suffix}`;
        const { learnCard } = await getUser('4'.repeat(64));
        const collection = getUserKeysCollection();
        await collection.insertOne(
            makeRecoverableUser(
                `old-proof-${suffix}@example.edu`,
                recoveryEmail,
                uid,
                learnCard.id.did()
            )
        );
        const authProvider = { type: 'firebase' as const, id: uid };

        try {
            for (const proof of ['passkey', 'phrase', 'EMAIL-OTP']) {
                const forged = await createRecoverySession({
                    scope: 'recover',
                    authProvider,
                    proof: proof as 'email-otp',
                });
                await expect(
                    getClient().keys.useRecoverySession({
                        recoverySessionToken: forged,
                        type: 'phrase',
                    })
                ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
            }
            // Tokens minted before the field existed (no proof) and email-OTP tokens still work.
            for (const proof of [undefined, 'email-otp' as const]) {
                const token = await createRecoverySession({
                    scope: 'recover',
                    authProvider,
                    ...(proof ? { proof } : {}),
                });
                await expect(
                    getClient().keys.useRecoverySession({
                        recoverySessionToken: token,
                        type: 'phrase',
                    })
                ).resolves.toMatchObject({ shareVersion: 1 });
            }
        } finally {
            await collection.deleteMany({ recoveryEmail });
        }
    });

    it('counts a confirmed escrow method alone for the recovery gate', async () => {
        const suffix = `${Date.now()}-${randomUUID()}`;
        const recoveryEmail = `recovery-escrow-only-${suffix}@example.com`;
        const { learnCard } = await getUser('5'.repeat(64));
        const collection = getUserKeysCollection();
        const userKey = makeRecoverableUser(
            `old-escrow-only-${suffix}@example.edu`,
            recoveryEmail,
            `old-${suffix}`,
            learnCard.id.did()
        );
        userKey.recoveryMethods = [confirmed('escrow')];
        await collection.insertOne(userKey);

        try {
            const send = captureSend();
            await getClient().keys.startRecoverySession({ email: recoveryEmail });
            expect(send).toHaveBeenCalledTimes(1);
            const verified = await getClient().keys.verifyRecoverySession({
                email: recoveryEmail,
                code: lastCode(send),
            });
            expect(verified.recoveryMethods.map(method => method.type)).toEqual(['escrow']);
        } finally {
            await collection.deleteMany({ recoveryEmail });
        }
    });
});
