import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import DashboardHeaderCard from './DashboardHeaderCard';
import * as m from '../../../paraglide/messages.js';

afterEach(cleanup);

it('reports hover, focus and press start on the avatar before the click', () => {
    const onAvatarIntent = vi.fn();
    const onAvatarClick = vi.fn();
    render(
        <DashboardHeaderCard
            brandName="LearnCard"
            displayName="Ada Lovelace"
            profileImage=""
            onAvatarClick={onAvatarClick}
            onAvatarIntent={onAvatarIntent}
        />
    );
    const avatar = screen.getByRole('button', {
        name: m['dashboard.header.avatarAria']({ brand: 'LearnCard' }),
    });

    fireEvent.pointerEnter(avatar);
    fireEvent.focus(avatar);
    fireEvent.pointerDown(avatar);
    fireEvent.touchStart(avatar);
    expect(onAvatarIntent).toHaveBeenCalledTimes(4);
    expect(onAvatarClick).not.toHaveBeenCalled();
});

it('shows skeletons, not an empty "Welcome" or a placeholder avatar, while the profile loads', () => {
    render(
        <DashboardHeaderCard
            brandName="LearnCard"
            displayName=""
            profileImage=""
            onAvatarClick={vi.fn()}
            profileLoading
        />
    );

    expect(screen.getAllByTestId('skeleton-block').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(m['dashboard.header.welcome']())).toBeNull();
    expect(
        screen.queryByRole('button', {
            name: m['dashboard.header.avatarAria']({ brand: 'LearnCard' }),
        })
    ).toBeNull();
});

it('shows the real name and avatar once the profile has loaded', () => {
    render(
        <DashboardHeaderCard
            brandName="LearnCard"
            displayName="Ada Lovelace"
            profileImage=""
            onAvatarClick={vi.fn()}
            profileLoading={false}
        />
    );

    expect(screen.queryByTestId('skeleton-block')).toBeNull();
    expect(screen.getByText('Ada Lovelace')).toBeTruthy();
});

it('keeps the current empty-name behavior when the profile never loads (error, offline)', () => {
    render(<DashboardHeaderCard brandName="LearnCard" displayName="" profileImage="" />);

    expect(screen.queryByTestId('skeleton-block')).toBeNull();
    expect(screen.getByText(m['dashboard.header.welcome']())).toBeTruthy();
});
