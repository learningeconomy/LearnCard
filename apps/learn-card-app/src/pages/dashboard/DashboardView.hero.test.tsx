import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import DashboardView from './DashboardView';
import type { DashboardViewModel } from './DashboardView.types';

vi.mock('learn-card-base/svgs/QRCodeScanner', () => ({ default: () => null }));
vi.mock('../../components/generic/GenericErrorBoundary', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('./components/DashboardHeaderCard', () => ({ default: () => null }));
vi.mock('./components/CurrentGoalCard', () => ({
    default: () => <div data-testid="current-goal-card" />,
}));
vi.mock('./components/GetStartedChecklist', () => ({
    default: () => <div data-testid="get-started-checklist" />,
}));
vi.mock('./components/QuickActionsRow', () => ({ default: () => null }));
vi.mock('./components/ActivityCard', () => ({ default: () => null }));
vi.mock('./components/LearningProfileCard', () => ({ default: () => null }));
vi.mock('./components/AppsCard', () => ({ default: () => null }));
vi.mock('./components/DataTrustCard', () => ({ default: () => null }));
vi.mock('../../components/recovery/RecoveryBanner', () => ({ default: () => null }));
vi.mock('../../components/pending-approval-banner/PendingApprovalBanner', () => ({
    default: () => null,
}));

const buildVm = (overrides: Partial<DashboardViewModel>): DashboardViewModel =>
    ({
        brandName: 'LearnCard',
        header: {},
        heroSlot: 'goal',
        checklistItems: [],
        onDismissGetStarted: vi.fn(),
        goalSummary: null,
        pathwaysEnabled: false,
        reviewsDueToday: 0,
        onContinueGoal: vi.fn(),
        onReviewGoal: vi.fn(),
        slots: [],
        recoveryPrompt: { recoverySupported: true, recoveryMethodCount: 1, onSetup: vi.fn() },
        dataTrust: {},
        activity: {},
        learningProfile: {},
        apps: {},
        ...overrides,
    }) as unknown as DashboardViewModel;

afterEach(cleanup);

describe('DashboardView hero while its data loads', () => {
    it('shows a skeleton and neither card while the hero is loading', () => {
        render(<DashboardView vm={buildVm({ heroLoading: true, heroSlot: 'goal' })} />);

        expect(screen.getByTestId('hero-skeleton')).toBeTruthy();
        expect(screen.queryByTestId('current-goal-card')).toBeNull();
        expect(screen.queryByTestId('get-started-checklist')).toBeNull();
    });

    it('shows the goal card once loaded', () => {
        render(<DashboardView vm={buildVm({ heroLoading: false, heroSlot: 'goal' })} />);

        expect(screen.getByTestId('current-goal-card')).toBeTruthy();
        expect(screen.queryByTestId('hero-skeleton')).toBeNull();
    });

    it('shows the checklist once loaded', () => {
        render(<DashboardView vm={buildVm({ heroLoading: false, heroSlot: 'getStarted' })} />);

        expect(screen.getByTestId('get-started-checklist')).toBeTruthy();
        expect(screen.queryByTestId('hero-skeleton')).toBeNull();
    });
});
