// @vitest-environment happy-dom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    flags: {} as Record<string, unknown>,
    dev: false,
    addToMyInfo: vi.fn(),
}));
vi.mock('launchdarkly-react-client-sdk', () => ({ useFlags: () => host.flags }));
vi.mock('../../../config/environment', () => ({
    environment: {
        get DEV() {
            return host.dev;
        },
    },
}));
vi.mock('learn-card-base', () => ({
    ModalTypes: { Center: 'center', FullScreen: 'fullscreen' },
    useModal: () => ({ newModal: vi.fn(), closeModal: vi.fn(), closeAllModals: vi.fn() }),
    useConfirmation: () => vi.fn(),
    useGetRecordForUri: () => ({ data: undefined }),
}));
vi.mock('../hooks/useBoostMenu', () => ({
    BoostMenuType: { managed: 'MANAGED', earned: 'EARNED' },
}));
vi.mock('../../share-links/ShareLinkCreate', () => ({ default: () => null }));
vi.mock('./ShareBoostLink', () => ({ default: () => null }));
vi.mock('./JsonPreviewModal', () => ({ default: () => null }));
vi.mock('../../../pages/hcp/useAddCredentialToMyInfo', () => ({
    canAddToMyInfo: (credential: { proof?: unknown } | undefined, uri?: string) =>
        Boolean(uri && credential?.proof),
    useAddCredentialToMyInfo: () => host.addToMyInfo,
}));

import type { VC } from '@learncard/types';
import BoostOptionsMenu from './BoostOptionsMenu';

const credential = { proof: { type: 'Ed25519Signature2020' } } as unknown as VC;

const renderMenu = () =>
    render(
        <BoostOptionsMenu
            handleCloseModal={vi.fn()}
            handleDelete={vi.fn()}
            boost={credential}
            boostUri="lc:earned"
            record={{ uri: 'lc:earned', id: 'r1' }}
            menuType={'EARNED' as never}
        />
    );

afterEach(() => {
    cleanup();
    host.flags = {};
    host.dev = false;
    vi.clearAllMocks();
});

describe('"Add to My info" in the earned credential menu (LC-2419)', () => {
    it.each([
        ['missing', { enableHcp: true }],
        ['undefined', { enableHcp: true, enableHcpHeldCredentials: undefined }],
        ['false', { enableHcp: true, enableHcpHeldCredentials: false }],
        ['on without enableHcp', { enableHcpHeldCredentials: true }],
    ])('is hidden when enableHcpHeldCredentials is %s', (_, flags) => {
        host.flags = flags;
        renderMenu();
        expect(screen.getByRole('button', { name: /Share/ })).toBeTruthy();
        expect(screen.queryByRole('button', { name: /Add to My info/ })).toBeNull();
    });

    it('is shown, and adds this credential, when both flags are on', () => {
        host.flags = { enableHcp: true, enableHcpHeldCredentials: true };
        renderMenu();
        fireEvent.click(screen.getByRole('button', { name: /Add to My info/ }));
        expect(host.addToMyInfo).toHaveBeenCalledWith(credential, 'lc:earned');
    });

    it('is shown in a dev build with no flags set', () => {
        host.dev = true;
        renderMenu();
        expect(screen.getByRole('button', { name: /Add to My info/ })).toBeTruthy();
    });
});
