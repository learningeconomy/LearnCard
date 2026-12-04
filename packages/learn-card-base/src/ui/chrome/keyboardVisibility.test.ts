import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchKeyboardVisibility } from './keyboardVisibility';

type ObserverRecord = { callback: ResizeObserverCallback; disconnected: boolean };

let observers: ObserverRecord[] = [];
let height = 800;

const setHeight = (next: number): void => {
    height = next;
    for (const record of observers) {
        if (!record.disconnected) record.callback([], {} as ResizeObserver);
    }
};

const installKeyboardPlugin = (mode: string): void => {
    vi.stubGlobal('Capacitor', {
        isPluginAvailable: () => true,
        Plugins: { Keyboard: { getResizeMode: async () => ({ mode }) } },
    });
};

const dispatch = (name: string): void => {
    window.dispatchEvent(new Event(name));
};

describe('watchKeyboardVisibility', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        observers = [];
        height = 800;
        vi.stubGlobal(
            'ResizeObserver',
            class {
                private record: ObserverRecord;
                constructor(callback: ResizeObserverCallback) {
                    this.record = { callback, disconnected: false };
                    observers.push(this.record);
                }
                observe(): void {}
                unobserve(): void {}
                disconnect(): void {
                    this.record.disconnected = true;
                }
            }
        );
        Object.defineProperty(document.body, 'clientHeight', {
            configurable: true,
            get: () => height,
        });
        installKeyboardPlugin('native');
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    const start = async (): Promise<{ changes: boolean[]; stop: () => void }> => {
        const changes: boolean[] = [];
        const stop = watchKeyboardVisibility(visible => changes.push(visible));
        await vi.advanceTimersByTimeAsync(0);
        return { changes, stop };
    };

    it('reports hidden once the container is back to its pre-keyboard height', async () => {
        const { changes, stop } = await start();

        dispatch('keyboardWillShow');
        height = 500;
        dispatch('keyboardWillHide');
        expect(changes).toEqual([true]);

        setHeight(800);
        expect(changes).toEqual([true, false]);
        stop();
    });

    it('captures the pre-keyboard height on each keyboard session', async () => {
        const { changes, stop } = await start();

        // Portrait session.
        dispatch('keyboardWillShow');
        height = 500;
        dispatch('keyboardWillHide');
        setHeight(800);
        expect(changes).toEqual([true, false]);

        // Rotate to landscape while the keyboard is closed.
        height = 400;
        dispatch('orientationchange');
        dispatch('resize');

        // Landscape session: the keyboard shrinks the container, then gives it back.
        dispatch('keyboardWillShow');
        height = 200;
        dispatch('keyboardWillHide');
        expect(changes).toEqual([true, false, true]);
        setHeight(400);
        expect(changes).toEqual([true, false, true, false]);
        stop();
    });

    it('refreshes the baseline from a window resize between sessions', async () => {
        const { changes, stop } = await start();

        dispatch('keyboardWillShow');
        height = 500;
        dispatch('keyboardWillHide');
        setHeight(800);

        height = 600;
        dispatch('resize');

        dispatch('keyboardWillShow');
        height = 300;
        dispatch('keyboardWillHide');
        setHeight(600);
        expect(changes).toEqual([true, false, true, false]);
        stop();
    });

    it('settles after a rotation while the keyboard is open instead of waiting for the old height', async () => {
        const { changes, stop } = await start();

        dispatch('keyboardWillShow');
        height = 500;
        dispatch('orientationchange');
        // The keyboard's own web view resize must not count as the pre-keyboard height.
        dispatch('resize');
        dispatch('keyboardWillHide');
        expect(changes).toEqual([true]);

        // The container grows back to the new landscape height, not the portrait 800.
        setHeight(400);
        await vi.advanceTimersByTimeAsync(149);
        expect(changes).toEqual([true]);
        await vi.advanceTimersByTimeAsync(1);
        expect(changes).toEqual([true, false]);

        // The next session uses the settled height again: no rotation since, so exact match.
        dispatch('keyboardWillShow');
        height = 200;
        dispatch('keyboardWillHide');
        expect(changes).toEqual([true, false, true]);
        setHeight(400);
        expect(changes).toEqual([true, false, true, false]);
        stop();
    });

    it('does not report hidden if the keyboard reopens before the rotated hide settles', async () => {
        const { changes, stop } = await start();

        dispatch('keyboardWillShow');
        height = 500;
        dispatch('orientationchange');
        dispatch('keyboardWillHide');
        await vi.advanceTimersByTimeAsync(50);

        dispatch('keyboardWillShow');
        await vi.advanceTimersByTimeAsync(300);
        // Still visible: the pending hide never lands.
        expect(changes.filter(visible => !visible)).toEqual([]);
        expect(changes.at(-1)).toBe(true);
        stop();
    });

    it('keeps waiting while the container is still resizing after a rotation', async () => {
        const { changes, stop } = await start();

        dispatch('keyboardWillShow');
        height = 500;
        dispatch('orientationchange');
        dispatch('keyboardWillHide');

        setHeight(300);
        await vi.advanceTimersByTimeAsync(100);
        setHeight(400);
        await vi.advanceTimersByTimeAsync(100);
        expect(changes).toEqual([true]);
        await vi.advanceTimersByTimeAsync(50);
        expect(changes).toEqual([true, false]);
        stop();
    });
});
