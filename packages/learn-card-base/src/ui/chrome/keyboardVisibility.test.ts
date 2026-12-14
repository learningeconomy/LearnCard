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

const installKeyboardPlugin = (mode: string, platform = 'web'): void => {
    vi.stubGlobal('Capacitor', {
        getPlatform: () => platform,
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

    it('does not replace the restoration target during a window resize', async () => {
        const { changes, stop } = await start();
        dispatch('keyboardWillShow');
        height = 500;
        dispatch('keyboardWillHide');
        height = 600;
        dispatch('resize');
        setHeight(600);
        expect(changes).toEqual([true]);
        setHeight(800);
        expect(changes).toEqual([true, false]);
        stop();
    });

    it.each(['resize-first', 'did-hide-first'])(
        'waits for iOS keyboardDidHide and restored height in either order (%s)',
        async order => {
            installKeyboardPlugin('native', 'ios');
            const { changes, stop } = await start();
            dispatch('keyboardWillShow');
            height = 500;
            dispatch('keyboardWillHide');
            if (order === 'resize-first') {
                setHeight(800);
                expect(changes).toEqual([true]);
                dispatch('keyboardDidHide');
            } else {
                dispatch('keyboardDidHide');
                expect(changes).toEqual([true]);
                setHeight(800);
            }
            expect(changes).toEqual([true, false]);
            stop();
        }
    );

    it('requires the restored height to still be current when iOS finishes hiding', async () => {
        installKeyboardPlugin('native', 'ios');
        const { changes, stop } = await start();
        dispatch('keyboardWillShow');
        height = 500;
        dispatch('keyboardWillHide');
        setHeight(800);
        // A later resize may not have delivered its observer callback yet.
        height = 700;
        dispatch('keyboardDidHide');
        expect(changes).toEqual([true]);
        setHeight(700);
        expect(changes).toEqual([true]);
        setHeight(800);
        expect(changes).toEqual([true, false]);
        stop();
    });

    it('observes a late resize after the height initially matches at iOS willHide', async () => {
        installKeyboardPlugin('native', 'ios');
        const { changes, stop } = await start();
        dispatch('keyboardWillShow');
        dispatch('keyboardWillHide');
        setHeight(700);
        dispatch('keyboardDidHide');
        expect(changes).toEqual([true]);
        setHeight(800);
        expect(changes).toEqual([true, false]);
        stop();
    });

    it('waits for iOS keyboardDidHide when the keyboard does not resize the view', async () => {
        installKeyboardPlugin('none', 'ios');
        const { changes, stop } = await start();
        dispatch('keyboardWillShow');
        dispatch('keyboardWillHide');
        expect(changes).toEqual([true]);
        dispatch('keyboardDidHide');
        expect(changes).toEqual([true, false]);
        stop();
    });

    it('still waits for iOS keyboardDidHide if the resize mode is unavailable', async () => {
        vi.stubGlobal('Capacitor', {
            getPlatform: () => 'ios',
            isPluginAvailable: () => true,
            Plugins: {
                Keyboard: {
                    getResizeMode: async () => {
                        throw new Error('unavailable');
                    },
                },
            },
        });
        const { changes, stop } = await start();
        dispatch('keyboardWillShow');
        dispatch('keyboardWillHide');
        expect(changes).toEqual([true]);
        dispatch('keyboardDidHide');
        expect(changes).toEqual([true, false]);
        stop();
    });

    it('does not require keyboardDidHide on Android', async () => {
        installKeyboardPlugin('native', 'android');
        const { changes, stop } = await start();
        dispatch('keyboardWillShow');
        height = 500;
        dispatch('keyboardWillHide');
        setHeight(800);
        expect(changes).toEqual([true, false]);
        stop();
    });

    it('ignores an old iOS hide completion after reopening and keeps the original height', async () => {
        installKeyboardPlugin('native', 'ios');
        const { changes, stop } = await start();
        dispatch('keyboardWillShow');
        height = 500;
        dispatch('keyboardWillHide');
        height = 600;
        dispatch('resize');
        dispatch('keyboardWillShow');
        dispatch('keyboardDidHide');
        expect(changes).toEqual([true, true]);
        height = 500;
        dispatch('keyboardWillHide');
        dispatch('keyboardDidHide');
        setHeight(600);
        expect(changes).toEqual([true, true]);
        setHeight(800);
        expect(changes).toEqual([true, true, false]);
        stop();
    });

    it('does not emit after cleanup while waiting for iOS hide completion', async () => {
        installKeyboardPlugin('native', 'ios');
        const { changes, stop } = await start();
        dispatch('keyboardWillShow');
        height = 500;
        dispatch('keyboardWillHide');
        stop();
        setHeight(800);
        dispatch('keyboardDidHide');
        expect(changes).toEqual([true]);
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

    it('settles a rotation that occurs during iOS keyboard dismissal', async () => {
        installKeyboardPlugin('native', 'ios');
        const { changes, stop } = await start();
        dispatch('keyboardWillShow');
        height = 500;
        dispatch('keyboardWillHide');
        dispatch('orientationchange');
        dispatch('keyboardDidHide');
        setHeight(400);
        await vi.advanceTimersByTimeAsync(149);
        expect(changes).toEqual([true]);
        await vi.advanceTimersByTimeAsync(1);
        expect(changes).toEqual([true, false]);
        stop();
    });

    it('restarts rotation settling if the height changes before its observer callback', async () => {
        installKeyboardPlugin('native', 'ios');
        const { changes, stop } = await start();
        dispatch('keyboardWillShow');
        height = 500;
        dispatch('orientationchange');
        dispatch('keyboardWillHide');
        setHeight(400);
        await vi.advanceTimersByTimeAsync(150);
        expect(changes).toEqual([true]);

        // The native hide can finish before ResizeObserver delivers this later resize.
        height = 450;
        dispatch('keyboardDidHide');
        await vi.advanceTimersByTimeAsync(149);
        expect(changes).toEqual([true]);
        await vi.advanceTimersByTimeAsync(1);
        expect(changes).toEqual([true, false]);
        stop();
    });

    it('keeps the rotation fallback when the keyboard reopens during dismissal', async () => {
        installKeyboardPlugin('native', 'ios');
        const { changes, stop } = await start();
        dispatch('keyboardWillShow');
        height = 500;
        dispatch('orientationchange');
        dispatch('keyboardWillHide');
        dispatch('keyboardWillShow');
        dispatch('keyboardDidHide');
        dispatch('keyboardWillHide');
        dispatch('keyboardDidHide');
        setHeight(400);
        await vi.advanceTimersByTimeAsync(150);
        expect(changes).toEqual([true, true, false]);
        stop();
    });
});
