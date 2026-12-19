// @vitest-environment jsdom
import React from 'react';
import {
    act,
    cleanup,
    fireEvent,
    render as renderWithContext,
    screen,
    waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

type Latest = {
    status: 'requested' | 'none_yet' | 'failed';
    requestId: string;
    requestedAt: string;
    receivedAt?: string;
    expectedBy?: string;
    deliveredAt?: string;
    deliveredCredentialUri?: string;
    retrying?: true;
};

const mocks = vi.hoisted(() => ({
    latest: undefined as Latest | undefined,
    reason: undefined as 'no_state_id' | 'reauth_required' | 'not_enabled' | undefined,
    flagOn: true,
    request: vi.fn(),
    arrival: vi.fn(),
    checkAgain: vi.fn(),
    isPollingExhausted: false,
    isLinkRejected: false,
    hasUnconfirmedRecord: false,
    newModal: vi.fn(),
    passportCard: vi.fn(),
    arrived: false,
    useTranscriptStatus: vi.fn(),
    useGetCredentials: vi.fn(),
    refetchStatus: vi.fn(),
    push: vi.fn(),
    issuerDid: 'did:issuer' as string | undefined,
    issuerProfileId: 'issuer-profile' as string | undefined,
    recordType: undefined as 'official' | 'unofficial' | undefined,
    indexGet: vi.fn(),
    read: vi.fn(),
    warn: vi.fn(),
}));

/**
 * In-memory Storage: Node 25 ships an experimental global `localStorage` that
 * shadows jsdom's and lacks `clear()`.
 */
const memoryStorage = (() => {
    const store = new Map<string, string>();
    return {
        get length() {
            return store.size;
        },
        clear: () => store.clear(),
        getItem: (key: string) => store.get(key) ?? null,
        key: (index: number) => [...store.keys()][index] ?? null,
        removeItem: (key: string) => void store.delete(key),
        setItem: (key: string, value: string) => void store.set(key, String(value)),
    } as Storage;
})();
vi.stubGlobal('localStorage', memoryStorage);

vi.mock('react-router', async () => {
    const { navigateFromHistory } = await import('learn-card-base/test-utils/navigateFromHistory');
    return { useNavigate: () => navigateFromHistory({ push: mocks.push }) };
});
const wallet = {
    id: { did: () => 'did:user' },
    index: { LearnCloud: { get: mocks.indexGet } },
    read: { get: mocks.read },
};
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const render = (ui: React.ReactElement) =>
    renderWithContext(ui, {
        wrapper: ({ children }) => (
            <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        ),
    });
vi.mock('learn-card-base', () => ({
    useTranscriptStatus: (enabled: boolean) => {
        mocks.useTranscriptStatus(enabled);
        return {
            data: {
                eligible: !mocks.reason,
                reason: mocks.reason,
                issuerDid: mocks.issuerDid,
                issuerProfileId: mocks.issuerProfileId,
                recordType: mocks.recordType,
                stateDisplayName: 'Example',
                latest: mocks.latest,
            },
            isFetched: true,
            refetch: mocks.refetchStatus,
        };
    },
    useRequestTranscript: () => ({ mutateAsync: mocks.request }),
    useFeatureConfig: () => ({ classlinkTranscriptOptIn: mocks.flagOn }),
    useGetCredentials: (...args: unknown[]) => {
        mocks.useGetCredentials(...args);
        return {
            data: mocks.arrived ? [{ vc: { type: ['ClrCredential'] }, uri: 'lc:t' }] : [],
        };
    },
    useWallet: () => ({ initWallet: async () => wallet }),
    walletStore: { use: { wallet: () => wallet } },
    switchedProfileStore: { use: { switchedDid: () => undefined } },
    getLogger: () => ({ warn: mocks.warn }),
    useModal: () => ({ newModal: mocks.newModal }),
    getIssuerDid: (vc: { issuer: string | { id: string } }) =>
        typeof vc.issuer === 'string' ? vc.issuer : vc.issuer?.id,
    Checkbox: ({ onChange, label }: { onChange: (value: boolean) => void; label: string }) => (
        <input
            type="checkbox"
            aria-label={label}
            onChange={event => onChange(event.target.checked)}
        />
    ),
}));
vi.mock('learn-card-base/react-query/mutations/firebase', () => ({
    useClassLinkAuthorizeUrl: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('../../hooks/useTranscriptArrival', () => ({
    useTranscriptArrival: (params: unknown) => {
        mocks.arrival(params);
        return {
            isPollingExhausted: mocks.isPollingExhausted,
            isLinkRejected: mocks.isLinkRejected,
            hasUnconfirmedRecord: mocks.hasUnconfirmedRecord,
            checkAgain: mocks.checkAgain,
        };
    },
}));
vi.mock('../../pages/wallet/activity-feed/PassportCredentialCard', () => ({
    default: (props: { record: { uri: string; category?: string } }) => {
        mocks.passportCard(props);
        return <div data-testid="passport-credential-card" />;
    },
}));
vi.mock('learn-card-base/helpers/credentials/clr/display', () => ({
    normalizeClrTranscriptDisplayModel: () => ({ header: {}, summary: {} }),
}));
vi.mock('@analytics', () => ({ useAnalytics: () => ({ track: vi.fn() }), AnalyticsEvents: {} }));
vi.mock('../../providers/AuthCoordinatorProvider', () => ({
    useAppAuth: () => ({ state: { status: 'ready' } }),
}));
vi.mock('../../auth/classlink/startClassLinkLogin', () => ({ runClassLinkLogin: vi.fn() }));

import {
    TranscriptOptInCard,
    TRANSCRIPT_RETRY_STATUS_REFRESH_MS,
    TRANSCRIPT_STALE_AFTER_MS,
} from './TranscriptOptInCard';
import {
    getTranscriptReceiptKey,
    readTranscriptReceipt,
    storeTranscriptReceipt,
} from '../../hooks/transcriptReceipt';

afterEach(() => {
    cleanup();
    queryClient.clear();
    vi.useRealTimers();
});

beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkAgain.mockReset().mockResolvedValue('not_found');
    mocks.refetchStatus.mockReset().mockResolvedValue({ isError: false });
    localStorage.clear();
    mocks.latest = undefined;
    mocks.reason = undefined;
    mocks.arrived = false;
    mocks.flagOn = true;
    mocks.isPollingExhausted = false;
    mocks.isLinkRejected = false;
    mocks.hasUnconfirmedRecord = false;
    mocks.issuerDid = 'did:issuer';
    mocks.issuerProfileId = 'issuer-profile';
    mocks.recordType = undefined;
    mocks.indexGet.mockReset().mockResolvedValue([]);
    mocks.passportCard.mockReset();
    mocks.read.mockReset().mockResolvedValue(undefined);
});

describe('TranscriptOptInCard', () => {
    const received = () => {
        mocks.latest = {
            status: 'requested',
            requestId: 'r1',
            requestedAt: new Date().toISOString(),
            receivedAt: new Date().toISOString(),
        };
    };

    it('resolves a stored receipt through the shared query even when the index is stale', async () => {
        received();
        const vc = { issuer: 'did:issuer', type: ['VerifiableCredential', 'ClrCredential'] };
        mocks.read.mockResolvedValue(vc);
        // Reproduce the core cache-first list, which never contains the new transcript.
        expect(await wallet.index.LearnCloud.get({})).toEqual([]);
        storeTranscriptReceipt('did:user', 'r1', 'lc:transcript');
        const key = getTranscriptReceiptKey('did:user', 'r1');
        expect(key).toMatch(/^transcript_receipt:[a-f0-9]{64}$/);
        expect(readTranscriptReceipt('did:other', 'r1')).toBeNull();
        render(<TranscriptOptInCard source="school_connect" />);
        await screen.findByTestId('passport-credential-card');
        expect(mocks.read).toHaveBeenCalledWith('lc:transcript');
        expect(
            queryClient.getQueryData(['useGetResolvedCredential', 'lc:transcript', 'did:user'])
        ).toEqual(vc);
        expect(mocks.indexGet.mock.calls.filter(([query]) => !query.uri)).toHaveLength(1);
    });

    it.each(['did:issuer', { id: 'did:issuer' }])(
        'discovers and stores a fresh all-category transcript with issuer %j',
        async issuer => {
            received();
            mocks.indexGet.mockImplementation((_query, options) =>
                Promise.resolve(
                    options?.cache === 'skip-cache'
                        ? [{ uri: 'lc:transcript', category: 'Achievement' }]
                        : []
                )
            );
            mocks.read.mockResolvedValue({
                issuer,
                type: ['VerifiableCredential', 'ClrCredential'],
            });
            expect(await wallet.index.LearnCloud.get({})).toEqual([]);
            render(<TranscriptOptInCard source="school_connect" />);
            await screen.findByTestId('passport-credential-card');
            // Shown as its Passport card, under the category the wallet index stored.
            await waitFor(() =>
                expect(mocks.passportCard).toHaveBeenLastCalledWith({
                    className: 'w-fit',
                    record: expect.objectContaining({
                        uri: 'lc:transcript',
                        category: 'Achievement',
                    }),
                })
            );
            expect(mocks.indexGet).toHaveBeenCalledWith({}, { cache: 'skip-cache' });
            expect(readTranscriptReceipt('did:user', 'r1')).toBe('lc:transcript');
        }
    );

    it('offers Passport after ten seconds, including a stalled lookup, with a fixed-code warning', async () => {
        vi.useFakeTimers();
        received();
        mocks.indexGet.mockImplementation(() => new Promise(() => {}));
        render(<TranscriptOptInCard source="school_connect" />);
        expect(screen.getByText('Finishing up…')).toBeTruthy();
        await act(async () => vi.advanceTimersByTimeAsync(9_999));
        expect(screen.queryByText("It's in your Passport.")).toBeNull();
        await act(async () => vi.advanceTimersByTimeAsync(1));
        expect(screen.getByText("It's in your Passport.")).toBeTruthy();
        expect(screen.queryByText('Finishing up…')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'View in Passport' }));
        expect(mocks.push).toHaveBeenCalledWith('/passport');
        expect(mocks.warn).toHaveBeenCalledExactlyOnceWith('transcript-display.resolution.timeout');
    });

    it.each(['received', 'ineligible', 'disabled'])('hides the Passport banner when %s', state => {
        if (state === 'received') received();
        if (state === 'ineligible') mocks.reason = 'no_state_id';
        if (state === 'disabled') mocks.flagOn = false;
        const { container } = render(<TranscriptOptInCard source="wallet" variant="banner" />);
        expect(container.innerHTML).toBe('');
    });

    it.each([
        [undefined, 'Get your transcript', 'Get it'],
        ['requested', 'Your school is preparing your transcript.', undefined],
        ['failed', "We couldn't reach your school records", 'Try Again'],
        ['none_yet', "We couldn't reach your school records", 'Try Again'],
    ] as const)('shows a compact %s banner', (status, text, action) => {
        if (status)
            mocks.latest = { status, requestId: 'r1', requestedAt: new Date().toISOString() };
        render(<TranscriptOptInCard source="wallet" variant="banner" />);
        expect(screen.getByText(text)).toBeTruthy();
        expect(screen.queryByTestId('transcript-optin-card')).toBeNull();
        expect(screen.queryByRole('checkbox')).toBeNull();
        if (action) {
            fireEvent.click(screen.getByRole('button', { name: action }));
            expect(mocks.push).toHaveBeenCalledWith('/school-connect');
        } else expect(screen.queryByRole('button')).toBeNull();
    });

    it.each([
        ['official', 'Get your official transcript'],
        ['unofficial', 'Get your unofficial transcript'],
    ] as const)('labels the banner when the issuer sends %s records', (recordType, text) => {
        mocks.recordType = recordType;
        render(<TranscriptOptInCard source="wallet" variant="banner" />);
        expect(screen.getByText(text)).toBeTruthy();
    });

    it('uses the request ID immediately and then the server arrival after a same-session request', async () => {
        const result = {
            status: 'requested' as const,
            requestId: 'request-test',
            requestedAt: new Date().toISOString(),
        };
        mocks.request.mockResolvedValue(result);
        const { rerender } = render(<TranscriptOptInCard source="wallet" />);
        fireEvent.click(screen.getByRole('checkbox'));
        fireEvent.click(screen.getByTestId('transcript-optin-submit'));
        await waitFor(() =>
            expect(mocks.arrival).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    ...result,
                    issuerDid: 'did:issuer',
                    issuerProfileId: 'issuer-profile',
                })
            )
        );
        mocks.latest = { ...result, receivedAt: new Date().toISOString() };
        mocks.arrived = true;
        rerender(<TranscriptOptInCard source="wallet" />);
        expect(mocks.arrival).toHaveBeenLastCalledWith(
            expect.objectContaining({ receivedAt: mocks.latest.receivedAt })
        );
        expect(screen.getByText('Added to your account')).toBeTruthy();
    });

    it('fetches nothing and renders nothing when the tenant flag is off', () => {
        mocks.flagOn = false;
        const { container } = render(<TranscriptOptInCard source="wallet" />);
        expect(container.innerHTML).toBe('');
        expect(mocks.useTranscriptStatus).not.toHaveBeenCalled();
        expect(mocks.useGetCredentials).not.toHaveBeenCalled();
        expect(mocks.arrival).not.toHaveBeenCalled();
    });

    it('does not resolve wallet credentials before a transcript was received', () => {
        render(<TranscriptOptInCard source="wallet" />);
        expect(screen.getByTestId('transcript-optin-submit')).toBeTruthy();
        expect(mocks.useGetCredentials).not.toHaveBeenCalled();
    });

    it('shows the received state (not the opt-in form) while the credential is still resolving', () => {
        mocks.latest = {
            status: 'requested',
            requestId: 'r1',
            requestedAt: new Date().toISOString(),
            receivedAt: new Date().toISOString(),
        };
        mocks.arrived = false;
        render(<TranscriptOptInCard source="wallet" />);
        expect(screen.getByText('Added to your account')).toBeTruthy();
        expect(screen.getByTestId('transcript-optin-received-pending')).toBeTruthy();
        expect(screen.queryByTestId('transcript-optin-submit')).toBeNull();
    });

    it('shows a waiting state for a fresh request', () => {
        mocks.latest = {
            status: 'requested',
            requestId: 'r1',
            requestedAt: new Date().toISOString(),
        };
        render(<TranscriptOptInCard source="wallet" />);
        expect(screen.getByText(/Your school is preparing your transcript/)).toBeTruthy();
        expect(screen.queryByTestId('transcript-optin-stale')).toBeNull();
    });

    it('keeps refreshing the status every minute while the school is being retried', async () => {
        vi.useFakeTimers();
        try {
            mocks.latest = {
                status: 'requested',
                requestId: 'r1',
                requestedAt: new Date().toISOString(),
                retrying: true,
            };
            const { rerender } = render(<TranscriptOptInCard source="wallet" />);
            expect(mocks.refetchStatus).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(TRANSCRIPT_RETRY_STATUS_REFRESH_MS);
            expect(mocks.refetchStatus).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(TRANSCRIPT_RETRY_STATUS_REFRESH_MS);
            expect(mocks.refetchStatus).toHaveBeenCalledTimes(2);

            const { retrying: _done, ...notRetrying } = mocks.latest;
            mocks.latest = notRetrying;
            rerender(<TranscriptOptInCard source="wallet" />);
            await vi.advanceTimersByTimeAsync(TRANSCRIPT_RETRY_STATUS_REFRESH_MS * 3);
            expect(mocks.refetchStatus).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('says the school is being retried, not that the request failed', () => {
        mocks.latest = {
            status: 'requested',
            requestId: 'r1',
            requestedAt: new Date().toISOString(),
            retrying: true,
        };
        render(<TranscriptOptInCard source="wallet" />);
        expect(screen.getByTestId('transcript-optin-retrying').textContent).toBe(
            "We're getting your transcript from your school. We'll let you know."
        );
        expect(screen.queryByRole('alert')).toBeNull();
        cleanup();
        render(<TranscriptOptInCard source="wallet" variant="banner" />);
        expect(
            screen.getByText("We're getting your transcript from your school. We'll let you know.")
        ).toBeTruthy();
    });

    it('shows the arrived state as soon as the server linked a delivery', () => {
        mocks.latest = {
            status: 'requested',
            requestId: 'r1',
            requestedAt: new Date().toISOString(),
            deliveredAt: new Date().toISOString(),
            deliveredCredentialUri: 'lc:network:example:credential:1',
        };
        render(<TranscriptOptInCard source="wallet" />);
        expect(screen.getByTestId('transcript-optin-arrived')).toBeTruthy();
        expect(screen.getByText('Arrived')).toBeTruthy();
        expect(
            screen.getByText('Your transcript arrived. Adding it to your Passport…')
        ).toBeTruthy();
        expect(screen.queryByTestId('transcript-optin-waiting')).toBeNull();
        expect(screen.queryByText(/Your school is preparing your transcript/)).toBeNull();
        expect(mocks.arrival).toHaveBeenLastCalledWith(
            expect.objectContaining({
                requestId: 'r1',
                deliveredCredentialUri: 'lc:network:example:credential:1',
            })
        );
    });

    it('offers a re-check when a linked delivery has not been added for a long time', () => {
        mocks.isPollingExhausted = true;
        mocks.latest = {
            status: 'requested',
            requestId: 'r1',
            requestedAt: new Date().toISOString(),
            deliveredAt: new Date().toISOString(),
            deliveredCredentialUri: 'lc:network:example:credential:1',
        };
        render(<TranscriptOptInCard source="wallet" />);
        fireEvent.click(screen.getByTestId('transcript-optin-check-again'));
        expect(mocks.checkAgain).toHaveBeenCalledTimes(1);
    });

    it('offers a re-check for an early linked delivery even before the issuer estimate', () => {
        mocks.isPollingExhausted = true;
        mocks.latest = {
            status: 'requested',
            requestId: 'r1',
            requestedAt: new Date().toISOString(),
            expectedBy: new Date(Date.now() + 6 * 60 * 60_000).toISOString(),
            deliveredAt: new Date().toISOString(),
            deliveredCredentialUri: 'lc:network:example:credential:1',
        };
        render(<TranscriptOptInCard source="wallet" />);
        expect(screen.getByTestId('transcript-optin-arrived')).toBeTruthy();
        fireEvent.click(screen.getByTestId('transcript-optin-check-again'));
        expect(mocks.checkAgain).toHaveBeenCalledTimes(1);
    });

    it('stops saying it is adding a linked delivery that failed the checks', () => {
        mocks.isLinkRejected = true;
        mocks.latest = {
            status: 'requested',
            requestId: 'r1',
            requestedAt: new Date().toISOString(),
            deliveredAt: new Date().toISOString(),
            deliveredCredentialUri: 'lc:network:example:credential:1',
        };
        render(<TranscriptOptInCard source="wallet" />);
        expect(screen.queryByTestId('transcript-optin-arrived')).toBeNull();
        expect(
            screen.queryByText('Your transcript arrived. Adding it to your Passport…')
        ).toBeNull();
        fireEvent.click(screen.getByTestId('transcript-optin-check-again'));
        expect(mocks.checkAgain).toHaveBeenCalledTimes(1);
    });

    describe('when the school sent a record that could not be confirmed', () => {
        beforeEach(() => {
            mocks.hasUnconfirmedRecord = true;
            mocks.latest = {
                status: 'requested',
                requestId: 'r1',
                requestedAt: new Date().toISOString(),
                deliveredAt: new Date().toISOString(),
                deliveredCredentialUri: 'lc:network:example:credential:1',
            };
        });

        it('says so instead of waiting, and requests again in place of that request', async () => {
            mocks.request.mockResolvedValue({
                status: 'requested',
                requestId: 'r2',
                requestedAt: new Date().toISOString(),
            });
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.getByTestId('transcript-optin-unconfirmed')).toBeTruthy();
            expect(
                screen.getByText(
                    "We received a record from your school but couldn't confirm it. Contact your school or try again."
                )
            ).toBeTruthy();
            expect(screen.queryByTestId('transcript-optin-arrived')).toBeNull();
            expect(screen.queryByTestId('transcript-optin-waiting')).toBeNull();

            const again = screen.getByTestId('transcript-optin-submit') as HTMLButtonElement;
            expect(again.textContent).toBe('Request Again');
            expect(again.disabled).toBe(true);
            fireEvent.click(screen.getByRole('checkbox'));
            fireEvent.click(again);
            await waitFor(() =>
                expect(mocks.request).toHaveBeenCalledExactlyOnceWith({ replaceRequestId: 'r1' })
            );
        });

        it('asks to reconnect first when ClassLink auth has aged out', () => {
            mocks.reason = 'reauth_required';
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.getByTestId('transcript-optin-unconfirmed')).toBeTruthy();
            expect(screen.getByTestId('transcript-optin-reauth')).toBeTruthy();
            expect(screen.queryByTestId('transcript-optin-submit')).toBeNull();
        });

        it('shows the banner as needing attention', () => {
            render(<TranscriptOptInCard source="wallet" variant="banner" />);
            expect(
                screen.getByText("We couldn't confirm the record from your school")
            ).toBeTruthy();
            fireEvent.click(screen.getByText('Try Again'));
            expect(mocks.push).toHaveBeenCalledWith('/school-connect');
        });
    });

    it('shows untrackable state when issuerDid or issuerProfileId is missing', () => {
        mocks.issuerDid = undefined;
        mocks.latest = {
            status: 'requested',
            requestId: 'r1',
            requestedAt: new Date().toISOString(),
        };
        render(<TranscriptOptInCard source="wallet" />);
        expect(screen.getByText(/Request Sent/)).toBeTruthy();
        expect(screen.getByText(/We'll notify you when it arrives/)).toBeTruthy();
        expect(screen.queryByTestId('transcript-optin-stale')).toBeNull();
    });

    it('offers a recoverable path when a request has been outstanding for over a day', () => {
        mocks.latest = {
            status: 'requested',
            requestId: 'r1',
            requestedAt: new Date(Date.now() - TRANSCRIPT_STALE_AFTER_MS - 1000).toISOString(),
        };
        render(<TranscriptOptInCard source="wallet" />);
        expect(screen.getByTestId('transcript-optin-stale')).toBeTruthy();

        fireEvent.click(screen.getByTestId('transcript-optin-check-again'));
        expect(mocks.checkAgain).toHaveBeenCalledTimes(1);
        expect(mocks.refetchStatus).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByTestId('transcript-optin-open-notifications'));
        expect(mocks.push).toHaveBeenCalledWith('/notifications');
    });

    it('offers the recoverable path once polling for the session is exhausted', () => {
        mocks.isPollingExhausted = true;
        mocks.latest = {
            status: 'requested',
            requestId: 'r1',
            requestedAt: new Date().toISOString(),
        };
        render(<TranscriptOptInCard source="wallet" />);
        expect(screen.getByTestId('transcript-optin-stale')).toBeTruthy();
    });

    describe('manual checks', () => {
        const waiting = (requestedAgoMs = 0, requestId = 'r1'): void => {
            mocks.latest = {
                status: 'requested',
                requestId,
                requestedAt: new Date(Date.now() - requestedAgoMs).toISOString(),
            };
        };

        it('shows that Check now is working, then says nothing has arrived yet', async () => {
            let finish: () => void = () => undefined;
            mocks.checkAgain.mockReturnValueOnce(
                new Promise<string>(resolve => (finish = () => resolve('not_found')))
            );
            waiting();
            render(<TranscriptOptInCard source="wallet" />);

            const button = screen.getByTestId('transcript-optin-check-now') as HTMLButtonElement;
            fireEvent.click(button);
            expect(mocks.checkAgain).toHaveBeenCalledTimes(1);
            expect(mocks.refetchStatus).toHaveBeenCalledTimes(1);
            expect(button.disabled).toBe(true);
            expect(button.getAttribute('aria-busy')).toBe('true');
            expect(button.textContent).toBe('Checking…');
            // A second tap while checking is ignored.
            fireEvent.click(button);
            expect(mocks.checkAgain).toHaveBeenCalledTimes(1);

            await act(async () => finish());
            const notYet = await screen.findByTestId(
                'transcript-optin-not-here-yet',
                {},
                { timeout: 3000 }
            );
            expect(notYet.getAttribute('role')).toBe('status');
            expect(notYet.textContent).toBe("Not here yet. We'll keep watching.");
            expect(button.disabled).toBe(false);
            expect(button.textContent).toBe('Check now');
        });

        it('says the check could not run instead of "not here yet" when it fails', async () => {
            mocks.checkAgain.mockResolvedValueOnce('failed');
            waiting(TRANSCRIPT_STALE_AFTER_MS + 1000);
            render(<TranscriptOptInCard source="wallet" />);
            fireEvent.click(screen.getByTestId('transcript-optin-check-again'));
            const failed = await screen.findByTestId(
                'transcript-optin-check-failed',
                {},
                { timeout: 3000 }
            );
            expect(failed.getAttribute('role')).toBe('status');
            expect(failed.textContent).toBe("We couldn't check just now. Try again in a moment.");
            expect(screen.queryByTestId('transcript-optin-not-here-yet')).toBeNull();
        });

        it.each([
            [
                'the check rejects',
                () => mocks.checkAgain.mockRejectedValueOnce(new Error('offline')),
            ],
            [
                'the status refresh fails',
                () => mocks.refetchStatus.mockResolvedValueOnce({ isError: true }),
            ],
            [
                'the status refresh rejects',
                () => mocks.refetchStatus.mockRejectedValueOnce(new Error('offline')),
            ],
        ])('reports a failed check when %s', async (_label, arrange) => {
            arrange();
            waiting();
            render(<TranscriptOptInCard source="wallet" />);
            fireEvent.click(screen.getByTestId('transcript-optin-check-now'));
            expect(
                await screen.findByTestId('transcript-optin-check-failed', {}, { timeout: 3000 })
            ).toBeTruthy();
        });

        it('shows neither message when the check found something', async () => {
            mocks.checkAgain.mockResolvedValueOnce('found');
            waiting();
            render(<TranscriptOptInCard source="wallet" />);
            const button = screen.getByTestId('transcript-optin-check-now') as HTMLButtonElement;
            fireEvent.click(button);
            await waitFor(() => expect(button.disabled).toBe(false), { timeout: 3000 });
            expect(screen.queryByTestId('transcript-optin-not-here-yet')).toBeNull();
            expect(screen.queryByTestId('transcript-optin-check-failed')).toBeNull();
        });

        it('forgets the last check when a new request replaces the old one', async () => {
            waiting();
            const view = render(<TranscriptOptInCard source="wallet" />);
            fireEvent.click(screen.getByTestId('transcript-optin-check-now'));
            await screen.findByTestId('transcript-optin-not-here-yet', {}, { timeout: 3000 });

            waiting(0, 'r2');
            view.rerender(<TranscriptOptInCard source="wallet" />);
            await waitFor(() =>
                expect(screen.queryByTestId('transcript-optin-not-here-yet')).toBeNull()
            );
        });

        it('offers to request again once a day has passed with nothing', async () => {
            mocks.request.mockResolvedValue({
                status: 'requested',
                requestId: 'r2',
                requestedAt: new Date().toISOString(),
            });
            waiting(TRANSCRIPT_STALE_AFTER_MS + 1000);
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.getByTestId('transcript-optin-stale-request')).toBeTruthy();
            // Consent stays behind an explicit choice, so the waiting state is not a form.
            expect(screen.queryByTestId('transcript-optin-submit')).toBeNull();

            fireEvent.click(screen.getByTestId('transcript-optin-stale-request-reveal'));
            fireEvent.click(screen.getByRole('checkbox'));
            fireEvent.click(screen.getByTestId('transcript-optin-submit'));
            await waitFor(() =>
                expect(mocks.request).toHaveBeenCalledExactlyOnceWith({ replaceRequestId: 'r1' })
            );
        });

        it('asks to reconnect before a stale request again when ClassLink auth aged out', () => {
            mocks.reason = 'reauth_required';
            waiting(TRANSCRIPT_STALE_AFTER_MS + 1000);
            render(<TranscriptOptInCard source="wallet" />);
            fireEvent.click(screen.getByTestId('transcript-optin-stale-request-reveal'));
            expect(screen.getByTestId('transcript-optin-reauth')).toBeTruthy();
            expect(screen.queryByTestId('transcript-optin-submit')).toBeNull();
        });

        it('does not offer a stale request again before a day, or while the server retries', () => {
            mocks.isPollingExhausted = true;
            waiting();
            const view = render(<TranscriptOptInCard source="wallet" />);
            expect(screen.getByTestId('transcript-optin-stale')).toBeTruthy();
            expect(screen.queryByTestId('transcript-optin-stale-request')).toBeNull();
            view.unmount();

            mocks.latest = {
                status: 'requested',
                requestId: 'r1',
                requestedAt: new Date(Date.now() - TRANSCRIPT_STALE_AFTER_MS - 1000).toISOString(),
                retrying: true,
            };
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.queryByTestId('transcript-optin-stale-request')).toBeNull();
        });

        it('points a long-unadded delivery to notifications as well as Check again', () => {
            mocks.isPollingExhausted = true;
            mocks.latest = {
                status: 'requested',
                requestId: 'r1',
                requestedAt: new Date().toISOString(),
                deliveredAt: new Date().toISOString(),
                deliveredCredentialUri: 'lc:network:example:credential:1',
            };
            render(<TranscriptOptInCard source="wallet" />);
            fireEvent.click(screen.getByTestId('transcript-optin-open-notifications'));
            expect(mocks.push).toHaveBeenCalledWith('/notifications');
        });
    });

    describe('with a delivery estimate from the school', () => {
        const pending = (requestedAgoMs: number, expectedInMs: number): Latest => {
            const now = Date.now();
            return {
                status: 'requested',
                requestId: 'r1',
                requestedAt: new Date(now - requestedAgoMs).toISOString(),
                expectedBy: new Date(now + expectedInMs).toISOString(),
            };
        };

        it('shows a progress bar for a request expected within a couple of minutes', () => {
            mocks.latest = pending(10_000, 110_000);
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.getByRole('progressbar').getAttribute('aria-valuetext')).toBe(
                'About 2 minutes left'
            );
        });

        it('says when to expect a longer delivery', () => {
            mocks.latest = pending(60_000, 3 * 60 * 60_000);
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.getByTestId('transcript-optin-waiting').textContent).toBe(
                'Expected in 3 hours'
            );
            expect(screen.queryByRole('progressbar')).toBeNull();
        });

        it('waits for the estimate before offering recovery, even after polling stops', () => {
            mocks.isPollingExhausted = true;
            mocks.latest = pending(60 * 60_000, 2 * 24 * 60 * 60_000);
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.queryByTestId('transcript-optin-stale')).toBeNull();
        });

        it('drops the progress bar for a short estimate that was missed long ago', () => {
            mocks.latest = pending(3 * 60 * 60_000, -(3 * 60 * 60_000 - 120_000));
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.queryByRole('progressbar')).toBeNull();
            expect(screen.getByTestId('transcript-optin-waiting').textContent).toBe('Waiting');
            expect(screen.queryByTestId('transcript-optin-stale')).toBeNull();
        });

        it('drops the progress bar exactly when the estimate grace expires', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-11-10T12:00:00.000Z'));
            mocks.latest = pending(0, 120_000);
            render(<TranscriptOptInCard source="wallet" />);

            await act(async () => vi.advanceTimersByTimeAsync(179_999));
            expect(screen.getByRole('progressbar')).toBeTruthy();

            await act(async () => vi.advanceTimersByTimeAsync(1));
            expect(screen.queryByRole('progressbar')).toBeNull();
            expect(screen.getByTestId('transcript-optin-waiting').textContent).toBe('Waiting');
            expect(screen.queryByTestId('transcript-optin-stale')).toBeNull();
        });

        it.each([false, true])(
            'offers recovery exactly at the stale deadline (estimate: %s)',
            async withEstimate => {
                vi.useFakeTimers();
                vi.setSystemTime(new Date('2026-11-10T12:00:00.000Z'));
                mocks.latest = pending(
                    TRANSCRIPT_STALE_AFTER_MS + 60_000,
                    -TRANSCRIPT_STALE_AFTER_MS + 1_000
                );
                if (!withEstimate) {
                    mocks.latest.requestedAt = new Date(
                        Date.now() - TRANSCRIPT_STALE_AFTER_MS + 1_000
                    ).toISOString();
                    delete mocks.latest.expectedBy;
                }
                render(<TranscriptOptInCard source="wallet" />);

                await act(async () => vi.advanceTimersByTimeAsync(999));
                expect(screen.queryByTestId('transcript-optin-stale')).toBeNull();

                await act(async () => vi.advanceTimersByTimeAsync(1));
                expect(screen.getByTestId('transcript-optin-stale')).toBeTruthy();
                expect(screen.getByTestId('transcript-optin-open-notifications')).toBeTruthy();
            }
        );

        it('updates on its own when an estimate passes after polling has stopped', () => {
            vi.useFakeTimers({ shouldAdvanceTime: true });
            try {
                mocks.isPollingExhausted = true;
                mocks.latest = pending(31 * 60_000, 50 * 60_000);
                render(<TranscriptOptInCard source="wallet" />);
                expect(screen.getByTestId('transcript-optin-waiting').textContent).toBe(
                    'Expected in 50 minutes'
                );
                expect(screen.queryByTestId('transcript-optin-stale')).toBeNull();

                act(() => {
                    vi.advanceTimersByTime(30 * 60_000);
                });
                expect(screen.getByTestId('transcript-optin-waiting').textContent).toBe(
                    'Expected in 20 minutes'
                );

                act(() => {
                    vi.advanceTimersByTime(20 * 60_000 + 1_000);
                });
                expect(screen.getByTestId('transcript-optin-stale')).toBeTruthy();
                expect(screen.getByTestId('transcript-optin-open-notifications')).toBeTruthy();
            } finally {
                vi.useRealTimers();
            }
        });

        it('offers recovery a day after a missed estimate', () => {
            mocks.latest = pending(
                3 * TRANSCRIPT_STALE_AFTER_MS,
                -TRANSCRIPT_STALE_AFTER_MS - 1000
            );
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.getByTestId('transcript-optin-stale')).toBeTruthy();
        });
    });

    describe('after a none_yet response', () => {
        const noneYet = (): Latest => ({
            status: 'none_yet',
            requestId: 'r-none',
            requestedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
        });

        it('offers a consented retry through the same request path', async () => {
            mocks.latest = noneYet();
            mocks.request.mockResolvedValue({
                status: 'requested',
                requestId: 'r2',
                requestedAt: new Date().toISOString(),
            });
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.getByText(/no transcript for you yet/)).toBeTruthy();
            const retry = screen.getByTestId('transcript-optin-submit') as HTMLButtonElement;
            expect(retry.textContent).toBe('Try Again');
            expect(retry.disabled).toBe(true);
            fireEvent.click(retry);
            expect(mocks.request).not.toHaveBeenCalled();

            fireEvent.click(screen.getByRole('checkbox'));
            fireEvent.click(retry);
            await waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(1));
        });

        it('surfaces the server budget error without losing the retry', async () => {
            mocks.latest = noneYet();
            mocks.request.mockRejectedValue(
                Object.assign(new Error('Please wait before requesting your transcript again.'), {
                    data: { code: 'TOO_MANY_REQUESTS' },
                })
            );
            render(<TranscriptOptInCard source="wallet" />);
            fireEvent.click(screen.getByRole('checkbox'));
            fireEvent.click(screen.getByTestId('transcript-optin-submit'));
            expect(await screen.findByRole('alert')).toBeTruthy();
            expect(screen.getByText(/Please wait before requesting/)).toBeTruthy();
            expect(screen.getByTestId('transcript-optin-submit')).toBeTruthy();
        });

        it('offers reconnect instead of a retry when ClassLink auth has aged out', () => {
            mocks.latest = noneYet();
            mocks.reason = 'reauth_required';
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.getByText(/no transcript for you yet/)).toBeTruthy();
            expect(screen.getByTestId('transcript-optin-reauth')).toBeTruthy();
            expect(screen.queryByTestId('transcript-optin-submit')).toBeNull();
        });
    });

    describe('when ClassLink auth has aged out (reauth_required)', () => {
        beforeEach(() => {
            mocks.reason = 'reauth_required';
        });

        it('still shows a received transcript instead of a reconnect prompt', async () => {
            mocks.latest = {
                status: 'requested',
                requestId: 'r1',
                requestedAt: new Date().toISOString(),
                receivedAt: new Date().toISOString(),
            };
            storeTranscriptReceipt('did:user', 'r1', 'lc:transcript');
            mocks.read.mockResolvedValue({ issuer: 'did:issuer', type: ['ClrCredential'] });
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.getByText('Added to your account')).toBeTruthy();
            expect(await screen.findByTestId('passport-credential-card')).toBeTruthy();
            expect(screen.queryByTestId('transcript-optin-reauth')).toBeNull();
        });

        it('still shows stale-request recovery controls', () => {
            mocks.latest = {
                status: 'requested',
                requestId: 'r1',
                requestedAt: new Date(Date.now() - TRANSCRIPT_STALE_AFTER_MS - 1000).toISOString(),
            };
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.getByTestId('transcript-optin-stale')).toBeTruthy();
            expect(screen.queryByTestId('transcript-optin-reauth')).toBeNull();
        });

        it('asks to reconnect before a first request', () => {
            render(<TranscriptOptInCard source="wallet" />);
            expect(screen.getByTestId('transcript-optin-reauth')).toBeTruthy();
            expect(screen.queryByTestId('transcript-optin-submit')).toBeNull();
        });
    });

    it('renders nothing when not enabled, even with a received transcript', () => {
        mocks.reason = 'not_enabled';
        mocks.latest = {
            status: 'requested',
            requestId: 'r1',
            requestedAt: new Date().toISOString(),
            receivedAt: new Date().toISOString(),
        };
        const { container } = render(<TranscriptOptInCard source="wallet" />);
        expect(container.innerHTML).toBe('');
    });
});
