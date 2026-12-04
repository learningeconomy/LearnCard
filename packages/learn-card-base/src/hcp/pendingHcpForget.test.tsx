// @vitest-environment happy-dom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ init: vi.fn() }));
vi.mock('../hooks/useWallet', () => ({ useWallet: () => ({ initWallet: host.init }) }));
vi.mock('../stores/walletStore', () => ({
    switchedProfileStore: {
        use: { switchedDid: () => undefined },
        get: { switchedDid: () => undefined },
    },
    walletStore: { use: { wallet: () => ({ id: { did: () => 'did:key:zProfile' } }) } },
}));

import { forgetHcpCredentials } from './forgetHcpCredentials';
import {
    FORGET_NOTICE_AFTER_ATTEMPTS,
    getPendingHcpForget,
    resetPendingHcpForgetForTests,
} from './pendingHcpForgetStore';
import { useHcpForgetNotice, usePendingHcpForgetRetry } from './usePendingHcpForget';

const DID = 'did:key:zProfile';

const setup = () => {
    const forget = vi.fn().mockResolvedValue({ withdrawn: [] });
    const wallet = {
        id: { did: () => DID },
        invoke: { getHcpClient: async () => ({ credentials: { forget: { mutate: forget } } }) },
    };
    host.init.mockResolvedValue(wallet);
    return { forget, wallet };
};

/** Stands in for the My info banner. */
const Harness: React.FC = () => {
    usePendingHcpForgetRetry();
    const notice = useHcpForgetNotice();
    return notice ? <p role="status">notice</p> : null;
};

/** Simulates closing and reopening the app: unmount, drop in-memory state, reload from storage. */
const restart = async () => {
    cleanup();
    const store = await import('./pendingHcpForgetStore');
    store.forgetInMemoryPendingHcpForgetForTests();
};

beforeEach(() => {
    localStorage.clear();
    resetPendingHcpForgetForTests();
    vi.useFakeTimers();
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe('durable retry for My info withdrawals after a wallet delete', () => {
    it('recovers from a temporary failure on a later retry, with no notice', async () => {
        const { forget, wallet } = setup();
        forget.mockRejectedValueOnce(new Error('offline'));

        await forgetHcpCredentials(wallet, ['lc:a']);
        expect(forget).toHaveBeenCalledTimes(1);
        // Kept on disk for a retry.
        expect(
            JSON.parse(localStorage.getItem('learn-card-pending-hcp-forget') ?? '{}')[DID].uris
        ).toEqual(['lc:a']);

        await restart();
        render(<Harness />);
        await vi.advanceTimersByTimeAsync(0);
        await vi.waitFor(() => expect(forget).toHaveBeenCalledTimes(2));

        expect(forget).toHaveBeenLastCalledWith({ uris: ['lc:a'] });
        expect(getPendingHcpForget(DID)).toBeUndefined();
        expect(localStorage.getItem('learn-card-pending-hcp-forget')).toBe('{}');
        expect(screen.queryByRole('status')).toBeNull();
    });

    it('counts a burst of deletes while the service is down as one failed attempt', async () => {
        const { forget, wallet } = setup();
        forget.mockRejectedValue(new Error('service unavailable'));

        await forgetHcpCredentials(wallet, ['lc:a']);
        await forgetHcpCredentials(wallet, ['lc:b']);
        await forgetHcpCredentials(wallet, ['lc:c']);

        expect(forget).toHaveBeenCalledTimes(1);
        expect(getPendingHcpForget(DID)).toMatchObject({
            attempts: 1,
            uris: ['lc:a', 'lc:b', 'lc:c'],
        });
    });

    it('shows the notice only after retries keep failing, and clears it once one succeeds', async () => {
        const { forget, wallet } = setup();
        forget.mockRejectedValue(new Error('service unavailable'));

        await forgetHcpCredentials(wallet, ['lc:a']);
        render(<Harness />);
        await vi.advanceTimersByTimeAsync(0);
        // The delete's attempt, plus the retry hook's attempt on mount.
        expect(getPendingHcpForget(DID)?.attempts).toBe(2);
        expect(screen.queryByRole('status')).toBeNull();

        // Backoff not passed yet: no new attempt.
        await vi.advanceTimersByTimeAsync(15_000);
        expect(getPendingHcpForget(DID)?.attempts).toBe(2);

        // Let the backoff pass: the next retry fails and reaches the threshold.
        await vi.advanceTimersByTimeAsync(31 * 60_000);
        await vi.waitFor(() =>
            expect(getPendingHcpForget(DID)?.attempts).toBeGreaterThanOrEqual(
                FORGET_NOTICE_AFTER_ATTEMPTS
            )
        );
        expect(screen.getByRole('status')).toBeTruthy();

        forget.mockResolvedValue({ withdrawn: ['urn:uuid:e1'] });
        window.dispatchEvent(new Event('online'));
        await vi.waitFor(() => expect(getPendingHcpForget(DID)).toBeUndefined());
        await vi.waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    });
});
