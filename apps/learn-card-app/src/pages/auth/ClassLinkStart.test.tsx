// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    search: '',
    isNative: true,
    navigate: vi.fn(),
    runLogin: vi.fn(async () => 'started'),
}));

vi.mock('react-router', () => ({
    useNavigate: () => mocks.navigate,
    useLocation: () => ({ search: mocks.search }),
}));
vi.mock('@capacitor/core', () => ({
    Capacitor: { isNativePlatform: () => mocks.isNative },
}));
vi.mock('learn-card-base', () => ({
    useToast: () => ({ presentToast: vi.fn() }),
    ToastTypeEnum: { Error: 'error' },
}));
vi.mock('learn-card-base/react-query/mutations/firebase', () => ({
    useClassLinkAuthorizeUrl: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('../../auth/classlink/startClassLinkLogin', () => ({
    runClassLinkLogin: mocks.runLogin,
}));
vi.mock('../../auth/classlink/classlinkPkce', () => ({
    CLASSLINK_CALLBACK_PATH: '/auth/classlink/callback',
    CLASSLINK_LAUNCH_PARAM: 'launch',
}));

import ClassLinkStart from './ClassLinkStart';

describe('ClassLinkStart', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.isNative = true;
        mocks.search = '?code=launch-code';
    });
    afterEach(cleanup);

    it('forwards a native LaunchPad code to the callback instead of restarting sign-in', async () => {
        render(<ClassLinkStart />);
        await waitFor(() =>
            expect(mocks.navigate).toHaveBeenCalledWith(
                '/auth/classlink/callback?code=launch-code&launch=1',
                { replace: true }
            )
        );
        expect(mocks.runLogin).not.toHaveBeenCalled();
    });

    it('restarts our own sign-in on web, where the browser holds the ClassLink session', async () => {
        mocks.isNative = false;
        render(<ClassLinkStart />);
        await waitFor(() => expect(mocks.runLogin).toHaveBeenCalledTimes(1));
        expect(mocks.navigate).not.toHaveBeenCalled();
    });

    it('starts sign-in on native when the launch has no code', async () => {
        mocks.search = '';
        render(<ClassLinkStart />);
        await waitFor(() => expect(mocks.runLogin).toHaveBeenCalledTimes(1));
    });
});
