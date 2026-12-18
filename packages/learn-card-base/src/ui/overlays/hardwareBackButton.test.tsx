import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { addListener, exitApp } = vi.hoisted(() => ({
    addListener: vi.fn(),
    exitApp: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android' } }));
vi.mock('@capacitor/app', () => ({ App: { addListener, exitApp } }));

import { AppPopover } from './AppPopover';
import { AppToast } from './AppToast';
import { AppMenu } from '../app-shell/AppMenu';
import { AppMenuToggle } from '../app-shell/AppMenuToggle';
import { AppSplitPane } from '../app-shell/AppSplitPane';
import { appMenuController } from '../app-shell/appMenuController';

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

    it('closes an open side menu before going back in history', async () => {
        Object.defineProperty(window, 'matchMedia', {
            writable: true,
            value: vi.fn().mockImplementation((query: string) => ({
                matches: false,
                media: query,
                addListener: vi.fn(),
                removeListener: vi.fn(),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
            })),
        });
        render(
            <AppSplitPane contentId="main">
                <AppMenu contentId="main" menuId="appSideMenu" disabled={false}>
                    <button type="button">Menu link</button>
                </AppMenu>
                <div id="main">
                    <AppMenuToggle menu="appSideMenu">
                        <button type="button">Open menu</button>
                    </AppMenuToggle>
                </div>
            </AppSplitPane>
        );
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Open menu', hidden: true }));
        });
        expect(appMenuController.getState().isOpen).toBe(true);

        await act(async () => pressBack(true));

        expect(appMenuController.getState().isOpen).toBe(false);
        expect(historyBack).not.toHaveBeenCalled();
        expect(exitApp).not.toHaveBeenCalled();

        pressBack(true);
        expect(historyBack).toHaveBeenCalledTimes(1);
    });

    it('leaves the app when there is no history to go back to', () => {
        pressBack(false);

        expect(exitApp).toHaveBeenCalledTimes(1);
        expect(historyBack).not.toHaveBeenCalled();
    });
});
