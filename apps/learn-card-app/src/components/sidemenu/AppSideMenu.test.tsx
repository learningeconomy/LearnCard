import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AppSideMenu from './AppSideMenu';

const mocks = vi.hoisted(() => ({ isLoggedIn: true, authSettled: false }));

vi.mock('learn-card-base/stores/currentUserStore', () => ({
    useIsLoggedIn: () => mocks.isLoggedIn,
}));
vi.mock('../../providers/useAuthSettled', () => ({ useAuthSettled: () => mocks.authSettled }));
vi.mock('./SideMenu', () => ({ default: () => <nav data-testid="side-menu" /> }));

describe('AppSideMenu', () => {
    beforeEach(() => {
        mocks.isLoggedIn = true;
        mocks.authSettled = true;
    });

    afterEach(cleanup);

    it('waits for auth to settle before mounting the menu for a returning user', () => {
        mocks.authSettled = false;

        const { rerender } = render(<AppSideMenu hidden={false} branding={'learncard' as never} />);
        expect(screen.queryByTestId('side-menu')).toBeNull();

        mocks.authSettled = true;
        rerender(<AppSideMenu hidden={false} branding={'learncard' as never} />);
        expect(screen.getByTestId('side-menu')).toBeTruthy();
    });

    it('stays out for a signed-out visitor, even once auth has settled', () => {
        mocks.isLoggedIn = false;

        render(<AppSideMenu hidden={false} branding={'learncard' as never} />);
        expect(screen.queryByTestId('side-menu')).toBeNull();
    });

    it('stays out on routes that hide it', () => {
        render(<AppSideMenu hidden branding={'learncard' as never} />);
        expect(screen.queryByTestId('side-menu')).toBeNull();
    });
});
