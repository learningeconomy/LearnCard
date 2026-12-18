import { vi } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const push = vi.fn();
const replace = vi.fn();
let mockLocation = { search: '' };

vi.mock('react-router', async orig => {
    const { navigateFromHistory } = await import('learn-card-base/test-utils/navigateFromHistory');
    const actual = await orig<typeof import('react-router')>();
    return {
        ...actual,
        useNavigate: () => navigateFromHistory({ push, replace }),
        useLocation: () => mockLocation,
    };
});

vi.mock('../../components/main-header/MainHeader', () => ({ default: () => null }));
vi.mock('../../components/main-header/ProfileAlertsIsland', () => ({ default: () => null }));
// MoreAppTile pulls in the full app-launch/consent-flow chain; stub it out (the
// landing test only cares about layout + shortcut wiring, not launch behavior).
vi.mock('./MoreAppTile', () => ({ default: () => null }));
const openDataSharingDrawer = vi.fn();
// The real hook pulls in the Data Sharing drawer and its wallet/contract chain,
// which the partial learn-card-base mock below does not provide.
vi.mock('../data-sharing/useOpenDataSharingDrawer', () => ({
    useOpenDataSharingDrawer: () => openDataSharingDrawer,
}));
vi.mock('./useMoreApps', () => ({
    default: () => ({ apps: [], isSuggested: true, isLoading: false }),
}));
vi.mock('learn-card-base', () => ({
    useModal: () => ({ newModal: vi.fn(), closeModal: vi.fn() }),
    ModalTypes: { Cancel: 'Cancel', Right: 'Right', Center: 'Center', FullScreen: 'FullScreen' },
    useDeviceTypeByWidth: () => ({ isMobile: false }),
    useFeatureConfig: () => ({}),
}));

import MyAppsLanding from './MyAppsLanding';

const renderPage = () =>
    render(
        <MemoryRouter>
            <MyAppsLanding />
        </MemoryRouter>
    );

describe('MyAppsLanding', () => {
    beforeEach(() => {
        push.mockClear();
        replace.mockClear();
        mockLocation = { search: '' };
    });

    it('renders both section headings and the 8 LearnCard shortcuts', () => {
        renderPage();
        expect(screen.getByText('LearnCard Apps')).toBeTruthy();
        expect(screen.getByText('More Apps')).toBeTruthy();
        expect(screen.getByLabelText('Skill Insights')).toBeTruthy();
        expect(screen.getByLabelText('Boost a Friend')).toBeTruthy();
    });

    it('redirects deep-link params to the browse view, preserving the query', () => {
        mockLocation = { search: '?uri=spark%3A%2F%2Fx&foo=1' };
        renderPage();
        expect(replace).toHaveBeenCalledWith(
            expect.stringContaining('/launchpad/browse?uri=spark%3A%2F%2Fx&foo=1')
        );
    });

    it('renders an accessible prominent Browse More action that opens the full catalog', () => {
        renderPage();

        const browseMore = screen.getByRole('button', { name: 'Browse More' });

        expect(browseMore).toHaveClass('min-h-11', 'rounded-[20px]', 'bg-grayscale-900');
        expect(browseMore).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-emerald-500');
        expect(browseMore).toHaveTextContent('Browse More +');

        browseMore.click();

        expect(push).toHaveBeenCalledWith('/launchpad/browse?tab=All');
    });
});

describe('MyAppsLanding Data Sharing tile', () => {
    it('opens the Data Sharing drawer instead of navigating to /privacy-and-data', async () => {
        const { default: userEvent } = await import('@testing-library/user-event');
        openDataSharingDrawer.mockClear();
        push.mockClear();
        renderPage();
        await userEvent.click(screen.getByLabelText('Data Sharing'));
        expect(openDataSharingDrawer).toHaveBeenCalledTimes(1);
        expect(push).not.toHaveBeenCalledWith('/privacy-and-data');
    });
});
