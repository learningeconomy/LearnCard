import { describe, expect, it, vi } from 'vitest';
import {
    getProfileFieldGeneration,
    getProfileFieldGenerationForUri,
} from '../profileFieldGeneration';

describe('profile field generations', () => {
    it('keeps legacy markers stable without revealing their private storage URI', async () => {
        const source = 'private:holder-secret';
        const older = await getProfileFieldGeneration(source, '2026-01-01T00:00:00Z');
        const newer = await getProfileFieldGeneration(source, '2026-02-01T00:00:00Z');
        expect(older).toMatch(/^2026-01-01T00:00:00\.000Z:[0-9a-f]{64}$/);
        expect(older).not.toContain(source);
        expect(older < newer).toBe(true);
        expect(await getProfileFieldGeneration(source, '2026-01-01T00:00:00Z')).toBe(older);
        expect(await getProfileFieldGeneration('another-source', '2026-01-01T00:00:00Z')).not.toBe(
            older
        );
    });

    it('orders new revisions independent of clocks and keeps legacy generations readable', async () => {
        const legacy = await getProfileFieldGeneration('legacy', '2099-01-01T00:00:00Z');
        const first = await getProfileFieldGeneration('first', '2026-02-01T00:00:00Z', 1);
        const later = await getProfileFieldGeneration('later', '2026-01-01T00:00:00Z', 2);
        expect(first > legacy).toBe(true);
        expect(later > first).toBe(true);
        expect(later).toMatch(/^r:0{15}2:[a-f0-9]{64}$/);
        expect(await getProfileFieldGeneration('later', '2099-01-01T00:00:00Z', 2)).toBe(later);
    });

    it('recovers the reserved revision from private index metadata without needing the issuance date', async () => {
        const category = 'VerifiableData:demo:profile:branch';
        const read = vi.fn();
        const wallet = {
            invoke: {
                learnCloudGetIndexRecordForUpdate: vi
                    .fn()
                    .mockResolvedValue([{ uri: 'private-source', profileFieldRevision: 7 }]),
            },
            read: { get: read },
        };
        await expect(
            getProfileFieldGenerationForUri(wallet as never, 'private-source', category)
        ).resolves.toMatch(/^r:0{15}7:[0-9a-f]{64}$/);
        expect(read).not.toHaveBeenCalled();
    });

    it('only associates the current revision with its matching source URI', async () => {
        const category = 'VerifiableData:demo:profile:branch';
        const wallet = {
            invoke: {
                learnCloudGetIndexRecordForUpdate: vi
                    .fn()
                    .mockResolvedValue([{ uri: 'current-answer', profileFieldRevision: 7 }]),
            },
            read: { get: vi.fn() },
        };
        await expect(
            getProfileFieldGenerationForUri(wallet as never, 'different-answer', category)
        ).rejects.toThrow('The profile answer has been superseded.');
    });

    it('rejects an invalid issuance timestamp', async () => {
        await expect(getProfileFieldGeneration('source', 'invalid')).rejects.toThrow();
    });
});
