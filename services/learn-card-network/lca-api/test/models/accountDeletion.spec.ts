import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
    finishServerDeletion,
    markFirebaseDeletionGeneration,
    withAccountLifecycleLock,
} from '../../src/helpers/accountDeletion.helpers';
import { runAccountDeletionRetry } from '../../src/jobs/accountDeletionRetry';
import { e2eAdminAuth } from '../../src/helpers/firebaseAdminAuth.helpers';
import {
    claimDeletionReceipt,
    completeDeletionReceipt,
    deletionReceiptId,
    hasPendingAccountDeletion,
    hasStalledDeletionReceipts,
    readDeletionReceipt,
    renewDeletionReceipt,
} from '../../src/models/AccountDeletion';

describe('account lifecycle checkpoint', () => {
    it('serializes account operations without blocking independent accounts', async () => {
        const did = `did:key:${randomUUID()}`;
        const provider = { type: 'firebase' as const, id: randomUUID() };
        const other = { type: 'firebase' as const, id: randomUUID() };
        await withAccountLifecycleLock(provider, did, async lock => {
            await lock.assertHeld();
            await expect(
                withAccountLifecycleLock(provider, did, async () => 'done')
            ).rejects.toMatchObject({ code: 'CONFLICT' });
            await expect(
                withAccountLifecycleLock(other, did, async () => 'done')
            ).rejects.toMatchObject({ code: 'CONFLICT' });
            await expect(
                withAccountLifecycleLock(other, `did:key:${randomUUID()}`, async () => 'done')
            ).resolves.toBe('done');
            await lock.assertHeld();
        });
        await expect(withAccountLifecycleLock(provider, did, async () => 'done')).resolves.toBe(
            'done'
        );
    });

    it('locks both providers for a normal account link and deduplicates identical mappings', async () => {
        const did = `did:key:${randomUUID()}`;
        const first = { type: 'firebase' as const, id: randomUUID() };
        const second = { type: 'firebase' as const, id: randomUUID() };
        await withAccountLifecycleLock([first, second, first], did, async lock => {
            await lock.assertHeld();
            await expect(
                withAccountLifecycleLock(second, `did:key:${randomUUID()}`, async () => 'done')
            ).rejects.toMatchObject({ code: 'CONFLICT' });
        });
        await expect(
            withAccountLifecycleLock([second, first], did, async () => 'done')
        ).resolves.toBe('done');
    });

    it('requires fresh authorization rather than completing an ambiguous historical receipt', async () => {
        const did = `did:key:${randomUUID()}`;
        const provider = { type: 'firebase' as const, id: randomUUID() };
        const id = deletionReceiptId('test', did, randomUUID());
        const startedAt = new Date();
        const pending = {
            startedAt,
            provider,
            account: { primaryDid: did, authProviders: [provider], linkedDids: [] },
        };
        e2eAdminAuth.setUser({ uid: provider.id, email: 'fixture@example.org' });
        try {
            expect(await claimDeletionReceipt(id, pending)).toBe(true);
            expect(await finishServerDeletion(id, pending)).toEqual({
                success: false,
                firebaseUserDeleted: false,
                requiresReauthorization: true,
            });
            expect(e2eAdminAuth.peek(provider.id)).toBeDefined();
            expect(await hasPendingAccountDeletion(provider, did)).toBe(false);
            expect(await readDeletionReceipt(id)).toMatchObject({
                outcome: { success: false, firebaseUserDeleted: false },
            });
            // An ordinary claim cannot restart a terminal receipt. The route sets the
            // restart flag only after verifying a fresh provider session and DID.
            expect(await claimDeletionReceipt(id, pending)).toBe(false);
            expect(await claimDeletionReceipt(id, pending, undefined, undefined, true)).toBe(true);
            expect(await hasPendingAccountDeletion(provider, did)).toBe(true);
            expect(await claimDeletionReceipt(id, pending, undefined, undefined, true)).toBe(false);
            await completeDeletionReceipt(id, startedAt, {
                success: false,
                firebaseUserDeleted: false,
            });
        } finally {
            await e2eAdminAuth.auth.deleteUser(provider.id);
        }
    });

    it('completes an expired authorized receipt through the scheduled retry', async () => {
        const did = `did:key:${randomUUID()}`;
        const provider = { type: 'firebase' as const, id: randomUUID() };
        const id = deletionReceiptId('test', did, randomUUID());
        e2eAdminAuth.setUser({ uid: provider.id, email: 'fixture@example.org' });
        const generation = await markFirebaseDeletionGeneration(provider.id);
        const pending = {
            startedAt: new Date(Date.now() - 120_000),
            provider,
            account: { primaryDid: did, authProviders: [provider], linkedDids: [] },
            firebaseGeneration: generation,
        };
        expect(await claimDeletionReceipt(id, pending)).toBe(true);
        await runAccountDeletionRetry();
        expect(await readDeletionReceipt(id)).toMatchObject({
            outcome: { success: true, firebaseUserDeleted: true },
        });
        expect(await hasPendingAccountDeletion(provider, did)).toBe(false);
    });

    it('tracks durable deletion age across lease renewal and clears it on completion', async () => {
        const did = `did:key:${randomUUID()}`;
        const provider = { type: 'firebase' as const, id: randomUUID() };
        const id = deletionReceiptId('test', did, randomUUID());
        const startedAt = new Date(Date.now() - 50 * 60_000);
        const renewedAt = new Date();
        const cutoff = new Date(Date.now() - 30 * 60_000);
        expect(
            await claimDeletionReceipt(id, {
                startedAt,
                provider,
                account: { primaryDid: did, authProviders: [provider], linkedDids: [] },
            })
        ).toBe(true);
        expect(await renewDeletionReceipt(id, startedAt, renewedAt)).toBe(true);
        expect(await readDeletionReceipt(id)).toMatchObject({
            pending: { authorizedAt: startedAt, startedAt: renewedAt },
        });
        expect(await hasStalledDeletionReceipts(cutoff)).toBe(true);
        await completeDeletionReceipt(id, renewedAt, {
            success: true,
            firebaseUserDeleted: true,
        });
        expect(await hasStalledDeletionReceipts(cutoff)).toBe(false);
    });

    it('tracks a pending deletion by provider and signing identity until completion', async () => {
        const did = `did:key:${randomUUID()}`;
        const provider = { type: 'firebase' as const, id: randomUUID() };
        const other = { type: 'firebase' as const, id: randomUUID() };
        const id = deletionReceiptId('test', did, randomUUID());
        const startedAt = new Date();
        expect(await hasPendingAccountDeletion(provider, did)).toBe(false);
        expect(
            await claimDeletionReceipt(id, {
                startedAt,
                provider,
                account: { primaryDid: did, authProviders: [provider], linkedDids: [] },
            })
        ).toBe(true);
        expect(await hasPendingAccountDeletion(provider, did)).toBe(true);
        expect(await hasPendingAccountDeletion(other, did)).toBe(true);
        expect(await hasPendingAccountDeletion(other, 'did:key:unrelated')).toBe(false);
        expect(
            (
                await completeDeletionReceipt(id, startedAt, {
                    success: true,
                    firebaseUserDeleted: true,
                })
            ).matchedCount
        ).toBe(1);
        expect(await hasPendingAccountDeletion(provider, did)).toBe(false);
    });
});
