import { createHash } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import cache from '@cache';

vi.mock('@environment', () => ({
    environment: { NODE_ENV: 'test', IS_E2E_TEST: false },
}));
vi.mock('@routes', async () => {
    const { initTRPC } = await import('@trpc/server');
    const t = initTRPC.create();
    // Mirrors accountRoute for a did:key caller, whose account DID is its own DID.
    const accountRoute = t.procedure.use(({ ctx, next }) => {
        const { user } = ctx as { user?: { did: string } };
        return next({ ctx: { ...ctx, user: user && { ...user, accountDid: user.did } } });
    });
    return { t, openRoute: t.procedure, didAndChallengeRoute: t.procedure, accountRoute };
});
vi.mock('../src/firebase', () => ({ default: { auth: vi.fn() } }));
vi.mock('../src/helpers/firebaseAdminAuth.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('../src/helpers/firebaseAdminAuth.helpers')>()),
    getAdminAuth: vi.fn(() => undefined),
}));
vi.mock('../src/helpers/classlink.config', async importOriginal => ({
    ...(await importOriginal<typeof import('../src/helpers/classlink.config')>()),
    getClassLinkConfig: vi.fn(() => null),
}));

import { classlinkRouter } from '../src/routes/classlink';
import {
    getClassLinkIdentitiesCollection,
    upsertClassLinkIdentity,
} from '../src/models/ClassLinkIdentity';
import {
    getTranscriptRequestsCollection,
    createTranscriptRequest,
} from '../src/models/TranscriptRequest';
import { getUserKeysCollection, type MongoUserKeyType } from '../src/models/UserKey';
import {
    CLASSLINK_PRIVACY_LOCK_SOURCE,
    createMinorPreferencesIfAbsent,
    enforceMinorPreferences,
} from '../src/models/Preferences';
import { getPrivacyLockState } from '../src/accesslayer/preferences/privacyLock';
import { getAuthSubjectsCollection, getOrCreateAuthSubject } from '../src/models/AuthSubject';
import * as authSubjects from '../src/models/AuthSubject';
import { getClassLinkSubjectCleanupCollection } from '../src/models/ClassLinkSubjectCleanup';
import {
    canDeletePersonalEmailSubject,
    deleteClassLinkDataForAccount,
    prepareClassLinkSubjectCleanup,
} from '../src/helpers/classlinkDeletion.helpers';
import { createInMemoryAdminAuth, getAdminAuth } from '../src/helpers/firebaseAdminAuth.helpers';
import { syntheticEmailForUid } from '../src/helpers/syntheticEmail.helpers';
import { Preferences } from '../src/accesslayer/preferences';
import { ThemeEnum } from '../src/types/preferences';

const uid = 'classlink_cleanup_uid';
const did = 'did:key:cleanup';

const userKey = {
    primaryDid: did,
    linkedDids: [],
    authProviders: [{ type: 'firebase', id: uid }],
    contactMethod: { type: 'email', value: 'cleanup@example.test' },
} as unknown as MongoUserKeyType;

beforeEach(async () => {
    await Promise.all([
        getUserKeysCollection().deleteMany({}),
        getClassLinkIdentitiesCollection().deleteMany({}),
        getTranscriptRequestsCollection().deleteMany({}),
        getAuthSubjectsCollection().deleteMany({}),
        getClassLinkSubjectCleanupCollection().deleteMany({}),
        Preferences.deleteMany({}),
    ]);
    await getUserKeysCollection().insertOne(userKey);
    await getClassLinkIdentitiesCollection().insertOne({
        identityKey: 'classlink:cleanup:identity',
        tenantId: 'cleanup',
        sub: 'sub',
        role: 'student',
        email: 'cleanup@example.test',
        state: 'XX',
        firebaseUid: uid,
        subject: 'subject',
        lastAuthTime: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
    });
    await createTranscriptRequest({
        jti: 'cleanup-jti',
        firebaseUid: uid,
        did,
        identityKey: 'classlink:cleanup:identity',
        state: 'XX',
        consentAt: new Date(),
        status: 'requested',
    });
});

describe('ClassLink account cleanup', () => {
    it('deletes both data sets and is idempotent', async () => {
        const caller = classlinkRouter.createCaller({
            user: { did, isChallengeValid: true },
            domain: 'api.example',
            tenant: { id: 'learncard', resolvedVia: 'default', emailBranding: {} },
        });
        await expect(caller.deleteMyData({})).resolves.toEqual({ deleted: 2 });
        await expect(caller.deleteMyData({})).resolves.toEqual({ deleted: 0 });
        expect(await getClassLinkIdentitiesCollection().countDocuments({})).toBe(0);
        expect(await getTranscriptRequestsCollection().countDocuments({})).toBe(0);
    });

    describe('durable dependent cleanup', () => {
        const identityKey = 'classlink:cleanup:identity';
        const personalKey = 'email:personal@cleanup.example.test';

        const addSubjects = async () => {
            await getClassLinkIdentitiesCollection().updateOne(
                { identityKey },
                { $set: { personalEmail: 'personal@cleanup.example.test', primaryDid: did } }
            );
            await getAuthSubjectsCollection().insertMany(
                [identityKey, personalKey].map(key => ({
                    identityKey: key,
                    subject: 'subject',
                    emailVerified: true,
                    createdAt: new Date(),
                    lastLoginAt: new Date(),
                }))
            );
        };

        const interruptSubjectDelete = () => {
            const collection = getAuthSubjectsCollection();
            const collectionSpy = vi
                .spyOn(authSubjects, 'getAuthSubjectsCollection')
                .mockReturnValue(collection);
            const deleteSpy = vi
                .spyOn(collection, 'deleteOne')
                .mockRejectedValueOnce(new Error('temporary database interruption'));
            return () => {
                deleteSpy.mockRestore();
                collectionSpy.mockRestore();
            };
        };

        it('retries authentication cleanup after an interrupted account cascade', async () => {
            await addSubjects();
            const restore = interruptSubjectDelete();
            try {
                const result = await deleteClassLinkDataForAccount(userKey);
                expect(result.deferredIdentities).toBe(1);
                expect(
                    await getClassLinkIdentitiesCollection().countDocuments({ identityKey })
                ).toBe(0);
                expect(await getClassLinkSubjectCleanupCollection().countDocuments({})).toBe(1);
            } finally {
                restore();
            }
            expect(await getAuthSubjectsCollection().countDocuments({})).toBe(2);
            await expect(deleteClassLinkDataForAccount(userKey)).resolves.toMatchObject({
                identities: 0,
                authSubjects: 2,
            });
            expect(await getClassLinkSubjectCleanupCollection().countDocuments({})).toBe(0);
            expect(await getAuthSubjectsCollection().countDocuments({})).toBe(0);
        });

        it('preserves a normal re-enrollment before deferred subject cleanup resumes', async () => {
            const { retryDueClassLinkSubjectCleanup } =
                await import('../src/helpers/classlinkCleanup.helpers');
            await addSubjects();
            const original = await getClassLinkIdentitiesCollection().findOne({ identityKey });
            const restore = interruptSubjectDelete();
            try {
                await deleteClassLinkDataForAccount(userKey);
                expect(
                    await getClassLinkIdentitiesCollection().countDocuments({ identityKey })
                ).toBe(0);
            } finally {
                restore();
            }

            // A new school enrollment has its own identity document and legitimate
            // sign-ins. An outstanding maintenance checkpoint should not remove it.
            const { _id: _previousId, ...record } = original!;
            await getClassLinkIdentitiesCollection().insertOne({
                ...record,
                createdAt: new Date(),
                updatedAt: new Date(),
                lastAuthTime: new Date(),
            });
            await getOrCreateAuthSubject(identityKey, { emailVerified: true });
            await expect(
                retryDueClassLinkSubjectCleanup(new Date(), { deadline: Date.now() - 1, limit: 1 })
            ).resolves.toEqual({ processed: 0, deferred: 0, authSubjects: 0 });
            await expect(
                retryDueClassLinkSubjectCleanup(new Date(), { limit: 1 })
            ).resolves.toEqual({ processed: 1, deferred: 0, authSubjects: 0 });
            expect(await getClassLinkIdentitiesCollection().countDocuments({ identityKey })).toBe(
                1
            );
            expect(await getAuthSubjectsCollection().countDocuments({})).toBe(2);
            expect(await getClassLinkSubjectCleanupCollection().countDocuments({})).toBe(0);
        });

        it.each([
            {
                label: 'retired personal email',
                currentLink: false,
                liveContact: false,
                schoolOwner: undefined,
                removed: 1,
            },
            {
                label: 'current personal email',
                currentLink: true,
                liveContact: false,
                schoolOwner: undefined,
                removed: 0,
            },
            {
                label: 'independent contact email',
                currentLink: false,
                liveContact: true,
                schoolOwner: undefined,
                removed: 0,
            },
            {
                label: 'another school identity using the address',
                currentLink: false,
                liveContact: false,
                schoolOwner: 'subject',
                removed: 0,
            },
            {
                label: 'school address associated with a different subject',
                currentLink: false,
                liveContact: false,
                schoolOwner: 'different-subject',
                removed: 1,
            },
        ])(
            'reconciles a maintenance checkpoint with a $label',
            async ({ currentLink, liveContact, schoolOwner, removed }) => {
                const { retryDueClassLinkSubjectCleanup } =
                    await import('../src/helpers/classlinkCleanup.helpers');
                // Independent synthetic records for an authorized maintenance checkpoint
                // and a current enrollment. Reconciliation must assess each record,
                // not treat ownership of the school sign-in as ownership of every email.
                await addSubjects();
                if (!currentLink) {
                    await getClassLinkIdentitiesCollection().updateOne(
                        { identityKey },
                        { $unset: { personalEmail: '' } }
                    );
                }
                if (liveContact) {
                    await getUserKeysCollection().updateOne(
                        { primaryDid: did },
                        {
                            $set: {
                                contactMethod: {
                                    type: 'email',
                                    value: 'personal@cleanup.example.test',
                                },
                            },
                        }
                    );
                }
                if (schoolOwner) {
                    const email = 'personal@cleanup.example.test';
                    await getClassLinkIdentitiesCollection().insertOne({
                        identityKey: 'classlink:other-school:identity',
                        tenantId: 'other-school',
                        sub: 'other-sub',
                        role: 'student',
                        email,
                        verifiedSchoolEmail: { address: email, at: new Date() },
                        state: 'XX',
                        firebaseUid: 'other-school-uid',
                        subject: schoolOwner,
                        lastAuthTime: new Date(),
                        createdAt: new Date(),
                        updatedAt: new Date(),
                    });
                }
                const captured = await getAuthSubjectsCollection().find({}).toArray();
                await getClassLinkSubjectCleanupCollection().insertOne({
                    _id: new ObjectId(),
                    generation: 'maintenance-fixture',
                    identityKey,
                    accountDid: did,
                    lockKey: 'classlink:cleanup:maintenance-fixture',
                    nextAttemptAt: new Date(0),
                    identityUpdatedAt: new Date(0),
                    subjects: captured.map(record => ({
                        id: record._id,
                        subject: record.subject,
                        lastLoginAt: record.lastLoginAt,
                        personalEmail: record.identityKey === personalKey,
                    })),
                });

                await expect(
                    retryDueClassLinkSubjectCleanup(new Date(), { limit: 1 })
                ).resolves.toEqual({ processed: 1, deferred: 0, authSubjects: removed });
                expect(
                    await getClassLinkIdentitiesCollection().countDocuments({ identityKey })
                ).toBe(1);
                expect(await getAuthSubjectsCollection().countDocuments({ identityKey })).toBe(1);
                expect(
                    await getAuthSubjectsCollection().countDocuments({ identityKey: personalKey })
                ).toBe(1 - removed);
                expect(await getClassLinkSubjectCleanupCollection().countDocuments({})).toBe(0);
            }
        );

        it.each([
            { capturedVersion: 'prior-generation', removed: 0 },
            { capturedVersion: 'current-generation', removed: 1 },
        ])(
            'only retires matching association generations during routine maintenance ($capturedVersion)',
            async ({ capturedVersion, removed }) => {
                const { retryDueClassLinkSubjectCleanup } =
                    await import('../src/helpers/classlinkCleanup.helpers');
                await addSubjects();
                await getClassLinkIdentitiesCollection().updateOne(
                    { identityKey },
                    { $unset: { personalEmail: '' } }
                );
                const loginTime = new Date(0);
                const current = await getAuthSubjectsCollection().findOneAndUpdate(
                    { identityKey: personalKey },
                    { $set: { schoolLinkVersion: 'current-generation', lastLoginAt: loginTime } },
                    { returnDocument: 'after' }
                );
                // Synthetic persisted maintenance records, not a live sign-in or timed race.
                await getClassLinkSubjectCleanupCollection().insertOne({
                    _id: new ObjectId(),
                    generation: 'maintenance-version-fixture',
                    identityKey,
                    lockKey: 'classlink:cleanup:maintenance-fixture',
                    nextAttemptAt: new Date(0),
                    identityUpdatedAt: new Date(0),
                    subjects: [
                        {
                            id: current!._id,
                            subject: current!.subject,
                            lastLoginAt: loginTime,
                            schoolLinkVersion: capturedVersion,
                            personalEmail: true,
                        },
                    ],
                });
                await expect(
                    retryDueClassLinkSubjectCleanup(new Date(), { limit: 1 })
                ).resolves.toEqual({ processed: 1, deferred: 0, authSubjects: removed });
                expect(
                    await getAuthSubjectsCollection().countDocuments({ identityKey: personalKey })
                ).toBe(1 - removed);
                expect(await getClassLinkSubjectCleanupCollection().countDocuments({})).toBe(0);
            }
        );

        it('retires a preparatory checkpoint after the original identity is refreshed', async () => {
            const { retryDueClassLinkSubjectCleanup } =
                await import('../src/helpers/classlinkCleanup.helpers');
            await addSubjects();
            await getClassLinkIdentitiesCollection().updateOne(
                { identityKey },
                { $set: { updatedAt: new Date(0) } }
            );
            const original = (await getClassLinkIdentitiesCollection().findOne({ identityKey }))!;
            await prepareClassLinkSubjectCleanup(
                original,
                'classlink:cleanup:maintenance-fixture',
                did
            );
            await expect(
                retryDueClassLinkSubjectCleanup(new Date(), { limit: 1 })
            ).resolves.toEqual({
                processed: 1,
                deferred: 1,
                authSubjects: 0,
            });
            expect(await getClassLinkSubjectCleanupCollection().countDocuments({})).toBe(1);
            expect(await getAuthSubjectsCollection().countDocuments({})).toBe(2);

            // A normal identity refresh uses the same model upsert as ClassLink sign-in.
            const refreshed = await upsertClassLinkIdentity({
                identityKey,
                tenantId: original.tenantId,
                sub: original.sub,
                role: original.role,
                email: original.email,
                state: original.state,
                firebaseUid: original.firebaseUid,
                subject: original.subject,
                lastAuthTime: new Date(),
                sealedStateStudentId: null,
            });
            expect(refreshed.updatedAt.getTime()).toBeGreaterThan(original.updatedAt.getTime());

            await expect(
                retryDueClassLinkSubjectCleanup(new Date(Date.now() + 16 * 60_000), { limit: 1 })
            ).resolves.toEqual({ processed: 1, deferred: 0, authSubjects: 0 });
            expect(await getClassLinkSubjectCleanupCollection().countDocuments({})).toBe(0);
            expect(await getAuthSubjectsCollection().countDocuments({})).toBe(2);
            expect(await getClassLinkIdentitiesCollection().countDocuments({ identityKey })).toBe(
                1
            );
        });

        it('retries authentication cleanup on a subsequent orphan sweep', async () => {
            const { cleanupOrphanClassLinkData } =
                await import('../src/helpers/classlinkCleanup.helpers');
            await addSubjects();
            const old = new Date(Date.now() - 31 * 86_400_000);
            await getClassLinkIdentitiesCollection().updateOne(
                { identityKey },
                { $set: { createdAt: old, updatedAt: old } }
            );
            await getUserKeysCollection().deleteMany({});
            const restore = interruptSubjectDelete();
            try {
                await cleanupOrphanClassLinkData(true);
                expect(
                    await getClassLinkIdentitiesCollection().countDocuments({ identityKey })
                ).toBe(0);
                expect(await getClassLinkSubjectCleanupCollection().countDocuments({})).toBe(1);
            } finally {
                restore();
            }
            await cleanupOrphanClassLinkData(true);
            expect(await getClassLinkSubjectCleanupCollection().countDocuments({})).toBe(0);
            expect(await getAuthSubjectsCollection().countDocuments({})).toBe(0);
        });
    });

    it('keeps rows for live accounts and applies only orphan cleanup', async () => {
        const { cleanupOrphanClassLinkData } =
            await import('../src/helpers/classlinkCleanup.helpers');
        const liveIdentity = await getClassLinkIdentitiesCollection().findOne({});
        const { _id: _ignoredId, ...identityWithoutId } = liveIdentity!;
        const old = new Date(Date.now() - 31 * 86_400_000);
        await getClassLinkIdentitiesCollection().insertMany([
            {
                ...identityWithoutId,
                firebaseUid: 'orphan_uid',
                identityKey: 'classlink:cleanup:orphan',
                createdAt: old,
                updatedAt: old,
            },
            // Mid-setup: no UserKey yet, but too new to be an orphan.
            {
                ...identityWithoutId,
                firebaseUid: 'new_uid',
                identityKey: 'classlink:cleanup:new',
                createdAt: new Date(),
            },
            // Rebound: its Firebase uid is gone, but its recorded DID still has an account.
            {
                ...identityWithoutId,
                firebaseUid: 'rebound_uid',
                identityKey: 'classlink:cleanup:rebound',
                primaryDid: did,
                createdAt: old,
                updatedAt: old,
            },
            // Created long ago but signed in again recently (mid-setup): not an orphan.
            {
                ...identityWithoutId,
                firebaseUid: 'returning_uid',
                identityKey: 'classlink:cleanup:returning',
                createdAt: old,
                updatedAt: new Date(),
            },
        ]);
        await expect(cleanupOrphanClassLinkData(false)).resolves.toBe(0);
        const liveCount = await getClassLinkIdentitiesCollection().countDocuments({
            firebaseUid: uid,
        });
        expect(liveCount).toBe(1);
        await expect(cleanupOrphanClassLinkData({ apply: true })).resolves.toBe(1);
        const orphanCount = await getClassLinkIdentitiesCollection().countDocuments({
            firebaseUid: 'orphan_uid',
        });
        expect(
            await getClassLinkIdentitiesCollection().countDocuments({
                identityKey: {
                    $in: [
                        'classlink:cleanup:new',
                        'classlink:cleanup:rebound',
                        'classlink:cleanup:returning',
                    ],
                },
            })
        ).toBe(3);
        const remainingLiveCount = await getClassLinkIdentitiesCollection().countDocuments({
            firebaseUid: uid,
        });
        expect(orphanCount).toBe(0);
        expect(remainingLiveCount).toBe(1);
    });

    it("removes a deleted account's leftovers even while another wallet holds the same uid", async () => {
        const { cleanupOrphanClassLinkData } =
            await import('../src/helpers/classlinkCleanup.helpers');
        const liveIdentity = await getClassLinkIdentitiesCollection().findOne({});
        const { _id: _ignoredId, ...identityWithoutId } = liveIdentity!;
        const old = new Date(Date.now() - 31 * 86_400_000);
        // The deleted account recorded its DID; the live UserKey on `uid` is someone else's
        // wallet now, and a uid alone never proves ownership of recorded-DID data.
        await getClassLinkIdentitiesCollection().insertOne({
            ...identityWithoutId,
            identityKey: 'classlink:cleanup:deleted-owner',
            firebaseUid: uid,
            primaryDid: 'did:key:deleted-owner',
            createdAt: old,
            updatedAt: old,
        });
        await getTranscriptRequestsCollection().insertOne({
            jti: 'deleted-owner-row',
            firebaseUid: uid,
            did: 'did:key:deleted-owner',
            primaryDid: 'did:key:deleted-owner',
            identityKey: 'classlink:cleanup:deleted-owner',
            state: 'XX',
            consentAt: old,
            requestedAt: old,
            status: 'requested',
        } as never);
        await cleanupOrphanClassLinkData({ apply: true });
        expect(
            await getClassLinkIdentitiesCollection().countDocuments({
                identityKey: 'classlink:cleanup:deleted-owner',
            })
        ).toBe(0);
        expect(
            await getTranscriptRequestsCollection().countDocuments({ jti: 'deleted-owner-row' })
        ).toBe(0);
        // The live identity (no recorded DID, owned through its uid) is kept.
        expect(await getClassLinkIdentitiesCollection().countDocuments({ firebaseUid: uid })).toBe(
            1
        );
    });

    it('coordinates ordinary unpromoted identity cleanup with the account email lock', async () => {
        const redis = cache.redis ?? cache.node;
        const lockKey = `classlink:lock:personal-email:${createHash('sha256').update(did).digest('hex')}`;
        await redis.set(lockKey, 'legitimate-email-operation', 'EX', 30);
        const deletion = deleteClassLinkDataForAccount(userKey);
        try {
            // A legitimate in-progress email operation keeps the identity available.
            await new Promise(resolve => setTimeout(resolve, 50));
            expect(
                await getClassLinkIdentitiesCollection().countDocuments({
                    identityKey: 'classlink:cleanup:identity',
                })
            ).toBe(1);
        } finally {
            await redis.del(lockKey);
        }
        await expect(deletion).resolves.toMatchObject({ identities: 1 });
    });

    it('clears expired state IDs only when applied', async () => {
        const { clearExpiredClassLinkStateIds } =
            await import('../src/helpers/classlinkCleanup.helpers');
        await getClassLinkIdentitiesCollection().updateOne(
            { identityKey: 'classlink:cleanup:identity' },
            {
                $set: {
                    stateStudentIdEnc: 'v1:expired',
                    stateStudentIdExpiresAt: new Date(Date.now() - 1000),
                },
            }
        );
        await expect(clearExpiredClassLinkStateIds(false)).resolves.toBe(1);
        expect(
            await getClassLinkIdentitiesCollection().countDocuments({
                stateStudentIdEnc: { $exists: true },
            })
        ).toBe(1);
        await expect(clearExpiredClassLinkStateIds(true)).resolves.toBe(1);
        expect(
            await getClassLinkIdentitiesCollection().countDocuments({
                stateStudentIdEnc: { $exists: true },
            })
        ).toBe(0);
    });

    it('creates minor defaults once and leaves existing preferences untouched', async () => {
        const minorDid = `did:key:minor-${Date.now()}`;
        await getClassLinkIdentitiesCollection().deleteMany({});
        await expect(createMinorPreferencesIfAbsent(minorDid)).resolves.toBe(true);
        await expect(createMinorPreferencesIfAbsent(minorDid)).resolves.toBe(false);
        expect(await Preferences.findOne({ did: minorDid })).toMatchObject({
            aiEnabled: false,
            analyticsEnabled: false,
            bugReportsEnabled: false,
            bugReportsAutoDisabled: true,
            isMinor: true,
        });
        await Preferences.deleteOne({ did: minorDid });
        await Preferences.insertOne({
            did: minorDid,
            theme: ThemeEnum.Colorful,
            aiEnabled: true,
        });
        await expect(createMinorPreferencesIfAbsent(minorDid)).resolves.toBe(false);
        expect(await Preferences.findOne({ did: minorDid })).toMatchObject({
            aiEnabled: true,
        });
    });

    describe('account deletion cascade', () => {
        const caller = (callerDid = did) =>
            classlinkRouter.createCaller({
                user: { did: callerDid, isChallengeValid: true },
                domain: 'api.example',
                tenant: { id: 'learncard', resolvedVia: 'default', emailBranding: {} },
            });

        it('removes the ClassLink and personal-email subjects but keeps the school email subject', async () => {
            await getClassLinkIdentitiesCollection().updateOne(
                { identityKey: 'classlink:cleanup:identity' },
                { $set: { personalEmail: 'me@personal.example' } }
            );
            await getOrCreateAuthSubject('classlink:cleanup:identity', { emailVerified: false });
            await getAuthSubjectsCollection().updateOne(
                { identityKey: 'classlink:cleanup:identity' },
                { $set: { subject: 'subject' } }
            );
            await getAuthSubjectsCollection().insertMany([
                {
                    identityKey: 'email:me@personal.example',
                    subject: 'subject',
                    emailVerified: true,
                    createdAt: new Date(),
                    lastLoginAt: new Date(),
                },
                {
                    identityKey: 'email:cleanup@example.test',
                    subject: 'subject',
                    emailVerified: true,
                    createdAt: new Date(),
                    lastLoginAt: new Date(),
                },
            ]);
            await expect(caller().deleteMyData({})).resolves.toEqual({ deleted: 2 });
            const remaining = await getAuthSubjectsCollection()
                .find({}, { projection: { identityKey: 1 } })
                .toArray();
            expect(remaining.map(record => record.identityKey)).toEqual([
                'email:cleanup@example.test',
            ]);
        });

        it('keeps a personal-email subject that another account signs in with', async () => {
            await getClassLinkIdentitiesCollection().updateOne(
                { identityKey: 'classlink:cleanup:identity' },
                { $set: { personalEmail: 'shared@personal.example' } }
            );
            await getUserKeysCollection().insertOne({
                primaryDid: 'did:key:other',
                linkedDids: [],
                authProviders: [{ type: 'firebase', id: 'other' }],
                contactMethod: { type: 'email', value: 'shared@personal.example' },
            } as unknown as MongoUserKeyType);
            await getAuthSubjectsCollection().insertOne({
                identityKey: 'email:shared@personal.example',
                subject: 'subject',
                emailVerified: true,
                createdAt: new Date(),
                lastLoginAt: new Date(),
            });
            await caller().deleteMyData({});
            expect(
                await getAuthSubjectsCollection().countDocuments({
                    identityKey: 'email:shared@personal.example',
                })
            ).toBe(1);
        });

        it('finds a rebound identity by DID and still works after the UserKey is gone', async () => {
            // Recovery rebind: the identity's Firebase uid is no longer on the account.
            await getClassLinkIdentitiesCollection().updateOne(
                { identityKey: 'classlink:cleanup:identity' },
                { $set: { firebaseUid: 'pre-rebind-uid', primaryDid: did } }
            );
            await getUserKeysCollection().deleteMany({});
            await expect(caller().deleteMyData({})).resolves.toEqual({ deleted: 2 });
            await expect(caller().deleteMyData({})).resolves.toEqual({ deleted: 0 });
        });

        it('never deletes another account by DID', async () => {
            await expect(caller('did:key:someone-else').deleteMyData({})).resolves.toEqual({
                deleted: 0,
            });
            expect(await getClassLinkIdentitiesCollection().countDocuments({})).toBe(1);
        });

        it('is exported for the key-deletion route and is idempotent', async () => {
            await expect(deleteClassLinkDataForAccount(userKey)).resolves.toMatchObject({
                identities: 1,
                transcriptRequests: 1,
            });
            await expect(deleteClassLinkDataForAccount(userKey)).resolves.toEqual({
                identities: 0,
                transcriptRequests: 0,
                authSubjects: 0,
                privacyLocks: 0,
            });
        });

        describe('LC-2409: a promoted personal email', () => {
            const personal = 'me@personal.example';
            const fake = createInMemoryAdminAuth();
            const deletedAccount = {
                ...userKey,
                contactMethod: { type: 'email', value: personal },
            } as unknown as MongoUserKeyType;

            beforeEach(async () => {
                fake.reset({ lazyUsers: false });
                fake.setUser({ uid, email: personal, emailVerified: true });
                vi.mocked(getAdminAuth).mockReturnValue(fake.auth);
                await getClassLinkIdentitiesCollection().updateOne(
                    { identityKey: 'classlink:cleanup:identity' },
                    {
                        $set: {
                            personalEmail: personal,
                            primaryEmail: {
                                email: personal,
                                uid,
                                prevFirebaseEmail: 'cleanup@example.test',
                                prevContactMethod: {
                                    type: 'email',
                                    value: 'cleanup@example.test',
                                },
                                state: 'active',
                                at: new Date(),
                            },
                        },
                    }
                );
                await getAuthSubjectsCollection().insertOne({
                    identityKey: `email:${personal}`,
                    subject: 'subject',
                    emailVerified: true,
                    createdAt: new Date(),
                    lastLoginAt: new Date(),
                });
                // The promotion moved the contact to the personal address.
                await getUserKeysCollection().updateOne(
                    { primaryDid: did },
                    { $set: { contactMethod: { type: 'email', value: personal } } }
                );
            });

            it('account deletion removes email:personal and demotes T', async () => {
                // keys.deleteUserKey: the key goes first, then the cascade.
                await getUserKeysCollection().deleteMany({ primaryDid: did });

                await deleteClassLinkDataForAccount(deletedAccount, {
                    clearPrivacyLock: true,
                    accountDeleted: true,
                });

                // School domain not trusted here: T gets the reserved synthetic address back.
                expect(fake.peek(uid)?.email).toBe(syntheticEmailForUid(uid));
                expect(
                    await getAuthSubjectsCollection().countDocuments({
                        identityKey: `email:${personal}`,
                    })
                ).toBe(0);
                expect(await getClassLinkIdentitiesCollection().countDocuments({})).toBe(0);
            });

            it('deleteMyData on a live account restores the contact before releasing the subject', async () => {
                await caller().deleteMyData({});

                expect(fake.peek(uid)?.email).toBe(syntheticEmailForUid(uid));
                expect(
                    (await getUserKeysCollection().findOne({ primaryDid: did }))?.contactMethod
                ).toEqual({ type: 'email', value: 'cleanup@example.test' });
                expect(
                    await getAuthSubjectsCollection().countDocuments({
                        identityKey: `email:${personal}`,
                    })
                ).toBe(0);
            });

            it('a demote that cannot run keeps the identity with demotePending', async () => {
                vi.mocked(getAdminAuth).mockReturnValue(undefined);
                vi.spyOn(console, 'warn').mockImplementation(() => {});
                await getUserKeysCollection().deleteMany({ primaryDid: did });

                await expect(
                    deleteClassLinkDataForAccount(deletedAccount, { accountDeleted: true })
                ).resolves.toMatchObject({ deferredIdentities: 1 });

                const kept = await getClassLinkIdentitiesCollection().findOne({});
                expect(kept?.demotePending).toMatchObject({
                    reason: expect.stringMatching(/^account_deleted/),
                });
                expect(fake.peek(uid)?.email).toBe(personal);
                expect(
                    await getAuthSubjectsCollection().countDocuments({
                        identityKey: `email:${personal}`,
                    })
                ).toBe(1);
            });

            it('account deletion waits briefly for a busy email-change lock', async () => {
                const redis = cache.redis ?? cache.node;
                const lockKey = `classlink:lock:personal-email:${createHash('sha256')
                    .update(did)
                    .digest('hex')}`;
                await redis.set(lockKey, 'someone-else', 'EX', 30);
                setTimeout(() => void redis.del(lockKey), 300);
                await getUserKeysCollection().deleteMany({ primaryDid: did });

                await deleteClassLinkDataForAccount(deletedAccount, { accountDeleted: true });

                expect(fake.peek(uid)?.email).toBe(syntheticEmailForUid(uid));
                expect(await getClassLinkIdentitiesCollection().countDocuments({})).toBe(0);
            });

            it('the orphan cleanup finishes a pending demote before deleting the identity', async () => {
                const { cleanupOrphanClassLinkData } =
                    await import('../src/helpers/classlinkCleanup.helpers');
                vi.mocked(getAdminAuth).mockReturnValue(undefined);
                vi.spyOn(console, 'warn').mockImplementation(() => {});
                await getUserKeysCollection().deleteMany({ primaryDid: did });
                await getClassLinkIdentitiesCollection().updateOne(
                    { identityKey: 'classlink:cleanup:identity' },
                    { $set: { primaryDid: did } }
                );
                await deleteClassLinkDataForAccount(deletedAccount, { accountDeleted: true });
                const old = new Date(Date.now() - 31 * 86_400_000);
                await getClassLinkIdentitiesCollection().updateOne(
                    { identityKey: 'classlink:cleanup:identity' },
                    { $set: { createdAt: old, updatedAt: old } }
                );

                // Still no Firebase Admin: the identity is kept for the next run.
                await cleanupOrphanClassLinkData({ apply: true });
                expect(
                    await getClassLinkIdentitiesCollection().countDocuments({
                        identityKey: 'classlink:cleanup:identity',
                    })
                ).toBe(1);
                expect(fake.peek(uid)?.email).toBe(personal);

                vi.mocked(getAdminAuth).mockReturnValue(fake.auth);
                await getClassLinkIdentitiesCollection().updateOne(
                    { identityKey: 'classlink:cleanup:identity' },
                    { $set: { updatedAt: old } }
                );
                await cleanupOrphanClassLinkData({ apply: true });
                expect(fake.peek(uid)?.email).toBe(syntheticEmailForUid(uid));
                expect(
                    await getAuthSubjectsCollection().countDocuments({
                        identityKey: `email:${personal}`,
                    })
                ).toBe(0);
                expect(
                    await getClassLinkIdentitiesCollection().countDocuments({
                        identityKey: 'classlink:cleanup:identity',
                    })
                ).toBe(0);
            });

            it('preserves a current school-email association when releasing the personal link', async () => {
                await getUserKeysCollection().deleteMany({ primaryDid: did });
                await getClassLinkIdentitiesCollection().updateOne(
                    { identityKey: 'classlink:cleanup:identity' },
                    {
                        $set: {
                            email: personal,
                            verifiedSchoolEmail: { address: personal, at: new Date() },
                        },
                    }
                );
                await expect(
                    canDeletePersonalEmailSubject(personal, 'subject', deletedAccount, {
                        accountDeleted: true,
                        releasingIdentityKey: 'classlink:cleanup:identity',
                    })
                ).resolves.toBe(false);
            });

            it('canDeletePersonalEmailSubject skips the contact check only for a deleted account', async () => {
                await expect(
                    canDeletePersonalEmailSubject(personal, 'subject', deletedAccount)
                ).resolves.toBe(false);
                await getUserKeysCollection().deleteMany({ primaryDid: did });
                await expect(
                    canDeletePersonalEmailSubject(personal, 'subject', deletedAccount, {
                        accountDeleted: true,
                        releasingIdentityKey: 'classlink:cleanup:identity',
                    })
                ).resolves.toBe(true);
            });
        });

        it('keeps the privacy lock while the account is live (deleteMyData by a signed-in student)', async () => {
            await enforceMinorPreferences(did);
            await caller(did).deleteMyData({});
            const stored = await Preferences.findOne({ did });
            expect(stored?.privacyLock).toMatchObject({ source: CLASSLINK_PRIVACY_LOCK_SOURCE });
            await expect(getPrivacyLockState(did, stored)).resolves.toBe('locked');
        });

        it('lifts the ClassLink privacy lock on account deletion but keeps the minor values', async () => {
            await enforceMinorPreferences(did);
            const locked = await Preferences.findOne({ did });
            await expect(getPrivacyLockState(did, locked)).resolves.toBe('locked');
            await expect(
                deleteClassLinkDataForAccount(userKey, { clearPrivacyLock: true })
            ).resolves.toMatchObject({
                privacyLocks: 1,
            });
            const stored = await Preferences.findOne({ did });
            expect(stored?.privacyLock).toBeUndefined();
            expect(stored).toMatchObject({ aiEnabled: false, analyticsEnabled: false });
            await expect(getPrivacyLockState(did, stored)).resolves.toBe('unlocked');
        });

        it('keeps a privacy lock from another source', async () => {
            await enforceMinorPreferences(did, 'other-source');
            await expect(
                deleteClassLinkDataForAccount(userKey, { clearPrivacyLock: true })
            ).resolves.toMatchObject({
                privacyLocks: 0,
            });
            expect((await Preferences.findOne({ did }))?.privacyLock).toMatchObject({
                source: 'other-source',
            });
        });
    });

    describe('automatic state ID retention', () => {
        it('clears expired state IDs at most once per interval and never throws', async () => {
            const { maybeClearExpiredStateStudentIds } =
                await import('../src/helpers/classlinkCleanup.helpers');
            const cache = (await import('@cache')).default;
            await (cache.redis ?? cache.node).del('classlink:retention:state-id-sweep');
            const expire = () =>
                getClassLinkIdentitiesCollection().updateOne(
                    { identityKey: 'classlink:cleanup:identity' },
                    {
                        $set: {
                            stateStudentIdEnc: 'v2:00000000:expired',
                            stateStudentIdExpiresAt: new Date(Date.now() - 1000),
                        },
                    }
                );
            await expire();
            await expect(maybeClearExpiredStateStudentIds()).resolves.toBe(1);
            await expire();
            await expect(maybeClearExpiredStateStudentIds()).resolves.toBeNull();
            expect(
                await getClassLinkIdentitiesCollection().countDocuments({
                    stateStudentIdEnc: { $exists: true },
                })
            ).toBe(1);
        });
    });

    describe('maintenance script arguments', () => {
        it('defaults to a state-ID-only dry run and requires an explicit orphan flag', async () => {
            const { parseCleanupArgs } = await import('../scripts/cleanup-orphan-classlink-data');
            expect(parseCleanupArgs([])).toEqual({
                apply: false,
                deleteOrphans: false,
                minAgeDays: 30,
            });
            expect(
                parseCleanupArgs(['--', '--apply', '--delete-orphans', '--min-age-days', '45'])
            ).toEqual({ apply: true, deleteOrphans: true, minAgeDays: 45 });
            expect(() => parseCleanupArgs(['--min-age-days', '0'])).toThrow('--min-age-days');
            expect(() => parseCleanupArgs(['--unknown'])).toThrow();
        });
    });
});
