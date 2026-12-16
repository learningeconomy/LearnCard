// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const router = vi.hoisted(() => ({
    location: { pathname: '/passport', search: '', hash: '', state: null, key: 'origin' },
    navigate: vi.fn(),
}));

vi.mock('react-router', async importOriginal => {
    const original = await importOriginal<typeof import('react-router')>();
    return {
        ...original,
        useLocation: () => router.location,
        useNavigate: () => router.navigate,
    };
});

import { useTourAnchor } from '../useTourAnchor';

const prefixes: string[] = [];
const step = { anchor: 'nav.apps', route: '/launchpad', title: 'Your apps' };

const addAnchor = () => {
    const anchor = document.createElement('button');
    anchor.dataset.iamAnchor = 'nav.apps';
    anchor.getBoundingClientRect = () => new DOMRect(10, 30, 40, 30);
    anchor.scrollIntoView = vi.fn();
    document.body.append(anchor);
    return anchor;
};

describe('useTourAnchor navigation', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubGlobal(
            'ResizeObserver',
            class {
                observe() {}
                disconnect() {}
            }
        );
        router.location = {
            pathname: '/passport',
            search: '',
            hash: '',
            state: null,
            key: 'origin',
        };
        router.navigate.mockReset();
    });

    afterEach(() => {
        cleanup();
        document.body.replaceChildren();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('waits for a slow route transition before looking for the destination anchor', () => {
        const originAnchor = addAnchor();
        const onMissing = vi.fn();
        const onNavigate = vi.fn();
        const { result, rerender } = renderHook(() =>
            useTourAnchor(0, step, true, prefixes, onNavigate, onMissing)
        );
        expect(router.navigate).toHaveBeenCalledWith('/launchpad');
        act(() => vi.advanceTimersByTime(3500));
        expect(onMissing).not.toHaveBeenCalled();
        expect(result.current).toBeNull();

        originAnchor.remove();
        const destinationAnchor = addAnchor();
        router.location = { ...router.location, pathname: '/launchpad', key: 'destination' };
        rerender();
        act(() => vi.advanceTimersByTime(200));
        expect(result.current?.element).toBe(destinationAnchor);
        expect(onMissing).not.toHaveBeenCalled();
    });

    it('waits for a slowly mounted destination anchor', () => {
        const onMissing = vi.fn();
        const { result, rerender } = renderHook(() =>
            useTourAnchor(0, step, true, prefixes, vi.fn(), onMissing)
        );
        router.location = { ...router.location, pathname: '/launchpad', key: 'destination' };
        rerender();
        act(() => vi.advanceTimersByTime(3500));
        expect(onMissing).not.toHaveBeenCalled();
        const anchor = addAnchor();
        act(() => vi.advanceTimersByTime(200));
        expect(result.current?.element).toBe(anchor);
        expect(onMissing).not.toHaveBeenCalled();
    });

    it('waits for the first anchor on the already committed route', () => {
        router.location = { ...router.location, pathname: '/launchpad', key: 'destination' };
        const missing = vi.fn();
        const { result } = renderHook(() =>
            useTourAnchor(0, step, true, prefixes, vi.fn(), missing)
        );
        act(() => vi.advanceTimersByTime(3_500));
        expect(missing).not.toHaveBeenCalled();
        const anchor = addAnchor();
        act(() => vi.advanceTimersByTime(200));
        expect(result.current?.element).toBe(anchor);
    });

    it('bounds the initial same-route wait to 20 seconds', () => {
        router.location = { ...router.location, pathname: '/launchpad', key: 'destination' };
        const missing = vi.fn();
        renderHook(() => useTourAnchor(0, step, true, prefixes, vi.fn(), missing));
        act(() => vi.advanceTimersByTime(19_900));
        expect(missing).not.toHaveBeenCalled();
        act(() => vi.advanceTimersByTime(100));
        expect(missing).toHaveBeenCalledTimes(1);
    });

    it('waits for a slowly mounted initial target without an explicit route', () => {
        const missing = vi.fn();
        const { result } = renderHook(() =>
            useTourAnchor(
                0,
                { anchor: 'nav.apps', title: 'Your apps' },
                true,
                prefixes,
                vi.fn(),
                missing
            )
        );
        act(() => vi.advanceTimersByTime(3_500));
        expect(missing).not.toHaveBeenCalled();
        const anchor = addAnchor();
        act(() => vi.advanceTimersByTime(200));
        expect(result.current?.element).toBe(anchor);
    });

    it('times out a later missing anchor on the current route after three seconds', () => {
        router.location = { ...router.location, pathname: '/launchpad', key: 'destination' };
        const missing = vi.fn();
        renderHook(() => useTourAnchor(1, step, true, prefixes, vi.fn(), missing));
        act(() => vi.advanceTimersByTime(3100));
        expect(missing).toHaveBeenCalledTimes(1);
    });

    it('eventually gives up when navigation never reaches its destination', () => {
        const missing = vi.fn();
        renderHook(() => useTourAnchor(0, step, true, prefixes, vi.fn(), missing));
        act(() => vi.advanceTimersByTime(30_000));
        expect(missing).toHaveBeenCalledTimes(1);
    });

    it('bounds destination rendering to the original 20-second cross-route deadline', () => {
        const missing = vi.fn();
        const { rerender } = renderHook(() =>
            useTourAnchor(0, step, true, prefixes, vi.fn(), missing)
        );
        act(() => vi.advanceTimersByTime(10_000));
        router.location = { ...router.location, pathname: '/launchpad', key: 'destination' };
        rerender();
        act(() => vi.advanceTimersByTime(9_900));
        expect(missing).not.toHaveBeenCalled();
        act(() => vi.advanceTimersByTime(200));
        expect(missing).toHaveBeenCalledTimes(1);
    });

    it('cancels the pending wait on unmount', () => {
        const missing = vi.fn();
        const { unmount } = renderHook(() =>
            useTourAnchor(0, step, true, prefixes, vi.fn(), missing)
        );
        act(() => vi.advanceTimersByTime(1_000));
        unmount();
        act(() => vi.advanceTimersByTime(30_000));
        expect(missing).not.toHaveBeenCalled();
    });

    it('uses the three-second missing timeout after a cross-route anchor disappears', () => {
        const missing = vi.fn();
        const { result, rerender } = renderHook(() =>
            useTourAnchor(0, step, true, prefixes, vi.fn(), missing)
        );
        router.location = { ...router.location, pathname: '/launchpad', key: 'destination' };
        const anchor = addAnchor();
        rerender();
        act(() => vi.advanceTimersByTime(200));
        expect(result.current?.element).toBe(anchor);
        anchor.remove();
        act(() => vi.advanceTimersByTime(3_000));
        expect(missing).not.toHaveBeenCalled();
        act(() => vi.advanceTimersByTime(200));
        expect(missing).toHaveBeenCalledTimes(1);
    });
});
