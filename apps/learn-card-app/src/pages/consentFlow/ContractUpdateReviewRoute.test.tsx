import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ContractHelpers from '@learncard/helpers';
import ContractUpdateReviewRoute from './ContractUpdateReviewRoute';
vi.mock('../../i18n', () => ({ useLocale: () => 'en' }));

type RouteRecord = {
    uri: string;
    status?: string;
    consentedVersion: number;
    newOptionsUntil?: string;
    terms: { read: { credentials: { categories: Record<string, unknown> } } };
    contract: {
        uri: string;
        name: string;
        owner: { did: string };
        contract: { read: { credentials: { categories: Record<string, unknown> } } };
    };
    cumulativeUpdate: {
        kind: string;
        toVersion: number;
        diff: { added: unknown[]; removed: unknown[]; changed: unknown[] };
        preview: { headline: string; subhead: string; primaryLabel: string; rows: unknown[] };
    };
};

type ReviewTestProps = {
    preview: { headline: string };
    onAccept: (keys: string[]) => Promise<void>;
    onClose: () => void;
};

const state = vi.hoisted(() => ({
    records: [] as RouteRecord[],
    profile: { profileId: 'profile-1' } as { profileId: string } | null,
    profileLoading: false,
    walletReady: true,
    status: { status: 'live', consentedVersion: 0, currentVersion: 2 },
    mutateAsync: vi.fn(),
    refetch: vi.fn(),
    initWallet: vi.fn(),
    didAuthRedirect: vi.fn(),
    navigate: vi.fn(),
}));

vi.mock('learn-card-base', () => ({
    contractCategoryNameToCategoryMetadata: () => undefined,
    isConsentConflict: (error: unknown) => {
        if (!error || typeof error !== 'object' || !('data' in error)) return false;
        const data = error.data;
        return Boolean(
            data && typeof data === 'object' && 'code' in data && data.code === 'CONFLICT'
        );
    },
    useConsentedContracts: () => ({
        data: state.records,
        isLoading: false,
        refetch: state.refetch,
    }),
    useCurrentUser: () => ({}),
    useGetCurrentLCNUser: () => ({
        currentLCNUser: state.profile,
        currentLCNUserLoading: state.profileLoading,
    }),
    useUpdateTerms: () => ({ mutateAsync: state.mutateAsync }),
    useWallet: () => ({ initWallet: state.initWallet }),
}));
vi.mock('learn-card-base/stores/walletStore', () => ({
    walletStore: {
        use: { wallet: () => (state.walletReady ? { id: { did: () => 'did:key:review' } } : null) },
    },
}));
vi.mock('@tanstack/react-query', () => ({
    useQuery: () => ({ data: state.status, isLoading: false, isError: false }),
}));
vi.mock('@learncard/helpers', async () => ({
    ...(await vi.importActual<typeof ContractHelpers>('@learncard/helpers')),
    buildContractUpdatePreview: (input: {
        kind: string;
        name: string;
        diff: { added: unknown[] };
        translate: (key: string, values?: Record<string, unknown>) => string;
    }) => ({
        headline: `version-${state.records[0]?.cumulativeUpdate?.toVersion}`,
        subhead: `${input.name}-${input.kind}`,
        primaryLabel: input.translate('consentUpdate.action.continue'),
        rows: input.diff.added,
    }),
}));
vi.mock('./contractUpdateReview.helpers', () => ({
    applyContractUpdateScopeChoices: () => [],
    getDefaultEnabledOptionalUpdateScopeKeys: () => [],
    getEnabledOptionalUpdateScopeKeys: () => [],
    getUnchangedAccessScopes: () => [],
    isContractUpdateScopeEnabled: () => false,
}));
vi.mock('../../hooks/useGuardianGate', () => ({
    useGuardianGate: () => ({
        guardedAction: async (action: () => Promise<void>) => action(),
        isChildProfile: false,
    }),
}));
vi.mock('./issueConsentFlowDidAuth', () => ({
    getConsentFlowDidAuthRedirect: (...args: unknown[]) => state.didAuthRedirect(...args),
}));
vi.mock('react-router', async importOriginal => ({
    ...(await importOriginal<typeof import('react-router')>()),
    useNavigate: () => state.navigate,
}));
vi.mock('./ContractUpdateReview', () => ({
    default: (props: ReviewTestProps) => (
        <div>
            <p>{props.preview.headline}</p>
            <button type="button" onClick={() => void props.onAccept([]).catch(() => {})}>
                Accept
            </button>
            <button type="button" onClick={props.onClose}>
                Close
            </button>
        </div>
    ),
}));

const makeRecord = (toVersion: number, includeOptional = false): RouteRecord => {
    const optionalRow = {
        scope: { area: 'write', type: 'credential', key: 'CERTIFICATE', required: false },
        change: 'added',
        label: 'Certificate',
        subtitle: 'Optional',
    };
    const rows = includeOptional ? [optionalRow] : [];
    return {
        uri: 'record-uri',
        consentedVersion: 1,
        terms: { read: { credentials: { categories: {} } } },
        contract: {
            uri: 'contract-uri',
            name: 'Example',
            owner: { did: 'did:example:owner' },
            contract: { read: { credentials: { categories: {} } } },
        },
        cumulativeUpdate: {
            kind: 'requires_consent',
            toVersion,
            diff: { added: rows, removed: [], changed: [] },
            preview: { headline: 'server headline', subhead: '', primaryLabel: '', rows },
        },
    };
};

const showRoute = (search = '?uri=contract-uri') =>
    render(
        <MemoryRouter initialEntries={[`/consent-flow/review${search}`]}>
            <ContractUpdateReviewRoute />
        </MemoryRouter>
    );

beforeEach(() => {
    state.records = [makeRecord(2)];
    state.profile = { profileId: 'profile-1' };
    state.profileLoading = false;
    state.walletReady = true;
    state.status = { status: 'live', consentedVersion: 0, currentVersion: 2 };
    state.mutateAsync.mockReset().mockResolvedValue(true);
    state.initWallet.mockReset().mockResolvedValue({ id: { did: () => 'did:key:review' } });
    state.didAuthRedirect.mockReset().mockResolvedValue('https://partner.example/back?did=x');
    state.navigate.mockReset();
    state.refetch.mockReset().mockImplementation(async () => ({
        status: 'success',
        data: state.records,
    }));
});

describe('ContractUpdateReviewRoute', () => {
    it('keeps stale cached review controls unavailable until fresh consent data arrives', async () => {
        let finishRefetch!: (result: { status: string; data: RouteRecord[] }) => void;
        state.refetch.mockImplementation(
            () =>
                new Promise(resolve => {
                    finishRefetch = resolve;
                })
        );
        showRoute();
        expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
        expect(state.mutateAsync).not.toHaveBeenCalled();

        state.records = [makeRecord(2)];
        finishRefetch({ status: 'success', data: state.records });
        await waitFor(() => expect(screen.getByRole('button', { name: 'Accept' })).toBeVisible());
        fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
        await waitFor(() => expect(state.mutateAsync).toHaveBeenCalledOnce());
    });

    it('keeps stale review controls blocked and exposes retry after refetch failure', async () => {
        state.refetch.mockRejectedValue(new Error('network unavailable'));
        showRoute();
        expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible();
        expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
        expect(state.mutateAsync).not.toHaveBeenCalled();
    });
    it('waits for wallet profile prerequisites instead of flashing unavailable on cold start', () => {
        state.profile = null;
        state.profileLoading = true;
        showRoute();
        expect(screen.getByRole('main').getAttribute('aria-live')).toBe('polite');
        expect(screen.queryByText('This update is no longer available.')).toBeNull();
    });

    it('waits while the reconstructed wallet is absent and queries are disabled', () => {
        state.walletReady = false;
        state.profile = null;
        state.profileLoading = false;
        state.records = [];
        showRoute();
        expect(within(screen.getByRole('main')).getByRole('progressbar')).toBeTruthy();
        expect(screen.queryByText('This update is no longer available.')).toBeNull();
    });

    describe('opened by a partner app with returnTo', () => {
        const returnTo = 'https://partner.example/back';
        const search = `?uri=contract-uri&returnTo=${encodeURIComponent(returnTo)}`;
        const originalLocation = window.location;

        beforeEach(() => {
            Object.defineProperty(window, 'location', {
                configurable: true,
                value: { ...originalLocation, href: 'http://localhost/consent-flow/review' },
            });
        });
        afterEach(() => {
            Object.defineProperty(window, 'location', {
                configurable: true,
                value: originalLocation,
            });
        });

        it('sends the person back once their consent is live again', async () => {
            showRoute(search);
            fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
            await waitFor(() => expect(state.mutateAsync).toHaveBeenCalledOnce());
            state.records = [{ ...makeRecord(2), status: 'live' }];

            fireEvent.click(screen.getByRole('button', { name: 'Close' }));

            await waitFor(() =>
                expect(window.location.href).toBe('https://partner.example/back?did=x')
            );
            expect(state.didAuthRedirect).toHaveBeenCalledWith(
                expect.objectContaining({
                    contractUri: 'contract-uri',
                    ownerDid: 'did:example:owner',
                    returnTo,
                })
            );
            expect(state.navigate).not.toHaveBeenCalled();
        });

        it.each(['needs_reconsent', 'suspended', 'withdrawn'])(
            'stays in LearnCard when the consent is still %s',
            async status => {
                state.records = [{ ...makeRecord(2), status }];
                showRoute(search);
                fireEvent.click(await screen.findByRole('button', { name: 'Close' }));

                await waitFor(() => expect(state.navigate).toHaveBeenCalled());
                expect(state.didAuthRedirect).not.toHaveBeenCalled();
                expect(window.location.href).toBe('http://localhost/consent-flow/review');
            }
        );

        it('stays in LearnCard when the callback is refused', async () => {
            state.records = [{ ...makeRecord(2), status: 'live' }];
            state.didAuthRedirect.mockRejectedValue(new Error('Invalid DID Auth domain'));
            showRoute(search);
            fireEvent.click(await screen.findByRole('button', { name: 'Close' }));

            await waitFor(() => expect(state.navigate).toHaveBeenCalled());
            expect(window.location.href).toBe('http://localhost/consent-flow/review');
        });
    });

    it('closes in-app as before when no partner sent the person here', async () => {
        state.records = [{ ...makeRecord(2), status: 'live' }];
        showRoute();
        fireEvent.click(await screen.findByRole('button', { name: 'Close' }));

        await waitFor(() => expect(state.navigate).toHaveBeenCalled());
        expect(state.didAuthRedirect).not.toHaveBeenCalled();
    });
});
