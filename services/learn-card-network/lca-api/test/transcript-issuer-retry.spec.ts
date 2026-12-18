import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { decodeJwt, exportJWK, generateKeyPair } from 'jose';
import axios from 'axios';
import mongodb from '@mongo';
import cache from '@cache';
import { environment } from '@environment';
import { getTranscriptIssuerByKey } from '../src/helpers/classlink.config';
import {
    getClassLinkIdentitiesCollection,
    upsertClassLinkIdentity,
} from '../src/models/ClassLinkIdentity';
import {
    createTranscriptRequest,
    getTranscriptRequestsCollection,
    type MongoTranscriptRequestType,
} from '../src/models/TranscriptRequest';
import { sealStateStudentId } from '../src/helpers/classlinkPii.helpers';
import { MAX_ISSUER_ATTEMPTS } from '../src/helpers/transcriptIssuerCall.helpers';
import { runTranscriptIssuerRetry } from '../src/jobs/transcriptIssuerRetry';

const mocks = vi.hoisted(() => ({ keypair: vi.fn() }));
vi.mock('axios', () => ({ default: { post: vi.fn() } }));
vi.mock('@helpers/learnCard.helpers', () => ({
    getLearnCard: async () => ({ id: { keypair: mocks.keypair } }),
}));
vi.mock('../src/helpers/classlink.config', async importOriginal => ({
    ...(await importOriginal<typeof import('../src/helpers/classlink.config')>()),
    getTranscriptIssuerByKey: vi.fn(),
}));
vi.mock('@cache', async () => {
    const { default: Redis } = await import('ioredis-mock');
    return { default: { node: new Redis() } };
});

const did = 'did:key:student';
const identityKey = 'classlink:tenant-test:source-1';
const issuer = {
    key: 'default',
    endpoint: 'https://issuer.example/transcripts',
    audience: 'issuer-test',
    did: 'did:web:issuer.example',
    profileId: 'issuer-records',
};
/** The fields this spec pins; `environment`'s declared type omits them. */
const env = environment as typeof environment & { DOMAIN_NAME?: string; IS_OFFLINE?: boolean };
const originalEnvironment = { DOMAIN_NAME: env.DOMAIN_NAME, IS_OFFLINE: env.IS_OFFLINE };

const pendingRequest = async (
    overrides: Partial<MongoTranscriptRequestType> = {}
): Promise<MongoTranscriptRequestType> =>
    createTranscriptRequest({
        jti: 'req-1',
        firebaseUid: 'uid-test',
        did,
        primaryDid: did,
        identityKey,
        state: 'XX',
        issuerKey: 'default',
        consentAt: new Date(Date.now() - 60_000),
        status: 'requested',
        issuerResponseCode: 'retrying',
        issuerRetry: { attempts: 1, nextAttemptAt: new Date(Date.now() - 1_000) },
        ...overrides,
    });
const row = () => getTranscriptRequestsCollection().findOne({ jti: 'req-1' });

beforeAll(async () => {
    const pair = await generateKeyPair('EdDSA', { extractable: true });
    mocks.keypair.mockReturnValue(await exportJWK(pair.privateKey));
});
beforeEach(async () => {
    Object.assign(environment, { DOMAIN_NAME: 'api.example', IS_OFFLINE: false });
    vi.mocked(axios.post).mockReset();
    vi.mocked(getTranscriptIssuerByKey).mockImplementation(key =>
        key === 'default' ? issuer : null
    );
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await cache.node.flushall();
    await mongodb.collection('userkeys').deleteMany({});
    await getClassLinkIdentitiesCollection().deleteMany({});
    await getTranscriptRequestsCollection().deleteMany({});
    // A signed-in account: the identity is linked through its Firebase login, as in production.
    await mongodb.collection('userkeys').insertOne({
        primaryDid: did,
        linkedDids: [],
        authProviders: [{ type: 'firebase', id: 'uid-test' }],
    });
    await upsertClassLinkIdentity({
        identityKey,
        firebaseUid: 'uid-test',
        subject: 'subject-test',
        tenantId: 'tenant-test',
        sub: 'upstream-sub',
        role: 'student',
        email: 'student@example.edu',
        state: 'XX',
        sealedStateStudentId: sealStateStudentId(
            'sample-student-id',
            identityKey,
            new Date(),
            86400
        ),
        lastAuthTime: new Date(),
    });
});
afterEach(() => {
    Object.assign(environment, originalEnvironment);
    vi.restoreAllMocks();
});

describe('transcript issuer retry job', () => {
    it('re-sends the same request_id with a freshly signed assertion and records acceptance', async () => {
        const request = await pendingRequest();
        vi.mocked(axios.post).mockResolvedValue({
            status: 202,
            headers: {},
            data: { status: 'accepted', expectedInSeconds: 120 },
        });

        await expect(runTranscriptIssuerRetry()).resolves.toMatchObject({ accepted: 1 });

        expect(axios.post).toHaveBeenCalledTimes(1);
        const [endpoint, body, options] = vi.mocked(axios.post).mock.calls[0]!;
        expect(endpoint).toBe(issuer.endpoint);
        const { assertion, request_id } = body as { assertion: string; request_id: string };
        expect(request_id).toBe('req-1');
        const claims = decodeJwt(assertion);
        expect(claims).toMatchObject({
            jti: 'req-1',
            request_id: 'req-1',
            sub: did,
            aud: issuer.audience,
            state_student_id: 'sample-student-id',
            consent_at: Math.floor(request.consentAt.getTime() / 1000),
        });
        // A fresh 5-minute assertion, not the expired first one.
        expect(claims.iat).toBeGreaterThanOrEqual(Math.floor(Date.now() / 1000) - 5);
        expect((options as { timeout: number }).timeout).toBe(15_000);

        const after = await row();
        expect(after).toMatchObject({ status: 'requested', issuerHttpStatus: 202 });
        expect(after?.issuerRetry).toBeUndefined();
        // The 'retrying' code set when the retry was scheduled does not outlive it.
        expect(after?.issuerResponseCode).toBeUndefined();
        expect(after?.expectedBy).toBeInstanceOf(Date);
        // An answered request counts against the student's budget.
        const [budgetKey] = await cache.node.keys('transcripts:budget:*');
        expect(await cache.node.get(budgetKey!)).toBe('1');
    });

    it('backs off and tries again later while the issuer is still unavailable', async () => {
        await pendingRequest();
        vi.mocked(axios.post).mockResolvedValue({ status: 503, headers: {}, data: {} });
        const before = Date.now();

        await expect(runTranscriptIssuerRetry()).resolves.toMatchObject({ rescheduled: 1 });

        const after = await row();
        expect(after).toMatchObject({ status: 'requested', issuerRetry: { attempts: 2 } });
        // Second attempt failed: wait 2 x 30s before the third.
        expect(after!.issuerRetry!.nextAttemptAt.getTime() - before).toBeGreaterThanOrEqual(60_000);
        expect(await cache.node.keys('transcripts:budget:*')).toEqual([]);
    });

    it('fails the request once every attempt is used, so the student can ask again', async () => {
        await pendingRequest({
            issuerRetry: {
                attempts: MAX_ISSUER_ATTEMPTS - 1,
                nextAttemptAt: new Date(Date.now() - 1_000),
            },
        });
        vi.mocked(axios.post).mockResolvedValue({ status: 502, headers: {}, data: {} });

        await expect(runTranscriptIssuerRetry()).resolves.toMatchObject({ failed: 1 });

        const after = await row();
        expect(after).toMatchObject({ status: 'failed', issuerResponseCode: 'retry_exhausted' });
        expect(after?.issuerRetry).toBeUndefined();
    });

    it('leaves a retry that is not due yet alone', async () => {
        await pendingRequest({
            issuerRetry: { attempts: 1, nextAttemptAt: new Date(Date.now() + 60_000) },
        });
        await runTranscriptIssuerRetry();
        expect(axios.post).not.toHaveBeenCalled();
        expect((await row())?.issuerRetry?.attempts).toBe(1);
    });

    it('never re-sends a request whose transcript was already delivered', async () => {
        await pendingRequest({ deliveredAt: new Date(), deliveredCredentialUri: 'lc:example:1' });
        await runTranscriptIssuerRetry();
        expect(axios.post).not.toHaveBeenCalled();
    });

    it('treats a conflict on the re-sent request_id as already received by the issuer', async () => {
        await pendingRequest();
        vi.mocked(axios.post).mockResolvedValue({ status: 409, headers: {}, data: {} });
        await runTranscriptIssuerRetry();
        expect(await row()).toMatchObject({
            status: 'requested',
            issuerResponseCode: 'duplicate',
        });
    });

    it('records none_yet', async () => {
        await pendingRequest();
        vi.mocked(axios.post).mockResolvedValue({
            status: 200,
            headers: {},
            data: { status: 'none_yet' },
        });
        await runTranscriptIssuerRetry();
        expect(await row()).toMatchObject({ status: 'none_yet' });
        expect((await row())?.issuerResponseCode).toBeUndefined();
    });

    it('fails without sending when the student ID can no longer be read', async () => {
        await pendingRequest();
        await getClassLinkIdentitiesCollection().deleteMany({});
        await runTranscriptIssuerRetry();
        expect(axios.post).not.toHaveBeenCalled();
        expect(await row()).toMatchObject({
            status: 'failed',
            issuerResponseCode: 'retry_unavailable',
        });
    });

    it('does not send once School Connect has moved the identity to another account', async () => {
        await pendingRequest();
        await mongodb.collection('userkeys').insertOne({
            primaryDid: 'did:key:other-account',
            linkedDids: [],
            authProviders: [{ type: 'firebase', id: 'uid-other' }],
        });
        await getClassLinkIdentitiesCollection().updateOne(
            { identityKey },
            { $set: { firebaseUid: 'uid-other', primaryDid: 'did:key:other-account' } }
        );
        await runTranscriptIssuerRetry();
        expect(axios.post).not.toHaveBeenCalled();
        expect(await row()).toMatchObject({
            status: 'failed',
            issuerResponseCode: 'retry_owner_changed',
        });
        expect(console.warn).toHaveBeenCalledWith('transcripts.retry.identity_not_owned');
    });

    it('does not send when the requesting account no longer exists', async () => {
        await pendingRequest();
        await mongodb.collection('userkeys').deleteMany({});
        await runTranscriptIssuerRetry();
        expect(axios.post).not.toHaveBeenCalled();
        expect(await row()).toMatchObject({
            status: 'failed',
            issuerResponseCode: 'retry_owner_changed',
        });
    });

    it('still sends after the account legitimately changed its DID', async () => {
        vi.mocked(axios.post).mockResolvedValue({
            status: 202,
            headers: {},
            data: { status: 'accepted' },
        });
        await pendingRequest();
        // A recovery rebind: the account now signs as a new DID and keeps the old one linked,
        // and the identity records the new DID instead of the Firebase login.
        await mongodb
            .collection('userkeys')
            .updateOne(
                { primaryDid: did },
                { $set: { primaryDid: 'did:key:rebound', linkedDids: [did], authProviders: [] } }
            );
        await getClassLinkIdentitiesCollection().updateOne(
            { identityKey },
            { $set: { primaryDid: 'did:key:rebound' } }
        );
        await runTranscriptIssuerRetry();
        expect(axios.post).toHaveBeenCalledTimes(1);
        expect(await row()).toMatchObject({ status: 'requested' });
    });

    it('sends a due retry once even when two runs overlap', async () => {
        await pendingRequest();
        let release!: () => void;
        vi.mocked(axios.post).mockImplementation(
            () =>
                new Promise(resolve => {
                    release = () =>
                        resolve({ status: 202, headers: {}, data: { status: 'accepted' } });
                })
        );
        const first = runTranscriptIssuerRetry();
        const second = runTranscriptIssuerRetry();
        await vi.waitFor(() => expect(axios.post).toHaveBeenCalledTimes(1));
        release();
        await Promise.all([first, second]);
        expect(axios.post).toHaveBeenCalledTimes(1);
    });

    it('logs counts only, never the request or student', async () => {
        await pendingRequest({
            issuerRetry: {
                attempts: MAX_ISSUER_ATTEMPTS - 1,
                nextAttemptAt: new Date(Date.now() - 1_000),
            },
        });
        vi.mocked(axios.post).mockRejectedValue(
            Object.assign(new Error('connect ECONNREFUSED sample-student-id'), {
                isAxiosError: true,
                code: 'ECONNREFUSED',
            })
        );
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        await runTranscriptIssuerRetry();
        expect(warn).toHaveBeenCalledWith('transcripts.retry.failed', { count: 1 });
        expect(JSON.stringify(warn.mock.calls)).not.toMatch(/sample-student-id|req-1|did:key/);
    });
});
