import { afterEach, describe, expect, it, vi } from 'vitest';

import { checkRecoverySession, RECOVERY_SESSION_CHECK_MS } from './recoverySessionCheck';

afterEach(() => vi.useRealTimers());

describe('checkRecoverySession', () => {
    it('is valid after a successful refresh, without reading the token', async () => {
        const getIdToken = vi.fn();
        await expect(
            checkRecoverySession({ refreshAuthSession: async () => true, getIdToken })
        ).resolves.toBe(true);
        expect(getIdToken).not.toHaveBeenCalled();
    });

    it('falls back to a plain token read when the refresh fails', async () => {
        await expect(
            checkRecoverySession({
                refreshAuthSession: async () => false,
                getIdToken: async () => 'token',
            })
        ).resolves.toBe(true);
        await expect(
            checkRecoverySession({
                refreshAuthSession: async () => false,
                getIdToken: async () => {
                    throw new Error('expired');
                },
            })
        ).resolves.toBe(false);
    });

    it('treats a check that never settles as expired once the deadline passes', async () => {
        vi.useFakeTimers();
        const pending = checkRecoverySession({
            refreshAuthSession: () => new Promise<boolean>(() => undefined),
            getIdToken: vi.fn(),
        });
        await vi.advanceTimersByTimeAsync(RECOVERY_SESSION_CHECK_MS);
        await expect(pending).resolves.toBe(false);
    });
});
