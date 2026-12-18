import type { Collection, Filter, UpdateFilter } from 'mongodb';
import mongodb from '@mongo';

export const TRANSCRIPT_REQUESTS_COLLECTION = 'transcriptrequests';
export type TranscriptRequestStatus = 'requested' | 'none_yet' | 'failed';

export interface MongoTranscriptRequestType {
    jti: string;
    firebaseUid: string;
    /** The DID that made the request. */
    did: string;
    /**
     * The account's `UserKey.primaryDid` when the request was made. Lets the account keep its
     * transcript history after its ClassLink identity is rebound to a different Firebase uid.
     * Absent on requests made before it was recorded.
     */
    primaryDid?: string;
    identityKey: string;
    state: string;
    consentAt: Date;
    requestedAt: Date;
    receivedAt?: Date;
    /** When the issuer said it expects to deliver the transcript, if it gave a hint. */
    expectedBy?: Date;
    status: TranscriptRequestStatus;
    /**
     * The TRANSCRIPT_ISSUERS key the request was sent to. Lets a delivery be linked only to a
     * request made to the issuer that sent it. Absent on requests made before it was recorded.
     */
    issuerKey?: string;
    /**
     * When the network delivered the credential linked to this request (the network's own
     * `sent` time on the `CREDENTIAL_RECEIVED` notification). Set once, never overwritten.
     */
    deliveredAt?: Date;
    /** Network URI of the delivered credential linked to this request. Set with `deliveredAt`. */
    deliveredCredentialUri?: string;
    issuerHttpStatus?: number;
    issuerResponseCode?: string;
    /**
     * Set while the issuer is being retried after a transient failure (unreachable, 429, 502,
     * 503, 504). The request stays `requested`; `transcriptIssuerRetry` re-sends it (same `jti`,
     * fresh assertion) at `nextAttemptAt` and removes this when the issuer answers for good.
     */
    issuerRetry?: TranscriptIssuerRetry;
}

export interface TranscriptIssuerRetry {
    /** Attempts made so far, including the first one. */
    attempts: number;
    nextAttemptAt: Date;
}

export type TranscriptRequestInput = Omit<MongoTranscriptRequestType, 'requestedAt'>;

/**
 * Identifies the account that owns transcript requests. A request belongs to the account when
 * its `primaryDid` or `did` is one of `dids`, or, for a legacy request with no recorded
 * `primaryDid`, its `firebaseUid` is one of `firebaseUids`.
 *
 * A uid never proves ownership of a request that records a `primaryDid`: every current
 * request records the owning account's DID, and a uid can outlive its account's link to it
 * (a recovery rebind or "Secure my account" leaves the old uid usable by a stale session).
 * Enforcing that here, in the same query that reads or deletes, also closes the window
 * between deciding which uids are owned and using them.
 */
export interface TranscriptRequestOwner {
    firebaseUids: string[];
    dids: string[];
}

export const getTranscriptRequestsCollection = (): Collection<MongoTranscriptRequestType> =>
    mongodb.collection<MongoTranscriptRequestType>(TRANSCRIPT_REQUESTS_COLLECTION);

let transcriptRequestIndexesReady: Promise<void> | undefined;

export const ensureTranscriptRequestIndexes = (): Promise<void> => {
    if (!transcriptRequestIndexesReady) {
        transcriptRequestIndexesReady = Promise.all([
            getTranscriptRequestsCollection().createIndex({ jti: 1 }, { unique: true }),
            getTranscriptRequestsCollection().createIndex({ firebaseUid: 1 }),
            getTranscriptRequestsCollection().createIndex({ primaryDid: 1 }),
            getTranscriptRequestsCollection().createIndex({ did: 1 }),
            // Serves the unclaimed-delivery check, which only reads linked requests.
            getTranscriptRequestsCollection().createIndex(
                { deliveredAt: 1 },
                { partialFilterExpression: { deliveredAt: { $exists: true } } }
            ),
            // Serves the issuer retry job, which only reads requests waiting on a retry.
            getTranscriptRequestsCollection().createIndex(
                { 'issuerRetry.nextAttemptAt': 1 },
                { partialFilterExpression: { issuerRetry: { $exists: true } } }
            ),
        ])
            .then(() => undefined)
            .catch(error => {
                transcriptRequestIndexesReady = undefined;
                throw error;
            });
    }
    return transcriptRequestIndexesReady;
};

const uniqueNonEmpty = (values: string[]): string[] => [...new Set(values.filter(Boolean))];

/**
 * Mongo filter matching every request owned by `owner`, or null when the owner has no
 * identifiers (so a caller can never match every row with an empty `$or`).
 */
const ownerFilter = (owner: TranscriptRequestOwner): Filter<MongoTranscriptRequestType> | null => {
    const firebaseUids = uniqueNonEmpty(owner.firebaseUids);
    const dids = uniqueNonEmpty(owner.dids);
    const clauses: Filter<MongoTranscriptRequestType>[] = [];
    if (firebaseUids.length > 0)
        clauses.push({
            firebaseUid: { $in: firebaseUids },
            $or: [{ primaryDid: { $exists: false } }, { primaryDid: null }],
        } as Filter<MongoTranscriptRequestType>);
    if (dids.length > 0) clauses.push({ primaryDid: { $in: dids } }, { did: { $in: dids } });
    return clauses.length > 0 ? { $or: clauses } : null;
};

const toOwner = (owner: string | TranscriptRequestOwner): TranscriptRequestOwner =>
    typeof owner === 'string' ? { firebaseUids: [owner], dids: [] } : owner;

export const createTranscriptRequest = async (
    input: TranscriptRequestInput
): Promise<MongoTranscriptRequestType> => {
    await ensureTranscriptRequestIndexes();
    const record = { ...input, requestedAt: new Date() };
    return getTranscriptRequestsCollection()
        .insertOne(record)
        .then(result => ({
            ...record,
            _id: result.insertedId,
        })) as Promise<MongoTranscriptRequestType>;
};

/**
 * The newest request for `state` owned by `owner`. A plain string is treated as a single
 * Firebase uid (legacy callers).
 */
export const findLatestTranscriptRequest = async (
    owner: string | TranscriptRequestOwner,
    state: string
): Promise<MongoTranscriptRequestType | null> => {
    const filter = ownerFilter(toOwner(owner));
    if (!filter) return null;
    return getTranscriptRequestsCollection()
        .find({ $and: [filter, { state }] })
        .sort({ requestedAt: -1, _id: -1 })
        .limit(1)
        .next();
};

/**
 * The newest request for each of `states` owned by `owner`, newest first. Used to find the
 * request a delivery answers; the same ownership rules as every route apply.
 */
export const findLatestTranscriptRequests = async (
    owner: TranscriptRequestOwner,
    states: string[]
): Promise<MongoTranscriptRequestType[]> => {
    const latest = await Promise.all(
        [...new Set(states.filter(Boolean))].map(state => findLatestTranscriptRequest(owner, state))
    );
    return latest
        .filter((record): record is MongoTranscriptRequestType => Boolean(record))
        .sort((a, b) => b.requestedAt.getTime() - a.requestedAt.getTime());
};

/**
 * Link a network delivery to an outstanding request. Atomic and idempotent: only a
 * `requested`, not yet received, not yet linked request made at most `skewMs` after
 * `deliveredAt` is updated, so a retry or a second delivery never overwrites the first
 * link. Returns the linked request, or null when nothing was linked.
 */
export const linkTranscriptRequestDelivery = async (
    jti: string,
    {
        deliveredAt,
        deliveredCredentialUri,
        skewMs,
    }: { deliveredAt: Date; deliveredCredentialUri: string; skewMs: number }
): Promise<MongoTranscriptRequestType | null> =>
    getTranscriptRequestsCollection().findOneAndUpdate(
        {
            jti,
            status: 'requested',
            receivedAt: { $exists: false },
            deliveredCredentialUri: { $exists: false },
            requestedAt: { $lte: new Date(deliveredAt.getTime() + skewMs) },
        },
        // A delivery proves the issuer has the request: stop retrying it.
        { $set: { deliveredAt, deliveredCredentialUri }, $unset: { issuerRetry: '' } },
        { returnDocument: 'after' }
    );

/**
 * How many linked deliveries were not acknowledged as received by `deliveredBefore`, and
 * when the oldest and newest of them were delivered. Reads no student data.
 */
export const countUnclaimedTranscriptDeliveries = async (
    deliveredBefore: Date
): Promise<{ count: number; oldestDeliveredAt?: Date; newestDeliveredAt?: Date }> => {
    const filter: Filter<MongoTranscriptRequestType> = {
        deliveredAt: { $lte: deliveredBefore },
        receivedAt: { $exists: false },
        status: 'requested',
    };
    const collection = getTranscriptRequestsCollection();
    const edge = (direction: 1 | -1) =>
        collection
            .find(filter, { projection: { _id: 0, deliveredAt: 1 } })
            .sort({ deliveredAt: direction })
            .limit(1)
            .next();
    const [count, oldest, newest] = await Promise.all([
        collection.countDocuments(filter),
        edge(1),
        edge(-1),
    ]);
    return {
        count,
        ...(oldest?.deliveredAt ? { oldestDeliveredAt: oldest.deliveredAt } : {}),
        ...(newest?.deliveredAt ? { newestDeliveredAt: newest.deliveredAt } : {}),
    };
};

export const updateTranscriptRequest = async (
    jti: string,
    partial: Partial<Omit<MongoTranscriptRequestType, 'jti' | 'requestedAt'>>
): Promise<MongoTranscriptRequestType | null> =>
    getTranscriptRequestsCollection().findOneAndUpdate(
        { jti },
        { $set: { ...partial } } as UpdateFilter<MongoTranscriptRequestType>,
        { returnDocument: 'after' }
    );

/** Whether `record` is still waiting on an issuer retry (see {@link TranscriptIssuerRetry}). */
export const isAwaitingIssuerRetry = (record: MongoTranscriptRequestType | null): boolean =>
    Boolean(
        record?.issuerRetry &&
        record.status === 'requested' &&
        !record.receivedAt &&
        !record.deliveredAt
    );

/** Filter for requests whose issuer retry is due at `now` (and not delivered or received). */
const dueRetryFilter = (now: Date): Filter<MongoTranscriptRequestType> => ({
    'issuerRetry.nextAttemptAt': { $lte: now },
    status: 'requested',
    receivedAt: { $exists: false },
    deliveredAt: { $exists: false },
});

/**
 * Atomically takes the oldest due issuer retry: counts the attempt and pushes `nextAttemptAt`
 * out by `leaseMs`, so a concurrent run (or a run that dies mid-attempt) never sends it twice
 * before the lease ends. Returns the request after the claim (`returnDocument: 'after'`), so
 * `issuerRetry.attempts` already counts this attempt and `nextAttemptAt` is the lease end;
 * null when nothing is due.
 */
export const claimDueTranscriptIssuerRetry = async (
    now: Date,
    leaseMs: number
): Promise<MongoTranscriptRequestType | null> =>
    getTranscriptRequestsCollection().findOneAndUpdate(
        dueRetryFilter(now),
        {
            $set: { 'issuerRetry.nextAttemptAt': new Date(now.getTime() + leaseMs) },
            $inc: { 'issuerRetry.attempts': 1 },
        } as UpdateFilter<MongoTranscriptRequestType>,
        { sort: { 'issuerRetry.nextAttemptAt': 1 }, returnDocument: 'after' }
    );

/**
 * Settles a request's issuer retry: either schedules the next attempt (`nextAttemptAt`) or
 * removes the retry and records the final outcome. A final outcome without an
 * `issuerResponseCode` clears the `'retrying'` code set when the retry was scheduled. Only
 * touches a request still waiting on a retry, so a delivery or acknowledgement that landed
 * meanwhile is never overwritten.
 */
export const settleTranscriptIssuerRetry = async (
    jti: string,
    update:
        | { nextAttemptAt: Date; issuerHttpStatus?: number }
        | {
              status: TranscriptRequestStatus;
              issuerHttpStatus?: number;
              issuerResponseCode?: string;
              expectedBy?: Date;
          }
): Promise<MongoTranscriptRequestType | null> =>
    getTranscriptRequestsCollection().findOneAndUpdate(
        {
            jti,
            issuerRetry: { $exists: true },
            status: 'requested',
            receivedAt: { $exists: false },
            deliveredAt: { $exists: false },
        },
        'nextAttemptAt' in update
            ? ({
                  $set: {
                      'issuerRetry.nextAttemptAt': update.nextAttemptAt,
                      ...(update.issuerHttpStatus === undefined
                          ? {}
                          : { issuerHttpStatus: update.issuerHttpStatus }),
                  },
              } as UpdateFilter<MongoTranscriptRequestType>)
            : {
                  $set: Object.fromEntries(
                      Object.entries(update).filter(([, value]) => value !== undefined)
                  ),
                  $unset: {
                      issuerRetry: '',
                      ...(update.issuerResponseCode === undefined
                          ? { issuerResponseCode: '' }
                          : {}),
                  },
              },
        { returnDocument: 'after' }
    );

export const deleteTranscriptRequestsByFirebaseUid = async (firebaseUid: string): Promise<number> =>
    (await getTranscriptRequestsCollection().deleteMany({ firebaseUid })).deletedCount;

/**
 * Delete every transcript request owned by an account, matched by any of its Firebase uids or
 * DIDs (see {@link TranscriptRequestOwner}). Returns the number of rows deleted; an owner with
 * no identifiers deletes nothing.
 */
export const deleteTranscriptRequestsForAccount = async (
    owner: TranscriptRequestOwner
): Promise<number> => {
    const filter = ownerFilter(owner);
    if (!filter) return 0;
    return (await getTranscriptRequestsCollection().deleteMany(filter)).deletedCount;
};

/**
 * Acknowledge an accepted request owned by `owner`. Unknown, other-account, `none_yet` and
 * `failed` requests return null. Concurrent retries preserve the first timestamp.
 */
export const markTranscriptRequestReceived = async (
    jti: string,
    owner: TranscriptRequestOwner
): Promise<MongoTranscriptRequestType | null> => {
    const ownership = ownerFilter(owner);
    if (!ownership) return null;
    const collection = getTranscriptRequestsCollection();
    const filter: Filter<MongoTranscriptRequestType> = {
        $and: [{ jti, status: 'requested' }, ownership],
    };
    const updated = await collection.findOneAndUpdate(
        { $and: [filter, { receivedAt: { $exists: false } }] },
        { $set: { receivedAt: new Date() } },
        { returnDocument: 'after' }
    );
    return updated ?? collection.findOne(filter);
};
