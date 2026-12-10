// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ClassLinkPage } from '../../auth/classlink/classlinkPkce';
import { useClassLinkDestinationProgress } from './useClassLinkDestinationProgress';

describe('useClassLinkDestinationProgress', () => {
    it('keeps the sign-in status while the destination wallet initializes, then releases it', () => {
        const { result, rerender } = renderHook(
            ({ page, initializing }: { page: ClassLinkPage | null; initializing: boolean }) =>
                useClassLinkDestinationProgress(page, initializing),
            { initialProps: { page: 'signIn' as ClassLinkPage | null, initializing: false } }
        );
        act(() => result.current.onSignInComplete());
        rerender({ page: null, initializing: true });
        expect(result.current.showDestinationProgress).toBe(true);
        rerender({ page: null, initializing: false });
        expect(result.current.showDestinationProgress).toBe(false);
        // A later ordinary boot uses its own status, not the previous handoff.
        rerender({ page: null, initializing: true });
        expect(result.current.showDestinationProgress).toBe(false);
    });

    it('bridges the idle notification gap but falls back if no session arrives', () => {
        vi.useFakeTimers();
        try {
            const { result, rerender } = renderHook(
                ({
                    page,
                    awaitingAuthSession,
                }: {
                    page: ClassLinkPage | null;
                    awaitingAuthSession: boolean;
                }) => useClassLinkDestinationProgress(page, false, awaitingAuthSession),
                {
                    initialProps: {
                        page: 'signIn' as ClassLinkPage | null,
                        awaitingAuthSession: false,
                    },
                }
            );
            act(() => result.current.onSignInComplete());
            rerender({ page: null, awaitingAuthSession: true });
            expect(result.current.showDestinationProgress).toBe(true);
            act(() => vi.advanceTimersByTime(30_000));
            expect(result.current.showDestinationProgress).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not mark unrelated or cancelled destinations as a ClassLink sign-in', () => {
        const { result, rerender } = renderHook(
            ({ page, initializing }: { page: ClassLinkPage | null; initializing: boolean }) =>
                useClassLinkDestinationProgress(page, initializing),
            { initialProps: { page: 'signIn' as ClassLinkPage | null, initializing: false } }
        );
        rerender({ page: null, initializing: true });
        expect(result.current.showDestinationProgress).toBe(false);
    });
});
