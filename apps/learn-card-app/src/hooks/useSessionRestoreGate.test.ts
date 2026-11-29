import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthGateState } from 'learn-card-base/auth-status/authStatus';

import { SESSION_RESTORE_TIMEOUT_MS, useSessionRestoreGate } from './useSessionRestoreGate';

const signedOut: AuthGateState = { tag: 'unauthenticated' };
const resolving: AuthGateState = { tag: 'resolving' };
const profileLoading: AuthGateState = { tag: 'ready', profile: { tag: 'loading' } };
const profileLoaded: AuthGateState = { tag: 'ready', profile: { tag: 'present' } };

const renderGate = (initial: AuthGateState, isOffline = false) =>
    renderHook(
        ({ status, offline }: { status: AuthGateState; offline: boolean }) =>
            useSessionRestoreGate(status, offline),
        { initialProps: { status: initial, offline: isOffline } }
    );

describe('useSessionRestoreGate: no signed-in UI with an empty profile while a session restores', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('holds the loader while the wallet is up but the profile is still loading', () => {
        const { result, rerender } = renderGate(resolving);
        expect(result.current).toBe(false);

        rerender({ status: profileLoading, offline: false });
        expect(result.current).toBe(true);

        rerender({ status: profileLoaded, offline: false });
        expect(result.current).toBe(false);
    });

    it('does not hold signed-out visitors, so /login stays fast', () => {
        const { result } = renderGate(signedOut);
        expect(result.current).toBe(false);
    });

    it('does not hold when the profile is already cached', () => {
        const { result } = renderGate(profileLoaded);
        expect(result.current).toBe(false);
    });

    it('does not trap an offline user behind the loader', () => {
        const { result } = renderGate(profileLoading, true);
        expect(result.current).toBe(false);
    });

    it('gives up after the timeout so a hung profile call cannot block the app', () => {
        const { result } = renderGate(profileLoading);
        expect(result.current).toBe(true);

        act(() => {
            vi.advanceTimersByTime(SESSION_RESTORE_TIMEOUT_MS + 1);
        });
        expect(result.current).toBe(false);
    });

    it('keeps the app on screen when a later profile load starts, such as switching accounts', () => {
        const { result, rerender } = renderGate(profileLoading);
        rerender({ status: profileLoaded, offline: false });

        rerender({ status: profileLoading, offline: false });
        expect(result.current).toBe(false);
    });

    it('holds again for the next session after signing out', () => {
        const { result, rerender } = renderGate(profileLoading);
        rerender({ status: profileLoaded, offline: false });
        rerender({ status: signedOut, offline: false });

        rerender({ status: profileLoading, offline: false });
        expect(result.current).toBe(true);
    });
});
