import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VC } from '@learncard/types';

import ClaimBoost from './ClaimBoost';

// Review 6416880479 (P2): a cold signed-out Claim Boost of a LearnCard-issued boost must look up
// the network issuer without building a wallet once sign-in settles signed out.
const mocks = vi.hoisted(() => ({
    authSettled: true,
    isLoggedIn: false,
    initWallet: vi.fn(),
    getOtherProfile: vi.fn(),
}));

vi.mock('react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../../providers/useAuthSettled', () => ({ useAuthSettled: () => mocks.authSettled }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@learncard/react', () => ({ getVCDisplayCardVariant: () => 'default' }));
vi.mock('learn-card-base/ui/overlays/useAppAlert', () => ({
    useAppAlert: () => [vi.fn(), vi.fn()],
}));
vi.mock('learn-card-base/ui/overlays/useAppOverlayModal', () => ({
    useAppOverlayModal: () => [vi.fn(), vi.fn()],
}));

// Real useGetVCInfo and useGetProfile, so the issuer lookup path runs end to end.
vi.mock('learn-card-base', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('learn-card-base');
    return {
        ...actual,
        CredentialCategoryEnum: { achievement: 'Achievement', family: 'Family' },
        ModalTypes: { Right: 'right', Center: 'center' },
        ProfilePicture: () => null,
        ToastTypeEnum: { Error: 'error', Success: 'success' },
        boostPreviewStore: {
            set: { updateSelectedDisplayView: vi.fn() },
            useTracked: { selectedDisplayView: () => 'default' },
        },
        connectionPromptKeys: { all: ['connectionPrompts'], pending: (d: string) => [d] },
        currentUserStore: { useTracked: { currentUser: () => null } },
        switchedProfileStore: {
            get: { switchedDid: () => undefined },
            use: { switchedDid: () => undefined },
        },
        getLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }),
        redirectStore: { set: { lcnRedirect: vi.fn() } },
        useDeviceTypeByWidth: () => ({ isMobile: true }),
        useGetCredentialWithEdits: () => ({ credentialWithEdits: undefined }),
        useIsLoggedIn: () => mocks.isLoggedIn,
        useModal: () => ({ closeModal: vi.fn(), newModal: vi.fn() }),
        usePathQuery: () => new URLSearchParams({ boostUri: 'lc:boost:one', challenge: 'c' }),
        useToast: () => ({ presentToast: vi.fn() }),
        useWallet: () => ({
            addVCtoWallet: vi.fn(),
            initWallet: mocks.initWallet,
            syncCredentialToContracts: vi.fn(),
        }),
        invalidateCredentialIndexQueries: vi.fn(),
    };
});
vi.mock('learn-card-base/helpers/anonymousNetworkClient', () => ({
    getAnonymousNetworkClient: () => ({
        profile: { getOtherProfile: { query: mocks.getOtherProfile } },
    }),
}));
vi.mock('@analytics', () => ({
    ACCOUNT_CREATED_AT_KEY: 'a',
    AnalyticsEvents: {},
    ProfileBuildMethod: {},
    SESSION_START_KEY: 's',
    createFlowLifecycle: () => ({ durationMs: () => 0, id: 'f', terminate: () => true }),
    newFlowId: () => 'f',
    useAnalytics: () => ({ track: vi.fn() }),
    useProfileSnapshotCapture: () => ({ capture: vi.fn(), snapshotRef: { current: {} } }),
}));
vi.mock('../../components/network-prompts/hooks/useLCNGatedAction', () => ({
    default: () => ({ gate: vi.fn().mockResolvedValue({ prompted: false }) }),
}));
vi.mock('../../hooks/useUploadVcFromText', () => ({
    useUploadVcFromText: () => ({ uploadVcFromTextAndAddToWallet: vi.fn() }),
}));
vi.mock('../../feedback/useClaimSuccessToast', () => ({
    useClaimSuccessToast: () => vi.fn(),
}));
vi.mock('../../components/credentials/duplicate-credential/useDuplicateCredentialGuard', () => ({
    useDuplicateCredentialGuard: () => ({
        duplicateCredentialPrompt: null,
        isCheckingDuplicate: false,
        requestDuplicateResolution: vi.fn(),
    }),
}));
vi.mock('@learncard/render-method-plugin', () => ({ getSvgMustacheRenderMethod: () => null }));
vi.mock('../../components/accessibility/AccessibleBoostFooterLayout', () => ({
    default: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('../../components/accessibility/AccessibleCredentialCard', () => ({
    default: ({
        children,
        bodyOverride,
    }: React.PropsWithChildren<{ bodyOverride?: React.ReactNode }>) => (
        <div>
            {bodyOverride}
            {children}
        </div>
    ),
}));
vi.mock('learn-card-base/components/vcmodal/VCDisplayCardWrapper2', () => ({
    default: (props: { customBodyCardComponent?: React.ReactNode }) => (
        <div>
            Credential preview
            {props.customBodyCardComponent}
        </div>
    ),
}));
vi.mock('../../components/render-method/RenderMethodDisplay', () => ({ default: () => null }));
vi.mock(
    'learn-card-base/components/boost/claimBoostLoggedOutPrompt/ClaimBoostLoggedOutPrompt',
    () => ({ default: () => null })
);
vi.mock('../../components/boost/boostCMS/BoostPreview/BoostDetailsSideMenu', () => ({
    default: () => null,
}));
vi.mock('../../components/boost/boostCMS/BoostPreview/BoostDetailsSideBar', () => ({
    default: () => null,
}));
vi.mock('learn-card-base/components/CredentialBadge/CredentialVerificationDisplay', () => ({
    default: () => null,
    getInfoFromCredential: () => ({}),
}));

const networkBoost = {
    '@context': ['https://www.w3.org/2018/credentials/v1'],
    id: 'urn:uuid:boost',
    issuer: 'did:web:network.learncard.com:users:issuer-profile',
    name: 'Safety Training',
    issuanceDate: '2026-08-20T00:00:00.000Z',
    type: ['VerifiableCredential'],
    credentialSubject: { id: 'did:key:viewer' },
} as VC;

const renderClaim = () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
        <QueryClientProvider client={queryClient}>
            <ClaimBoost />
        </QueryClientProvider>
    );
};

describe('ClaimBoost cold signed-out issuer lookup', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.authSettled = true;
        mocks.isLoggedIn = false;
        mocks.initWallet.mockRejectedValue(new Error('No private key — expected before login.'));
        mocks.getOtherProfile.mockResolvedValue({
            profileId: 'issuer-profile',
            displayName: 'Network Issuer Org',
        });
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => networkBoost })
        );
    });

    it('looks up the network issuer through the anonymous client without building a wallet', async () => {
        renderClaim();

        await screen.findByText('Credential preview');
        await waitFor(() =>
            expect(mocks.getOtherProfile).toHaveBeenCalledWith({ profileId: 'issuer-profile' })
        );
        expect(await screen.findByText('Network Issuer Org')).toBeInTheDocument();
        expect(mocks.initWallet).not.toHaveBeenCalled();
    });

    it('holds the issuer lookup while sign-in is still settling', async () => {
        mocks.authSettled = false;
        renderClaim();

        await screen.findByText('Credential preview');
        expect(mocks.getOtherProfile).not.toHaveBeenCalled();
        expect(mocks.initWallet).not.toHaveBeenCalled();
    });
});
