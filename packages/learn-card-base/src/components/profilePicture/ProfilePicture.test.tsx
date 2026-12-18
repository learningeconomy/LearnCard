/**
 * @vitest-environment jsdom
 */

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const mockRestoring = vi.fn();

vi.mock('learn-card-base/hooks/useGetCurrentUser', () => ({
    default: () => ({ name: '', email: '', profileImage: '', baseColor: '' }),
}));
vi.mock('learn-card-base/auth-status/useIsProfileRestoring', () => ({
    useIsProfileRestoring: () => mockRestoring(),
}));

import { ProfilePicture } from './ProfilePicture';

afterEach(() => {
    cleanup();
    mockRestoring.mockReset();
});

describe('ProfilePicture', () => {
    it('shows a skeleton, not the `#` placeholder, while the profile restores', () => {
        mockRestoring.mockReturnValue(true);
        render(<ProfilePicture customContainerClass="h-10 w-10" />);

        expect(screen.getByTestId('skeleton-block')).toBeTruthy();
        expect(screen.queryByText('#')).toBeNull();
        expect(screen.getByLabelText('profile-picture').getAttribute('aria-busy')).toBe('true');
    });

    it('falls back to the placeholder once the profile settles with no name', () => {
        mockRestoring.mockReturnValue(false);
        render(<ProfilePicture customContainerClass="h-10 w-10" />);

        expect(screen.queryByTestId('skeleton-block')).toBeNull();
        expect(screen.getByText('#')).toBeTruthy();
    });

    it("never skeletons someone else's picture", () => {
        mockRestoring.mockReturnValue(true);
        render(<ProfilePicture overrideSrc overrideSrcURL="https://example.com/a.png" />);

        expect(screen.queryByTestId('skeleton-block')).toBeNull();
        expect(screen.getByAltText('user')).toBeTruthy();
    });
});
