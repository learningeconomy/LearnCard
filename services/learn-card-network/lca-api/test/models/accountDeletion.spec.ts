import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { withAccountLifecycleLock } from '../../src/helpers/accountDeletion.helpers';
import {
    claimDeletionReceipt,
    completeDeletionReceipt,
    deletionReceiptId,
    hasPendingAccountDeletion,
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
