import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route } from 'react-router-dom';
import { BrandingEnum } from 'learn-card-base';

import MyLearnCardModalContent from './MyLearnCardModalContent';
import CaretListItem from './CaretListItem';
import { MyLearnCardModalViewModeEnum } from './MyLearnCardModal.types';

const state = vi.hoisted(() => ({
    role: 'developer',
    profileType: 'parent',
    newModalWithToken: vi.fn(),
}));

vi.mock('learn-card-base', () => ({
    BrandingEnum: { learncard: 'learncard' },
    ModalTypes: { Center: 'center', Right: 'right', FullScreen: 'full-screen' },
    getLogger: () => ({ warn: vi.fn(), error: vi.fn() }),
    useModal: () => ({
        newModal: vi.fn(),
        newModalWithToken: state.newModalWithToken,
        closeModal: vi.fn(),
        forceCloseModalByToken: vi.fn(),
        closeAllModals: vi.fn(),
    }),
    useGetProfile: () => ({
        data: { profileId: 'alice', role: state.role },
        isPending: false,
        isError: false,
    }),
    useGetCurrentLCNUser: () => ({ currentLCNUser: { profileId: 'alice' }, refetch: vi.fn() }),
    useCurrentUser: () => ({ name: 'Alice' }),
    useWallet: () => ({ initWallet: vi.fn() }),
    useGetConnections: () => ({ data: [] }),
    useIsCurrentUserLCNUser: () => ({ data: true, isLoading: false }),
    switchedProfileStore: {
        use: { profileType: () => state.profileType },
        get: { profileType: () => state.profileType },
    },
}));
vi.mock('launchdarkly-react-client-sdk', () => ({ useFlags: () => ({}) }));
vi.mock('../../providers/AuthCoordinatorProvider', () => ({
    useAppAuth: () => ({ capabilities: {}, keyDerivation: {} }),
}));
vi.mock('../../hooks/useLogout', () => ({
    default: () => ({ isLoggingOut: false, handleLogout: vi.fn() }),
}));
vi.mock('../network-prompts/hooks/useJoinLCNetworkModal', () => ({
    default: () => ({ handlePresentJoinNetworkModal: vi.fn() }),
}));
vi.mock('../network-prompts/hooks/useLCNGatedAction', () => ({
    default: () => ({ gate: vi.fn() }),
}));
vi.mock('../../config/bootstrapTenantConfig', () => ({ getTenantHeaders: () => ({}) }));
vi.mock('learn-card-base/helpers/walletHelpers', () => ({
    getBespokeLearnCard: vi.fn(),
    getSigningLearnCard: vi.fn(),
}));
vi.mock('./LearnCardIdView', () => ({
    default: () => <div data-testid="profile-card">Alice’s profile</div>,
}));
vi.mock('./LearnCardFooter', () => ({ default: () => null }));
vi.mock('./AccountSwitcherModal', () => ({ default: () => null }));
vi.mock('./DeveloperRoleConfirmation', () => ({ default: () => null }));
vi.mock('../user-profile/UserProfileSetup', () => ({ default: () => null }));
vi.mock('../user-profile/UserContact/UserContact', () => ({ default: () => null }));
vi.mock('../qrcode-user-card/QRCodeUserCard', () => ({ default: () => null }));
vi.mock('../../pages/login/LoginPageLoader/LogoutLoader', () => ({ default: () => null }));
vi.mock('../../pages/adminToolsPage/AdminToolsModal/AdminToolsModal', () => ({
    default: () => null,
}));
vi.mock('../learncardID-CMS/LearnCardIDCMS', () => ({
    default: () => null,
    LearnCardIdCMSEditorModeEnum: { edit: 'edit' },
}));
vi.mock('../learncardID-CMS/learncard-cms.helpers', () => ({
    DEFAULT_COLOR_LIGHT: '#EFF0F5',
    DEFAULT_LEARNCARD_WALLPAPER: '',
    DEFAULT_LEARNCARD_ID_ISSUER_THUMBNAIL: '',
}));
vi.mock('../recovery', () => ({ RecoverySetupModal: () => null }));
vi.mock('../auth/ReAuthOverlay', () => ({ default: () => null }));
vi.mock('../../feedback/reporting/FeedbackSettingsRows', () => ({
    FeedbackSettingsRows: () => (
        <CaretListItem icon={null} mainText="Report a problem" onClick={() => {}} />
    ),
}));

afterEach(() => {
    cleanup();
    state.role = 'developer';
    state.profileType = 'parent';
    vi.clearAllMocks();
});

const renderProfile = (viewMode = MyLearnCardModalViewModeEnum.guardian): void => {
    render(
        <MemoryRouter>
            <MyLearnCardModalContent
                branding={BrandingEnum.learncard}
                viewMode={viewMode}
                hideEdit
                hideShare
            />
            <Route path="/app-store/developer" render={() => <h1>Developer portal</h1>} />
        </MemoryRouter>
    );
};

describe('Developer Program settings placement', () => {
    it.each(['developer', 'learner'])(
        'places the %s action last in the settings list, after feedback',
        role => {
            state.role = role;
            renderProfile();
            const name = role === 'developer' ? 'Developer Program' : /^Access Developer Tools/;
            const entry = screen.getByRole('button', { name });
            const list = entry.parentElement!.parentElement!;
            const rows = within(list).getAllByRole('button');
            expect(rows[rows.length - 1]).toBe(entry);
            expect(rows[rows.length - 2]).toBe(
                screen.getByRole('button', { name: 'Report a problem' })
            );
            expect(
                within(screen.getByTestId('profile-card').parentElement!).queryByRole('button', {
                    name,
                })
            ).toBeNull();
            fireEvent.click(entry);
            if (role === 'developer')
                expect(screen.getByRole('heading', { name: 'Developer portal' })).toBeTruthy();
            else expect(state.newModalWithToken).toHaveBeenCalledOnce();
        }
    );

    it.each(['developer', 'learner'])(
        'keeps both options hidden for child accounts with role %s',
        role => {
            state.role = role;
            state.profileType = 'child';
            renderProfile();
            expect(
                screen.queryByRole('button', { name: /Developer Program|Access Developer Tools/ })
            ).toBeNull();
        }
    );

    it('does not offer the active account’s Developer Program when previewing another family member', () => {
        renderProfile(MyLearnCardModalViewModeEnum.child);
        expect(
            screen.queryByRole('button', { name: /Developer Program|Access Developer Tools/ })
        ).toBeNull();
    });
});
