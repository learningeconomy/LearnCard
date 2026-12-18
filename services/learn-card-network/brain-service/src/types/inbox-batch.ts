import type { InboxBatchStatus, IssueInboxCredentialBatch } from '@learncard/types';
import type { Context } from '@routes';

export type BatchItem = {
    id: string;
    batchId: string;
    index: number;
    state: InboxBatchStatus['items'][number]['state'];
    phase?: 'PREPARING' | 'ISSUING';
    owner?: string;
    leaseUntil?: number;
    attempts: number;
    result?: string;
    replayKey: string;
    duplicate: boolean;
    /** Encrypted client correlation fields retained after the batch payload is removed. */
    correlation?: string;
};

export type InboxDispatchLease = { id: string; dispatchAt: number };

export type BatchJob = {
    id: string;
    issuer: string;
    createdAt: number;
    requestId?: string;
    requestHash?: string;
    /** Ordinal among the jobs of one keyed single request. Absent on older jobs: 0. */
    requestSeq?: number;
    /** `inbox.issue` on a keyed single request's job; absent on a batch and on older jobs. */
    operation?: string;
    /** Ordinal among the keyed single attempts of its key. Absent on older jobs. */
    keySeq?: number;
    payload?: string;
    completedAt?: number;
};

/** Server-owned identity and delivery mode for one confirmed personal email send. */
export type PersonalEmailInboxBinding = {
    senderDid: string;
    recipientEmail: string;
    recipient: { type: 'verifiedWallet'; did: string } | { type: 'claimEmail' };
};

export type BatchJobPayload = {
    context: Pick<Context, 'domain' | 'tenant'>;
    /** Submitting caller's permissions, retained for deferred refresh authorization. */
    scope?: string;
} & (
    | { batch: IssueInboxCredentialBatch; personalEmail?: never }
    | {
          batch?: never;
          // A worker that predates this binding must fail before attempting delivery.
          personalEmail: {
              batch: IssueInboxCredentialBatch;
              binding: PersonalEmailInboxBinding;
          };
      }
);

export type BatchReplayStore = {
    get: (key: string) => Promise<string | null | undefined>;
    setIfAbsent: (key: string, value: string, ttl: number) => Promise<'OK' | null | undefined>;
    compareAndSet: (
        key: string,
        expected: string,
        value: string | null,
        ttl: number
    ) => Promise<boolean | undefined>;
};
