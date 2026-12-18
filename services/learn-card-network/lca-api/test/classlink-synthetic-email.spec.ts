import { randomUUID } from 'crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { client } from '@mongo';
import cache from '@cache';
import { createUserKeysIndexes, getUserKeysCollection } from '@models';
import { getClassLinkIdentitiesCollection } from '../src/models/ClassLinkIdentity';
import { getTranscriptRequestsCollection } from '../src/models/TranscriptRequest';
import {
    isSyntheticEmail,
    SYNTHETIC_EMAIL_DOMAIN,
    syntheticEmailForUid,
} from '../src/helpers/syntheticEmail.helpers';
import { getClient, getUser } from './helpers/getClient';
import { ensureClassLinkFirebaseUser } from '../src/helpers/classlinkFirebaseUser.helpers';
import { createInMemoryAdminAuth, e2eAdminAuth } from '../src/helpers/firebaseAdminAuth.helpers';
import { classLinkFirebaseUid } from '../src/helpers/classlinkPii.helpers';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('../src/services/delivery', async importOriginal => ({
    ...(await importOriginal<typeof import('../src/services/delivery')>()),
    getDeliveryService: () => ({ send }),
}));

/** The shape of a Firebase ID token for a ClassLink custom-token user (E2E decoding). */
const tokenFor = (uid: string, email: string, authTime?: number): string =>
    `header.${Buffer.from(
        JSON.stringify({
            sub: uid,
            email,
            email_verified: false,
            firebase: { sign_in_provider: 'custom' },
            ...(authTime !== undefined ? { auth_time: authTime } : {}),
        })
    ).toString('base64url')}.signature`;

beforeAll(async () => {
    process.env.IS_E2E_TEST = 'true';
    process.env.SEED ||= 'a'.repeat(64);
    await client.connect();
    await createUserKeysIndexes();
});

beforeEach(() => {
    send.mockReset().mockResolvedValue(undefined);
});

describe('synthetic ClassLink account addresses', () => {
    it('are reserved, undeliverable and recognized case-insensitively', () => {
        expect(SYNTHETIC_EMAIL_DOMAIN).toBe('users.classlink.invalid');
        expect(syntheticEmailForUid('classlink_ABC')).toBe('classlink_abc@users.classlink.invalid');
        expect(isSyntheticEmail(' Classlink_abc@USERS.classlink.invalid ')).toBe(true);
        expect(isSyntheticEmail('student@example.edu')).toBe(false);
        expect(isSyntheticEmail('x@evil-users.classlink.invalid.example')).toBe(false);
        expect(isSyntheticEmail(undefined)).toBe(false);
    });

    it('let a student without a trusted school email set up and read wallet keys', async () => {
        const uid = `classlink_${randomUUID().replace(/-/g, '').slice(0, 28)}`;
        const token = tokenFor(uid, syntheticEmailForUid(uid));
        const { learnCard } = await getUser('e'.repeat(64));
        const did = learnCard.id.did();
        const caller = getClient({ did, isChallengeValid: true });
        try {
            await expect(
                caller.keys.storeAuthShare({
                    authToken: token,
                    providerType: 'firebase',
                    primaryDid: did,
                    authShare: { encryptedData: 'share', encryptedDek: 'dek', iv: 'iv' },
                })
            ).resolves.toBeDefined();
            expect(
                (await caller.keys.getAuthShare({ authToken: token, providerType: 'firebase' }))
                    ?.authShare?.encryptedData
            ).toBe('share');
            expect(
                await getUserKeysCollection().findOne({ 'authProviders.id': uid })
            ).toMatchObject({
                contactMethod: { type: 'email', value: syntheticEmailForUid(uid) },
            });
            expect(send).not.toHaveBeenCalled();
        } finally {
            await getUserKeysCollection().deleteMany({ 'authProviders.id': uid });
        }
    });

    it('never get an email sign-in code', async () => {
        const email = syntheticEmailForUid(`classlink_${randomUUID().slice(0, 8)}`);
        // Same answer as for any address, so nothing is learned, but nothing is stored or sent.
        await expect(getClient().firebase.sendLoginVerificationCode({ email })).resolves.toEqual({
            success: true,
        });
        expect(send).not.toHaveBeenCalled();
        expect(await cache.get(`login-code:${email}`)).toBeFalsy();
        await expect(
            getClient().firebase.verifyLoginCode({ email, code: '123456' })
        ).resolves.toMatchObject({ success: false, error: 'Invalid or expired code.' });
    });
});

describe('ensureClassLinkFirebaseUser and a promoted personal email (LC-2409)', () => {
    const identityKey = 'classlink:tenant-sync:v1:upgrade';
    const uid = classLinkFirebaseUid(identityKey);
    const school = 'student@example.edu';
    const personal = 'personal@example.com';

    it('upgrade branch re-reads and does not overwrite a promoted email', async () => {
        const fake = createInMemoryAdminAuth();
        fake.reset({ lazyUsers: false });
        fake.setUser({ uid, email: syntheticEmailForUid(uid) });
        const read = fake.auth.getUser;
        let reads = 0;
        // A verify promotes the personal email between the first read and the upgrade.
        vi.spyOn(fake.auth, 'getUser').mockImplementation(async id => {
            const user = await read(id);
            if (++reads === 1) fake.setUser({ uid, email: personal, emailVerified: true });
            return user;
        });
        await ensureClassLinkFirebaseUser(fake.auth as never, uid, {
            identityKey,
            trustedEmail: school,
            isNew: false,
        });
        expect(fake.peek(uid)?.email).toBe(personal);

        // Without the race, the synthetic address is still upgraded.
        fake.setUser({ uid, email: syntheticEmailForUid(uid) });
        await ensureClassLinkFirebaseUser(fake.auth as never, uid, {
            identityKey,
            trustedEmail: school,
            isNew: false,
        });
        expect(fake.peek(uid)?.email).toBe(school);

        // personalEmailPrimary never writes an email, even onto a synthetic address.
        fake.setUser({ uid, email: syntheticEmailForUid(uid) });
        await ensureClassLinkFirebaseUser(fake.auth as never, uid, {
            identityKey,
            trustedEmail: school,
            isNew: false,
            personalEmailPrimary: true,
        });
        expect(fake.peek(uid)?.email).toBe(syntheticEmailForUid(uid));
    });
});

describe('account deletion cascade from keys.deleteUserKey', () => {
    it('removes the account ClassLink identity and transcript requests after deleting the key', async () => {
        const uid = `classlink_${randomUUID().replace(/-/g, '').slice(0, 28)}`;
        const token = tokenFor(uid, syntheticEmailForUid(uid));
        const { learnCard } = await getUser('9'.repeat(64));
        const did = learnCard.id.did();
        const caller = getClient({ did, isChallengeValid: true });
        const identityKey = `classlink:tenant-test:v1:${randomUUID()}`;
        await caller.keys.storeAuthShare({
            authToken: token,
            providerType: 'firebase',
            primaryDid: did,
            authShare: { encryptedData: 'share', encryptedDek: 'dek', iv: 'iv' },
        });
        await getClassLinkIdentitiesCollection().insertOne({
            identityKey,
            tenantId: 'tenant-test',
            sub: 'sub',
            role: 'student',
            state: 'XX',
            firebaseUid: uid,
            subject: randomUUID(),
            lastAuthTime: new Date(),
            createdAt: new Date(),
            updatedAt: new Date(),
        });
        await getTranscriptRequestsCollection().insertOne({
            jti: randomUUID(),
            firebaseUid: uid,
            did,
            identityKey,
            state: 'XX',
            consentAt: new Date(),
            requestedAt: new Date(),
            status: 'requested',
        });

        await expect(
            caller.keys.deleteUserKey({
                authToken: token,
                providerType: 'firebase',
                challenge: 'challenge',
            })
        ).resolves.toEqual({ success: true, firebaseUserDeleted: true });

        expect(await getUserKeysCollection().countDocuments({ 'authProviders.id': uid })).toBe(0);
        expect(await getClassLinkIdentitiesCollection().countDocuments({ identityKey })).toBe(0);
        expect(await getTranscriptRequestsCollection().countDocuments({ identityKey })).toBe(0);
    });

    it('cleans up a learner who deletes their account before key enrollment', async () => {
        const identityKey = `classlink:tenant-test:v1:${randomUUID()}`;
        const uid = classLinkFirebaseUid(identityKey);
        e2eAdminAuth.setUser({ uid, email: syntheticEmailForUid(uid) });
        const token = tokenFor(uid, syntheticEmailForUid(uid), Math.floor(Date.now() / 1000));
        const { learnCard } = await getUser('5'.repeat(64));
        const did = learnCard.id.did();
        const caller = getClient({ did, isChallengeValid: true });
        await getClassLinkIdentitiesCollection().insertOne({
            identityKey,
            tenantId: 'tenant-test',
            sub: 'student',
            role: 'student',
            state: 'XX',
            firebaseUid: uid,
            subject: randomUUID(),
            lastAuthTime: new Date(),
            createdAt: new Date(),
            updatedAt: new Date(),
        });
        await expect(
            caller.keys.deleteUserKey({
                authToken: token,
                providerType: 'firebase',
                challenge: 'challenge',
                operationId: randomUUID(),
            })
        ).resolves.toEqual({ success: true, firebaseUserDeleted: true });
        expect(await getClassLinkIdentitiesCollection().countDocuments({ identityKey })).toBe(0);
    });

    const storeKey = async (uid: string, seed: string, authTime?: number) => {
        const token = tokenFor(uid, syntheticEmailForUid(uid), authTime);
        const { learnCard } = await getUser(seed.repeat(64));
        const did = learnCard.id.did();
        const caller = getClient({ did, isChallengeValid: true });
        await caller.keys.storeAuthShare({
            authToken: token,
            providerType: 'firebase',
            primaryDid: did,
            authShare: { encryptedData: 'share', encryptedDek: 'dek', iv: 'iv' },
        });
        return { token, did, caller };
    };

    it('deletes the Firebase user too, so the same ClassLink uid starts a new account', async () => {
        const uid = classLinkFirebaseUid(`classlink:tenant-test:v1:${randomUUID()}`);
        e2eAdminAuth.setUser({ uid, email: syntheticEmailForUid(uid) });
        const first = await storeKey(uid, '7', Math.floor(Date.now() / 1000));

        await expect(
            first.caller.keys.deleteUserKey({
                authToken: first.token,
                providerType: 'firebase',
                challenge: 'challenge',
            })
        ).resolves.toEqual({ success: true, firebaseUserDeleted: true });
        expect(e2eAdminAuth.peek(uid)).toBeUndefined();

        // The next school sign-in recreates the same uid: it finds no key, and a new wallet
        // (a different DID) can set one up.
        await expect(
            getClient().keys.getAuthShare({ authToken: first.token, providerType: 'firebase' })
        ).resolves.toBeNull();
        const second = await storeKey(uid, '6');
        expect(second.did).not.toBe(first.did);
        const record = await getUserKeysCollection().findOne({ 'authProviders.id': uid });
        expect(record?.primaryDid).toBe(second.did);
    });

    it('recovers a dropped deletion response without touching a recreated Firebase account', async () => {
        const uid = classLinkFirebaseUid(`classlink:tenant-test:v1:${randomUUID()}`);
        e2eAdminAuth.setUser({ uid, email: syntheticEmailForUid(uid) });
        const first = await storeKey(uid, '7', Math.floor(Date.now() / 1000));
        const request = { operationId: randomUUID(), challenge: 'challenge' };
        const sendAndDropResponse = async () => {
            await first.caller.keys.deleteUserKey({
                ...request,
                authToken: first.token,
                providerType: 'firebase',
            });
            throw new TypeError('Network connection lost before response');
        };

        await expect(sendAndDropResponse()).rejects.toThrow('Network connection lost');
        expect(e2eAdminAuth.peek(uid)).toBeUndefined();
        e2eAdminAuth.setUser({ uid, email: syntheticEmailForUid(uid) });
        const second = await storeKey(uid, '6');
        await expect(second.caller.keys.resumeAccountDeletion(request)).resolves.toBeNull();
        await expect(first.caller.keys.resumeAccountDeletion(request)).resolves.toEqual({
            success: true,
            firebaseUserDeleted: true,
        });
        expect(e2eAdminAuth.peek(uid)).toBeDefined();
        expect(
            (await getUserKeysCollection().findOne({ 'authProviders.id': uid }))?.primaryDid
        ).toBe(second.did);
    });

    it.each([false, true])(
        'resumes school and Firebase deletion with the device signature alone (same UID recreated: %s)',
        async recreated => {
            const uid = classLinkFirebaseUid(`classlink:tenant-test:v1:${randomUUID()}`);
            const { caller, token, did } = await storeKey(uid, '8');
            e2eAdminAuth.setUser({ uid, email: syntheticEmailForUid(uid) });
            const request = { operationId: randomUUID(), challenge: 'challenge' };
            const jti = randomUUID();
            await getTranscriptRequestsCollection().insertOne({
                jti,
                firebaseUid: uid,
                did,
                identityKey: randomUUID(),
                state: 'XX',
                consentAt: new Date(),
                requestedAt: new Date(),
                status: 'requested',
            });
            const cascade = await import('../src/helpers/classlinkDeletion.helpers');
            vi.spyOn(cascade, 'deleteClassLinkDataForAccount').mockRejectedValueOnce(
                new Error('worker stopped after key removal')
            );
            try {
                await expect(
                    caller.keys.deleteUserKey({
                        ...request,
                        authToken: token,
                        providerType: 'firebase',
                    })
                ).rejects.toThrow('worker stopped after key removal');
                expect(
                    await getUserKeysCollection().findOne({ 'authProviders.id': uid })
                ).toBeNull();
                expect(await getTranscriptRequestsCollection().findOne({ jti })).toBeTruthy();
                await expect(caller.keys.resumeAccountDeletion(request)).rejects.toMatchObject({
                    code: 'CONFLICT',
                });
                if (recreated) {
                    await e2eAdminAuth.auth.deleteUser(uid);
                    e2eAdminAuth.setUser({ uid, email: 'replacement@example.org' });
                }
                const now = Date.now();
                vi.spyOn(Date, 'now').mockReturnValue(now + 61_000);
                await expect(caller.keys.resumeAccountDeletion(request)).resolves.toEqual({
                    success: true,
                    firebaseUserDeleted: true,
                });
                expect(await getTranscriptRequestsCollection().findOne({ jti })).toBeNull();
                if (recreated)
                    expect(e2eAdminAuth.peek(uid)?.email).toBe('replacement@example.org');
                else expect(e2eAdminAuth.peek(uid)).toBeUndefined();
            } finally {
                vi.restoreAllMocks();
            }
        }
    );

    it('retains the authorized receipt when Firebase is unavailable, then finishes without another provider login', async () => {
        const uid = classLinkFirebaseUid(`classlink:tenant-test:v1:${randomUUID()}`);
        e2eAdminAuth.setUser({ uid, customClaims: { existing: true } });
        const { caller, token } = await storeKey(uid, 'b');
        const request = { operationId: randomUUID(), challenge: 'challenge' };
        vi.spyOn(e2eAdminAuth.auth, 'deleteUser').mockRejectedValueOnce(
            new Error('Firebase unavailable')
        );
        try {
            await expect(
                caller.keys.deleteUserKey({
                    ...request,
                    authToken: token,
                    providerType: 'firebase',
                })
            ).rejects.toThrow('Firebase unavailable');
            expect(e2eAdminAuth.peek(uid)?.customClaims).toMatchObject({ existing: true });
            vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
            await expect(caller.keys.resumeAccountDeletion(request)).resolves.toEqual({
                success: true,
                firebaseUserDeleted: true,
            });
            expect(e2eAdminAuth.peek(uid)).toBeUndefined();
        } finally {
            vi.restoreAllMocks();
        }
    });

    it('resumes a legacy Firebase deletion after provider removal but before the final checkpoint', async () => {
        const uid = classLinkFirebaseUid(`classlink:tenant-test:v1:${randomUUID()}`);
        e2eAdminAuth.reset({ lazyUsers: false });
        e2eAdminAuth.setUser({ uid, email: syntheticEmailForUid(uid) });
        const { clients } = await getUser('a'.repeat(64));
        const request = { operationId: randomUUID(), challenge: 'challenge' };
        const receipts = await import('../src/models/AccountDeletion');
        vi.spyOn(receipts, 'completeDeletionReceipt').mockRejectedValueOnce(
            new Error('worker stopped before checkpoint')
        );
        try {
            await expect(
                clients.fullAuth.keys.deleteUserKey({
                    ...request,
                    authToken: tokenFor(uid, syntheticEmailForUid(uid)),
                    providerType: 'firebase',
                })
            ).rejects.toThrow('worker stopped before checkpoint');
            expect(e2eAdminAuth.peek(uid)).toBeUndefined();
            vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
            const result = await clients.fullAuth.keys.resumeAccountDeletion(request);
            expect(result).toEqual({ success: true, firebaseUserDeleted: true });
            expect(await clients.fullAuth.keys.resumeAccountDeletion(request)).toEqual(result);
        } finally {
            vi.restoreAllMocks();
            e2eAdminAuth.reset();
        }
    });

    it('resumes a deletion sent without an operation ID after a failed cascade or lost response', async () => {
        const uid = classLinkFirebaseUid(`classlink:tenant-test:v1:${randomUUID()}`);
        e2eAdminAuth.setUser({ uid, email: syntheticEmailForUid(uid) });
        const { token, caller } = await storeKey(uid, '2', Math.floor(Date.now() / 1000));
        const deletion = await import('../src/helpers/classlinkDeletion.helpers');
        vi.spyOn(deletion, 'deleteClassLinkDataForAccount').mockRejectedValueOnce(
            new Error('offline')
        );
        const request = {
            authToken: token,
            providerType: 'firebase' as const,
            challenge: 'challenge',
        };
        try {
            await expect(caller.keys.deleteUserKey(request)).rejects.toThrow('offline');
            expect(await getUserKeysCollection().countDocuments({ 'authProviders.id': uid })).toBe(
                0
            );
            expect(e2eAdminAuth.peek(uid)).toBeDefined();
            vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
            const result = await caller.keys.deleteUserKey(request);
            expect(result).toEqual({ success: true, firebaseUserDeleted: true });
            expect(e2eAdminAuth.peek(uid)).toBeUndefined();
            // A retry of the dropped response must leave the replacement account alone.
            e2eAdminAuth.setUser({ uid, email: 'replacement@example.org' });
            const replacement = await storeKey(uid, '2', Math.floor(Date.now() / 1000));
            expect(await caller.keys.deleteUserKey(request)).toEqual(result);
            expect(e2eAdminAuth.peek(uid)?.email).toBe('replacement@example.org');
            expect(await getUserKeysCollection().countDocuments({ 'authProviders.id': uid })).toBe(
                1
            );
            // A fresh, authorized deletion can still remove that replacement.
            await expect(
                caller.keys.deleteUserKey({ ...request, authToken: replacement.token })
            ).resolves.toEqual(result);
            expect(e2eAdminAuth.peek(uid)).toBeUndefined();
        } finally {
            vi.restoreAllMocks();
        }
    });

    it('keeps the student account when a different key presents its fresh provider token', async () => {
        const uid = classLinkFirebaseUid(`classlink:tenant-test:v1:${randomUUID()}`);
        e2eAdminAuth.setUser({ uid, email: syntheticEmailForUid(uid) });
        const { token } = await storeKey(uid, '3', Math.floor(Date.now() / 1000));
        const other = await getUser('4'.repeat(64));

        await expect(
            other.clients.fullAuth.keys.deleteUserKey({
                authToken: token,
                providerType: 'firebase',
                challenge: 'challenge',
            })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect(await getUserKeysCollection().countDocuments({ 'authProviders.id': uid })).toBe(1);
        expect(e2eAdminAuth.peek(uid)).toBeDefined();
    });

    it('refuses a sign-in older than five minutes and keeps the account', async () => {
        const uid = classLinkFirebaseUid(`classlink:tenant-test:v1:${randomUUID()}`);
        e2eAdminAuth.setUser({ uid, email: syntheticEmailForUid(uid) });
        const { token, caller } = await storeKey(uid, '5', Math.floor(Date.now() / 1000) - 600);

        await expect(
            caller.keys.deleteUserKey({
                authToken: token,
                providerType: 'firebase',
                challenge: 'challenge',
            })
        ).rejects.toMatchObject({ code: 'PRECONDITION_FAILED', message: 'requires-recent-login' });
        expect(await getUserKeysCollection().countDocuments({ 'authProviders.id': uid })).toBe(1);
        expect(e2eAdminAuth.peek(uid)).toBeDefined();
    });
});
