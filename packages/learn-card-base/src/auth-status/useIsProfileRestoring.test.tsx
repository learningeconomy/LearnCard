/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

import type { AuthGateState } from './authStatus';

const mockUseAuthStatus = vi.fn<() => AuthGateState>();

const mockProfileFetchStatus = vi.fn<() => 'fetching' | 'paused' | 'idle'>(() => 'fetching');
let mockConnectivity: 'unknown' | 'online' | 'offline' = 'unknown';

vi.mock('./useAuthStatus', () => ({ useAuthStatus: () => mockUseAuthStatus() }));
vi.mock('../react-query/queries/queries', () => ({
    useGetProfile: () => ({ fetchStatus: mockProfileFetchStatus() }),
}));
vi.mock('../stores/connectivityStore', () => ({
    connectivityStore: { use: { status: () => mockConnectivity } },
}));

import { useIsProfileRestoring } from './useIsProfileRestoring';

const restoring = (state: AuthGateState) => {
    mockUseAuthStatus.mockReturnValue(state);
    return renderHook(() => useIsProfileRestoring()).result.current;
};

describe('useIsProfileRestoring', () => {
    beforeEach(() => {
        mockUseAuthStatus.mockReset();
        mockProfileFetchStatus.mockReset().mockReturnValue('fetching');
        mockConnectivity = 'unknown';
    });

    it('is false when the loading profile request is paused (offline, nothing cached)', () => {
        mockProfileFetchStatus.mockReturnValue('paused');
        expect(restoring({ tag: 'ready', profile: { tag: 'loading' } })).toBe(false);
    });

    it('is false when the device is offline while the profile is still loading', () => {
        mockConnectivity = 'offline';
        expect(restoring({ tag: 'ready', profile: { tag: 'loading' } })).toBe(false);
    });

    it('is still true while the session itself is resolving offline', () => {
        mockConnectivity = 'offline';
        mockProfileFetchStatus.mockReturnValue('idle');
        expect(restoring({ tag: 'resolving' })).toBe(true);
    });

    it('is true while a ready wallet is waiting on its own profile', () => {
        expect(restoring({ tag: 'ready', profile: { tag: 'loading' } })).toBe(true);
    });

    it('is false once the profile is present, so skeletons never outlive the load', () => {
        expect(restoring({ tag: 'ready', profile: { tag: 'present' } })).toBe(false);
    });

    it('falls back to the current behavior when the profile query errors', () => {
        expect(restoring({ tag: 'ready', profile: { tag: 'error' } })).toBe(false);
    });

    it('falls back to the current behavior when the profile is unconfirmed (offline)', () => {
        expect(restoring({ tag: 'ready', profile: { tag: 'unconfirmed' } })).toBe(false);
    });

    it('is true while the session is still resolving, since the app is already usable then', () => {
        expect(restoring({ tag: 'resolving' })).toBe(true);
    });

    it('is false for a user with no network profile', () => {
        expect(restoring({ tag: 'ready', profile: { tag: 'absent' } })).toBe(false);
    });

    it('is false signed out, so /login is unchanged', () => {
        expect(restoring({ tag: 'unauthenticated' })).toBe(false);
    });
});
