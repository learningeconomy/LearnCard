import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory } from 'history';
import { Router, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setLocale } from '../../paraglide/runtime.js';
import DeveloperPortalRoutes from './DeveloperPortalRoutes';
import { clearReferralPromotion } from './guides/useCases/referrals/referralPromotionLink';
import {
    createReferralProgramDraft,
    validateReferralProgramDraft,
} from './guides/useCases/referrals/referralProgramDraft';

const mocks = vi.hoisted(() => ({
    updateIntegration: vi.fn(),
    selectGuide: vi.fn(),
    preflight: vi.fn(),
    apply: vi.fn(),
    locked: false,
    production: false,
}));

vi.mock('@ionic/react', () => ({
    IonPage: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    IonContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    IonIcon: () => null,
    IonSpinner: () => null,
}));

vi.mock('learn-card-base', () => ({
    getLogger: () => ({ error: vi.fn() }),
    useGetProfile: () => ({ data: null }),
    useGetSearchProfiles: () => ({ data: [], isFetching: false }),
}));
vi.mock('learn-card-base/config/TenantConfigProvider', () => {
    const tenant = () => ({
        tenantId: 'learncard',
        stage: mocks.production ? 'production' : 'staging',
        branding: {},
    });
    return { useTenantConfig: tenant, useOptionalTenantConfig: tenant };
});
vi.mock('learn-card-base/stores/NetworkStore', () => ({
    networkStore: {
        use: {
            networkUrl: () =>
                mocks.production
                    ? 'https://network.learncard.com/trpc'
                    : 'https://staging.network.learncard.com/trpc',
        },
    },
}));
vi.mock('learn-card-base/stores/currentUserStore', () => ({
    currentUserStore: { use: { currentUser: () => ({ uid: 'fake-account' }) } },
}));
vi.mock('./guides/useCases/referrals/useReferralSelfTest', () => ({
    useReferralSelfTest: () => ({ canStart: false }),
}));
vi.mock('./guides/useCases/referrals/useReferralProgramSetup', () => ({
    useReferralProgramSetup: (
        program: unknown,
        target?: { programName: string },
        receipt?: string
    ) => ({
        status: 'idle',
        busy: false,
        preflight: () => mocks.preflight(program, receipt),
        apply: mocks.apply,
        ...(mocks.production && {
            preview: {
                kind: 'update',
                currentOutcomeIssuer: 'northstar',
                current: {
                    owner: { profileId: 'northstar' },
                    recipients: [{ profileId: 'previous-referrer' }],
                    contract: {
                        read: {
                            personal: { name: { required: false } },
                            credentials: { categories: {} },
                        },
                        write: { credentials: { categories: { Achievement: {} } } },
                    },
                },
            },
        }),
        ...(mocks.locked &&
            target?.programName === 'Locked referral' && {
                locks: {
                    uri: 'contract-locked',
                    recipients: ['original-referrer'],
                    recipientsFrozen: true,
                    outcomeIssuerFrozen: true,
                    currentOutcomeIssuer: 'original-issuer',
                },
            }),
    }),
}));
vi.mock('@learncard/react', () => ({ BoostGenericCard: () => null }));
vi.mock('../../helpers/externalLinkHelpers', () => ({
    DEVELOPER_DOCS: 'https://docs.learncard.com/',
    openExternalLink: vi.fn(),
}));
vi.mock('./components/AppStoreHeader', () => ({
    AppStoreHeader: ({ rightContent }: { rightContent?: React.ReactNode }) => (
        <header>{rightContent}</header>
    ),
}));
vi.mock('./components/HeaderIntegrationSelector', () => ({
    HeaderIntegrationSelector: () => null,
}));
vi.mock('./DeveloperPortalContext', () => ({
    DeveloperPortalProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    useDeveloperPortalContext: () => {
        const { pathname } = useLocation();
        const integration = pathname.includes('/integrations/project-id')
            ? { id: 'project-id', name: 'An existing project', guideType: 'consent-flow' }
            : null;

        return {
            currentIntegrationId: integration?.id ?? null,
            currentIntegration: integration,
            integrations: integration ? [integration] : [],
            isLoadingIntegrations: false,
            selectGuide: mocks.selectGuide,
        };
    },
}));
vi.mock('./useDeveloperPortal', () => ({
    useDeveloperPortal: () => ({
        useMyApps: () => ({ data: [], isLoading: false }),
        useUpdateIntegration: () => ({ mutateAsync: mocks.updateIntegration }),
    }),
}));
vi.mock('./apps/MyAppsPage', () => ({ default: () => null }));
vi.mock('./apps/AppStatusPage', () => ({ default: () => null }));
vi.mock('./guides/GuidePage', () => ({ default: () => <div>Existing project guide</div> }));
vi.mock('./integrations/IntegrationDashboardPage', () => ({ default: () => null }));
vi.mock('./SubmissionForm', () => ({ default: () => null }));
vi.mock('./submit', () => ({
    SubmitFromManifestPage: () => null,
    EditListingPage: () => null,
}));

const REFERRALS_PATH = '/app-store/developer/guides/referrals';
const BUILD_PATH = '/app-store/developer/build';
const LEGACY_HUB_PATH = '/app-store/developer/integrations/project-id/guides';

const renderPortal = (path: string) => {
    const history = createMemoryHistory({ initialEntries: [path] });

    render(
        <Router history={history}>
            <DeveloperPortalRoutes />
        </Router>
    );

    return history;
};

describe('Referrals guide navigation', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.locked = false;
        mocks.production = false;
    });

    afterEach(() => {
        clearReferralPromotion();
        setLocale('en', { reload: false });
    });

    it('opens from Build when the user has no projects', () => {
        const history = renderPortal(BUILD_PATH);

        fireEvent.click(screen.getByRole('button', { name: /Set up a referral/i }));

        expect(history.location.pathname).toBe(REFERRALS_PATH);
        expect(screen.getByRole('heading', { name: 'Set up a referral' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: "Who's involved" })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('link', { name: 'Back to Guides' }));
        expect(history.location.pathname).toBe(BUILD_PATH);
    });

    it('opens from the legacy project hub without updating its guide', () => {
        const history = renderPortal(LEGACY_HUB_PATH);

        fireEvent.click(screen.getByRole('button', { name: /Set up a referral/i }));

        expect(history.location.pathname).toBe(REFERRALS_PATH);
        expect(screen.getByRole('heading', { name: 'Set up a referral' })).toBeInTheDocument();
        expect(mocks.updateIntegration).not.toHaveBeenCalled();
        expect(mocks.selectGuide).not.toHaveBeenCalled();
    });

    it('redirects a project-scoped referral link to the standalone guide', () => {
        const history = renderPortal(`${LEGACY_HUB_PATH}/referrals`);

        expect(history.location.pathname).toBe(REFERRALS_PATH);
        expect(screen.getByRole('heading', { name: 'Set up a referral' })).toBeInTheDocument();
    });

    it('closes the mobile preview with Escape and restores focus to its toggle', async () => {
        renderPortal(REFERRALS_PATH);
        const toggle = screen.getByRole('button', { name: 'Learner preview' });
        fireEvent.click(toggle);
        await waitFor(() =>
            expect(screen.getByRole('heading', { name: 'Learner preview' })).toHaveFocus()
        );

        const tab = screen.getByRole('tab', { name: 'Outcome' });
        tab.focus();
        fireEvent.keyDown(tab, { key: 'Escape' });
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await waitFor(() => expect(toggle).toHaveFocus());
    });

    it('updates the learner preview and carries the same draft through the three steps', () => {
        renderPortal(REFERRALS_PATH);

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.getByRole('alert')).toHaveTextContent(/Enter a program name/);

        fireEvent.change(screen.getByLabelText('Program name'), {
            target: { value: 'Career support' },
        });
        fireEvent.change(screen.getByLabelText('Partner organization'), {
            target: { value: 'northstar' },
        });
        fireEvent.change(screen.getByLabelText('Referrer 1'), { target: { value: 'bridge-team' } });
        expect(
            screen.getByRole('heading', { name: /bridge-team has referred you to northstar/i })
        ).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.getByRole('heading', { name: "What's shared" })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('checkbox', { name: 'Email address' }));
        fireEvent.click(screen.getByRole('checkbox', { name: 'Require Email address' }));
        fireEvent.click(screen.getByRole('tab', { name: 'Consent' }));
        expect(screen.getByText('Career support')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.getByRole('heading', { name: 'Go live' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Readiness checklist' })).toBeInTheDocument();
        expect(screen.getAllByText('Not checked')).toHaveLength(4);
        fireEvent.click(screen.getByRole('button', { name: 'Check setup' }));
        expect(mocks.preflight).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'Career support',
                partner: 'northstar',
                referrers: ['bridge-team'],
                asks: { personal: [{ key: 'email', required: true }] },
            }),
            undefined
        );
    });

    it('displays and disables the saved recipients and outcome issuer after first consent', () => {
        mocks.locked = true;
        renderPortal(REFERRALS_PATH);

        fireEvent.change(screen.getByLabelText('Program name'), {
            target: { value: 'Locked referral' },
        });
        fireEvent.change(screen.getByLabelText('Partner organization'), {
            target: { value: 'northstar' },
        });
        expect(screen.getByLabelText('Referrer 1')).toBeDisabled();
        expect(screen.getByLabelText('Referrer 1')).toHaveValue('original-referrer');
        expect(screen.queryByRole('button', { name: 'Add referrer' })).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.getByLabelText('Outcome issuer')).toBeDisabled();
        expect(screen.getByLabelText('Outcome issuer')).toHaveValue('original-issuer');
        expect(screen.getByText(/can require people to consent again/i)).toBeInTheDocument();
    });

    it('identifies a linked draft and shows localized permissions before applying in production', () => {
        mocks.production = true;
        setLocale('es', { reload: false });
        const { data: spec } = validateReferralProgramDraft({
            ...createReferralProgramDraft(),
            name: 'Career support',
            partner: { profileId: 'northstar', displayName: 'Northstar' },
            referrers: [{ profileId: 'bridge-team', displayName: 'Bridge Team' }],
            personalFields: [
                { key: 'email', required: true },
                { key: 'birthDate', required: false },
            ],
        });
        expect(spec).toBeDefined();
        sessionStorage.setItem(
            'learncard.referral-promotion',
            JSON.stringify({
                expires: Date.now() + 60_000,
                spec: JSON.stringify(spec),
                receipt: 'a'.repeat(64),
            })
        );

        renderPortal(REFERRALS_PATH);

        expect(screen.getByText(/Este borrador se cargó desde un enlace/)).toBeVisible();
        const table = within(screen.getByRole('table'));
        expect(table.getByRole('cell', { name: 'bridge-team' })).toHaveClass('bg-emerald-50');
        expect(table.getAllByRole('cell', { name: 'Logros' })).toHaveLength(2);
        const permissions = within(table.getByRole('row', { name: /Permisos solicitados/ }));
        expect(permissions.getByRole('cell', { name: 'Nombre completo' })).toBeVisible();
        expect(
            permissions.getByRole('cell', {
                name: /Fecha de nacimiento.*Correo electrónico.*Obligatorio.*Logros/,
            })
        ).toBeVisible();
        expect(mocks.preflight).toHaveBeenCalledOnce();
        expect(mocks.preflight).toHaveBeenCalledWith(expect.anything(), 'a'.repeat(64));
        expect(screen.queryByRole('button', { name: /promover a producción/i })).toBeNull();
        expect(mocks.apply).not.toHaveBeenCalled();
    });
});
