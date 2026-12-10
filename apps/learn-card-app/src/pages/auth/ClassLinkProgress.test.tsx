// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClassLinkProgress } from './ClassLinkProgress';
import { ClassLinkHandoff } from './ClassLinkHandoff';
import * as m from '../../paraglide/messages.js';

vi.mock('@ionic/react', () => ({
    IonPage: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('learn-card-base', () => ({ lazyWithRetry: React.lazy }));
vi.mock('../../config/brandingAssets', () => ({
    useTenantBrandingAssets: () => ({ brandMark: '/brand-mark.png' }),
}));
vi.mock('../../auth/classlink/classlinkPkce', () => ({ getClassLinkPage: vi.fn() }));

const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const status = () => screen.getByRole('status').textContent;

describe('ClassLink progress copy', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    it('changes the sign-in message at five and ten seconds, then keeps the long-wait copy', () => {
        render(<ClassLinkProgress page="signIn" />);
        expect(status()).toBe(m['login.classlink.signingIn']());
        advance(4_999);
        expect(status()).toBe(m['login.classlink.signingIn']());
        advance(1);
        expect(status()).toBe(m['login.classlink.signingInWaiting']());
        advance(4_999);
        expect(status()).toBe(m['login.classlink.signingInWaiting']());
        advance(1);
        expect(status()).toBe(m['login.classlink.signingInLongWait']());
        advance(20_000);
        expect(status()).toBe(m['login.classlink.signingInLongWait']());
    });

    it('keeps the elapsed copy across start, callback, and destination progress', () => {
        const { rerender } = render(<ClassLinkHandoff page="start" initializing handlerKey="a" />);
        advance(5_000);
        expect(status()).toBe(m['login.classlink.signingInWaiting']());
        rerender(<ClassLinkHandoff page="signIn" initializing handlerKey="b" />);
        expect(status()).toBe(m['login.classlink.signingInWaiting']());
        rerender(<ClassLinkHandoff page={null} initializing handlerKey="c" />);
        advance(5_000);
        expect(status()).toBe(m['login.classlink.signingInLongWait']());
    });

    it('does not rotate School Connect copy and resets a fresh sign-in', () => {
        const { rerender, unmount } = render(<ClassLinkProgress page="signIn" />);
        advance(10_000);
        expect(status()).toBe(m['login.classlink.signingInLongWait']());
        rerender(<ClassLinkProgress page="connect" />);
        advance(10_000);
        expect(status()).toBe(m['schoolConnect.connecting']());
        rerender(<ClassLinkProgress page="signIn" />);
        expect(status()).toBe(m['login.classlink.signingIn']());
        unmount();
        expect(vi.getTimerCount()).toBe(0);
        render(<ClassLinkProgress page="signIn" />);
        expect(status()).toBe(m['login.classlink.signingIn']());
    });
});
