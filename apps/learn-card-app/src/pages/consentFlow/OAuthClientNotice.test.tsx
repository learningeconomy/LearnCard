import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('../../paraglide/messages.js', async () => {
    const catalog = (await import('../../../public/locales/en/translation.json')).default;
    const messages: Record<string, (params?: Record<string, string>) => string> = {};
    const flatten = (value: object, prefix = '') => {
        for (const [key, child] of Object.entries(value)) {
            const name = prefix ? `${prefix}.${key}` : key;
            if (typeof child === 'string')
                messages[name] = params =>
                    child.replace(/{{(\w+)}}/g, (_, name: string) => params?.[name] ?? '');
            else if (child && typeof child === 'object') flatten(child, name);
        }
    };
    flatten(catalog);
    return messages;
});

import OAuthClientNotice from './OAuthClientNotice';

describe('OAuthClientNotice (LC-2461)', () => {
    afterEach(cleanup);

    it('marks the name of a registered (DCR) client as self-asserted', () => {
        render(<OAuthClientNotice client={{ name: 'Claude Code' }} />);
        expect(screen.getByText('Calls itself')).toBeTruthy();
        expect(screen.getByText('Claude Code')).toBeTruthy();
        expect(
            screen.getByText("Anyone can pick this name, and LearnCard hasn't checked it.")
        ).toBeTruthy();
        expect(screen.queryByText("App's website")).toBeNull();
    });

    it('shows a CIMD client by its verified website, with no unverified label', () => {
        render(<OAuthClientNotice client={{ name: 'Claude Code', clientIdHost: 'claude.ai' }} />);
        expect(screen.getByText("App's website")).toBeTruthy();
        expect(screen.getByText('claude.ai')).toBeTruthy();
        expect(screen.queryByText('Calls itself')).toBeNull();
        expect(screen.queryByText(/Anyone can pick this name/)).toBeNull();
        expect(screen.queryByText('Claude Code')).toBeNull();
    });

    it('shows where the sign-in sends the person back, and warns when that is this device', () => {
        render(
            <OAuthClientNotice
                client={{ name: 'Claude Code', redirectHost: '127.0.0.1', localhostOnly: true }}
            />
        );
        expect(screen.getByText('Sends you back to')).toBeTruthy();
        expect(screen.getByText('127.0.0.1')).toBeTruthy();
        expect(screen.getByRole('note').textContent).toBe(
            'This app runs on this device. Only allow it if you started this sign-in yourself.'
        );
    });

    it('has no warning for a remote redirect', () => {
        render(
            <OAuthClientNotice client={{ name: 'Claude Code', redirectHost: 'app.example.com' }} />
        );
        expect(screen.getByText('app.example.com')).toBeTruthy();
        expect(screen.queryByRole('note')).toBeNull();
    });
});
