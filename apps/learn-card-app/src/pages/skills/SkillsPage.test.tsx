import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SkillsPage from './SkillsPage';

const state = vi.hoisted(() => ({
    role: undefined as string | undefined,
    restoring: false,
    frameworks: [] as unknown[],
    newModal: vi.fn(),
}));

vi.mock('react-router-dom', () => ({ useLocation: () => ({ search: '' }) }));
vi.mock('learn-card-base/ui/chrome', async importOriginal => ({
    ...(await importOriginal<typeof import('learn-card-base/ui/chrome')>()),
    AppPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    AppContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('learn-card-base', async importOriginal => ({
    ...(await importOriginal<typeof import('learn-card-base')>()),
    ModalTypes: { Cancel: 'cancel', Right: 'right' },
    CredentialCategoryEnum: { skill: 'Skill' },
    conditionalPluralize: (count: number, word: string) => `${count} ${word}`,
    useModal: () => ({ newModal: state.newModal }),
    useGetProfile: () => ({ data: state.role ? { role: state.role } : undefined }),
    useListMySkillFrameworks: () => ({ data: state.frameworks }),
    useGetCredentialsForSkills: () => ({ data: [], isFetching: false, isLoading: false }),
}));
vi.mock('learn-card-base/auth-status/useIsProfileRestoring', () => ({
    useIsProfileRestoring: () => state.restoring,
}));
vi.mock('../../theme/hooks/useTheme', () => ({
    default: () => ({ getThemedCategoryColors: () => ({ backgroundSecondaryColor: 'white' }) }),
}));
vi.mock('../../hooks/useAlignments', () => ({ default: () => ({ alignments: [] }) }));
vi.mock('../../stores/loadingStore', () => ({ useLoadingLine: () => undefined }));
vi.mock('../../components/main-header/MainHeader', () => ({
    default: ({ plusButtonOverride }: { plusButtonOverride: React.ReactNode }) => (
        <div>{plusButtonOverride}</div>
    ),
}));
vi.mock('./SkillsMyHub', () => ({ default: () => <div data-testid="my-hub" /> }));
vi.mock('./SkillsAdminPanel', () => ({ default: () => null }));
vi.mock('../../components/generic/GenericErrorBoundary', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('./SelfAssignSkillsModal', () => ({ default: () => null }));
vi.mock('./SkillsHubPlusOptionsModal', () => ({ default: () => null }));
vi.mock('../../components/ai-feature-links/AiFeatureLinks', () => ({ default: () => null }));
vi.mock('../../paraglide/messages.js', () => ({
    m: new Proxy({}, { get: (_target, key) => () => String(key) }),
}));

beforeEach(() => {
    state.role = undefined;
    state.restoring = false;
    state.frameworks = [];
    state.newModal.mockClear();
});
afterEach(cleanup);

describe('SkillsPage role-gated tab row', () => {
    it('shows a placeholder, not a missing admin tab, while the profile restores', () => {
        state.restoring = true;

        render(<SkillsPage />);

        expect(screen.getByTestId('skills-tabs-skeleton')).toBeTruthy();
        expect(screen.queryByText('membership.adminPanel')).toBeNull();
    });

    it('ignores the plus button until the role is known', () => {
        state.restoring = true;

        render(<SkillsPage />);
        const plus = screen.getByLabelText('plus-button');
        expect(plus.getAttribute('aria-busy')).toBe('true');
        expect(plus.className).toContain('opacity-40');
        fireEvent.click(plus);

        expect(state.newModal).not.toHaveBeenCalled();
    });

    it('shows the admin tab for a developer once loaded, with no placeholder', () => {
        state.role = 'developer';

        render(<SkillsPage />);

        expect(screen.getByText('membership.adminPanel')).toBeTruthy();
        expect(screen.queryByTestId('skills-tabs-skeleton')).toBeNull();
    });

    it('keeps today’s learner view with no placeholder when the profile is not restoring', () => {
        state.role = 'learner';

        render(<SkillsPage />);

        expect(screen.queryByText('membership.adminPanel')).toBeNull();
        expect(screen.queryByTestId('skills-tabs-skeleton')).toBeNull();

        const plus = screen.getByLabelText('plus-button');
        expect(plus.getAttribute('aria-busy')).toBeNull();
        expect(plus.className).not.toContain('opacity-40');
        fireEvent.click(plus);
        expect(state.newModal).toHaveBeenCalledTimes(1);
    });

    it('does not hold a placeholder for a restoring user who already manages frameworks', () => {
        state.restoring = true;
        state.frameworks = [{ id: 'framework' }];

        render(<SkillsPage />);

        expect(screen.queryByTestId('skills-tabs-skeleton')).toBeNull();
        expect(screen.getByText('membership.adminPanel')).toBeTruthy();
    });
});
