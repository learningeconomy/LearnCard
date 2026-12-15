import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import UserProfileUpdateForm from './UserProfileUpdateForm';
import NewJoinNetworkPrompt from '../network-prompts/NewJoinNetworkPrompt';

const state = vi.hoisted(() => ({
    profile: undefined as
        | { profileId: string; displayName: string; dob: string; notificationsWebhook?: string }
        | undefined,
    privateProfile: undefined as Record<string, unknown> | undefined,
    updateProfile: vi.fn(),
    createProfile: vi.fn(),
    getProfile: vi.fn(),
    close: vi.fn(),
    persist: vi.fn(),
    refetch: vi.fn(),
    resetLCAClient: vi.fn(),
    consent: vi.fn(),
    currentUser: { name: 'Test Learner', profileImage: '', email: '', privateKey: 'synthetic' },
}));

vi.mock('learn-card-base', () => ({
    getLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
    useSignInAdapter: () => ({}),
    useWallet: () => ({
        initWallet: async () => ({
            id: { did: () => 'did:key:synthetic-learner' },
            invoke: {
                updateProfile: state.updateProfile,
                createProfile: state.createProfile,
                getProfile: state.getProfile,
                resetLCAClient: state.resetLCAClient,
            },
        }),
    }),
    useGetProfile: () => ({ data: state.profile, isLoading: false }),
    useGetCurrentLCNUser: () => ({ refetch: state.refetch }),
    useIsCurrentUserLCNUser: () => ({ refetch: state.refetch }),
    useNetworkConsentMutation: () => ({ mutateAsync: state.consent }),
    useSQLiteStorage: () => ({ updateCurrentUser: vi.fn() }),
    useModal: () => ({ newModal: vi.fn(), closeModal: vi.fn() }),
    useDeviceTypeByWidth: () => ({ isDesktop: true }),
    useImageUpload: () => ({ handleFileSelect: vi.fn(), isLoading: false }),
    authStore: { get: { typeOfLogin: () => 'email' } },
    currentUserStore: { set: { currentUser: vi.fn() } },
    switchedProfileStore: {
        get: { isSwitchedProfile: () => false, switchedDid: () => '' },
    },
    SocialLoginTypes: { apple: 'apple' },
    ModalTypes: { Cancel: 'cancel', Center: 'center' },
    BrandingEnum: { learncard: 'learncard' },
    getNotificationsEndpoint: () => 'http://localhost:5200/api/notifications/send',
}));
vi.mock('learn-card-base/hooks/useGetCurrentUser', () => ({ default: () => state.currentUser }));
vi.mock('learn-card-base/hooks/useToast', () => ({
    useToast: () => ({ presentToast: vi.fn() }),
    ToastTypeEnum: { Success: 'success', Error: 'error' },
}));
vi.mock('learn-card-base/helpers/authHelpers', () => ({ getAuthToken: () => 'dummy' }));
vi.mock('learn-card-base/config/TenantConfigProvider', () => ({ useBrandingConfig: () => ({}) }));
vi.mock('learn-card-base/components/profilePicture/ProfilePicture', () => ({
    ProfilePicture: () => null,
}));
vi.mock('learn-card-base/components/headerBranding/HeaderBranding', () => ({
    default: () => null,
}));
vi.mock('../date-picker/DatePickerInput', () => ({ default: () => null }));
vi.mock('../userOptions/DeleteUserConfirmationPrompt', () => ({ default: () => null }));
vi.mock('../userOptions/ExportSeedPhraseModal', () => ({ default: () => null }));
vi.mock('../onboarding/onboardingRoles/OnboardingRoleItem', () => ({ default: () => null }));
vi.mock('../onboarding/onboardingRoles/OnboardingRolesContainer', () => ({ default: () => null }));
vi.mock('../onboarding/onboardingNetworkForm/components/CountrySelectorModal', () => ({
    default: () => null,
}));
vi.mock('./IssuerStatusCard', () => ({ default: () => null }));
vi.mock('../network-prompts/hooks/useJoinLCNetworkModal', () => ({
    JoinNetworkModalWrapper: () => null,
}));
vi.mock('../network-prompts/ErrorLogout', () => ({ default: () => null }));
vi.mock('../../pages/ai-insights/learner-insights/learner-insights.helpers', () => ({
    useGetAiInsightsServicesContract: () => ({ getAiInsightsContractUri: vi.fn() }),
}));
vi.mock('../../theme/hooks/useTheme', () => ({
    useTheme: () => ({ getColorSet: () => ({}), colors: { defaults: {} } }),
    default: () => ({ colors: { defaults: {} } }),
}));
vi.mock('../../i18n', () => ({ useLocale: () => 'en' }));
vi.mock('../../helpers/queryPersistence', () => ({ persistQueryCacheNow: state.persist }));
vi.mock('../../helpers/externalLinkHelpers', () => ({ openPP: vi.fn(), openToS: vi.fn() }));
vi.mock('../../auth/classlink/classlinkProfileDefaults', () => ({
    isClassLinkLogin: () => false,
    getClassLinkProfileDefaults: async () => ({}),
}));

const renderWithQueries = (element: React.ReactElement): QueryClient => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
    return client;
};

beforeEach(() => {
    vi.clearAllMocks();
    state.profile = {
        profileId: 'synthetic-learner',
        displayName: 'Test Learner',
        dob: '1990-01-01',
        notificationsWebhook: 'https://synthetic.example/custom-webhook',
    };
    state.privateProfile = { ...state.profile };
    state.updateProfile.mockImplementation(async updates => {
        Object.assign(state.privateProfile!, updates);
        return true;
    });
    state.getProfile.mockImplementation(async () => state.privateProfile);
    state.createProfile.mockResolvedValue('did:web:localhost%3A4000:users:new-learner');
    state.persist.mockResolvedValue(undefined);
    state.refetch.mockResolvedValue(undefined);
    state.resetLCAClient.mockResolvedValue(undefined);
    state.consent.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('profile notification configuration', () => {
    it.each([
        'https://synthetic.example/custom-webhook',
        'http://localhost:5200/api/notifications/send',
        undefined,
    ])('preserves webhook %j when saving ordinary profile fields', async webhook => {
        state.profile!.notificationsWebhook = webhook;
        state.privateProfile = { ...state.profile };
        const client = renderWithQueries(
            <UserProfileUpdateForm
                handleCloseModal={state.close}
                handleLogout={vi.fn()}
                handleChapiInfo={vi.fn()}
                showDeleteAccountButton={false}
            />
        );
        const publicKey = ['getProfile', '', state.profile!.profileId];
        client.setQueryData(publicKey, { profileId: state.profile!.profileId });
        fireEvent.change(screen.getByLabelText('Full Name'), {
            target: { value: 'Updated Learner' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(state.close).toHaveBeenCalledOnce());
        expect(state.updateProfile).toHaveBeenCalledExactlyOnceWith({
            displayName: 'Updated Learner',
            image: '',
            dob: '1990-01-01',
            role: '',
            country: '',
        });
        expect(state.privateProfile?.notificationsWebhook).toBe(webhook);
        expect(state.getProfile).toHaveBeenCalledOnce();
        expect(client.getQueryData(['getProfile', '', undefined])).toMatchObject({
            displayName: 'Updated Learner',
        });
        expect(client.getQueryData(publicKey)).not.toHaveProperty('notificationsWebhook');
        expect(state.persist).toHaveBeenCalledOnce();
    });

    it('does not change an existing profile when the join prompt is opened', () => {
        renderWithQueries(<NewJoinNetworkPrompt handleCloseModal={state.close} />);
        expect(screen.queryByRole('button', { name: /let.s go/i })).toBeNull();
        expect(state.updateProfile).not.toHaveBeenCalled();
        expect(state.createProfile).not.toHaveBeenCalled();
        expect(state.privateProfile?.notificationsWebhook).toBe(
            'https://synthetic.example/custom-webhook'
        );
    });

    it('initializes a newly created profile with the app notification endpoint', async () => {
        state.profile = undefined;
        renderWithQueries(<NewJoinNetworkPrompt handleCloseModal={state.close} />);
        fireEvent.change(screen.getByLabelText('User ID'), { target: { value: 'new-learner' } });
        fireEvent.click(screen.getByRole('button', { name: /let.s go/i }));
        await waitFor(() => expect(state.close).toHaveBeenCalledOnce());
        expect(state.createProfile).toHaveBeenCalledExactlyOnceWith({
            profileId: 'new-learner',
            displayName: 'Test Learner',
            shortBio: '',
            bio: '',
            image: '',
            notificationsWebhook: 'http://localhost:5200/api/notifications/send',
        });
        expect(state.updateProfile).not.toHaveBeenCalled();
        expect(state.consent).toHaveBeenCalledOnce();
        expect(state.resetLCAClient).toHaveBeenCalledOnce();
    });
});
