import React from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { addListener, exitApp } = vi.hoisted(() => ({
    addListener: vi.fn(),
    exitApp: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android' } }));
vi.mock('@capacitor/app', () => ({ App: { addListener, exitApp } }));

import { AppPopover } from './AppPopover';
import { AppToast } from './AppToast';

type BackListener = (event: { canGoBack: boolean }) => void;

const pressBack = (canGoBack: boolean): void => {
    const call = addListener.mock.calls.find(([name]) => name === 'backButton');
    expect(call).toBeDefined();
    (call![1] as BackListener)({ canGoBack });
};

let appRoot: HTMLElement;
let historyBack: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    appRoot = Object.assign(document.createElement('div'), { className: 'app-root' });
    document.body.appendChild(appRoot);
    historyBack = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    exitApp.mockClear();
});

afterEach(() => {
    cleanup();
    appRoot.remove();
    historyBack.mockRestore();
});

const presented = () => document.querySelector('.app-popover:not(.app-overlay-hidden)');

describe('Android hardware Back', () => {
    it('dismisses the top-most overlay instead of navigating underneath it', async () => {
        const onDidDismiss = vi.fn();
        render(
            <AppPopover isOpen onDidDismiss={onDidDismiss}>
                <button type="button">Item</button>
            </AppPopover>
        );
        await waitFor(() => expect(presented()).not.toBeNull());

        pressBack(true);

        await waitFor(() =>
            expect(onDidDismiss).toHaveBeenCalledWith(
                expect.objectContaining({ detail: expect.objectContaining({ role: 'backdrop' }) })
            )
        );
        expect(historyBack).not.toHaveBeenCalled();
        expect(exitApp).not.toHaveBeenCalled();
    });

    it('keeps an overlay that does not allow backdrop dismissal and does not navigate', async () => {
        const onDidDismiss = vi.fn();
        render(
            <AppPopover isOpen backdropDismiss={false} onDidDismiss={onDidDismiss}>
                <button type="button">Item</button>
            </AppPopover>
        );
        await waitFor(() => expect(presented()).not.toBeNull());

        pressBack(true);

        await new Promise(resolve => setTimeout(resolve, 50));
        expect(onDidDismiss).not.toHaveBeenCalled();
        expect(presented()).not.toBeNull();
        expect(historyBack).not.toHaveBeenCalled();
    });

    it('navigates back in history when no overlay is open, even with a toast showing', async () => {
        render(<AppToast isOpen message="Saved" />);
        await waitFor(() =>
            expect(document.querySelector('.app-toast:not(.app-overlay-hidden)')).not.toBeNull()
        );

        pressBack(true);

        expect(historyBack).toHaveBeenCalledTimes(1);
        expect(exitApp).not.toHaveBeenCalled();
    });

    it('leaves the app when there is no history to go back to', () => {
        pressBack(false);

        expect(exitApp).toHaveBeenCalledTimes(1);
        expect(historyBack).not.toHaveBeenCalled();
    });
});
