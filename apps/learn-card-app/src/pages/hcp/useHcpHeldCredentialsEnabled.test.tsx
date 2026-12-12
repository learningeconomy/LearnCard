// @vitest-environment happy-dom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ flags: {} as Record<string, unknown>, dev: false }));
vi.mock('launchdarkly-react-client-sdk', () => ({ useFlags: () => host.flags }));
vi.mock('../../config/environment', () => ({
    environment: {
        get DEV() {
            return host.dev;
        },
    },
}));

import { isHcpHeldCredentialsEnabled } from 'learn-card-base/hcp/hcpHeldCredentialsGate';
import {
    useHcpHeldCredentialsEnabled,
    useSyncHcpHeldCredentialsGate,
} from './useHcpHeldCredentialsEnabled';

afterEach(() => {
    cleanup();
    host.flags = {};
    host.dev = false;
});

describe('enableHcpHeldCredentials (LC-2419)', () => {
    it.each([
        [{}, false],
        [{ enableHcp: true }, false],
        [{ enableHcp: true, enableHcpHeldCredentials: undefined }, false],
        [{ enableHcp: true, enableHcpHeldCredentials: false }, false],
        [{ enableHcp: true, enableHcpHeldCredentials: 'true' }, false],
        [{ enableHcpHeldCredentials: true }, false],
        [{ enableHcp: true, enableHcpHeldCredentials: true }, true],
    ])('with %j the feature is %s', (flags, expected) => {
        host.flags = flags;
        expect(renderHook(() => useHcpHeldCredentialsEnabled()).result.current).toBe(expected);
    });

    it('is on in a dev build with no flags, like enableHcp', () => {
        host.dev = true;
        expect(renderHook(() => useHcpHeldCredentialsEnabled()).result.current).toBe(true);
    });

    it('publishes the flag to code outside React, and turns it off on unmount', () => {
        host.flags = { enableHcp: true, enableHcpHeldCredentials: true };
        const view = renderHook(() => useSyncHcpHeldCredentialsGate());
        expect(isHcpHeldCredentialsEnabled()).toBe(true);
        view.unmount();
        expect(isHcpHeldCredentialsEnabled()).toBe(false);
    });

    it('stays off outside React when the flag is off', () => {
        host.flags = { enableHcp: true };
        renderHook(() => useSyncHcpHeldCredentialsGate());
        expect(isHcpHeldCredentialsEnabled()).toBe(false);
    });
});
