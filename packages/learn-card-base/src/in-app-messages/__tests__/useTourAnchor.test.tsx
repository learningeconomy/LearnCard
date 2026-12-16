// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useTourAnchor } from '../useTourAnchor';

const prefixes: string[] = [];

describe('useTourAnchor', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubGlobal(
            'ResizeObserver',
            class {
                observe() {}
                disconnect() {}
            }
        );
    });

    afterEach(() => {
        cleanup();
        document.body.replaceChildren();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('scrolls the same anchor back into view after rotation', () => {
        const anchor = document.createElement('button');
        anchor.dataset.iamAnchor = 'wallet.category.achievement';
        document.body.append(anchor);

        let top = 30;
        vi.spyOn(anchor, 'getBoundingClientRect').mockImplementation(
            () => new DOMRect(10, top, 40, 30)
        );
        anchor.scrollIntoView = vi.fn();

        const onMissing = vi.fn();
        const { result } = renderHook(
            () =>
                useTourAnchor(
                    0,
                    { anchor: 'wallet.category.achievement', title: 'Achievements' },
                    false,
                    prefixes,
                    vi.fn(),
                    onMissing
                ),
            { wrapper: MemoryRouter }
        );
        expect(result.current?.element).toBe(anchor);
        expect(anchor.scrollIntoView).toHaveBeenCalledTimes(1);

        top = window.innerHeight + 50;
        act(() => {
            window.dispatchEvent(new Event('resize'));
            vi.advanceTimersByTime(200);
        });
        expect(anchor.scrollIntoView).toHaveBeenCalledTimes(2);

        // Polling while smooth scrolling must not restart it.
        act(() => vi.advanceTimersByTime(300));
        expect(anchor.scrollIntoView).toHaveBeenCalledTimes(2);

        top = 30;
        act(() => vi.advanceTimersByTime(3000));
        expect(result.current?.element).toBe(anchor);
        expect(onMissing).not.toHaveBeenCalled();
    });
});
