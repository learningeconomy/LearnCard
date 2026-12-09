import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import RecognitionConnectPage, { validatedRecognitionRedirect } from './RecognitionConnectPage';

const { initWallet, getConsent, listBadges, decide } = vi.hoisted(() => ({
    initWallet: vi.fn(),
    getConsent: vi.fn(),
    listBadges: vi.fn(),
    decide: vi.fn(),
}));

vi.mock('@ionic/react', () => ({
    IonPage: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    IonContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    IonIcon: () => null,
    IonSpinner: () => null,
}));
vi.mock('learn-card-base', () => ({
    currentUserStore: { useTracked: { currentUser: () => ({ uid: 'account' }) } },
    switchedProfileStore: { use: { switchedDid: () => 'did:example:switched-organization' } },
    useWallet: () => ({ initWallet }),
}));
vi.mock('learn-card-base/stores/NetworkStore', () => ({
    networkStore: { use: { networkUrl: () => 'https://network.example.test/trpc' } },
}));

const request = 'a'.repeat(43);
const path = `/recognition/connect?request=${request}`;
const organizations = [
    { profileId: 'engineering', displayName: 'Engineering' },
    { profileId: 'design', displayName: 'Design' },
];

const show = (url = path) =>
    render(
        <MemoryRouter initialEntries={[url]}>
            <RecognitionConnectPage />
        </MemoryRouter>
    );

const choose = (name: string, value: string) =>
    fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });

describe('Recognition connection consent', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        getConsent.mockResolvedValue({ clientName: 'ChatGPT', organizations });
        listBadges.mockResolvedValue({
            badges: [{ boostId: 'engineering-badge', name: 'Reliability' }],
        });
        initWallet.mockResolvedValue({
            invoke: {
                getLCNClient: () => ({
                    recognitionOAuth: {
                        getConsent: { query: getConsent },
                        listBadges: { query: listBadges },
                        decide: { mutate: decide },
                    },
                }),
            },
        });
    });

    it('shows the draft-only consent and sends the exact selection as the primary account', async () => {
        // Leave the RPC pending so the test can assert the payload without navigating away.
        decide.mockReturnValue(new Promise(() => undefined));
        show();

        expect(await screen.findByText(/ChatGPT can draft nominations/)).toHaveTextContent(
            /A person still reviews and approves/
        );
        expect(screen.getByRole('button', { name: 'Allow' })).toBeDisabled();
        expect(listBadges).not.toHaveBeenCalled();
        choose('Organization', 'engineering');
        await screen.findByRole('option', { name: 'Reliability' });
        expect(listBadges).toHaveBeenCalledWith(
            { request, organizationId: 'engineering' },
            expect.objectContaining({ signal: expect.any(AbortSignal) })
        );
        choose('Badge', 'engineering-badge');
        fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
        await waitFor(() =>
            expect(decide).toHaveBeenCalledWith(
                {
                    request,
                    selection: { organizationId: 'engineering', boostId: 'engineering-badge' },
                },
                expect.objectContaining({ signal: expect.any(AbortSignal) })
            )
        );
        expect(initWallet.mock.calls).toEqual([
            [undefined, true],
            [undefined, true],
            [undefined, true],
        ]);
    });

    it('clears the badge selection when the organization changes', async () => {
        show();
        await screen.findByRole('option', { name: 'Engineering' });
        choose('Organization', 'engineering');
        await screen.findByRole('option', { name: 'Reliability' });
        choose('Badge', 'engineering-badge');
        expect(screen.getByRole('button', { name: 'Allow' })).toBeEnabled();

        listBadges.mockResolvedValue({ badges: [] });
        choose('Organization', 'design');
        await screen.findByText(/no published badges available/);
        expect(screen.getByRole('button', { name: 'Allow' })).toBeDisabled();
        expect(decide).not.toHaveBeenCalled();
    });

    it('lets a user without an eligible organization decline without providing a selection', async () => {
        getConsent.mockResolvedValue({ clientName: 'ChatGPT', organizations: [] });
        decide.mockReturnValue(new Promise(() => undefined));
        show();
        await screen.findByText('No organizations are available for this account.');

        fireEvent.click(screen.getByRole('button', { name: 'Don’t allow' }));
        await waitFor(() =>
            expect(decide).toHaveBeenCalledWith(
                { request },
                expect.objectContaining({ signal: expect.any(AbortSignal) })
            )
        );
    });

    it.each(['/recognition/connect?request=invalid', `${path}&request=${request}`])(
        'rejects malformed or repeated request values',
        url => {
            show(url);
            expect(screen.getByRole('alert')).toHaveTextContent(/invalid or has expired/);
            expect(initWallet).not.toHaveBeenCalled();
        }
    );

    it.each([
        'javascript:alert(1)',
        'http://callback.example.test/',
        'https://user:password@callback.example.test/',
        '/relative',
    ])('rejects disallowed callback URLs', callback => {
        expect(() => validatedRecognitionRedirect(callback)).toThrow();
    });

    it('accepts a complete HTTPS callback from the authorization server', () => {
        const callback = 'https://chat.example.test/oauth/callback?code=synthetic&state=test';
        expect(validatedRecognitionRedirect(callback).href).toBe(callback);
    });
});
