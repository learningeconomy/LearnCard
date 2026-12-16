import { describe, expect, it, vi } from 'vitest';
import { ownsClrSubject, type ClrIdentityWallet } from './clrLearnerIdentity';

const learnerKey = 'did:key:zLearner';
const profile = 'did:web:pr-123.preview.learncard.ai:brain:users:alice';
const wallet = (id = profile, controller: string | string[] = learnerKey): ClrIdentityWallet => ({
    id: { did: () => learnerKey },
    invoke: { resolveDid: vi.fn().mockResolvedValue({ id, controller }) },
});

describe('CLR profile ownership', () => {
    it.each([
        'did:web:example.com:users:alice',
        'did:web:localhost%3A4000:users:alice',
        'did:web:localhost:4000:users:alice',
        'did:web:pr-123.preview.learncard.ai:brain:v2:users:alice',
    ])('recognizes the exact user profile %s', async did => {
        await expect(ownsClrSubject(wallet(), did, did)).resolves.toBe(true);
    });

    it.each([
        'did:web:preview.example:brain',
        'did:web:preview.example:brain:app:alice',
        'did:web:preview.example:brain:manager:alice',
        'did:web:preview.example:app:alice:users:alice',
        'did:web:preview.example:users:alice:users:alice',
        'did:web:preview.example:brain:users:alice:child',
        'did:web:preview.example:brain:users:',
        'did:web:preview.example:brain:users:..',
        'did:web:preview.example::brain:users:alice',
        'did:web:preview.example:..:users:alice',
        'did:web:preview.example/brain:users:alice',
        'did:web:preview.example@other.example:brain:users:alice',
        'did:web:preview.example:brain:users:alice#key',
        'did:web:preview.example:brain:users:alice?query=1',
    ])('rejects malformed or non-user identity %s even when the subject matches', async did => {
        await expect(ownsClrSubject(wallet(), did, did)).resolves.toBe(false);
        await expect(ownsClrSubject(wallet(did), did, learnerKey)).resolves.toBe(false);
    });

    it('requires the exact learner key when the document lists several controllers', async () => {
        const controllers = ['did:key:zOther', learnerKey];
        await expect(
            ownsClrSubject(wallet(profile, controllers), profile, learnerKey)
        ).resolves.toBe(true);
        await expect(
            ownsClrSubject(wallet(profile, ['did:key:zOther']), profile, learnerKey)
        ).resolves.toBe(false);
    });

    it('does not identify users by handle alone across services', async () => {
        const otherService = 'did:web:pr-123.preview.learncard.ai:other:users:alice';
        await expect(ownsClrSubject(wallet(), profile, otherService)).resolves.toBe(false);
        await expect(ownsClrSubject(wallet(otherService), profile, learnerKey)).resolves.toBe(
            false
        );
    });
});
