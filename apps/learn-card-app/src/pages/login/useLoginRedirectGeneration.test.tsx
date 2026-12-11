import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { createTestHistory, TestRouter } from 'learn-card-base/test-utils/testRouter';

import {
    commitLoginRedirectIfCurrent,
    useLoginRedirectGeneration,
} from './useLoginRedirectGeneration';

const deferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>(r => {
        resolve = r;
    });
    return { promise, resolve };
};

/** Wires the hook the way LoginContent does: RR8's location key plus the auth identity. */
const useGenerationAtLocation = (identity: string) =>
    useLoginRedirectGeneration(useLocation().key, identity);

/** Mirrors LoginPage's commit: consume the pending redirect, navigate, PIN, onboarding. */
const setup = (identity = 'user-a') => {
    const history = createTestHistory({ initialEntries: ['/login'] });
    const pending = { lcnRedirect: '/claim/abc' as string | null };
    const pin = vi.fn();
    const onboarding = vi.fn();
    const hook = renderHook(({ id }) => useGenerationAtLocation(id), {
        initialProps: { id: identity },
        wrapper: ({ children }) => <TestRouter history={history}>{children}</TestRouter>,
    });

    const attempt = (path: string, prime: Promise<void>) => {
        const owner = hook.result.current;
        const generation = owner.begin();
        return commitLoginRedirectIfCurrent(
            owner,
            generation,
            () => prime,
            () => {
                pending.lcnRedirect = null;
                void history.push(path);
                pin();
                onboarding();
            }
        );
    };

    return { history, pending, pin, onboarding, hook, attempt };
};

describe('login redirect ownership across a deferred dashboard prime', () => {
    it('commits when nothing supersedes the attempt', async () => {
        const { history, pending, pin, onboarding, attempt } = setup();
        const prime = deferred();
        const result = attempt('/dashboard', prime.promise);

        expect(history.location.pathname).toBe('/login');
        expect(pending.lcnRedirect).toBe('/claim/abc');

        prime.resolve();
        await expect(result).resolves.toBe(true);
        expect(history.location.pathname).toBe('/dashboard');
        expect(pending.lcnRedirect).toBeNull();
        expect(pin).toHaveBeenCalledOnce();
        expect(onboarding).toHaveBeenCalledOnce();
    });

    it('lets a newer redirect win over a stale one still priming', async () => {
        const { history, pin, onboarding, attempt } = setup();
        const stalePrime = deferred();
        const stale = attempt('/dashboard', stalePrime.promise);

        await expect(attempt('/claim/abc', Promise.resolve())).resolves.toBe(true);
        expect(history.location.pathname).toBe('/claim/abc');

        stalePrime.resolve();
        await expect(stale).resolves.toBe(false);
        expect(history.location.pathname).toBe('/claim/abc');
        expect(pin).toHaveBeenCalledOnce();
        expect(onboarding).toHaveBeenCalledOnce();
    });

    it('drops a stale redirect after a newer navigation during the prime', async () => {
        const { history, pending, pin, onboarding, attempt } = setup();
        const prime = deferred();
        const stale = attempt('/dashboard', prime.promise);

        await act(() => history.push('/wallet'));
        prime.resolve();

        await expect(stale).resolves.toBe(false);
        expect(history.location.pathname).toBe('/wallet');
        expect(pending.lcnRedirect).toBe('/claim/abc');
        expect(pin).not.toHaveBeenCalled();
        expect(onboarding).not.toHaveBeenCalled();
    });

    it.each([
        ['sign-out', ''],
        ['a different user', 'user-b'],
    ])('runs nothing after %s during the prime', async (_label, nextIdentity) => {
        const { history, pending, pin, onboarding, hook, attempt } = setup();
        const prime = deferred();
        const stale = attempt('/dashboard', prime.promise);

        hook.rerender({ id: nextIdentity });
        prime.resolve();

        await expect(stale).resolves.toBe(false);
        expect(history.location.pathname).toBe('/login');
        expect(pending.lcnRedirect).toBe('/claim/abc');
        expect(pin).not.toHaveBeenCalled();
        expect(onboarding).not.toHaveBeenCalled();
    });

    it('runs nothing after the login screen unmounts during the prime', async () => {
        const { history, pending, pin, onboarding, hook, attempt } = setup();
        const prime = deferred();
        const stale = attempt('/dashboard', prime.promise);

        hook.unmount();
        prime.resolve();

        await expect(stale).resolves.toBe(false);
        expect(history.location.pathname).toBe('/login');
        expect(pending.lcnRedirect).toBe('/claim/abc');
        expect(pin).not.toHaveBeenCalled();
        expect(onboarding).not.toHaveBeenCalled();
    });

    it('hands out a new owner after a navigation or identity change, not after begin()', async () => {
        const { history, hook } = setup();
        const initial = hook.result.current;

        initial.begin();
        expect(hook.result.current).toBe(initial);

        await act(() => history.push('/login?step=2'));
        const afterNavigation = hook.result.current;
        expect(afterNavigation).not.toBe(initial);

        hook.rerender({ id: 'user-b' });
        expect(hook.result.current).not.toBe(afterNavigation);
    });

    it('does not treat a StrictMode effect replay as an unmount', async () => {
        const history = createTestHistory({ initialEntries: ['/login'] });
        const { result } = renderHook(() => useGenerationAtLocation('user-a'), {
            wrapper: ({ children }) => (
                <React.StrictMode>
                    <TestRouter history={history}>{children}</TestRouter>
                </React.StrictMode>
            ),
        });
        const owner = result.current;
        const generation = owner.begin();
        const commit = vi.fn();
        const prime = deferred();
        const pending = commitLoginRedirectIfCurrent(
            owner,
            generation,
            () => prime.promise,
            commit
        );

        await Promise.resolve();
        prime.resolve();

        await expect(pending).resolves.toBe(true);
        expect(commit).toHaveBeenCalledOnce();
    });
});
