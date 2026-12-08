import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import mongodb from '@mongo';
import { getClassLinkStudentStatus } from '../src/helpers/classlinkContext.helpers';
import {
    resolveClassLinkAliasUid,
    getSchoolNoticeRecipients,
} from '../src/helpers/classlinkPrimaryEmail.helpers';
import { classlinkRouter } from '../src/routes/classlink';
import { getClassLinkConfig } from '../src/helpers/classlink.config';
import { exchangeClassLinkCode, verifyClassLinkIdToken } from '../src/helpers/classlink.helpers';
import {
    classLinkFirebaseUid,
    classLinkSubjectDigest,
    getStateStudentId,
} from '../src/helpers/classlinkPii.helpers';
import { ClassLinkTokenInvalid } from '../src/helpers/classlink.errors';
import {
    findClassLinkIdentityByIdentityKey,
    getClassLinkIdentitiesCollection,
    upsertClassLinkIdentity,
} from '../src/models/ClassLinkIdentity';
import {
    findAuthSubjectByIdentityKey,
    getAuthSubjectsCollection,
    getOrCreateAuthSubject,
} from '../src/models/AuthSubject';
import { Preferences } from '../src/accesslayer/preferences';
import { ThemeEnum } from '../src/types/preferences';
import type { ClassLinkClaims, ClassLinkConfig } from '../src/types/classlink';
import { getNotStudentCacheKey } from '../src/accesslayer/preferences/privacyLock';

const { env, firebase, counts, deletedKeys, store } = vi.hoisted(() => ({
    env: {
        IS_E2E_TEST: false,
        IS_OFFLINE: false,
        CLASSLINK_PII_KEY: Buffer.alloc(32, 7).toString('base64'),
    },
    firebase: {
        getUserByEmail: vi.fn(),
        getUser: vi.fn(),
        updateUser: vi.fn(),
        createUser: vi.fn(),
        createCustomToken: vi.fn(),
        auth: vi.fn(),
    },
    counts: new Map<string, number>(),
    deletedKeys: [] as string[],
    store: new Map<string, string>(),
}));
vi.mock('@environment', () => ({ environment: env }));
vi.mock('../src/firebase', () => ({ default: { auth: firebase.auth } }));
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
vi.mock('../src/helpers/classlink.config', async importOriginal => ({
    ...(await importOriginal<typeof import('../src/helpers/classlink.config')>()),
    getClassLinkConfig: vi.fn(),
}));
vi.mock('../src/helpers/classlink.helpers', async importOriginal => ({
    ...(await importOriginal<typeof import('../src/helpers/classlink.helpers')>()),
    exchangeClassLinkCode: vi.fn(),
    verifyClassLinkIdToken: vi.fn(),
}));
vi.mock('@cache', () => ({
    default: {
        delete: async (keys: string[]) => {
            deletedKeys.push(...keys);
            return keys.length;
        },
        node: {
            eval: async (script: string, _count: number, key: string, token?: string) => {
                if (script.includes("redis.call('INCR'"))
                    counts.set(key, (counts.get(key) ?? 0) + 1);
                // The email-change lock's compare-and-delete release.
                if (script.includes("redis.call('DEL'") && store.get(key) === token)
                    return Number(store.delete(key));
                return counts.get(key) ?? null;
            },
            set: async (key: string, value: string, ..._options: unknown[]) => {
                if (store.has(key)) return null;
                store.set(key, value);
                return 'OK';
            },
            get: async (key: string) => store.get(key) ?? null,
        },
    },
}));

const did = 'did:key:existing-account';
const uid = 'existing-firebase-uid';
const identityKey = `classlink:tenant-test:v1:${classLinkSubjectDigest('tenant-test', 'source-1')}`;
const redirectUri = 'https://app.example/auth/classlink/callback';
const exchange = {
    code: 'private-code',
    codeVerifier: 'v'.repeat(43),
    redirectUri,
    nonce: 'private-nonce',
};
const caller = (callerDid = did) =>
    classlinkRouter.createCaller({
        user: { did: callerDid, isChallengeValid: true },
        clientIp: 'test-ip',
        domain: 'localhost',
        tenant: { id: 'learncard', emailBranding: {}, resolvedVia: 'default' },
    });
let config: ClassLinkConfig;
let claims: ClassLinkClaims;

beforeEach(async () => {
    vi.clearAllMocks();
    counts.clear();
    deletedKeys.length = 0;
    store.clear();
    const now = Math.floor(Date.now() / 1000);
    config = {
        clientId: 'client-test',
        clientSecret: 'secret-test',
        discoveryUrl: 'https://school.example/discovery',
        redirectUris: [redirectUri],
        maxAuthAgeSeconds: 86400,
        tenants: {
            'tenant-test': {
                displayName: 'Example District',
                state: 'XX',
                stateStudentIdField: 'student_id',
                allowedEmailDomains: ['example.edu'],
                transcriptEnabled: true,
            },
        },
    };
    claims = {
        iss: 'https://school.example',
        aud: 'client-test',
        sub: 'private-sub',
        iat: now,
        exp: now + 300,
        nonce: exchange.nonce,
        classLink_tenant_id: 'tenant-test',
        classLink_sourcedId: 'source-1',
        classLink_role: 'student',
        email: 'student@example.edu',
        email_verified: true,
        api_fields: { student_id: 'private-student-id' },
    };
    vi.mocked(getClassLinkConfig).mockImplementation(() => config);
    vi.mocked(exchangeClassLinkCode).mockResolvedValue({ id_token: 'private-id-token' });
    vi.mocked(verifyClassLinkIdToken).mockImplementation(async () => claims);
    firebase.auth.mockReturnValue(firebase);
    firebase.getUserByEmail.mockRejectedValue({ code: 'auth/user-not-found' });
    firebase.createCustomToken.mockImplementation(async (id: string) => `custom-${id}`);
    firebase.getUser.mockImplementation(async (id: string) => ({ uid: id, email: 'x@y.example' }));
    await Promise.all([
        mongodb.collection('userkeys').deleteMany({}),
        getClassLinkIdentitiesCollection().deleteMany({}),
        getAuthSubjectsCollection().deleteMany({}),
        Preferences.deleteMany({}),
    ]);
    await mongodb.collection('userkeys').insertMany([
        {
            primaryDid: did,
            authProviders: [{ type: 'firebase', id: uid }],
            contactMethod: { type: 'email', value: 'Person@Personal.example' },
        },
        {
            primaryDid: 'did:key:keycloak-only',
            authProviders: [{ type: 'keycloak', id: 'kc-sub' }],
            contactMethod: { type: 'email', value: 'kc@personal.example' },
        },
    ]);
});
afterEach(() => vi.restoreAllMocks());

describe('School Connect', () => {
    it.each([
        { allowed: false, verified: true, trusted: false },
        { allowed: true, verified: undefined, trusted: true },
        { allowed: true, verified: false, trusted: false },
    ])(
        'creates a first sign-in with only trusted email attributes: %j',
        async ({ allowed, verified, trusted }) => {
            config.tenants['tenant-test']!.allowedEmailDomains = allowed ? ['example.edu'] : [];
            claims.email_verified = verified;
            await caller().exchangeCode(exchange);
            const newUid = vi.mocked(firebase.createUser).mock.calls[0]?.[0]?.uid as string;
            expect(firebase.createUser).toHaveBeenCalledWith({
                uid: newUid,
                ...(trusted
                    ? { email: claims.email, emailVerified: true }
                    : { email: `${newUid}@users.classlink.invalid`, emailVerified: false }),
            });
            const subject = await findAuthSubjectByIdentityKey(identityKey);
            expect(subject?.emailVerified).toBe(trusted);
            expect(subject?.email).toBe(trusted ? claims.email : undefined);
            // Only a trusted verified email gets an email: subject (for the Keycloak cutover).
            const emailSubject = await findAuthSubjectByIdentityKey(`email:${claims.email}`);
            if (trusted) expect(emailSubject?.subject).toBe(subject?.subject);
            else expect(emailSubject).toBeNull();
            expect(await findClassLinkIdentityByIdentityKey(identityKey)).toMatchObject({
                email: claims.email,
            });
        }
    );

    it('reports an unconnected account that can connect', async () => {
        await expect(caller().getConnection()).resolves.toEqual({
            available: true,
            canConnect: true,
            connected: false,
            isStudent: false,
        });
        expect(await caller('did:key:keycloak-only').getConnection()).toMatchObject({
            canConnect: false,
        });
    });

    it('connects a school account to the signed-in account and locks student settings', async () => {
        const accountSubject = await getOrCreateAuthSubject('email:person@personal.example', {
            email: 'person@personal.example',
            emailVerified: true,
        });
        await Preferences.insertOne({ did, theme: ThemeEnum.Colorful, aiEnabled: true });

        await expect(caller().connect(exchange)).resolves.toEqual({
            isStudent: true,
            schoolName: 'Example District',
        });

        const identity = await findClassLinkIdentityByIdentityKey(identityKey);
        expect(identity).toMatchObject({ firebaseUid: uid, subject: accountSubject.subject });
        expect(getStateStudentId(identity!)).toBe('private-student-id');
        expect(await findAuthSubjectByIdentityKey(identityKey)).toMatchObject({
            subject: accountSubject.subject,
        });
        expect(await Preferences.findOne({ did })).toMatchObject({
            aiEnabled: false,
            analyticsEnabled: false,
            bugReportsEnabled: false,
            isMinor: true,
        });
        expect(await caller().getConnection()).toMatchObject({
            connected: true,
            isStudent: true,
            schoolName: 'Example District',
        });
        expect(firebase.createUser).not.toHaveBeenCalled();
        expect(firebase.createCustomToken).not.toHaveBeenCalled();
        // A cached "not a student" answer for the account must not outlive the connection.
        expect(deletedKeys).toContain(getNotStudentCacheKey(did));
    });

    describe('renewing the school email on reconnect', () => {
        const school = 'student@example.edu';
        beforeEach(async () => {
            await caller().connect(exchange);
            await getClassLinkIdentitiesCollection().updateOne(
                { identityKey },
                {
                    $set: {
                        verifiedSchoolEmail: { address: school, at: new Date(0) },
                        primaryEmail: {
                            uid,
                            email: 'me@personal.example',
                            state: 'active',
                            at: new Date(),
                            prevFirebaseEmail: school,
                            prevContactMethod: { type: 'email', value: school },
                        },
                    },
                }
            );
        });
        it('restores school-email sign-in and notices for an exact verified assertion', async () => {
            expect(await resolveClassLinkAliasUid(school)).toBeUndefined();
            expect(await getSchoolNoticeRecipients({ primaryDid: did, linkedDids: [] })).toEqual(
                []
            );
            await caller().connect(exchange);
            expect(
                (await findClassLinkIdentityByIdentityKey(identityKey))?.verifiedSchoolEmail
            ).toEqual({ address: school, at: new Date(claims.iat * 1000) });
            expect(await resolveClassLinkAliasUid(school)).toBe(uid);
            expect(await getSchoolNoticeRecipients({ primaryDid: did, linkedDids: [] })).toEqual([
                school,
            ]);
        });
        it.each([
            'missing verification',
            'fallback claim',
            'untrusted domain',
            'different Firebase owner',
            'different sign-in subject',
        ])('leaves the assertion expired with %s', async condition => {
            if (condition === 'missing verification') delete claims.email_verified;
            if (condition === 'fallback claim') {
                claims.or_email = claims.email;
                delete claims.email;
            }
            if (condition === 'untrusted domain')
                config.tenants['tenant-test']!.allowedEmailDomains = [];
            if (condition === 'different Firebase owner')
                firebase.getUserByEmail.mockResolvedValue({ uid: 'other' });
            if (condition === 'different sign-in subject') {
                await getAuthSubjectsCollection().updateOne(
                    { identityKey: `email:${school}` },
                    { $set: { subject: 'different' } }
                );
            }
            await caller().connect(exchange);
            expect(
                (await findClassLinkIdentityByIdentityKey(identityKey))?.verifiedSchoolEmail?.at
            ).toEqual(new Date(0));
            expect(await resolveClassLinkAliasUid(school)).toBeUndefined();
            expect(await getSchoolNoticeRecipients({ primaryDid: did, linkedDids: [] })).toEqual(
                []
            );
        });
    });

    it('stores the student lock on every DID of the account, not only the caller', async () => {
        const linked = 'did:key:existing-account-linked';
        await mongodb
            .collection('userkeys')
            .updateOne({ primaryDid: did }, { $set: { linkedDids: [linked] } });
        await Preferences.insertOne({ did: linked, theme: ThemeEnum.Formal, aiEnabled: true });

        await expect(caller().connect(exchange)).resolves.toMatchObject({ isStudent: true });

        for (const accountDid of [did, linked])
            expect(await Preferences.findOne({ did: accountDid })).toMatchObject({
                aiEnabled: false,
                analyticsEnabled: false,
                isMinor: true,
                privacyLock: { source: 'classlink' },
            });
        expect(await Preferences.findOne({ did: linked })).toMatchObject({
            theme: ThemeEnum.Formal,
        });
        expect(deletedKeys).toEqual(
            expect.arrayContaining([getNotStudentCacheKey(did), getNotStudentCacheKey(linked)])
        );
    });

    it('refreshes an existing connection, and a later ClassLink sign-in lands in the same account', async () => {
        await caller().connect(exchange);
        const originalLock = (await Preferences.findOne({ did }))?.privacyLock;
        expect(originalLock).toMatchObject({ source: 'classlink', lockedAt: expect.any(Date) });
        deletedKeys.length = 0;
        claims.iat += 60;
        claims.api_fields = { student_id: 'updated-student-id' };
        await caller().connect(exchange);
        expect(await Preferences.findOne({ did })).toMatchObject({
            isMinor: true,
            aiEnabled: false,
            analyticsEnabled: false,
            bugReportsEnabled: false,
            privacyLock: originalLock,
        });
        expect(deletedKeys).toContain(getNotStudentCacheKey(did));
        const identity = await findClassLinkIdentityByIdentityKey(identityKey);
        expect(identity?.lastAuthTime).toEqual(new Date(claims.iat * 1000));
        expect(getStateStudentId(identity!)).toBe('updated-student-id');
        expect(await getClassLinkIdentitiesCollection().countDocuments({})).toBe(1);

        const signIn = classlinkRouter.createCaller({
            clientIp: 'test-ip',
            domain: 'localhost',
            tenant: { id: 'learncard', emailBranding: {}, resolvedVia: 'default' },
        });
        await expect(signIn.exchangeCode(exchange)).resolves.toEqual({ token: `custom-${uid}` });
        expect(firebase.createUser).not.toHaveBeenCalled();
    });

    it('does not lock staff accounts', async () => {
        claims.classLink_role = 'teacher';
        await expect(caller().connect(exchange)).resolves.toMatchObject({ isStudent: false });
        expect(await Preferences.findOne({ did })).toBeNull();
    });

    it.each([
        ['without a role claim', undefined, false, false],
        ['with a non-student role', 'teacher', true, false],
        ['with an unlisted role', 'Guest', false, false],
        ['with the student role', 'student', true, true],
        ['with a padded student role', ' Student ', true, true],
    ] as const)(
        'records whether the role was recognized: a connect %s (LC-2409 review)',
        async (_label, role, known, student) => {
            if (role === undefined) delete claims.classLink_role;
            else claims.classLink_role = role;
            await caller().connect(exchange);
            expect(await findClassLinkIdentityByIdentityKey(identityKey)).toMatchObject({
                isMinorHint: student,
                studentStatusKnown: known,
            });
        }
    );

    it('refuses a school account that belongs to another LearnCard account', async () => {
        await upsertClassLinkIdentity({
            identityKey,
            tenantId: 'tenant-test',
            sub: 'private-sub',
            role: 'student',
            email: 'student@example.edu',
            state: 'XX',
            firebaseUid: 'someone-else',
            subject: 'other-subject',
            lastAuthTime: new Date(),
            sealedStateStudentId: null,
        });
        await expect(caller().connect(exchange)).rejects.toMatchObject({ code: 'CONFLICT' });
        expect(await findClassLinkIdentityByIdentityKey(identityKey)).toMatchObject({
            firebaseUid: 'someone-else',
        });
    });

    it('refuses a second, different school account on the same LearnCard account', async () => {
        await caller().connect(exchange);
        claims.classLink_sourcedId = 'source-2';
        await expect(caller().connect(exchange)).rejects.toMatchObject({ code: 'CONFLICT' });
        expect(await getClassLinkIdentitiesCollection().countDocuments({})).toBe(1);
    });

    it('refuses accounts without a supported sign-in and exchanges no code', async () => {
        await expect(caller('did:key:keycloak-only').connect(exchange)).rejects.toMatchObject({
            code: 'PRECONDITION_FAILED',
        });
        expect(exchangeClassLinkCode).not.toHaveBeenCalled();
    });

    it('hides internal failures', async () => {
        vi.mocked(exchangeClassLinkCode).mockRejectedValue(new Error('private-provider-error'));
        const error = await caller()
            .connect(exchange)
            .catch((e: unknown) => e);
        expect(error).toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
        expect(JSON.stringify(error)).not.toContain('private-provider-error');
    });

    it('applies the sign-in trust rule to a district-asserted email', async () => {
        config.tenants['tenant-test']!.allowedEmailDomains = [];
        await caller().connect(exchange);
        const subject = await findAuthSubjectByIdentityKey(identityKey);
        expect(subject?.emailVerified).toBe(false);
        expect(subject).not.toHaveProperty('email');
        expect(await findClassLinkIdentityByIdentityKey(identityKey)).toMatchObject({
            email: 'student@example.edu',
            primaryDid: did,
        });
    });

    it('keeps the connection after a recovery rebind replaces the Firebase provider', async () => {
        await caller().connect(exchange);
        await mongodb
            .collection('userkeys')
            .updateOne(
                { primaryDid: did },
                { $set: { authProviders: [{ type: 'firebase', id: 'rebound-uid' }] } }
            );
        expect(await caller().getConnection()).toMatchObject({ connected: true, isStudent: true });
        // Refreshing moves the identity to the account's current Firebase uid.
        await expect(caller().connect(exchange)).resolves.toMatchObject({ isStudent: true });
        expect(await findClassLinkIdentityByIdentityKey(identityKey)).toMatchObject({
            firebaseUid: 'rebound-uid',
            primaryDid: did,
        });
    });

    it('gives a fresh wallet made for the owner stale uid no access, and the owner keeps working', async () => {
        await caller().connect(exchange);
        await getClassLinkIdentitiesCollection().updateOne(
            { identityKey },
            {
                $set: {
                    personalEmail: 'me@personal.example',
                    personalEmailVerifiedAt: new Date(),
                },
            }
        );
        // Recovery/revoke moved the owner off `uid`; a still-valid session for `uid` then
        // created a fresh wallet through keys.storeAuthShare.
        await mongodb
            .collection('userkeys')
            .updateOne(
                { primaryDid: did },
                { $set: { authProviders: [{ type: 'firebase', id: 'rebound-uid' }] } }
            );
        const fresh = 'did:key:fresh-wallet';
        await mongodb.collection('userkeys').insertOne({
            primaryDid: fresh,
            linkedDids: [],
            authProviders: [{ type: 'firebase', id: uid }],
        });
        const owned = { firebaseUid: uid, primaryDid: did, personalEmail: 'me@personal.example' };

        expect(await caller(fresh).getConnection()).toMatchObject({ connected: false });
        await expect(caller(fresh).getPersonalEmail()).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        await expect(caller(fresh).connect(exchange)).rejects.toMatchObject({ code: 'CONFLICT' });
        expect(await findClassLinkIdentityByIdentityKey(identityKey)).toMatchObject(owned);
        await expect(caller(fresh).deleteMyData({})).resolves.toEqual({ deleted: 0 });
        expect(await findClassLinkIdentityByIdentityKey(identityKey)).toMatchObject(owned);
        expect(await findAuthSubjectByIdentityKey(identityKey)).not.toBeNull();
        // ClassLink sign-in must not treat the fresh wallet as the identity's account.
        firebase.createCustomToken.mockClear();
        await expect(caller().exchangeCode(exchange)).rejects.toMatchObject({
            code: 'PRECONDITION_FAILED',
        });
        expect(firebase.createCustomToken).not.toHaveBeenCalled();

        // The owner still sees its connection and email, and re-links from School Connect.
        expect(await caller().getConnection()).toMatchObject({ connected: true, isStudent: true });
        expect(await caller().getPersonalEmail()).toEqual({
            email: 'me@personal.example',
            verified: true,
        });
        await expect(caller().connect(exchange)).resolves.toMatchObject({ isStudent: true });
        expect(await findClassLinkIdentityByIdentityKey(identityKey)).toMatchObject({
            firebaseUid: 'rebound-uid',
            primaryDid: did,
        });
    });

    describe('orphaned identity (owner deleted, cascade unfinished)', () => {
        const fresh = 'did:key:after-delete';
        const deleteOwnerWithoutCascade = async () => {
            await caller().connect(exchange);
            await mongodb.collection('userkeys').deleteOne({ primaryDid: did });
        };
        const insertFreshWallet = () =>
            mongodb.collection('userkeys').insertOne({
                primaryDid: fresh,
                linkedDids: [],
                authProviders: [{ type: 'firebase', id: uid }],
            });

        it('gives a wallet on the leftover uid nothing until it proves the person with School Connect', async () => {
            await deleteOwnerWithoutCascade();
            await insertFreshWallet();
            expect(await caller(fresh).getConnection()).toMatchObject({ connected: false });
            await expect(caller(fresh).getPersonalEmail()).rejects.toMatchObject({
                code: 'FORBIDDEN',
            });
            // A ClassLink sign-in while that wallet exists re-claims nothing: the wallet may
            // belong to a stale session rather than the student signing in.
            await caller().exchangeCode(exchange);
            expect(await findClassLinkIdentityByIdentityKey(identityKey)).toMatchObject({
                primaryDid: did,
            });
            expect(await caller(fresh).getConnection()).toMatchObject({ connected: false });
            // School Connect from inside the wallet (wallet session + fresh ClassLink proof).
            await expect(caller(fresh).connect(exchange)).resolves.toMatchObject({
                isStudent: true,
            });
            expect(await findClassLinkIdentityByIdentityKey(identityKey)).toMatchObject({
                primaryDid: fresh,
            });
            expect(await caller(fresh).getConnection()).toMatchObject({ connected: true });
        });

        it('lets a returning student sign in first and then record the wallet they create', async () => {
            await deleteOwnerWithoutCascade();
            // Real order: ClassLink sign-in, then wallet creation.
            await caller().exchangeCode(exchange);
            const stored = await findClassLinkIdentityByIdentityKey(identityKey);
            expect(stored?.primaryDid).toBeUndefined();
            await insertFreshWallet();
            expect(await caller(fresh).getConnection()).toMatchObject({ connected: true });
            // The first status lookup for the wallet (e.g. its preferences read) records it.
            await expect(getClassLinkStudentStatus(fresh)).resolves.toBe('student');
            expect(await findClassLinkIdentityByIdentityKey(identityKey)).toMatchObject({
                primaryDid: fresh,
            });
        });

        it("lets the leftover-uid wallet delete the deleted account's ClassLink data", async () => {
            await deleteOwnerWithoutCascade();
            await insertFreshWallet();
            await expect(caller(fresh).deleteMyData({})).resolves.toMatchObject({
                deleted: expect.any(Number),
            });
            expect(await findClassLinkIdentityByIdentityKey(identityKey)).toBeNull();
            expect(await findAuthSubjectByIdentityKey(identityKey)).toBeNull();
        });
    });

    it('moving an identity off its ClassLink Firebase user releases the school email, and sign-in still works', async () => {
        const classLinkUid = classLinkFirebaseUid(identityKey);
        // First signed in with ClassLink, then a recovery rebind moved the account to `uid`.
        await upsertClassLinkIdentity({
            identityKey,
            tenantId: 'tenant-test',
            sub: 'private-sub',
            role: 'student',
            email: 'student@example.edu',
            state: 'XX',
            firebaseUid: classLinkUid,
            subject: 'classlink-subject',
            primaryDid: did,
            lastAuthTime: new Date(0),
            sealedStateStudentId: null,
            isMinorHint: true,
        });
        firebase.getUser.mockImplementation(async (id: string) =>
            id === classLinkUid
                ? { uid: id, email: 'student@example.edu' }
                : { uid: id, phoneNumber: '+15555550100', email: undefined }
        );
        firebase.updateUser.mockResolvedValue({});
        await expect(caller().connect(exchange)).resolves.toMatchObject({ isStudent: true });
        expect(await findClassLinkIdentityByIdentityKey(identityKey)).toMatchObject({
            firebaseUid: uid,
        });
        expect(firebase.updateUser).toHaveBeenCalledExactlyOnceWith(classLinkUid, {
            email: `${classLinkUid}@users.classlink.invalid`,
            emailVerified: false,
        });

        // Even if the old user still resolves for the email (release failed, or an identity
        // moved before this fix), "Sign in with ClassLink" lands on the account, not CONFLICT.
        firebase.updateUser.mockClear();
        firebase.getUserByEmail.mockResolvedValue({ uid: classLinkUid, emailVerified: true });
        const signIn = classlinkRouter.createCaller({
            clientIp: 'test-ip',
            domain: 'localhost',
            tenant: { id: 'learncard', emailBranding: {}, resolvedVia: 'default' },
        });
        await expect(signIn.exchangeCode(exchange)).resolves.toEqual({ token: `custom-${uid}` });
        // The account's own (phone) Firebase user is never given an email.
        expect(firebase.updateUser).not.toHaveBeenCalledWith(uid, expect.anything());
    });

    describe('a promoted personal email (LC-2409)', () => {
        const personal = 'person@personal.example';
        const classLinkUid = () => classLinkFirebaseUid(identityKey);
        const emails = new Map<string, string | undefined>();
        const seed = async (firebaseUid: string) => {
            await mongodb
                .collection('userkeys')
                .updateOne(
                    { primaryDid: did },
                    { $set: { contactMethod: { type: 'email', value: personal } } }
                );
            await upsertClassLinkIdentity({
                identityKey,
                tenantId: 'tenant-test',
                sub: 'private-sub',
                role: 'student',
                email: 'student@example.edu',
                state: 'XX',
                firebaseUid,
                subject: 'classlink-subject',
                primaryDid: did,
                lastAuthTime: new Date(),
                sealedStateStudentId: null,
                isMinorHint: true,
            });
            await getClassLinkIdentitiesCollection().updateOne(
                { identityKey },
                {
                    $set: {
                        personalEmail: personal,
                        personalEmailVerifiedAt: new Date(),
                        primaryEmail: {
                            email: personal,
                            uid: classLinkUid(),
                            prevFirebaseEmail: 'student@example.edu',
                            prevContactMethod: { type: 'email', value: 'student@example.edu' },
                            state: 'active',
                            at: new Date(),
                        },
                    },
                }
            );
            emails.clear();
            emails.set(classLinkUid(), personal);
            firebase.getUser.mockImplementation(async (id: string) => ({
                uid: id,
                email: emails.get(id),
            }));
            firebase.updateUser.mockImplementation(
                async (id: string, request: { email?: string }) => {
                    if (request.email) emails.set(id, request.email);
                    return { uid: id, email: emails.get(id) };
                }
            );
        };

        it('moving the identity demotes under the lock before release', async () => {
            await seed(classLinkUid());
            const lockKeys: string[] = [];
            const original = store.set.bind(store);
            vi.spyOn(store, 'set').mockImplementation((key: string, value: string) => {
                if (key.startsWith('classlink:lock:personal-email:')) lockKeys.push(key);
                return original(key, value);
            });
            await expect(caller().connect(exchange)).resolves.toMatchObject({ isStudent: true });
            // The demote puts T on its synthetic address (never the school email back), so
            // the release that follows has nothing left to do.
            expect(firebase.updateUser.mock.calls).toEqual([
                [
                    classLinkUid(),
                    { email: `${classLinkUid()}@users.classlink.invalid`, emailVerified: false },
                ],
            ]);
            expect(lockKeys).toHaveLength(1);
            const identity = await findClassLinkIdentityByIdentityKey(identityKey);
            expect(identity).toMatchObject({ firebaseUid: uid });
            expect(identity?.primaryEmail).toBeUndefined();
            expect(
                (await mongodb.collection('userkeys').findOne({ primaryDid: did }))?.contactMethod
            ).toEqual({ type: 'email', value: 'student@example.edu' });
        });

        it('a busy lock leaves demotePending and still connects', async () => {
            await seed(classLinkUid());
            vi.spyOn(store, 'has').mockReturnValue(true);
            await expect(caller().connect(exchange)).resolves.toMatchObject({ isStudent: true });
            expect(
                (await findClassLinkIdentityByIdentityKey(identityKey))?.demotePending
            ).toMatchObject({ reason: 'identity_moved' });
        });

        it('ClassLink exchange: release clears a recorded former promotion', async () => {
            // The identity already moved to `uid`; the deterministic user still holds a personal
            // email, so the school-email lookup does not find it.
            await seed(uid);
            await getClassLinkIdentitiesCollection().updateOne(
                { identityKey },
                {
                    $unset: { primaryEmail: '' },
                    $set: {
                        demotedPrimaryEmail: {
                            uid: classLinkUid(),
                            emails: [personal],
                            prevFirebaseEmail: 'student@example.edu',
                            at: new Date(),
                        },
                    },
                }
            );
            const signIn = classlinkRouter.createCaller({
                clientIp: 'test-ip',
                domain: 'localhost',
                tenant: { id: 'learncard', emailBranding: {}, resolvedVia: 'default' },
            });
            await expect(signIn.exchangeCode(exchange)).resolves.toEqual({
                token: `custom-${uid}`,
            });
            expect(firebase.updateUser).toHaveBeenCalledWith(classLinkUid(), {
                email: `${classLinkUid()}@users.classlink.invalid`,
                emailVerified: false,
            });
            expect(firebase.updateUser).not.toHaveBeenCalledWith(uid, expect.anything());
        });
    });

    it('lets an account without Firebase refresh a connection linked by its DID', async () => {
        await upsertClassLinkIdentity({
            identityKey,
            tenantId: 'tenant-test',
            sub: 'private-sub',
            role: 'student',
            email: 'student@example.edu',
            state: 'XX',
            firebaseUid: 'pre-cutover-uid',
            subject: 'kc-subject',
            primaryDid: 'did:key:keycloak-only',
            lastAuthTime: new Date(0),
            sealedStateStudentId: null,
        });
        expect(await caller('did:key:keycloak-only').getConnection()).toMatchObject({
            canConnect: true,
            connected: true,
        });
        await expect(caller('did:key:keycloak-only').connect(exchange)).resolves.toMatchObject({
            isStudent: true,
        });
        expect(await findClassLinkIdentityByIdentityKey(identityKey)).toMatchObject({
            firebaseUid: 'pre-cutover-uid',
            lastAuthTime: new Date(claims.iat * 1000),
        });
    });

    it('counts only invalid tokens toward the per-account limit', async () => {
        await upsertClassLinkIdentity({
            identityKey,
            tenantId: 'tenant-test',
            sub: 'private-sub',
            role: 'student',
            state: 'XX',
            firebaseUid: 'someone-else',
            subject: 'other-subject',
            lastAuthTime: new Date(),
            sealedStateStudentId: null,
        });
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        await expect(caller().connect(exchange)).rejects.toMatchObject({ code: 'CONFLICT' });
        expect(counts.size).toBe(0);
        vi.mocked(verifyClassLinkIdToken).mockRejectedValueOnce(new ClassLinkTokenInvalid());
        await expect(caller().connect(exchange)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
        expect([...counts.values()]).toEqual([1]);
    });
});
