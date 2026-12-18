import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LCNNotification } from '@learncard/types';
import mongodb from '@mongo';
import { Notifications } from '@accesslayer/notifications';
import { notificationsRouter } from '../src/routes/notifications';
import { getTranscriptIssuersForProfile } from '../src/helpers/classlink.config';
import {
    countUnclaimedTranscriptDeliveries,
    getTranscriptRequestsCollection,
    type MongoTranscriptRequestType,
} from '../src/models/TranscriptRequest';
import { TRANSCRIPT_DELIVERY_SKEW_MS } from '../src/helpers/transcriptDeliveryLink.helpers';

vi.mock('@helpers/pushNotifications.helpers', () => ({
    sendPushNotification: vi.fn(async () => ({ successCount: 0, failureCount: 0 })),
}));
vi.mock('../src/helpers/classlink.config', async importOriginal => ({
    ...(await importOriginal<typeof import('../src/helpers/classlink.config')>()),
    getTranscriptIssuersForProfile: vi.fn(),
}));

const network = 'network.example';
const networkDid = `did:web:${network}`;
const profileDid = (profileId: string) => `did:web:${network}:users:${profileId}`;
const issuerProfileId = 'issuer-records';
const studentDid = profileDid('student');
const studentKeyDid = 'did:key:student';
const issuer = {
    key: 'records',
    endpoint: 'https://issuer.example/transcripts',
    audience: 'issuer-test',
    did: 'did:web:issuer.example',
    profileId: issuerProfileId,
};
const requestedAt = new Date('2026-06-01T12:00:00.000Z');
const credentialUri = `lc:network:${network}/trpc:credential:transcript-1`;

const caller = (did = networkDid, authorizedDid = true, isHolderVerified = true) =>
    notificationsRouter.createCaller({
        user: { did, isChallengeValid: true, authorizedDid, isHolderVerified },
        domain: network,
        tenant: { id: 'learncard', emailBranding: {}, resolvedVia: 'default' },
    } as never);

const delivery = (overrides: Partial<LCNNotification> = {}): LCNNotification => ({
    type: 'CREDENTIAL_RECEIVED',
    to: { profileId: 'student', did: studentDid },
    from: { profileId: issuerProfileId, did: profileDid(issuerProfileId) },
    message: { title: 'Credential received' },
    data: { vcUris: [credentialUri] },
    sent: new Date(requestedAt.getTime() + 60_000).toISOString(),
    ...overrides,
});

const insertRequest = async (
    overrides: Partial<MongoTranscriptRequestType> = {}
): Promise<MongoTranscriptRequestType> => {
    const record: MongoTranscriptRequestType = {
        jti: 'request-1',
        firebaseUid: 'uid-student',
        did: studentDid,
        primaryDid: studentKeyDid,
        identityKey: 'classlink:tenant:student',
        state: 'XX',
        issuerKey: issuer.key,
        consentAt: requestedAt,
        requestedAt,
        status: 'requested',
        ...overrides,
    };
    await getTranscriptRequestsCollection().insertOne({ ...record });
    return record;
};

const stored = (jti = 'request-1') => getTranscriptRequestsCollection().findOne({ jti });

beforeEach(async () => {
    vi.mocked(getTranscriptIssuersForProfile).mockImplementation(profileId =>
        profileId === issuerProfileId ? [{ issuer, states: ['XX'] }] : []
    );
    await Notifications.deleteMany({});
    await getTranscriptRequestsCollection().deleteMany({});
    await mongodb.collection('userkeys').deleteMany({});
    await mongodb.collection('userkeys').insertOne({
        primaryDid: studentKeyDid,
        linkedDids: [],
        authProviders: [{ type: 'firebase', id: 'uid-student' }],
    });
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('linking a transcript delivery to its request on ingest', () => {
    it('records the network delivery time and credential URI on the matching request', async () => {
        await insertRequest();
        const notification = delivery();
        await expect(caller().sendNotification(notification)).resolves.toBe(true);

        expect(await stored()).toMatchObject({
            deliveredAt: new Date(notification.sent!),
            deliveredCredentialUri: credentialUri,
        });
        expect(await Notifications.countDocuments({ type: 'CREDENTIAL_RECEIVED' })).toBe(1);
        expect(console.info).toHaveBeenCalledWith('transcripts.delivery.linked');
    });

    it('matches a request recorded only under an account DID of the recipient', async () => {
        await mongodb
            .collection('userkeys')
            .updateOne({ primaryDid: studentKeyDid }, { $set: { linkedDids: [studentDid] } });
        await insertRequest({ did: 'did:key:other-device' });
        await caller().sendNotification(delivery());
        expect((await stored())?.deliveredCredentialUri).toBe(credentialUri);
    });

    it('does not trust a Firebase uid for a request made by another DID', async () => {
        await insertRequest({ did: 'did:key:other-device', primaryDid: undefined });
        await caller().sendNotification(delivery());
        expect((await stored())?.deliveredAt).toBeUndefined();
    });

    it('accepts a delivery within the clock-skew allowance before the request', async () => {
        await insertRequest();
        const sent = new Date(requestedAt.getTime() - TRANSCRIPT_DELIVERY_SKEW_MS).toISOString();
        await caller().sendNotification(delivery({ sent }));
        expect((await stored())?.deliveredAt).toEqual(new Date(sent));
    });

    it('ignores a delivery from a profile that is not a transcript issuer', async () => {
        await insertRequest();
        await caller().sendNotification(
            delivery({ from: { profileId: 'someone-else', did: profileDid('someone-else') } })
        );
        expect((await stored())?.deliveredAt).toBeUndefined();
    });

    it('ignores a delivery sent before the request (beyond the skew)', async () => {
        await insertRequest();
        const sent = new Date(
            requestedAt.getTime() - TRANSCRIPT_DELIVERY_SKEW_MS - 1000
        ).toISOString();
        await caller().sendNotification(delivery({ sent }));
        expect((await stored())?.deliveredAt).toBeUndefined();
    });

    it('never links a request that was already received', async () => {
        await insertRequest({ receivedAt: new Date(requestedAt.getTime() + 30_000) });
        await caller().sendNotification(delivery());
        expect((await stored())?.deliveredCredentialUri).toBeUndefined();
    });

    it('never overwrites an existing link', async () => {
        await insertRequest();
        const first = delivery();
        await caller().sendNotification(first);
        await caller().sendNotification(
            delivery({
                data: { vcUris: [`${credentialUri}-second`] },
                sent: new Date(requestedAt.getTime() + 120_000).toISOString(),
            })
        );
        expect(await stored()).toMatchObject({
            deliveredAt: new Date(first.sent!),
            deliveredCredentialUri: credentialUri,
        });
    });

    it("never links another account's request", async () => {
        await insertRequest({
            did: profileDid('other-student'),
            primaryDid: 'did:key:other-student',
            firebaseUid: 'uid-student',
        });
        await caller().sendNotification(delivery());
        expect((await stored())?.deliveredAt).toBeUndefined();
    });

    it('only considers the newest request for the state', async () => {
        await insertRequest({ jti: 'older' });
        await insertRequest({
            jti: 'newer',
            requestedAt: new Date(requestedAt.getTime() + 30_000),
            status: 'failed',
        });
        await caller().sendNotification(delivery());
        expect((await stored('older'))?.deliveredAt).toBeUndefined();
        expect((await stored('newer'))?.deliveredAt).toBeUndefined();
    });

    it('ignores a request made to a different issuer', async () => {
        await insertRequest({ issuerKey: 'another-issuer' });
        await caller().sendNotification(delivery());
        expect((await stored())?.deliveredAt).toBeUndefined();
    });

    it('links a legacy request that recorded no issuer', async () => {
        await insertRequest({ issuerKey: undefined });
        await caller().sendNotification(delivery());
        expect((await stored())?.deliveredCredentialUri).toBe(credentialUri);
    });

    it('ignores sender or recipient DIDs outside the calling network', async () => {
        await insertRequest();
        await caller('did:web:elsewhere.example').sendNotification(delivery());
        await caller().sendNotification(
            delivery({ to: { profileId: 'student', did: 'did:web:elsewhere.example:users:x' } })
        );
        expect((await stored())?.deliveredAt).toBeUndefined();
    });

    it('ignores a caller that did not sign as the network root', async () => {
        await insertRequest();
        await expect(caller(networkDid, true, false).sendNotification(delivery())).resolves.toBe(
            true
        );
        expect((await stored())?.deliveredCredentialUri).toBeUndefined();
    });

    it('ignores a delivery without the network sent time', async () => {
        await insertRequest();
        await caller().sendNotification(delivery({ sent: undefined }));
        expect((await stored())?.deliveredCredentialUri).toBeUndefined();
    });

    it('ignores a delivery that names more than one credential', async () => {
        await insertRequest();
        await caller().sendNotification(
            delivery({ data: { vcUris: [credentialUri, `${credentialUri}-2`] } })
        );
        expect((await stored())?.deliveredAt).toBeUndefined();
    });

    it('still stores the notification when linking throws, and logs no details', async () => {
        await insertRequest();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.mocked(getTranscriptIssuersForProfile).mockImplementation(() => {
            throw new Error(`lookup failed for ${studentDid}`);
        });

        await expect(caller().sendNotification(delivery())).resolves.toBe(true);

        expect(await Notifications.countDocuments({ type: 'CREDENTIAL_RECEIVED' })).toBe(1);
        expect((await stored())?.deliveredAt).toBeUndefined();
        expect(warn).toHaveBeenCalledExactlyOnceWith('transcripts.delivery.link_failed');
    });
});

describe('unclaimed delivery count', () => {
    it('counts only linked, unreceived requests delivered before the cutoff', async () => {
        const cutoff = new Date(requestedAt.getTime() + 15 * 60_000);
        await insertRequest({
            jti: 'stale',
            deliveredAt: new Date(requestedAt.getTime() + 60_000),
            deliveredCredentialUri: credentialUri,
        });
        await insertRequest({
            jti: 'stale-older',
            deliveredAt: new Date(requestedAt.getTime() + 30_000),
            deliveredCredentialUri: credentialUri,
        });
        await insertRequest({
            jti: 'fresh',
            deliveredAt: new Date(requestedAt.getTime() + 20 * 60_000),
            deliveredCredentialUri: credentialUri,
        });
        await insertRequest({
            jti: 'received',
            deliveredAt: new Date(requestedAt.getTime() + 60_000),
            deliveredCredentialUri: credentialUri,
            receivedAt: new Date(requestedAt.getTime() + 90_000),
        });
        await insertRequest({ jti: 'unlinked' });

        expect(await countUnclaimedTranscriptDeliveries(cutoff)).toEqual({
            count: 2,
            oldestDeliveredAt: new Date(requestedAt.getTime() + 30_000),
            newestDeliveredAt: new Date(requestedAt.getTime() + 60_000),
        });
        expect(await countUnclaimedTranscriptDeliveries(requestedAt)).toEqual({ count: 0 });
    });
});
