import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    IssueInboxCredentialValidator,
    IssueInboxCredentialResponseValidator,
    type IssueInboxCredentialType,
} from '@learncard/types';
import { TRPCError } from '@trpc/server';
import { SQSClient } from '@aws-sdk/client-sqs';
import { Profile, Credential, InboxCredential, ContactMethod } from '@models';
import { neogma } from '@instance';
import cache from '@cache';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import * as profileRead from '@accesslayer/profile/read';
import { createContactMethod } from '@accesslayer/contact-method/create';
import { createProfileContactMethodRelationship } from '@accesslayer/contact-method/relationships/create';
import * as batchStore from '@accesslayer/inbox-batch/store';
import {
    batchReplayStore,
    claimBatchItem,
    finishBatchItem,
    markBatchIssuanceStarted,
    readBatchReplay,
    recoverInboxJobs,
    takeInboxDispatches,
    DAY,
} from '@accesslayer/inbox-batch/store';
import {
    fingerprint,
    inboxItemReplayKey,
    inboxItemRequestHash,
} from '@helpers/inbox-batch.helpers';
import {
    getInboxBatch,
    processInboxQueueMessage,
    submitInboxBatch,
} from '@helpers/inbox-queue.helpers';
import * as notifications from '@helpers/notifications.helpers';
import * as inboxHelpers from '@helpers/inbox.helpers';
import { AUTH_GRANT_FULL_ACCESS_SCOPE } from '../src/constants/auth-grant';
import { encryptInboxCredential } from '@helpers/inbox-encryption.helpers';
import { appRouter } from '../src/app';
import { getUser } from './helpers/getClient';
import { addNotificationToQueueSpy, sendSpy } from './helpers/spies';

vi.mock('@environment', async importOriginal => {
    const actual = await importOriginal<typeof import('@environment')>();
    return {
        ...actual,
        getInboxBatchRuntimeEnvironment: () => ({
            ...actual.getInboxBatchRuntimeEnvironment(),
            INBOX_QUEUE_URL:
                'https://sqs.us-east-1.amazonaws.com/000000000000/inbox-single-idempotency',
        }),
    };
});
vi.mock('@services/delivery/delivery.factory', () => ({
    getDeliveryService: () => ({ send: sendSpy }),
}));
vi.mock('@services/registry/registry.factory', () => ({
    getRegistryService: () => ({
        isTrusted: async () => false,
        getIssuer: async () => null,
    }),
}));

type User = Awaited<ReturnType<typeof getUser>>;
describe('single inbox durable idempotency', () => {
    let issuer: User;
    let other: User;
    let holder: User;
    const issuerId = 'single-idem-issuer';
    const recipient = { type: 'email' as const, value: 'single-idem-holder@test.com' };
    const counters = { iterations: 0, delivered: 0, inProgress: 0 };

    const inputFor = async (
        user = issuer,
        key?: string,
        name = 'Idempotent issuance'
    ): Promise<IssueInboxCredentialType> => {
        const unsigned = await user.learnCard.invoke.getTestVc();
        const credential = await user.learnCard.invoke.issueCredential({
            ...unsigned,
            id: `urn:uuid:${randomUUID()}`,
            name,
            credentialSubject: { id: holder.learnCard.id.did() },
        });
        return IssueInboxCredentialValidator.parse({
            recipient,
            credential,
            ...(key === undefined ? {} : { idempotencyKey: key }),
        });
    };
    const expectCounts = async (count: number): Promise<void> => {
        const result = await neogma.queryRunner.run(
            `MATCH (c:Credential) RETURN count(c) AS total,
             count(CASE WHEN EXISTS { MATCH (:Profile)-[:CREDENTIAL_SENT]->(c) } THEN 1 END) AS delivered`
        );
        expect(Number(result.records[0]!.get('total'))).toBe(count);
        expect(Number(result.records[0]!.get('delivered'))).toBe(count);
    };
    // `keyed`: admitted exactly as a keyed inbox.issue call admits (a call that then stopped).
    // Without it the job is one as stored before a keyed call recorded anything on it.
    const admit = async (input: IssueInboxCredentialType, keyed = false): Promise<string> => {
        const profile = await getProfileByProfileId(issuerId);
        if (!profile) throw new Error('Missing issuer');
        const receipt = await submitInboxBatch(
            profile,
            {
                requestId: `inbox.issue:${fingerprint(input.idempotencyKey)}`,
                items: [input],
            },
            {
                domain: 'localhost%3A3000',
                user: {
                    did: issuer.learnCard.id.did(),
                    isChallengeValid: true,
                    scope: AUTH_GRANT_FULL_ACCESS_SCOPE,
                },
            },
            keyed
                ? {
                      success: false,
                      index: 0,
                      error: { code: 'CONFLICT', message: 'Superseded.' },
                      idempotencyKey: input.idempotencyKey,
                      recipient: input.recipient,
                  }
                : undefined,
            'inbox.issue'
        );
        return receipt.batchId;
    };
    const reserve = async (id: string, owner: string): Promise<void> => {
        const claimed = await claimBatchItem(id, owner);
        if (!claimed) throw new Error('Expected fresh lease');
        expect(
            await batchReplayStore(id, owner, claimed.item.replayKey).setIfAbsent(
                '',
                JSON.stringify({
                    state: 'processing',
                    owner,
                    requestHash: 'interrupted-worker',
                }),
                86400
            )
        ).toBe('OK');
    };
    // States of every item admitted under this issuer/key outside the owner's batch job.
    const admittedStates = async (key: string, ownerBatchId: string): Promise<string[]> => {
        const result = await neogma.queryRunner.run(
            `MATCH (i:InboxBatchItem {replayKey: $replayKey}) WHERE i.batchId <> $ownerBatchId
             RETURN i.state AS state`,
            { replayKey: inboxItemReplayKey(issuerId, key), ownerBatchId }
        );
        return result.records.map(record => String(record.get('state')));
    };
    const expireReceipt = async (key: string): Promise<void> => {
        const result = await neogma.queryRunner.run(
            `MATCH (r:InboxBatchReplay {id: $id}) WHERE r.expiresAt IS NOT NULL
             SET r.expiresAt = 0 RETURN count(r) AS expired`,
            { id: inboxItemReplayKey(issuerId, key) }
        );
        expect(Number(result.records[0]!.get('expired'))).toBe(1);
    };
    // The dispatcher's own selection, handed to the worker entry point without SQS:
    // no caller request is involved, only what is durably QUEUED and due.
    const runLateWorker = async (): Promise<void> => {
        for (const { id } of await takeInboxDispatches()) {
            await processInboxQueueMessage(JSON.stringify({ itemId: id }));
        }
    };
    // Deliveries are stored encrypted to the holder, so a payload is identified by decrypting.
    const issuedCount = async (input: IssueInboxCredentialType): Promise<number> => {
        const id = (input.credential as { id?: string } | undefined)?.id;
        if (!id) throw new Error('Expected a credential id');
        const result = await neogma.queryRunner.run(
            'MATCH (c:Credential) RETURN c.credential AS jwe'
        );
        const delivered = await Promise.all(
            result.records.map(
                async record =>
                    (await holder.learnCard.invoke.decryptDagJwe(
                        JSON.parse(record.get('jwe'))
                    )) as { id?: string }
            )
        );
        return delivered.filter(credential => credential?.id === id).length;
    };
    // The clock stands still at the returned instant until vi.useRealTimers().
    const freezeClock = (): number => {
        const now = Date.now();
        vi.useFakeTimers({ toFake: ['Date'], now });
        return now;
    };
    const setJobCreatedAt = async (batchId: string, createdAt: number): Promise<void> => {
        const result = await neogma.queryRunner.run(
            'MATCH (b:InboxBatch {id: $batchId}) SET b.createdAt = $createdAt RETURN count(b) AS n',
            { batchId, createdAt }
        );
        expect(Number(result.records[0]!.get('n'))).toBe(1);
    };
    // Every admission job of this key's single-call request, oldest first.
    const admissionJobs = async (key: string): Promise<{ id: string; state: string }[]> => {
        const result = await neogma.queryRunner.run(
            `MATCH (b:InboxBatch {issuer: $issuerId, requestId: $requestId})-[:HAS_ITEM]->(i)
             RETURN b.id AS id, i.state AS state ORDER BY b.createdAt`,
            { issuerId, requestId: `inbox.issue:${fingerprint(key)}` }
        );
        return result.records.map(record => ({
            id: String(record.get('id')),
            state: String(record.get('state')),
        }));
    };
    // A point a test holds a participant at, and lets it pass: no timing is involved.
    const gate = (): { opened: Promise<void>; open: () => void } => {
        let open!: () => void;
        const opened = new Promise<void>(resolve => {
            open = resolve;
        });
        return { opened, open };
    };
    // The stored decision of this key's single-call request (one payload per key in these tests).
    const decisionOf = async (
        key: string
    ): Promise<
        { winner: string | null; decidedSeq: number | null; admitted: number } | undefined
    > => {
        const result = await neogma.queryRunner.run(
            `MATCH (d:InboxBatchRequest {issuer: $issuerId, requestId: $requestId})
             RETURN d.winner AS winner, d.decidedSeq AS decidedSeq, d.admitted AS admitted`,
            { issuerId, requestId: `inbox.issue:${fingerprint(key)}` }
        );
        const row = result.records[0];
        if (!row) return undefined;
        const decidedSeq = row.get('decidedSeq');
        return {
            winner: row.get('winner') ?? null,
            decidedSeq: decidedSeq == null ? null : Number(decidedSeq),
            admitted: Number(row.get('admitted')),
        };
    };
    // Asks the database until `count` transactions wait for a lock (or `done` says the awaited
    // party finished instead). A probe of state, not a pause: it fails if neither happens.
    const blocked = async (count: number, done?: () => boolean): Promise<void> => {
        for (let asked = 0; asked < 5000 && !done?.(); asked += 1) {
            const result = await neogma.queryRunner.run(
                `SHOW TRANSACTIONS YIELD status WHERE status STARTS WITH 'Blocked'
                 RETURN count(*) AS waiting`
            );
            if (Number(result.records[0]!.get('waiting')) >= count) return;
        }
        if (!done?.()) throw new Error(`Expected ${count} transaction(s) waiting for a lock`);
    };
    // Other files in the same CI run (e.g. credential-storage.neo4j.spec.ts) create
    // profiles for these default-seed DIDs, so nothing may outlive this file.
    const clearInboxGraph = async (): Promise<void> => {
        for (const model of [Credential, InboxCredential, ContactMethod, Profile]) {
            await model.delete({ detach: true, where: {} });
        }
        await neogma.queryRunner.run(`MATCH (n) WHERE n:InboxBatch OR n:InboxBatchItem
            OR n:InboxBatchIssuer OR n:InboxBatchReplay OR n:InboxBatchRequest OR n:InboxBatchKey
            DETACH DELETE n`);
    };
    beforeAll(async () => {
        issuer = await getUser('a'.repeat(64));
        other = await getUser('c'.repeat(64));
        holder = await getUser('b'.repeat(64));
    });
    beforeEach(async () => {
        vi.restoreAllMocks();
        sendSpy.mockClear();
        addNotificationToQueueSpy.mockClear();
        vi.spyOn(notifications, 'addNotificationToQueue').mockImplementation(
            addNotificationToQueueSpy
        );
        vi.spyOn(SQSClient.prototype, 'send').mockImplementation(async () => {
            throw new Error('Unexpected external queue call');
        });
        await clearInboxGraph();
        await issuer.clients.fullAuth.profile.createProfile({ profileId: issuerId });
        await other.clients.fullAuth.profile.createProfile({ profileId: 'single-idem-other' });
        await holder.clients.fullAuth.profile.createProfile({ profileId: 'single-idem-holder' });
        const contact = await createContactMethod({ ...recipient, isVerified: true });
        await createProfileContactMethodRelationship('single-idem-holder', contact.id);
    });
    afterEach(() => {
        expect(SQSClient.prototype.send).not.toHaveBeenCalled();
        vi.restoreAllMocks();
    });
    afterAll(async () => {
        console.log('SINGLE_INBOX_CONTENTION', JSON.stringify(counters));
        await clearInboxGraph();
        await cache.redis?.quit();
        await neogma.driver.close();
    });

    it('returns the original result and one delivery on identical retries and worker redelivery', async () => {
        const input = await inputFor(issuer, randomUUID());
        const first = await issuer.clients.fullAuth.inbox.issue(input);
        expect(first.status).toBe('ISSUED');
        expect(await issuer.clients.fullAuth.inbox.issue(input)).toEqual(first);
        const batchId = await admit(input);
        await processInboxQueueMessage(JSON.stringify({ itemId: `${batchId}:0` }));
        expect(await issuer.clients.fullAuth.inbox.issue(input)).toEqual(first);
        await expectCounts(1);
    });
    it('rejects payload substitution for one issuer and key', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const first = await issuer.clients.fullAuth.inbox.issue(input);
        await expect(
            issuer.clients.fullAuth.inbox.issue(await inputFor(issuer, key, 'Changed'))
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        expect(await issuer.clients.fullAuth.inbox.issue(input)).toEqual(first);
        await expectCounts(1);
    });
    it('returns the successful batch receipt after rapid single retries encounter an in-progress owner', async () => {
        const input = await inputFor(issuer, randomUUID());
        let entered!: () => void;
        let release!: () => void;
        const ready = new Promise<void>(resolve => {
            entered = resolve;
        });
        const resumed = new Promise<void>(resolve => {
            release = resolve;
        });
        const original = inboxHelpers.issueToInbox;
        vi.spyOn(inboxHelpers, 'issueToInbox').mockImplementationOnce(async (...args) => {
            const result = await original(...args);
            entered();
            await resumed; // Delivery committed; the replay receipt is not committed yet.
            return result;
        });
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({
            requestId: 'batch-owner',
            items: [input],
        });
        const processing = processInboxQueueMessage(
            JSON.stringify({ itemId: `${owner.batchId}:0` })
        );
        try {
            await ready;
            await expectCounts(1);
            for (let i = 0; i < 6; i += 1) {
                await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject({
                    code: 'CONFLICT',
                });
            }
            const retryBatch = await admit(input);
            const attempts = await neogma.queryRunner.run(
                'MATCH (i:InboxBatchItem {id:$id}) RETURN i.attempts AS attempts',
                { id: `${retryBatch}:0` }
            );
            expect(Number(attempts.records[0]!.get('attempts'))).toBe(0);
            // Also model a terminal snapshot left by the old implementation, using
            // the real worker/finish path rather than fabricating a success receipt.
            for (let i = 0; i < 5; i += 1) {
                await processInboxQueueMessage(JSON.stringify({ itemId: `${retryBatch}:0` }));
            }
            expect((await getInboxBatch(issuerId, retryBatch)).items[0]?.result).toMatchObject({
                success: false,
                error: { reason: 'IN_PROGRESS' },
            });
        } finally {
            release();
            await processing;
        }
        const ownerStatus = await getInboxBatch(issuerId, owner.batchId);
        expect(ownerStatus.items[0]?.result?.success).toBe(true);
        const originalReceipt = IssueInboxCredentialResponseValidator.parse(
            ownerStatus.items[0]!.result
        );
        await expect(issuer.clients.fullAuth.inbox.issue(input)).resolves.toEqual(originalReceipt);
        await expectCounts(1);
    }, 30000);
    it('rejects a substituted payload against the current successful batch replay', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
        await processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
        await expect(
            issuer.clients.fullAuth.inbox.issue(await inputFor(issuer, key, 'Substituted'))
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        await expectCounts(1);
    });
    it('does not spend item attempts before the persisted dispatch schedule', async () => {
        const input = await inputFor(issuer, randomUUID());
        const batch = await admit(input);
        await neogma.queryRunner.run('MATCH (i:InboxBatchItem {id:$id}) SET i.dispatchAt=$future', {
            id: `${batch}:0`,
            future: Date.now() + 60000,
        });
        await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject({
            code: 'CONFLICT',
        });
        const attempts = await neogma.queryRunner.run(
            'MATCH (i:InboxBatchItem {id:$id}) RETURN i.attempts AS attempts',
            { id: `${batch}:0` }
        );
        expect(Number(attempts.records[0]!.get('attempts'))).toBe(0);
        await expectCounts(0);
        await neogma.queryRunner.run('MATCH (i:InboxBatchItem {id:$id}) SET i.dispatchAt=0', {
            id: `${batch}:0`,
        });
        expect((await issuer.clients.fullAuth.inbox.issue(input)).status).toBe('ISSUED');
        await expectCounts(1);
    });
    it('isolates the same key across authenticated issuers', async () => {
        const key = randomUUID();
        const a = await inputFor(issuer, key);
        const b = await inputFor(other, key);
        const first = await issuer.clients.fullAuth.inbox.issue(a);
        const second = await other.clients.fullAuth.inbox.issue(b);
        expect(second.issuanceId).not.toBe(first.issuanceId);
        expect(await issuer.clients.fullAuth.inbox.issue(a)).toEqual(first);
        expect(await other.clients.fullAuth.inbox.issue(b)).toEqual(second);
        await expectCounts(2);
    });
    it('leaves unkeyed requests independent', async () => {
        const input = await inputFor();
        const first = await issuer.clients.fullAuth.inbox.issue(input);
        const second = await issuer.clients.fullAuth.inbox.issue(input);
        expect(second.issuanceId).not.toBe(first.issuanceId);
        await expectCounts(2);
    });
    it.each(Array.from({ length: 20 }, (_, i) => i + 1))(
        'serializes simultaneous identical requests, iteration %i',
        async () => {
            const input = await inputFor(issuer, randomUUID());
            const results = await Promise.allSettled([
                issuer.clients.fullAuth.inbox.issue(input),
                issuer.clients.fullAuth.inbox.issue(input),
            ]);
            const successes = results.filter(result => result.status === 'fulfilled');
            expect(successes.length).toBeGreaterThan(0);
            const first = successes[0]!;
            if (first.status !== 'fulfilled') throw new Error('No winning request');
            for (const result of results) {
                if (result.status === 'fulfilled') expect(result.value).toEqual(first.value);
                else {
                    expect(result.reason).toMatchObject({ code: 'CONFLICT' });
                    counters.inProgress += 1;
                }
            }
            expect(await issuer.clients.fullAuth.inbox.issue(input)).toEqual(first.value);
            await expectCounts(1);
            counters.iterations += 1;
            counters.delivered += 1;
        },
        30000
    );
    it('recovers a crash before the issuance checkpoint without delivery duplication', async () => {
        const input = await inputFor(issuer, randomUUID());
        const batch = await admit(input);
        const itemId = `${batch}:0`;
        const owner = 'preparing-owner';
        await reserve(itemId, owner);
        await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject({
            code: 'CONFLICT',
        });
        await expectCounts(0);
        await neogma.queryRunner.run('MATCH (i:InboxBatchItem {id:$id}) SET i.leaseUntil=0', {
            id: itemId,
        });
        await recoverInboxJobs();
        await expect(markBatchIssuanceStarted(itemId, owner)).rejects.toThrow('lease lost');
        const result = await issuer.clients.fullAuth.inbox.issue(input);
        expect(result.status).toBe('ISSUED');
        expect(await issuer.clients.fullAuth.inbox.issue(input)).toEqual(result);
        await expectCounts(1);
    });
    it('keeps an uncertain post-checkpoint crash blocked without speculative reissuance', async () => {
        const input = await inputFor(issuer, randomUUID());
        const batch = await admit(input);
        const itemId = `${batch}:0`;
        await reserve(itemId, 'issuing-owner');
        await markBatchIssuanceStarted(itemId, 'issuing-owner');
        await neogma.queryRunner.run('MATCH (i:InboxBatchItem {id:$id}) SET i.leaseUntil=0', {
            id: itemId,
        });
        await recoverInboxJobs();
        expect(await getInboxBatch(issuerId, batch)).toMatchObject({
            status: 'NEEDS_RECONCILIATION',
        });
        await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject({
            code: 'CONFLICT',
        });
        await expectCounts(0);
    });
    it('inherits the 24-hour confirmed replay retention rather than promising permanent deduplication', async () => {
        const input = await inputFor(issuer, randomUUID());
        const first = await issuer.clients.fullAuth.inbox.issue(input);
        const records = await neogma.queryRunner.run(
            'MATCH (r:InboxBatchReplay) RETURN r.expiresAt AS expiry'
        );
        expect(Number(records.records[0]!.get('expiry'))).toBeGreaterThan(Date.now() + DAY - 60000);
        await neogma.queryRunner.run('MATCH (b:InboxBatch) SET b.createdAt=$old', {
            old: Date.now() - DAY - 1000,
        });
        await neogma.queryRunner.run('MATCH (r:InboxBatchReplay) SET r.expiresAt=0');
        const next = await issuer.clients.fullAuth.inbox.issue(input);
        expect(next.issuanceId).not.toBe(first.issuanceId);
        await expectCounts(2);
    });
    it('a successful replay leaves no item that a late worker can issue', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
        await processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
        const original = IssueInboxCredentialResponseValidator.parse(
            (await getInboxBatch(issuerId, owner.batchId)).items[0]!.result
        );
        await expect(issuer.clients.fullAuth.inbox.issue(input)).resolves.toEqual(original);
        // Whatever the replayed call admitted must be settled by the time it returns.
        expect.soft(await admittedStates(key, owner.batchId)).not.toContain('QUEUED');
        await expireReceipt(key);
        await runLateWorker();
        await expectCounts(1);
    });
    it('a rejected substitution is never issued later', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const substituted = await inputFor(issuer, key, 'Substituted');
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
        await processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
        expect(await issuedCount(input)).toBe(1);
        await expect(issuer.clients.fullAuth.inbox.issue(substituted)).rejects.toMatchObject({
            code: 'CONFLICT',
        });
        // Whatever the rejected call admitted must be settled by the time it returns.
        expect.soft(await admittedStates(key, owner.batchId)).not.toContain('QUEUED');
        await expireReceipt(key);
        await runLateWorker();
        expect(await issuedCount(substituted)).toBe(0);
        await expectCounts(1);
    });
    it('a substitution rejected against a processing marker is not issued after its owner releases the marker', async () => {
        const key = randomUUID();
        const replayKey = inboxItemReplayKey(issuerId, key);
        const input = await inputFor(issuer, key);
        const substituted = await inputFor(issuer, key, 'Substituted');
        let entered!: () => void;
        let release!: () => void;
        const ready = new Promise<void>(resolve => {
            entered = resolve;
        });
        const resumed = new Promise<void>(resolve => {
            release = resolve;
        });
        vi.spyOn(inboxHelpers, 'issueToInbox').mockImplementationOnce(async () => {
            entered();
            await resumed; // The owner holds its processing marker; nothing is delivered.
            throw new TRPCError({ code: 'BAD_REQUEST', message: 'Owner failed preflight.' });
        });
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
        const processing = processInboxQueueMessage(
            JSON.stringify({ itemId: `${owner.batchId}:0` })
        );
        try {
            await ready;
            expect(JSON.parse((await readBatchReplay(replayKey)) ?? 'null')).toMatchObject({
                state: 'processing',
            });
            await expect(issuer.clients.fullAuth.inbox.issue(substituted)).rejects.toMatchObject({
                code: 'CONFLICT',
            });
            // Whatever the rejected call admitted must be settled by the time it returns.
            expect.soft(await admittedStates(key, owner.batchId)).not.toContain('QUEUED');
        } finally {
            release();
            await processing;
        }
        // The owner released its marker without success: no receipt, no delivery.
        expect((await getInboxBatch(issuerId, owner.batchId)).items[0]?.result).toMatchObject({
            success: false,
        });
        expect(await readBatchReplay(replayKey)).toBeNull();
        await runLateWorker();
        expect(await issuedCount(substituted)).toBe(0);
        await expectCounts(0);
    }, 30000);
    it('a waiting item a worker has claimed does not issue after its call is refused as a mismatch and the other owner releases the key', async () => {
        const key = randomUUID();
        const replayKey = inboxItemReplayKey(issuerId, key);
        const input = await inputFor(issuer, key);
        const substituted = await inputFor(issuer, key, 'Substituted');
        const ownerEntered = gate();
        const ownerReleased = gate();
        const workerClaimed = gate();
        const workerResumed = gate();
        const waiting = await admit(input); // This call's own admission item: QUEUED.
        vi.spyOn(inboxHelpers, 'issueToInbox').mockImplementationOnce(async () => {
            ownerEntered.open();
            await ownerReleased.opened; // The other payload's owner holds the key's marker.
            throw new TRPCError({ code: 'BAD_REQUEST', message: 'Owner failed preflight.' });
        });
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [substituted] });
        const owning = processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
        let worker: Promise<string> | undefined;
        try {
            await ownerEntered.opened;
            // The worker reads the issuer profile right after its claim and before it reserves
            // the key: hold it there, with the item PROCESSING and nothing reserved.
            const readProfile = profileRead.getProfileByProfileId;
            let hold = true;
            vi.spyOn(profileRead, 'getProfileByProfileId').mockImplementation(async id => {
                if (hold) {
                    hold = false;
                    workerClaimed.open();
                    await workerResumed.opened;
                }
                return readProfile(id);
            });
            worker = processInboxQueueMessage(JSON.stringify({ itemId: `${waiting}:0` })).then(
                () => 'finished',
                (error: unknown) => (error instanceof Error ? error.message : String(error))
            );
            await workerClaimed.opened;
            expect(await admittedStates(key, owner.batchId)).toEqual(['PROCESSING']);
            await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject({
                code: 'CONFLICT',
                message: 'This idempotency key was used for a different issuance.',
            });
        } finally {
            ownerReleased.open();
            await owning;
        }
        // The other owner released the key without issuing: it is free when the worker resumes.
        expect(await readBatchReplay(replayKey)).toBeNull();
        workerResumed.open();
        const outcome = await worker;
        expect(await issuedCount(input)).toBe(0);
        await expectCounts(0);
        expect(outcome).toBe('Inbox item lease lost');
        expect((await getInboxBatch(issuerId, waiting)).items[0]).toMatchObject({
            state: 'COMPLETED',
            result: { success: false, error: { code: 'CONFLICT', reason: 'IDEMPOTENCY_MISMATCH' } },
        });
        expect(await readBatchReplay(replayKey)).toBeNull();
        await runLateWorker();
        await expectCounts(0);
    }, 30000);

    it('a call that read another owner as holding the key answers in progress once its own claimed item has reserved the key', async () => {
        const key = randomUUID();
        const replayKey = inboxItemReplayKey(issuerId, key);
        const input = await inputFor(issuer, key);
        const substituted = await inputFor(issuer, key, 'Substituted');
        const ownerEntered = gate();
        const ownerReleased = gate();
        const waiting = await admit(input);
        vi.spyOn(inboxHelpers, 'issueToInbox').mockImplementationOnce(async () => {
            ownerEntered.open();
            await ownerReleased.opened;
            throw new TRPCError({ code: 'BAD_REQUEST', message: 'Owner failed preflight.' });
        });
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [substituted] });
        const owning = processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
        await ownerEntered.opened;
        // Between the call's read of the key (the other payload's marker) and its look at its
        // own item: the other owner releases, and this item's worker reserves the key for the
        // call's own payload.
        const worker = randomUUID();
        const readOutstanding = batchStore.readOutstandingBatchItems;
        vi.spyOn(batchStore, 'readOutstandingBatchItems').mockImplementationOnce(
            async (...args) => {
                ownerReleased.open();
                await owning;
                const claimed = await claimBatchItem(`${waiting}:0`, worker);
                if (!claimed) throw new Error('Expected fresh lease');
                expect(
                    await batchReplayStore(claimed.item.id, worker, replayKey).setIfAbsent(
                        '',
                        JSON.stringify({
                            state: 'processing',
                            owner: worker,
                            requestHash: inboxItemRequestHash(input),
                        }),
                        86400
                    )
                ).toBe('OK');
                return readOutstanding(...args);
            }
        );
        await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject({
            code: 'CONFLICT',
            message: expect.stringMatching(
                /^Issuance is in progress or its outcome is unconfirmed/
            ),
        });
        // The item is still its worker's, and so is the key.
        expect(await admittedStates(key, owner.batchId)).toEqual(['PROCESSING']);
        expect(JSON.parse((await readBatchReplay(replayKey)) ?? 'null')).toMatchObject({
            state: 'processing',
            owner: worker,
        });
        await expectCounts(0);
    }, 30000);

    // The other payload's owner holds the key's marker inside issueToInbox until released,
    // then fails preflight and frees the key. `waiting` is the call's own admission item.
    const heldByAnotherPayload = async (
        input: IssueInboxCredentialType,
        substituted: IssueInboxCredentialType
    ): Promise<{ waiting: string; ownerBatchId: string; release: () => Promise<void> }> => {
        const ownerEntered = gate();
        const ownerReleased = gate();
        const waiting = await admit(input);
        vi.spyOn(inboxHelpers, 'issueToInbox').mockImplementationOnce(async () => {
            ownerEntered.open();
            await ownerReleased.opened;
            throw new TRPCError({ code: 'BAD_REQUEST', message: 'Owner failed preflight.' });
        });
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [substituted] });
        const owning = processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
        await ownerEntered.opened;
        return {
            waiting,
            ownerBatchId: owner.batchId,
            release: async () => {
                ownerReleased.open();
                await owning;
            },
        };
    };

    it('a call whose own claimed item reserved the key and was then requeued answers in progress, not the mismatch it first read', async () => {
        const key = randomUUID();
        const replayKey = inboxItemReplayKey(issuerId, key);
        const input = await inputFor(issuer, key);
        const held = await heldByAnotherPayload(input, await inputFor(issuer, key, 'Substituted'));
        const itemId = `${held.waiting}:0`;
        const worker = randomUUID();
        const marker = JSON.stringify({
            state: 'processing',
            owner: worker,
            requestHash: inboxItemRequestHash(input),
        });
        // Between the call's read of the key and its look at its own item: the other owner
        // releases, and this item's worker claims it and reserves the key.
        const readOutstanding = batchStore.readOutstandingBatchItems;
        vi.spyOn(batchStore, 'readOutstandingBatchItems').mockImplementationOnce(
            async (...args) => {
                await held.release();
                expect(await claimBatchItem(itemId, worker)).toBeDefined();
                expect(
                    await batchReplayStore(itemId, worker, replayKey).setIfAbsent('', marker, 86400)
                ).toBe('OK');
                return readOutstanding(...args);
            }
        );
        // Between the fence, which leaves a reserved item to its worker, and the call's next
        // read of the key: the worker fails in preparation, frees the key and requeues.
        const reject = batchStore.rejectWaitingBatchItem;
        vi.spyOn(batchStore, 'rejectWaitingBatchItem').mockImplementationOnce(async (...args) => {
            const rejected = await reject(...args);
            expect(rejected).toBe(false);
            expect(
                await batchReplayStore(itemId, worker, replayKey).compareAndSet(
                    '',
                    marker,
                    null,
                    86400
                )
            ).toBe(true);
            await finishBatchItem(itemId, worker, {
                success: false,
                index: 0,
                error: { code: 'INTERNAL_SERVER_ERROR', message: 'Failed to issue credential' },
            });
            return rejected;
        });
        await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject({
            code: 'CONFLICT',
            message: expect.stringMatching(/^Issuance is in progress/),
        });
        expect(await admittedStates(key, held.ownerBatchId)).toEqual(['QUEUED']);
        // The requeued item is still this request's and nobody was told it was refused.
        await runLateWorker();
        expect(await issuedCount(input)).toBe(1);
        await expectCounts(1);
    }, 30000);

    it('a call whose own item delivered and completed after the call read another payload as holding the key returns that receipt, not a mismatch', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const held = await heldByAnotherPayload(input, await inputFor(issuer, key, 'Substituted'));
        // Between the call's read of the key and its look at its own item: the other owner
        // releases and this call's item runs to its end (delivery, receipt, COMPLETED), so the
        // look finds nothing waiting.
        const readOutstanding = batchStore.readOutstandingBatchItems;
        vi.spyOn(batchStore, 'readOutstandingBatchItems').mockImplementationOnce(
            async (...args) => {
                await held.release();
                await processInboxQueueMessage(JSON.stringify({ itemId: `${held.waiting}:0` }));
                const outstanding = await readOutstanding(...args);
                expect(outstanding).toEqual([]);
                return outstanding;
            }
        );
        const result = await issuer.clients.fullAuth.inbox
            .issue(input)
            .catch((error: unknown) => error);
        expect(result).toMatchObject({ status: 'ISSUED' });
        expect(await issuedCount(input)).toBe(1);
        expect((await getInboxBatch(issuerId, held.waiting)).items[0]?.result).toMatchObject({
            success: true,
        });
        await expectCounts(1);
    }, 30000);

    it("a call whose inline attempt was fenced by another call's refusal answers the recorded refusal, not a server error", async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const substituted = await inputFor(issuer, key, 'Substituted');
        const mismatch = {
            code: 'CONFLICT',
            message: 'This idempotency key was used for a different issuance.',
        };
        const claimed = gate();
        const resumed = gate();
        const ownerEntered = gate();
        const ownerReleased = gate();
        // The first claim is the first call's own attempt: hold it before it reserves the key.
        const claim = batchStore.claimBatchItem;
        vi.spyOn(batchStore, 'claimBatchItem').mockImplementationOnce(async (...args) => {
            const lease = await claim(...args);
            claimed.open();
            await resumed.opened;
            return lease;
        });
        const first = issuer.clients.fullAuth.inbox.issue(input).then(
            () => undefined,
            (error: unknown) => error
        );
        await claimed.opened;
        vi.spyOn(inboxHelpers, 'issueToInbox').mockImplementationOnce(async () => {
            ownerEntered.open();
            await ownerReleased.opened;
            throw new TRPCError({ code: 'BAD_REQUEST', message: 'Owner failed preflight.' });
        });
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [substituted] });
        const owning = processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
        await ownerEntered.opened;
        // A second call with the same payload meets the other payload's marker: it is refused
        // and fences the first call's claimed item.
        await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject(mismatch);
        ownerReleased.open();
        await owning;
        resumed.open();
        expect(await first).toMatchObject(mismatch);
        expect(await issuedCount(input)).toBe(0);
        await expectCounts(0);
    }, 30000);

    it('a queued item admitted more than 24 hours ago does not issue after a later call under its key succeeded and that receipt expired', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const now = freezeClock();
        try {
            const aged = await admit(input); // Admitted and told to retry; never processed.
            await setJobCreatedAt(aged, now - DAY); // The admission lookup no longer finds it.
            const first = await issuer.clients.fullAuth.inbox.issue(input);
            await expectCounts(1);
            const replayed = await issuer.clients.fullAuth.inbox.issue(input);
            expect(replayed.issuanceId).toBe(first.issuanceId);
            expect
                .soft(await admissionJobs(key))
                .toMatchObject([{ id: aged, state: 'COMPLETED' }, { state: 'COMPLETED' }]);
            await expireReceipt(key);
            await runLateWorker();
            await expectCounts(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('a queued item admitted more than 24 hours ago is settled when its call replays a batch success under the same key', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const now = freezeClock();
        try {
            const aged = await admit(input);
            await setJobCreatedAt(aged, now - DAY);
            const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
            await processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
            const original = IssueInboxCredentialResponseValidator.parse(
                (await getInboxBatch(issuerId, owner.batchId)).items[0]!.result
            );
            await expect(issuer.clients.fullAuth.inbox.issue(input)).resolves.toEqual(original);
            expect.soft((await getInboxBatch(issuerId, aged)).items[0]).toMatchObject({
                state: 'COMPLETED',
                result: { success: true, deduplicated: true },
            });
            await expireReceipt(key);
            await runLateWorker();
            await expectCounts(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('one millisecond inside the 24-hour admission lookup a waiting job is reused; on the boundary a new job is admitted and the old item is retired', async () => {
        const insideKey = randomUUID();
        const boundaryKey = randomUUID();
        const inside = await inputFor(issuer, insideKey);
        const boundary = await inputFor(issuer, boundaryKey, 'On the boundary');
        const now = freezeClock();
        try {
            const reused = await admit(inside);
            await setJobCreatedAt(reused, now - DAY + 1);
            await issuer.clients.fullAuth.inbox.issue(inside);
            expect(await admissionJobs(insideKey)).toEqual([{ id: reused, state: 'COMPLETED' }]);
            expect((await getInboxBatch(issuerId, reused)).items[0]?.result).toMatchObject({
                success: true,
            });
            await expectCounts(1);

            const retired = await admit(boundary);
            await setJobCreatedAt(retired, now - DAY);
            await issuer.clients.fullAuth.inbox.issue(boundary);
            const jobs = await admissionJobs(boundaryKey);
            expect(jobs).toMatchObject([
                { id: retired, state: 'COMPLETED' },
                { state: 'COMPLETED' },
            ]);
            expect(jobs[1]!.id).not.toBe(retired);
            // Retired without issuing: the new job made the one delivery of this request.
            expect((await getInboxBatch(issuerId, retired)).items[0]?.result).toMatchObject({
                success: false,
                error: { code: 'CONFLICT' },
            });
            expect((await getInboxBatch(issuerId, jobs[1]!.id)).items[0]?.result).toMatchObject({
                success: true,
            });
            expect(await issuedCount(boundary)).toBe(1);
            await expectCounts(2);
            await runLateWorker();
            await expectCounts(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('two calls on either side of the 24-hour admission boundary do not retire each other: the request is delivered once', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const now = freezeClock();
        const reusing = { admitted: gate(), resume: gate(), beforeReread: gate(), reread: gate() };
        const crossing = { admitted: gate(), resume: gate() };
        try {
            const older = await admit(input);
            // Inside the lookup at `now`, on its boundary one millisecond later.
            await setJobCreatedAt(older, now - DAY + 1);
            const create = batchStore.createBatchJob;
            const holds = [reusing, crossing];
            vi.spyOn(batchStore, 'createBatchJob').mockImplementation(async job => {
                const hold = holds.shift();
                const receipt = await create(job);
                hold?.admitted.open();
                await hold?.resume.opened;
                return receipt;
            });
            // The third read of the key is the reusing call's look after admission, right
            // before its own attempt: by then it has done everything it does to other jobs.
            const read = batchStore.readBatchReplay;
            let reads = 0;
            vi.spyOn(batchStore, 'readBatchReplay').mockImplementation(async id => {
                reads += 1;
                if (reads === 3) {
                    reusing.beforeReread.open();
                    await reusing.reread.opened;
                }
                return read(id);
            });
            const settle = <T>(call: Promise<T>): Promise<{ value?: T; error?: unknown }> =>
                call.then(
                    value => ({ value }),
                    (error: unknown) => ({ error })
                );
            const first = settle(issuer.clients.fullAuth.inbox.issue(input));
            await reusing.admitted.opened; // Reuses the older job.
            vi.setSystemTime(now + 1);
            const second = settle(issuer.clients.fullAuth.inbox.issue(input));
            await crossing.admitted.opened; // No longer finds it: admits a newer job.
            reusing.resume.open();
            await reusing.beforeReread.opened;
            crossing.resume.open();
            const crossed = await second;
            reusing.reread.open();
            const reused = await first;

            await expectCounts(1);
            expect(await issuedCount(input)).toBe(1);
            const jobs = await admissionJobs(key);
            expect(jobs.map(job => job.id)[0]).toBe(older);
            expect(jobs).toHaveLength(2);
            // The newest job is never retired: it holds the delivery.
            expect((await getInboxBatch(issuerId, jobs[1]!.id)).items[0]?.result).toMatchObject({
                success: true,
            });
            expect(crossed.value?.status).toBe('ISSUED');
            for (const outcome of [crossed, reused])
                if (outcome.error) expect(outcome.error).toMatchObject({ code: 'CONFLICT' });
            // A retry is answered from the receipt.
            expect((await issuer.clients.fullAuth.inbox.issue(input)).issuanceId).toBe(
                crossed.value?.issuanceId
            );
            await runLateWorker();
            await expectCounts(1);
        } finally {
            vi.useRealTimers();
        }
    }, 30000);

    it('an older item a worker held when a newer job was admitted does not issue after that worker is lost, the item is recovered and the newer receipt has expired', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const now = freezeClock();
        try {
            const aged = await admit(input);
            await setJobCreatedAt(aged, now - DAY); // The admission lookup no longer finds it.
            const itemId = `${aged}:0`;
            // A worker claims the old item and is lost before it reserves the key.
            expect(await claimBatchItem(itemId, 'lost-worker')).toBeDefined();
            const first = await issuer.clients.fullAuth.inbox.issue(input);
            expect(first.status).toBe('ISSUED');
            await expectCounts(1);
            expect(await admittedStates(key, '')).toContain('PROCESSING');
            await neogma.queryRunner.run('MATCH (i:InboxBatchItem {id:$id}) SET i.leaseUntil=0', {
                id: itemId,
            });
            await recoverInboxJobs();
            expect((await getInboxBatch(issuerId, aged)).items[0]?.state).toBe('QUEUED');
            await expireReceipt(key);
            await runLateWorker();
            await expectCounts(1);
            expect((await getInboxBatch(issuerId, aged)).items[0]).toMatchObject({
                state: 'COMPLETED',
                result: { success: false, error: { code: 'CONFLICT' } },
            });
        } finally {
            vi.useRealTimers();
        }
    });

    it('a retry refused because another payload holds its request id fences its own older waiting item: the refused payload is not delivered later', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const substituted = await inputFor(issuer, key, 'Substituted');
        const now = freezeClock();
        try {
            const aged = await admit(input); // Holds the payload; never processed.
            await setJobCreatedAt(aged, now - DAY); // The admission lookup no longer finds it.
            await admit(substituted, true); // Another payload under the key, not reserved yet.
            await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject({
                code: 'CONFLICT',
                message: 'This idempotency key was used for a different issuance.',
            });
            await processInboxQueueMessage(JSON.stringify({ itemId: `${aged}:0` }));
            expect(await issuedCount(input)).toBe(0);
            await runLateWorker();
            expect(await issuedCount(input)).toBe(0);
            expect(await issuedCount(substituted)).toBe(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('an older item whose worker read no newer job before one was admitted across the boundary delivers once: the newer item does not issue after that receipt expired', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const now = freezeClock();
        const read = gate();
        const resume = gate();
        try {
            const aged = await admit(input);
            await setJobCreatedAt(aged, now - DAY);
            const newer = batchStore.hasNewerBatchJob;
            vi.spyOn(batchStore, 'hasNewerBatchJob').mockImplementationOnce(
                async (id, namespace) => {
                    const answer = await newer(id, namespace);
                    read.open();
                    await resume.opened;
                    return answer;
                }
            );
            const working = processInboxQueueMessage(JSON.stringify({ itemId: `${aged}:0` }));
            await read.opened; // The guard's read is done: no newer job.
            const later = await admit(input, true); // The competing write, before the guard acts.
            expect(later).not.toBe(aged);
            resume.open();
            await working;
            await expectCounts(1);
            expect((await getInboxBatch(issuerId, later)).items[0]?.state).toBe('QUEUED');
            await expireReceipt(key);
            await runLateWorker();
            await expectCounts(1);
            expect((await getInboxBatch(issuerId, later)).items[0]).toMatchObject({
                state: 'COMPLETED',
                result: { success: false, error: { code: 'CONFLICT' } },
            });
        } finally {
            vi.useRealTimers();
        }
    }, 30000);

    it('an older held item does not issue once the newer job that delivered was deleted by retention cleanup', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const now = freezeClock();
        try {
            const aged = await admit(input);
            await setJobCreatedAt(aged, now - DAY);
            const itemId = `${aged}:0`;
            expect(await claimBatchItem(itemId, 'lost-worker')).toBeDefined();
            await issuer.clients.fullAuth.inbox.issue(input); // A newer job delivers.
            await expectCounts(1);
            await expireReceipt(key);
            // The newer job completed more than 30 days ago; the old worker's lease ran out.
            await neogma.queryRunner.run(
                'MATCH (b:InboxBatch {issuer: $issuerId}) WHERE b.id <> $aged SET b.completedAt = 0',
                { issuerId, aged }
            );
            await neogma.queryRunner.run('MATCH (i:InboxBatchItem {id:$id}) SET i.leaseUntil=0', {
                id: itemId,
            });
            await recoverInboxJobs();
            expect(await admissionJobs(key)).toEqual([{ id: aged, state: 'QUEUED' }]);
            await runLateWorker();
            await expectCounts(1);
            expect((await getInboxBatch(issuerId, aged)).items[0]?.state).toBe('COMPLETED');
        } finally {
            vi.useRealTimers();
        }
    });

    it('a replayed success leaves none of more than twenty outstanding items deliverable', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const now = freezeClock();
        try {
            // As many older items as one call looks at, each held by a lost worker.
            for (let n = 0; n < batchStore.OUTSTANDING_ITEMS_LIMIT; n += 1) {
                const held = await admit(input);
                await setJobCreatedAt(held, now - 2 * DAY + n);
                expect(await claimBatchItem(`${held}:0`, `lost-${n}`)).toBeDefined();
            }
            const waiting = await admit(input); // One more, the newest, still QUEUED.
            await setJobCreatedAt(waiting, now - DAY);
            const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
            await processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
            await issuer.clients.fullAuth.inbox.issue(input); // Replays that success.
            await expectCounts(1);
            await expireReceipt(key);
            await runLateWorker();
            await expectCounts(1);
            await neogma.queryRunner.run(
                "MATCH (i:InboxBatchItem) WHERE i.state = 'PROCESSING' SET i.leaseUntil = 0"
            );
            await recoverInboxJobs();
            await runLateWorker();
            await expectCounts(1);
            const states = await admittedStates(key, owner.batchId);
            expect(states).toHaveLength(batchStore.OUTSTANDING_ITEMS_LIMIT + 1);
            expect(states.filter(state => state !== 'COMPLETED')).toEqual([]);
        } finally {
            vi.useRealTimers();
        }
    }, 60000);

    it('an older item that had reserved the key when a newer job was admitted delivers once: the newer item does not issue after that receipt expired', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const now = freezeClock();
        const reserved = gate();
        const resume = gate();
        try {
            const aged = await admit(input);
            await setJobCreatedAt(aged, now - DAY);
            const start = batchStore.markBatchIssuanceStarted;
            vi.spyOn(batchStore, 'markBatchIssuanceStarted').mockImplementationOnce(
                async (...step) => {
                    reserved.open();
                    await resume.opened;
                    return start(...step);
                }
            );
            const working = processInboxQueueMessage(JSON.stringify({ itemId: `${aged}:0` }));
            await reserved.opened; // The old item holds the key and stands before its checkpoint.
            const later = await admit(input, true);
            expect(later).not.toBe(aged);
            resume.open();
            await working;
            await expectCounts(1);
            await expireReceipt(key);
            await runLateWorker();
            await expectCounts(1);
            expect((await getInboxBatch(issuerId, later)).items[0]?.state).toBe('COMPLETED');
        } finally {
            vi.useRealTimers();
        }
    }, 30000);

    it("a winner's receipt covers a job admitted after a replayed success had cleared the winner: that job does not issue after the receipt expired", async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const now = freezeClock();
        const read = gate();
        const answer = gate();
        const passed = gate();
        const deliver = gate();
        try {
            // An earlier delivery under the key (a batch job's): its receipt is the old one.
            const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
            await processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
            const aged = await admit(input, true); // A: admitted after it, still waiting.
            await setJobCreatedAt(aged, now - DAY);
            const readReplay = batchStore.readBatchReplay;
            vi.spyOn(batchStore, 'readBatchReplay').mockImplementationOnce(async id => {
                const stored = await readReplay(id);
                read.open();
                await answer.opened;
                return stored;
            });
            const replayed = issuer.clients.fullAuth.inbox.issue(input);
            await read.opened; // A call read the old receipt just before it expired.
            await expireReceipt(key);
            const start = batchStore.markBatchIssuanceStarted;
            vi.spyOn(batchStore, 'markBatchIssuanceStarted').mockImplementationOnce(
                async (...step) => {
                    await start(...step);
                    passed.open();
                    await deliver.opened;
                }
            );
            const working = processInboxQueueMessage(JSON.stringify({ itemId: `${aged}:0` }));
            await passed.opened; // A reserved the free key and passed its checkpoint: the winner.
            answer.open();
            await replayed; // The delayed call answers from what it read and closes the request.
            const later = await admit(input, true); // B: admitted before A delivers.
            expect(later).not.toBe(aged);
            deliver.open();
            await working; // A delivers and stores its receipt.
            // Two deliveries a day apart: the batch job's, and A's (admitted after it).
            await expectCounts(2);
            expect((await getInboxBatch(issuerId, later)).items[0]?.state).toBe('QUEUED');
            await expireReceipt(key);
            await runLateWorker();
            await expectCounts(2);
            expect((await getInboxBatch(issuerId, later)).items[0]).toMatchObject({
                state: 'COMPLETED',
                result: { success: false, error: { code: 'CONFLICT' } },
            });
        } finally {
            vi.useRealTimers();
        }
    }, 30000);

    it('a winner whose checkpoint committed without an acknowledgement gives the decision back with its marker: the request is still delivered, once', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const now = freezeClock();
        const reserved = gate();
        const resume = gate();
        try {
            const aged = await admit(input, true);
            await setJobCreatedAt(aged, now - DAY);
            const start = batchStore.markBatchIssuanceStarted;
            vi.spyOn(batchStore, 'markBatchIssuanceStarted').mockImplementationOnce(
                async (...step) => {
                    reserved.open();
                    await resume.opened;
                    await start(...step); // Committed: A holds the decision, which covers B.
                    throw new Error('The acknowledgement of the checkpoint was lost.');
                }
            );
            const working = processInboxQueueMessage(JSON.stringify({ itemId: `${aged}:0` }));
            await reserved.opened;
            const later = await admit(input, true); // B: admitted before A's checkpoint.
            expect(later).not.toBe(aged);
            resume.open();
            await working; // Nothing was delivered: A let go of the key and waits for a retry.
            await expectCounts(0);
            expect(await readBatchReplay(inboxItemReplayKey(issuerId, key))).toBeNull();
            expect((await getInboxBatch(issuerId, aged)).items[0]?.state).toBe('QUEUED');
            await runLateWorker();
            await expectCounts(1);
            expect((await getInboxBatch(issuerId, later)).items[0]).toMatchObject({
                state: 'COMPLETED',
                result: { success: true },
            });
            expect((await getInboxBatch(issuerId, aged)).items[0]).toMatchObject({
                state: 'COMPLETED',
                result: { success: false, error: { code: 'CONFLICT' } },
            });
            await expireReceipt(key);
            await runLateWorker();
            await expectCounts(1);
        } finally {
            vi.useRealTimers();
        }
    }, 30000);

    it("a job admitted between the winner's checkpoint and its receipt is covered by that receipt: it does not issue after the receipt expired", async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const now = freezeClock();
        const passed = gate();
        const deliver = gate();
        try {
            const aged = await admit(input, true);
            await setJobCreatedAt(aged, now - DAY);
            const start = batchStore.markBatchIssuanceStarted;
            vi.spyOn(batchStore, 'markBatchIssuanceStarted').mockImplementationOnce(
                async (...step) => {
                    await start(...step);
                    passed.open();
                    await deliver.opened;
                }
            );
            const working = processInboxQueueMessage(JSON.stringify({ itemId: `${aged}:0` }));
            await passed.opened;
            const later = await admit(input, true);
            // The checkpoint decided for what was admitted then: the first job only.
            expect(await decisionOf(key)).toEqual({
                winner: `${aged}:0`,
                decidedSeq: 1,
                admitted: 2,
            });
            deliver.open();
            await working;
            expect(await decisionOf(key)).toMatchObject({ decidedSeq: 2, admitted: 2 });
            await expectCounts(1);
            await expireReceipt(key);
            await runLateWorker();
            await expectCounts(1);
            expect((await getInboxBatch(issuerId, later)).items[0]).toMatchObject({
                state: 'COMPLETED',
                result: { success: false, error: { code: 'CONFLICT' } },
            });
        } finally {
            vi.useRealTimers();
        }
    }, 30000);

    it('a refusal that arrives while the winner of its request is delivering is held back: the call answers in progress and that delivery stands', async () => {
        const key = randomUUID();
        const replayKey = inboxItemReplayKey(issuerId, key);
        const input = await inputFor(issuer, key);
        const foreign = await inputFor(issuer, key, 'Another payload');
        const reached = gate();
        const decide = gate();
        const passed = gate();
        const deliver = gate();
        // Another payload holds the key: a worker claimed its batch item and reserved.
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [foreign] });
        await reserve(`${owner.batchId}:0`, 'foreign-worker');
        const close = batchStore.closeBatchRequest;
        vi.spyOn(batchStore, 'closeBatchRequest').mockImplementationOnce(async (...step) => {
            reached.open();
            await decide.opened;
            return close(...step);
        });
        const refused = issuer.clients.fullAuth.inbox.issue(input);
        await reached.opened; // The call found nothing of its own waiting and is about to refuse.
        expect(
            await batchReplayStore(`${owner.batchId}:0`, 'foreign-worker', replayKey).compareAndSet(
                '',
                JSON.stringify({
                    state: 'processing',
                    owner: 'foreign-worker',
                    requestHash: 'interrupted-worker',
                }),
                null,
                0
            )
        ).toBe(true); // The other payload let go of the key.
        const own = await admit(input, true);
        const start = batchStore.markBatchIssuanceStarted;
        vi.spyOn(batchStore, 'markBatchIssuanceStarted').mockImplementationOnce(async (...step) => {
            await start(...step);
            passed.open();
            await deliver.opened;
        });
        const working = processInboxQueueMessage(JSON.stringify({ itemId: `${own}:0` }));
        await passed.opened; // An item of the same request is past its checkpoint.
        decide.open();
        await expect(refused).rejects.toMatchObject({
            code: 'CONFLICT',
            message: expect.stringContaining('in progress'),
        });
        expect(await decisionOf(key)).toEqual({ winner: `${own}:0`, decidedSeq: 1, admitted: 1 });
        deliver.open();
        await working;
        expect(await issuedCount(input)).toBe(1);
        await expectCounts(1);
        expect((await getInboxBatch(issuerId, own)).items[0]).toMatchObject({
            state: 'COMPLETED',
            result: { success: true },
        });
    }, 30000);

    it('maintenance keeps the decision of a request while one of its jobs exists and deletes it after the last one is gone', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const now = freezeClock();
        // Completed more than 30 days ago: retention removes the job.
        const expire = async (batchId: string): Promise<void> => {
            await neogma.queryRunner.run(
                'MATCH (b:InboxBatch {id: $batchId}) SET b.completedAt = 0',
                { batchId }
            );
            await recoverInboxJobs();
        };
        try {
            const first = await admit(input, true);
            await setJobCreatedAt(first, now - DAY);
            const second = await admit(input, true);
            await expire(first);
            expect((await admissionJobs(key)).map(job => job.id)).toEqual([second]);
            expect(await decisionOf(key)).toMatchObject({ admitted: 2 });
            await expire(second);
            expect(await admissionJobs(key)).toEqual([]);
            expect(await decisionOf(key)).toBeUndefined();
        } finally {
            vi.useRealTimers();
        }
    });

    it("maintenance keeps a key's fence while a keyed single job under the key exists and deletes it after the last one is gone", async () => {
        const key = randomUUID();
        const first = await inputFor(issuer, key, 'First payload');
        const second = await inputFor(issuer, key, 'Second payload');
        const fenceOf = async (): Promise<number | undefined> => {
            const result = await neogma.queryRunner.run(
                'MATCH (k:InboxBatchKey {id: $id}) RETURN k.admitted AS admitted',
                { id: inboxItemReplayKey(issuerId, key) }
            );
            const row = result.records[0];
            return row ? Number(row.get('admitted')) : undefined;
        };
        const now = freezeClock();
        const expire = async (batchId: string): Promise<void> => {
            await neogma.queryRunner.run(
                'MATCH (b:InboxBatch {id: $batchId}) SET b.completedAt = 0',
                { batchId }
            );
            await recoverInboxJobs();
        };
        try {
            const older = await admit(first, true);
            await setJobCreatedAt(older, now - DAY);
            const newer = await admit(second, true);
            expect(await fenceOf()).toBe(2);
            await expire(older);
            expect(await fenceOf()).toBe(2);
            await expire(newer);
            expect(await fenceOf()).toBeUndefined();
        } finally {
            vi.useRealTimers();
        }
    });

    it('an admission that races the deletion of its request decision ends with the decision that numbered its job', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const first = await admit(input, true);
        // Retention removed the last job of the request; its decision is still stored.
        await neogma.queryRunner.run(
            'MATCH (b:InboxBatch {id: $first})-[:HAS_ITEM]->(i) DETACH DELETE i, b',
            { first }
        );
        expect(await decisionOf(key)).toMatchObject({ admitted: 1 });
        const written = gate();
        const commit = gate();
        const open = neogma.driver.session.bind(neogma.driver);
        let armed = true;
        vi.spyOn(neogma.driver, 'session').mockImplementation((...config) => {
            const session = open(...config);
            const write = session.executeWrite.bind(session);
            vi.spyOn(session, 'executeWrite').mockImplementation((work, options) =>
                write(async tx => {
                    const result = await work(tx);
                    if (armed) {
                        armed = false;
                        written.open(); // The job is created and numbered; nothing is committed.
                        await commit.opened;
                    }
                    return result;
                }, options)
            );
            return session;
        });
        const admission = admit(input, true);
        await written.opened;
        const cleaning = recoverInboxJobs();
        await blocked(1); // The deletion read "no job" and waits for the request lock.
        commit.open();
        const second = await admission;
        await cleaning;
        expect(await decisionOf(key)).toMatchObject({ admitted: 2 });
        const job = await neogma.queryRunner.run(
            'MATCH (b:InboxBatch {id: $second}) RETURN b.requestSeq AS seq',
            { second }
        );
        expect(Number(job.records[0]!.get('seq'))).toBe(2);
    }, 30000);

    it('a refusal cannot be written between the read and the write of a checkpoint: the request lock orders the two', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const atCheckpoint = gate();
        const go = gate();
        const deliver = gate();
        const own = await admit(input, true);
        const itemId = `${own}:0`;
        const start = batchStore.markBatchIssuanceStarted;
        vi.spyOn(batchStore, 'markBatchIssuanceStarted').mockImplementationOnce(async (...step) => {
            atCheckpoint.open();
            await go.opened;
            await start(...step);
            await deliver.opened; // Held right after its checkpoint.
        });
        const working = processInboxQueueMessage(JSON.stringify({ itemId }));
        await atCheckpoint.opened;
        // The item lock, held from outside: the checkpoint reads the decision under the request
        // lock and then waits here, between that read and its write.
        const session = neogma.driver.session();
        const holder = session.beginTransaction();
        await holder.run(
            'MATCH (i:InboxBatchItem {id: $itemId}) SET i.lock = coalesce(i.lock, 0) + 1',
            { itemId }
        );
        go.open();
        await blocked(1);
        const request = await neogma.queryRunner.run(
            `MATCH (b:InboxBatch {id: $own}) RETURN b.issuer AS issuer, b.requestId AS requestId,
             b.requestHash AS requestHash`,
            { own }
        );
        let landed = false;
        // The competing write: a call about to answer a mismatch for this request.
        const closing = batchStore
            .closeBatchRequest(
                {
                    issuer: String(request.records[0]!.get('issuer')),
                    requestId: String(request.records[0]!.get('requestId')),
                    requestHash: String(request.records[0]!.get('requestHash')),
                },
                true
            )
            .then(written => {
                landed = true;
                return written;
            });
        await blocked(2, () => landed);
        const between = landed;
        await holder.rollback();
        await session.close();
        // The worker stays right after its checkpoint until the refusal has been answered:
        // its completion cannot come first and turn that answer into a written refusal.
        const written = await closing;
        deliver.open();
        await working;
        expect(between).toBe(false); // It waited for the request lock instead of landing.
        expect(written).toBe(false); // Then it met a winner that is delivering.
        await expectCounts(1);
    }, 30000);

    it('the batch endpoint answers a reused requestId from its newest job when two are inside the lookup', async () => {
        const requestId = randomUUID();
        const batch = { requestId, items: [await inputFor(issuer, randomUUID())] };
        const now = freezeClock();
        try {
            const first = await issuer.clients.fullAuth.inbox.issueBatch(batch);
            await setJobCreatedAt(first.batchId, now - DAY); // On the boundary: not reused.
            const second = await issuer.clients.fullAuth.inbox.issueBatch(batch);
            expect(second.batchId).not.toBe(first.batchId);
            await setJobCreatedAt(first.batchId, now - DAY + 1); // Both inside the lookup now.
            expect((await issuer.clients.fullAuth.inbox.issueBatch(batch)).batchId).toBe(
                second.batchId
            );
            // Neither job was touched by the other's admission.
            for (const id of [first.batchId, second.batchId])
                expect((await getInboxBatch(issuerId, id)).items[0]?.state).toBe('QUEUED');
        } finally {
            vi.useRealTimers();
        }
    });

    it('a replayed or rejected keyed call admits nothing', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const substituted = await inputFor(issuer, key, 'Substituted');
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
        await processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
        const original = IssueInboxCredentialResponseValidator.parse(
            (await getInboxBatch(issuerId, owner.batchId)).items[0]!.result
        );
        // Admission is observable as a job node and as quota spent on the issuer.
        const admitted = async (): Promise<{ used: number; jobs: number }> => {
            const result = await neogma.queryRunner.run(
                `MATCH (q:InboxBatchIssuer {id: $issuer})
                 OPTIONAL MATCH (b:InboxBatch {issuer: $issuer})
                 RETURN q.used AS used, count(b) AS jobs`,
                { issuer: issuerId }
            );
            return {
                used: Number(result.records[0]!.get('used')),
                jobs: Number(result.records[0]!.get('jobs')),
            };
        };
        const before = await admitted();
        expect(before.used).toBeGreaterThan(0);
        expect(before.jobs).toBe(1);
        await expect(issuer.clients.fullAuth.inbox.issue(input)).resolves.toEqual(original);
        await expect(issuer.clients.fullAuth.inbox.issue(substituted)).rejects.toMatchObject({
            code: 'CONFLICT',
        });
        expect(await admitted()).toEqual(before);
    });
    it("an earlier keyed call's waiting item is settled when a later call replays the owner's receipt", async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const waiting = await admit(input); // The single route's admission job: QUEUED, never processed.
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
        await processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
        const original = IssueInboxCredentialResponseValidator.parse(
            (await getInboxBatch(issuerId, owner.batchId)).items[0]!.result
        );
        expect(await admittedStates(key, owner.batchId)).toEqual(['QUEUED']);
        await expect(issuer.clients.fullAuth.inbox.issue(input)).resolves.toEqual(original);
        expect.soft(await admittedStates(key, owner.batchId)).not.toContain('QUEUED');
        expect
            .soft((await getInboxBatch(issuerId, waiting)).items[0]?.result)
            .toMatchObject({ success: true, deduplicated: true, idempotencyKey: key });
        await expireReceipt(key);
        await runLateWorker();
        await expectCounts(1);
    });
    it('a waiting item is settled as rejected when its key now belongs to another payload', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const substituted = await inputFor(issuer, key, 'Substituted');
        const waiting = await admit(input); // QUEUED, never processed.
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [substituted] });
        await processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
        expect(await issuedCount(substituted)).toBe(1);
        await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject({
            code: 'CONFLICT',
        });
        // Recorded as a worker would have recorded the same rejection.
        expect.soft((await getInboxBatch(issuerId, waiting)).items[0]?.result).toMatchObject({
            success: false,
            error: { code: 'CONFLICT', reason: 'IDEMPOTENCY_MISMATCH' },
            idempotencyKey: key,
        });
        await expireReceipt(key);
        await runLateWorker();
        expect(await issuedCount(input)).toBe(0);
        await expectCounts(1);
    });
    it('a waiting item that holds another payload is not settled by a replayed success', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const other = await inputFor(issuer, key, 'Substituted');
        const waiting = await admit(other); // QUEUED under this key, with another payload.
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
        await processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
        const original = IssueInboxCredentialResponseValidator.parse(
            (await getInboxBatch(issuerId, owner.batchId)).items[0]!.result
        );
        await expect(issuer.clients.fullAuth.inbox.issue(input)).resolves.toEqual(original);
        // The replayed receipt answers this caller's payload; the waiting item holds another.
        expect(await admittedStates(key, owner.batchId)).toEqual(['QUEUED']);
        // Its own worker meets the record and records the rejection; nothing is issued.
        await runLateWorker();
        expect((await getInboxBatch(issuerId, waiting)).items[0]?.result).toMatchObject({
            success: false,
            error: { code: 'CONFLICT', reason: 'IDEMPOTENCY_MISMATCH' },
        });
        expect(await issuedCount(other)).toBe(0);
        await expectCounts(1);
    });
    it('a waiting item stays queued while a same-payload owner is in progress and is settled once its receipt replays', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        let entered!: () => void;
        let release!: () => void;
        const ready = new Promise<void>(resolve => {
            entered = resolve;
        });
        const resumed = new Promise<void>(resolve => {
            release = resolve;
        });
        const original = inboxHelpers.issueToInbox;
        vi.spyOn(inboxHelpers, 'issueToInbox').mockImplementationOnce(async (...args) => {
            const result = await original(...args);
            entered();
            await resumed; // Delivery committed; the replay receipt is not committed yet.
            return result;
        });
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
        const processing = processInboxQueueMessage(
            JSON.stringify({ itemId: `${owner.batchId}:0` })
        );
        try {
            await ready;
            await admit(input);
            await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject({
                code: 'CONFLICT',
                message: expect.stringContaining('Issuance is in progress'),
            });
            // The owner's outcome is not known yet, so the waiting item must not be settled.
            expect(await admittedStates(key, owner.batchId)).toEqual(['QUEUED']);
        } finally {
            release();
            await processing;
        }
        const receipt = IssueInboxCredentialResponseValidator.parse(
            (await getInboxBatch(issuerId, owner.batchId)).items[0]!.result
        );
        await expect(issuer.clients.fullAuth.inbox.issue(input)).resolves.toEqual(receipt);
        expect.soft(await admittedStates(key, owner.batchId)).not.toContain('QUEUED');
        await expireReceipt(key);
        await runLateWorker();
        await expectCounts(1);
    }, 30000);
    it('a different payload under a key whose first call is still queued is refused as an idempotency mismatch, not as a requestId conflict', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const substituted = await inputFor(issuer, key, 'Substituted');
        const waiting = await admit(input); // QUEUED, never processed: no replay record yet.
        expect(await readBatchReplay(inboxItemReplayKey(issuerId, key))).toBeNull();
        const refused = issuer.clients.fullAuth.inbox.issue(substituted);
        await expect(refused).rejects.toMatchObject({
            code: 'CONFLICT',
            reason: 'IDEMPOTENCY_MISMATCH',
            message: 'This idempotency key was used for a different issuance.',
        });
        // The caller sent an idempotencyKey and never a requestId.
        await expect(refused).rejects.toMatchObject({
            message: expect.not.stringContaining('requestId'),
        });
        // That call issued neither payload and left the first call's item to its own worker.
        await expectCounts(0);
        expect(await admittedStates(key, '')).toEqual(['QUEUED']);
        await runLateWorker();
        expect((await getInboxBatch(issuerId, waiting)).items[0]?.result).toMatchObject({
            success: true,
        });
        expect(await issuedCount(input)).toBe(1);
        expect(await issuedCount(substituted)).toBe(0);
        await expectCounts(1);
    });
    // Time passes past every persisted schedule: what is QUEUED is due for the dispatcher.
    const everythingDue = async (): Promise<void> => {
        await neogma.queryRunner.run(
            `MATCH (i:InboxBatchItem) WHERE i.state = 'QUEUED' SET i.dispatchAt = 0`
        );
    };

    it('a single call admitted while a batch item holds its key, left queued past the batch receipt expiry, does not issue when dispatched', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const delivered = gate();
        const receipt = gate();
        const original = inboxHelpers.issueToInbox;
        vi.spyOn(inboxHelpers, 'issueToInbox').mockImplementationOnce(async (...args) => {
            const result = await original(...args);
            delivered.open();
            await receipt.opened; // The batch has delivered; its receipt is not stored yet.
            return result;
        });
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
        let processing: Promise<void> | undefined;
        // The single call reads no record for its key; only then does the batch item reserve
        // the key and deliver, before the call admits its job.
        const read = batchStore.readBatchReplay;
        vi.spyOn(batchStore, 'readBatchReplay')
            .mockImplementationOnce(async replayKey => {
                const before = await read(replayKey);
                processing = processInboxQueueMessage(
                    JSON.stringify({ itemId: `${owner.batchId}:0` })
                );
                await delivered.opened;
                return before;
            })
            .mockImplementation(read);
        try {
            await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject({
                code: 'CONFLICT',
            });
            expect(await admissionJobs(key)).toMatchObject([{ state: 'QUEUED' }]);
        } finally {
            receipt.open();
            await processing;
        }
        expect((await getInboxBatch(issuerId, owner.batchId)).items[0]?.result?.success).toBe(true);
        await expectCounts(1);

        await expireReceipt(key);
        await everythingDue();
        await runLateWorker();

        await expectCounts(1);
        expect(await admissionJobs(key)).toMatchObject([{ state: 'COMPLETED' }]);
    }, 30000);

    it('an aged queued attempt of one payload does not issue after a later call under the same key with another payload succeeded and that receipt expired', async () => {
        const key = randomUUID();
        const first = await inputFor(issuer, key, 'First payload');
        const second = await inputFor(issuer, key, 'Second payload');
        const now = freezeClock();
        try {
            const aged = await admit(first, true); // Admitted, told to retry; never processed.
            await setJobCreatedAt(aged, now - DAY); // Outside the admission lookup.
            const later = await issuer.clients.fullAuth.inbox.issue(second);
            expect(later.status).toBe('ISSUED');
            await expectCounts(1);

            await expireReceipt(key);
            await everythingDue();
            await runLateWorker();

            await expectCounts(1);
            expect(await issuedCount(first)).toBe(0);
            expect(await issuedCount(second)).toBe(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('a batch success that commits while a keyed single admission under its key is still open fences that attempt: it does not issue after the receipt expired', async () => {
        const key = randomUUID();
        const batched = await inputFor(issuer, key, 'Batch payload');
        const single = await inputFor(issuer, key, 'Single payload');
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [batched] });
        const written = gate();
        const commit = gate();
        const open = neogma.driver.session.bind(neogma.driver);
        let armed = true;
        vi.spyOn(neogma.driver, 'session').mockImplementation((...config) => {
            const session = open(...config);
            const write = session.executeWrite.bind(session);
            vi.spyOn(session, 'executeWrite').mockImplementation((work, options) =>
                write(async tx => {
                    const result = await work(tx);
                    if (armed) {
                        armed = false;
                        written.open(); // The single job is created and numbered; not committed.
                        await commit.opened;
                    }
                    return result;
                }, options)
            );
            return session;
        });
        const admission = admit(single, true); // Its call stops before reading the key again.
        await written.opened;
        let processed = false;
        const processing = processInboxQueueMessage(
            JSON.stringify({ itemId: `${owner.batchId}:0` })
        ).then(() => {
            processed = true;
        });
        // The batch item either waits for the open admission or has finished.
        await blocked(1, () => processed);
        commit.open();
        await admission;
        await processing;
        expect((await getInboxBatch(issuerId, owner.batchId)).items[0]?.result?.success).toBe(true);
        await expectCounts(1);

        await expireReceipt(key);
        await everythingDue();
        await runLateWorker();

        await expectCounts(1);
        expect(await issuedCount(single)).toBe(0);
    }, 30000);

    it('a single admission whose key a batch receipt write has just read waits for that receipt, then replays it: nothing issues after the receipt expired', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const delivered = gate();
        const toReceipt = gate();
        const written = gate();
        const commit = gate();
        const original = inboxHelpers.issueToInbox;
        vi.spyOn(inboxHelpers, 'issueToInbox').mockImplementationOnce(async (...args) => {
            const result = await original(...args);
            delivered.open();
            await toReceipt.opened; // Delivered; the receipt write has not started.
            return result;
        });
        // Holds the next write transaction open after its work: the batch's receipt write.
        const open = neogma.driver.session.bind(neogma.driver);
        let armed = false;
        vi.spyOn(neogma.driver, 'session').mockImplementation((...config) => {
            const session = open(...config);
            const write = session.executeWrite.bind(session);
            vi.spyOn(session, 'executeWrite').mockImplementation((work, options) =>
                write(async tx => {
                    const result = await work(tx);
                    if (armed) {
                        armed = false;
                        written.open(); // The receipt is written; nothing is committed.
                        await commit.opened;
                    }
                    return result;
                }, options)
            );
            return session;
        });
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
        let processing: Promise<void> | undefined;
        // The single call reads no record; the batch then delivers and writes its receipt,
        // which reads the key before the call's admission creates it.
        const read = batchStore.readBatchReplay;
        vi.spyOn(batchStore, 'readBatchReplay')
            .mockImplementationOnce(async replayKey => {
                const before = await read(replayKey);
                processing = processInboxQueueMessage(
                    JSON.stringify({ itemId: `${owner.batchId}:0` })
                );
                await delivered.opened;
                armed = true;
                toReceipt.open();
                await written.opened;
                return before;
            })
            .mockImplementation(read);
        let call: Promise<unknown> | undefined;
        try {
            call = issuer.clients.fullAuth.inbox.issue(input);
            await written.opened;
            // The admission waits for the open receipt write: the key's uniqueness constraint
            // orders the receipt's read of the key before the admission's creation of it.
            await blocked(1);
        } finally {
            commit.open();
            await processing;
        }
        const batchResult = (await getInboxBatch(issuerId, owner.batchId)).items[0]?.result;
        expect(batchResult?.success).toBe(true);
        await expect(call).resolves.toEqual(
            IssueInboxCredentialResponseValidator.parse(batchResult)
        );
        expect(await admissionJobs(key)).toMatchObject([{ state: 'COMPLETED' }]);
        await expectCounts(1);

        await expireReceipt(key);
        await everythingDue();
        await runLateWorker();

        await expectCounts(1);
    }, 30000);

    it('a batch stored before keyed single calls existed, whose requestId starts with inbox.issue:, issues every one of its items', async () => {
        const profile = await getProfileByProfileId(issuerId);
        if (!profile) throw new Error('Missing issuer');
        const items = [
            await inputFor(issuer, randomUUID(), 'Legacy item one'),
            await inputFor(issuer, randomUUID(), 'Legacy item two'),
        ];
        // What the batch route accepts: no keyed-call fields.
        const legacy = await submitInboxBatch(
            profile,
            { requestId: 'inbox.issue:legacy-client-batch', items },
            {
                domain: 'localhost%3A3000',
                user: {
                    did: issuer.learnCard.id.did(),
                    isChallengeValid: true,
                    scope: AUTH_GRANT_FULL_ACCESS_SCOPE,
                },
            }
        );

        // Stored as main stores a job: no persisted operation, whatever its requestId says.
        await neogma.queryRunner.run(
            'MATCH (b:InboxBatch {id: $id}) REMOVE b.operation, b.requestSeq, b.keySeq',
            { id: legacy.batchId }
        );

        for (const index of [0, 1]) {
            await processInboxQueueMessage(
                JSON.stringify({ itemId: `${legacy.batchId}:${index}` })
            );
        }

        const status = await getInboxBatch(issuerId, legacy.batchId);
        expect(status.items.map(item => item.result?.success)).toEqual([true, true]);
        await expectCounts(2);
    });

    // The issuer's client as a request from this tenant and domain would build it.
    const issuerIn = (context: { tenant?: string; domain?: string }) =>
        appRouter.createCaller({
            domain: context.domain ?? 'localhost%3A3000',
            ...(context.tenant
                ? { tenant: { id: context.tenant, emailBranding: {}, resolvedVia: 'header' } }
                : {}),
            user: {
                did: issuer.learnCard.id.did(),
                isChallengeValid: true,
                scope: AUTH_GRANT_FULL_ACCESS_SCOPE,
            },
        } as Parameters<typeof appRouter.createCaller>[0]);
    const MISMATCH = 'This idempotency key was used for a different issuance.';
    it('a keyed retry with the same key and body from another tenant or domain is refused once the receipt is stored: the original receipt is not replayed there', async () => {
        const input = await inputFor(issuer, randomUUID());
        const first = await issuerIn({ tenant: 'tenant-a' }).inbox.issue(input);
        expect(first.status).toBe('ISSUED');
        for (const context of [
            { tenant: 'tenant-b' },
            {},
            { tenant: 'tenant-a', domain: 'other.example.com' },
        ]) {
            await expect(issuerIn(context).inbox.issue(input)).rejects.toMatchObject({
                code: 'CONFLICT',
                message: MISMATCH,
            });
        }
        expect(await issuerIn({ tenant: 'tenant-a' }).inbox.issue(input)).toEqual(first);
        await expectCounts(1);
    });
    it('a keyed retry from another tenant while the first call is delivering is refused as a different issuance, not answered in progress', async () => {
        const input = await inputFor(issuer, randomUUID());
        const delivering = gate();
        const resume = gate();
        const original = inboxHelpers.issueToInbox;
        vi.spyOn(inboxHelpers, 'issueToInbox').mockImplementationOnce(async (...args) => {
            delivering.open();
            await resume.opened; // The first call holds the key, before its delivery.
            return original(...args);
        });
        const first = issuerIn({ tenant: 'tenant-a' }).inbox.issue(input);
        let issued: Awaited<typeof first> | undefined;
        try {
            await delivering.opened;
            await expect(issuerIn({ tenant: 'tenant-b' }).inbox.issue(input)).rejects.toMatchObject(
                { code: 'CONFLICT', message: MISMATCH }
            );
        } finally {
            resume.open();
            issued = await first;
        }
        expect(issued.status).toBe('ISSUED');
        await expect(issuerIn({ tenant: 'tenant-b' }).inbox.issue(input)).rejects.toMatchObject({
            code: 'CONFLICT',
            message: MISMATCH,
        });
        await runLateWorker();
        await expectCounts(1);
    }, 30000);
    it('across endpoints the key is bound to the tenant and domain of its first use: a batch item from tenant A refuses a keyed call and a batch item from tenant B, while processing and after its receipt', async () => {
        const input = await inputFor(issuer, randomUUID());
        const delivering = gate();
        const resume = gate();
        const original = inboxHelpers.issueToInbox;
        vi.spyOn(inboxHelpers, 'issueToInbox').mockImplementationOnce(async (...args) => {
            delivering.open();
            await resume.opened;
            return original(...args);
        });
        const owner = await issuerIn({ tenant: 'tenant-a' }).inbox.issueBatch({ items: [input] });
        const processing = processInboxQueueMessage(
            JSON.stringify({ itemId: `${owner.batchId}:0` })
        );
        try {
            await delivering.opened;
            await expect(issuerIn({ tenant: 'tenant-b' }).inbox.issue(input)).rejects.toMatchObject(
                { code: 'CONFLICT', message: MISMATCH }
            );
        } finally {
            resume.open();
            await processing;
        }
        const receipt = (await getInboxBatch(issuerId, owner.batchId)).items[0]?.result;
        expect(receipt).toMatchObject({ success: true });
        await expect(issuerIn({ tenant: 'tenant-b' }).inbox.issue(input)).rejects.toMatchObject({
            code: 'CONFLICT',
            message: MISMATCH,
        });
        const other = await issuerIn({ tenant: 'tenant-b' }).inbox.issueBatch({ items: [input] });
        await processInboxQueueMessage(JSON.stringify({ itemId: `${other.batchId}:0` }));
        expect((await getInboxBatch(issuerId, other.batchId)).items[0]?.result).toMatchObject({
            success: false,
            error: { reason: 'IDEMPOTENCY_MISMATCH' },
        });
        // The context of its first use still replays, on either endpoint.
        expect(await issuerIn({ tenant: 'tenant-a' }).inbox.issue(input)).toMatchObject({
            issuanceId: (receipt as { issuanceId: string }).issuanceId,
        });
        await runLateWorker();
        await expectCounts(1);
    }, 30000);
    // A replay record as main writes it: the item's body fingerprint only, no context.
    const rewriteAsLegacyRecord = async (key: string, input: IssueInboxCredentialType) => {
        const replayKey = inboxItemReplayKey(issuerId, key);
        const current = JSON.parse((await readBatchReplay(replayKey)) ?? 'null');
        if (!current) throw new Error('Expected a replay record');
        const { hashScope: _scope, ...legacy } = current;
        const value = await encryptInboxCredential(
            JSON.stringify({ ...legacy, requestHash: inboxItemRequestHash(input) })
        );
        await neogma.queryRunner.run('MATCH (r:InboxBatchReplay {id: $id}) SET r.value = $value', {
            id: replayKey,
            value,
        });
    };
    it('a receipt stored before replay records named their context still replays to a batch retry as before; a keyed call that cannot confirm its context is told the outcome is unconfirmed, to retry the same key, and is not replayed', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
        await processInboxQueueMessage(JSON.stringify({ itemId: `${owner.batchId}:0` }));
        const receipt = (await getInboxBatch(issuerId, owner.batchId)).items[0]?.result;
        expect(receipt).toMatchObject({ success: true });
        await rewriteAsLegacyRecord(key, input);
        // The job is complete and its payload removed: the record's context is not known.
        const retry = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
        await processInboxQueueMessage(JSON.stringify({ itemId: `${retry.batchId}:0` }));
        expect((await getInboxBatch(issuerId, retry.batchId)).items[0]?.result).toMatchObject({
            success: true,
            deduplicated: true,
            issuanceId: (receipt as { issuanceId: string }).issuanceId,
        });
        // Not "a different issuance": that would invite a new key, and a second delivery.
        await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject({
            code: 'CONFLICT',
            message: expect.stringMatching(/outcome is unconfirmed\. Retry this same key/),
        });
        // A different body under the key is still a different issuance.
        await expect(
            issuer.clients.fullAuth.inbox.issue(await inputFor(issuer, key, 'Changed'))
        ).rejects.toMatchObject({ code: 'CONFLICT', message: MISMATCH });
        await runLateWorker();
        await expectCounts(1);
    });
    it('a processing marker stored before replay records named their context, whose job no longer holds its payload, tells a keyed retry of the same body to retry the same key, not that it is a different issuance', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const delivering = gate();
        const resume = gate();
        const original = inboxHelpers.issueToInbox;
        vi.spyOn(inboxHelpers, 'issueToInbox').mockImplementationOnce(async (...args) => {
            delivering.open();
            await resume.opened;
            return original(...args);
        });
        const owner = await issuer.clients.fullAuth.inbox.issueBatch({ items: [input] });
        const processing = processInboxQueueMessage(
            JSON.stringify({ itemId: `${owner.batchId}:0` })
        );
        try {
            await delivering.opened;
            await rewriteAsLegacyRecord(key, input);
            // As a finished job keeps it (e.g. an uncertain item ended NEEDS_RECONCILIATION).
            await neogma.queryRunner.run('MATCH (b:InboxBatch {id: $id}) REMOVE b.payload', {
                id: owner.batchId,
            });
            await expect(issuer.clients.fullAuth.inbox.issue(input)).rejects.toMatchObject({
                code: 'CONFLICT',
                message: expect.stringMatching(/^Issuance is in progress/),
            });
        } finally {
            resume.open();
            await processing;
        }
        await runLateWorker();
        await expectCounts(1);
    }, 30000);
    it("a processing marker stored before replay records named their context is read in its job's context: another tenant is refused, the same context waits", async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        const delivering = gate();
        const resume = gate();
        const original = inboxHelpers.issueToInbox;
        vi.spyOn(inboxHelpers, 'issueToInbox').mockImplementationOnce(async (...args) => {
            delivering.open();
            await resume.opened;
            return original(...args);
        });
        const owner = await issuerIn({ tenant: 'tenant-a' }).inbox.issueBatch({ items: [input] });
        const processing = processInboxQueueMessage(
            JSON.stringify({ itemId: `${owner.batchId}:0` })
        );
        try {
            await delivering.opened;
            await rewriteAsLegacyRecord(key, input);
            await expect(issuerIn({ tenant: 'tenant-b' }).inbox.issue(input)).rejects.toMatchObject(
                { code: 'CONFLICT', message: MISMATCH }
            );
            await expect(issuerIn({ tenant: 'tenant-a' }).inbox.issue(input)).rejects.toMatchObject(
                {
                    code: 'CONFLICT',
                    message: expect.stringMatching(/^Issuance is in progress/),
                }
            );
        } finally {
            resume.open();
            await processing;
        }
        await runLateWorker();
        await expectCounts(1);
    }, 30000);

    const batchCount = async (): Promise<number> => {
        const result = await neogma.queryRunner.run(
            'MATCH (b:InboxBatch) RETURN count(b) AS total'
        );
        return Number(result.records[0]!.get('total'));
    };
    it('the batch endpoint still answers a reused requestId with its own message', async () => {
        const requestId = randomUUID();
        await issuer.clients.fullAuth.inbox.issueBatch({
            requestId,
            items: [await inputFor(issuer, randomUUID())],
        });
        // A batch caller did send this requestId, so the answer names it.
        await expect(
            issuer.clients.fullAuth.inbox.issueBatch({
                requestId,
                items: [await inputFor(issuer, randomUUID(), 'Substituted')],
            })
        ).rejects.toMatchObject({
            code: 'CONFLICT',
            message: 'requestId was used for a different batch.',
        });
        expect(await batchCount()).toBe(1);
    });
    it('a batch requestId that starts with inbox.issue: is accepted as before, its retry answers the same job, and a keyed call under the same key is not refused by it', async () => {
        const key = randomUUID();
        const input = await inputFor(issuer, key);
        // The admission id a keyed inbox.issue call derives for this key, sent by a batch caller.
        const requestId = `inbox.issue:${fingerprint(key)}`;
        const first = await issuer.clients.fullAuth.inbox.issueBatch({ requestId, items: [input] });
        expect(first.status).toBe('QUEUED');
        const retried = await issuer.clients.fullAuth.inbox.issueBatch({
            requestId,
            items: [input],
        });
        expect(retried.batchId).toBe(first.batchId);
        // A keyed call under the same key is a request of its own: it is not answered with the
        // batch's request id, and it delivers once together with that batch.
        const single = await issuer.clients.fullAuth.inbox.issue(input);
        expect(single.status).toBe('ISSUED');
        await processInboxQueueMessage(JSON.stringify({ itemId: `${first.batchId}:0` }));
        expect((await getInboxBatch(issuerId, first.batchId)).items[0]?.result).toMatchObject({
            success: true,
            issuanceId: single.issuanceId,
            deduplicated: true,
        });
        expect(
            (await issuer.clients.fullAuth.inbox.issueBatch({ requestId, items: [input] })).batchId
        ).toBe(first.batchId);
        await expectCounts(1);
    });
    it('a batch stored with an inbox.issue: requestId before this change is answered on retry with that same job', async () => {
        const items = [
            await inputFor(issuer, randomUUID(), 'Legacy item one'),
            await inputFor(issuer, randomUUID(), 'Legacy item two'),
        ];
        const requestId = 'inbox.issue:legacy-client-batch';
        const profile = await getProfileByProfileId(issuerId);
        if (!profile) throw new Error('Missing issuer');
        // Admitted as main admits it, then stored as main stores it: no persisted operation.
        const legacy = await submitInboxBatch(
            profile,
            { requestId, items },
            {
                domain: 'localhost%3A3000',
                user: {
                    did: issuer.learnCard.id.did(),
                    isChallengeValid: true,
                    scope: AUTH_GRANT_FULL_ACCESS_SCOPE,
                },
            }
        );
        await neogma.queryRunner.run(
            'MATCH (b:InboxBatch {id: $id}) REMOVE b.operation, b.requestSeq, b.keySeq',
            { id: legacy.batchId }
        );
        const retried = await issuer.clients.fullAuth.inbox.issueBatch({ requestId, items });
        expect(retried.batchId).toBe(legacy.batchId);
        expect(await batchCount()).toBe(1);
        await expectCounts(0);
    });
    it('an ordinary batch requestId is still accepted', async () => {
        for (const requestId of [randomUUID(), `orders:inbox.issue:${randomUUID()}`]) {
            const receipt = await issuer.clients.fullAuth.inbox.issueBatch({
                requestId,
                items: [await inputFor(issuer, randomUUID())],
            });
            expect(receipt.status).toBe('QUEUED');
        }
        expect(await batchCount()).toBe(2);
    });
});
