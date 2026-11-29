import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const mockRestoring = vi.fn();
const mockProfile = vi.fn();

vi.mock('learn-card-base', async importOriginal => ({
    ...(await importOriginal<typeof import('learn-card-base')>()),
    useWallet: () => ({ initWallet: vi.fn() }),
    useGetProfile: () => ({ data: mockProfile(), refetch: vi.fn() }),
    useIsProfileRestoring: () => mockRestoring(),
    useToast: () => ({ presentToast: vi.fn() }),
    useDeviceTypeByWidth: () => ({ isDesktop: true }),
    useModal: () => ({ newModal: vi.fn() }),
}));
vi.mock('../../launchPad/LaunchPadHeader/LaunchPadRoleSelector', () => ({ default: () => null }));

import DashboardRoleSwitcher from './DashboardRoleSwitcher';

afterEach(() => {
    cleanup();
    mockRestoring.mockReset();
    mockProfile.mockReset();
});

describe('DashboardRoleSwitcher', () => {
    it('shows a skeleton, not a default Learner role, while the profile restores', () => {
        mockRestoring.mockReturnValue(true);
        mockProfile.mockReturnValue(undefined);
        render(<DashboardRoleSwitcher />);

        expect(screen.getByTestId('skeleton-block')).toBeTruthy();
        expect(screen.queryByText('Learner')).toBeNull();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('shows the profile role once it has loaded', () => {
        mockRestoring.mockReturnValue(false);
        mockProfile.mockReturnValue({ role: 'developer' });
        render(<DashboardRoleSwitcher />);

        expect(screen.queryByTestId('skeleton-block')).toBeNull();
        expect(screen.getByText('Developer')).toBeTruthy();
    });

    it('keeps the Learner fallback when the profile never loads (error, offline)', () => {
        mockRestoring.mockReturnValue(false);
        mockProfile.mockReturnValue(undefined);
        render(<DashboardRoleSwitcher />);

        expect(screen.getByText('Learner')).toBeTruthy();
    });
});
