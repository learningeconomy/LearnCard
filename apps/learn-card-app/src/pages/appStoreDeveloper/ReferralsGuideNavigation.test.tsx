import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryHistory } from 'history';
import { Router, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import DeveloperPortalRoutes from './DeveloperPortalRoutes';

const mocks = vi.hoisted(() => ({
    updateIntegration: vi.fn(),
    selectGuide: vi.fn(),
    preflight: vi.fn(),
    locked: false,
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
vi.mock('learn-card-base/config/TenantConfigProvider', () => ({
    useTenantConfig: () => ({ tenantId: 'learncard', stage: 'staging', branding: {} }),
}));
vi.mock('learn-card-base/stores/NetworkStore', () => ({
    networkStore: { use: { networkUrl: () => 'https://staging.network.learncard.com/trpc' } },
}));
vi.mock('learn-card-base/stores/currentUserStore', () => ({
    currentUserStore: { use: { currentUser: () => ({ uid: 'fake-account' }) } },
}));
vi.mock('./guides/useCases/referrals/useReferralSelfTest', () => ({
    useReferralSelfTest: () => ({ canStart: false }),
}));
vi.mock('./guides/useCases/referrals/useReferralProgramSetup', () => ({
    useReferralProgramSetup: (program: unknown, target?: { programName: string }) => ({
        status: 'idle',
        busy: false,
        preflight: () => mocks.preflight(program),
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
            })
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
});
