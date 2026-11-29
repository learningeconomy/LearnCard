/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

import type { AuthGateState } from './authStatus';

const mockUseAuthStatus = vi.fn<() => AuthGateState>();

vi.mock('./useAuthStatus', () => ({ useAuthStatus: () => mockUseAuthStatus() }));

import { useIsProfileRestoring } from './useIsProfileRestoring';

const restoring = (state: AuthGateState) => {
    mockUseAuthStatus.mockReturnValue(state);
    return renderHook(() => useIsProfileRestoring()).result.current;
};

describe('useIsProfileRestoring', () => {
    beforeEach(() => mockUseAuthStatus.mockReset());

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
