import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LaunchPadActionModal from './LaunchPadActionModal';

const state = vi.hoisted(() => ({
    restoring: false,
    profile: undefined as { role?: string } | undefined,
    currentUserName: '',
    isAiLoading: false,
}));

vi.mock('react-router', () => ({
    useNavigate: () => vi.fn(),
    useLocation: () => ({ pathname: '/launchpad' }),
}));
vi.mock('learn-card-base', async importOriginal => ({
    ...(await importOriginal<typeof import('learn-card-base')>()),
    useModal: () => ({ newModal: vi.fn(), closeModal: vi.fn() }),
    useWallet: () => ({ initWallet: vi.fn() }),
    useGetProfile: () => ({ data: state.profile, refetch: vi.fn() }),
    useGetCurrentLCNUser: () => ({ currentLCNUser: undefined }),
    useGetContracts: () => ({ data: undefined, refetch: vi.fn() }),
    useToast: () => ({ presentToast: vi.fn() }),
    useGetCredentialList: () => ({ data: undefined }),
    useDeviceTypeByWidth: () => ({ isDesktop: true }),
    useCurrentUser: () => ({ name: state.currentUserName }),
    useAiFeatureGate: () => ({ isAiEnabled: true, isLoading: state.isAiLoading }),
    switchedProfileStore: { use: { profileType: () => undefined } },
}));
vi.mock('learn-card-base/auth-status/useIsProfileRestoring', () => ({
    useIsProfileRestoring: () => state.restoring,
}));
vi.mock('learn-card-base/config/TenantConfigProvider', () => ({
    useBrandingConfig: () => ({ name: 'LearnCard' }),
}));
vi.mock('../../../hooks/useBoostRecoveryCheck', () => ({ default: () => ({}) }));
vi.mock('../../../theme/hooks/useTheme', () => ({
    useTheme: () => ({ colors: {}, getIconSet: () => ({}), getColorSet: () => ({}) }),
    default: () => ({ colors: {}, getIconSet: () => ({}), getColorSet: () => ({}) }),
}));
vi.mock('@analytics', () => ({
    useAnalytics: () => ({ track: vi.fn() }),
    AnalyticsEvents: {},
}));
vi.mock('../../../hooks/useGetFamilyCredential', () => ({
    default: () => ({ familyCredential: undefined }),
}));

beforeEach(() => {
    state.restoring = false;
    state.profile = undefined;
    state.currentUserName = '';
    state.isAiLoading = false;
});
afterEach(cleanup);

const tiles = () => screen.queryAllByRole('button').filter(b => b.className.includes('h-[160px]'));

describe('LaunchPadActionModal while the profile restores', () => {
    it('shows skeletons for the name, role and actions instead of defaults', () => {
        state.restoring = true;

        const { container } = render(<LaunchPadActionModal />);

        // The name and the role pill, plus the six placeholder action tiles.
        expect(screen.getAllByTestId('skeleton-block')).toHaveLength(2);
        expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThanOrEqual(8);
        expect(screen.queryByText('Learner')).toBeNull();
        expect(tiles()).toEqual([]);
    });

    it('shows the real role and its actions once the profile is back', () => {
        state.profile = { role: 'developer' };
        state.currentUserName = 'Taylor Beeston';

        render(<LaunchPadActionModal />);

        expect(screen.queryByTestId('skeleton-block')).toBeNull();
        expect(screen.getByText('Developer')).toBeTruthy();
        expect(screen.getByText(/Taylor/)).toBeTruthy();
        expect(tiles().length).toBeGreaterThan(0);
    });

    it('falls back to the Learner defaults, with no skeletons, when it is not restoring and there is no profile', () => {
        render(<LaunchPadActionModal />);

        expect(screen.queryByTestId('skeleton-block')).toBeNull();
        expect(screen.getByText('Learner')).toBeTruthy();
    });
});
