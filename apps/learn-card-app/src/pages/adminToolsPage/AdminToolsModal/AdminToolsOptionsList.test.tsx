import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AdminToolOptionsList } from './AdminToolsOptionsList';

const state = vi.hoisted(() => ({
    role: undefined as string | undefined,
    restoring: false,
    profileType: undefined as string | undefined,
}));

vi.mock('react-router-dom', () => ({ useHistory: () => ({ push: vi.fn() }) }));
vi.mock('launchdarkly-react-client-sdk', () => ({ useFlags: () => ({}) }));
vi.mock('learn-card-base', () => ({
    useModal: () => ({ closeAllModals: vi.fn() }),
    useGetProfile: () => ({ data: state.role ? { role: state.role } : undefined }),
    switchedProfileStore: { use: { profileType: () => state.profileType } },
}));
vi.mock('learn-card-base/auth-status/useIsProfileRestoring', () => ({
    useIsProfileRestoring: () => state.restoring,
}));
vi.mock('./AdminToolsOptionsListItem', () => ({
    default: ({ option }: { option: { id: string } }) => <li data-testid="tool">{option.id}</li>,
}));
vi.mock('../../../components/svgs/SlimCaretRight', () => ({ default: () => null }));

beforeEach(() => {
    state.role = undefined;
    state.restoring = false;
    state.profileType = undefined;
});
afterEach(cleanup);

describe('AdminToolOptionsList developer tools', () => {
    it('shows a placeholder, not the locked notice, while the role restores', () => {
        state.restoring = true;

        render(<AdminToolOptionsList />);

        expect(screen.getAllByTestId('skeleton-block').length).toBeGreaterThan(0);
        expect(screen.queryByText('🔒')).toBeNull();
    });

    it('shows the locked notice once a non-developer role is known', () => {
        state.role = 'learner';

        render(<AdminToolOptionsList />);

        expect(screen.getByText('🔒')).toBeTruthy();
        expect(screen.queryByTestId('skeleton-block')).toBeNull();
    });

    it('keeps the locked notice when the profile errored or is unavailable (not restoring)', () => {
        render(<AdminToolOptionsList />);

        expect(screen.getByText('🔒')).toBeTruthy();
        expect(screen.queryByTestId('skeleton-block')).toBeNull();
    });

    it('shows the developer tools for a developer without a placeholder', () => {
        state.role = 'developer';

        render(<AdminToolOptionsList />);

        expect(screen.queryByText('🔒')).toBeNull();
        expect(screen.queryByTestId('skeleton-block')).toBeNull();
    });
});
