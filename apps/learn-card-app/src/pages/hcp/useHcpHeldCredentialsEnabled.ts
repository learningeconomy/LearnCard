import { useEffect } from 'react';
import { useFlags } from 'launchdarkly-react-client-sdk';
import { setHcpHeldCredentialsEnabled } from 'learn-card-base/hcp/hcpHeldCredentialsGate';

import { environment } from '../../config/environment';
import { useHcpEnabled } from './useHcpEnabled';

/**
 * Whether people can add credentials they hold to My info (LC-2419): LaunchDarkly
 * `enableHcpHeldCredentials`, a boolean that is off when it is missing, unset or not exactly
 * `true`. It also needs `enableHcp`, since it has nothing to attach to without HCP. Always on
 * in `vite` dev builds (with `enableHcp`) so the flow works against a local brain.
 *
 * It gates the "Add to My info" menu item, the My info suggestions and "From your credential"
 * labels, and every call to the brain they make. Withdrawing entries that already exist is
 * not behind it; see `beginHcpDeleteIntent`.
 */
export const useHcpHeldCredentialsEnabled = (): boolean => {
    const flags = useFlags();
    const hcpEnabled = useHcpEnabled();
    return hcpEnabled && (environment.DEV || flags.enableHcpHeldCredentials === true);
};

/**
 * Publishes the flag to code that can't call a hook (the credential delete). Mount once,
 * next to `usePendingHcpForgetRetry`.
 */
export const useSyncHcpHeldCredentialsGate = (): void => {
    const enabled = useHcpHeldCredentialsEnabled();
    useEffect(() => {
        setHcpHeldCredentialsEnabled(enabled);
        return () => setHcpHeldCredentialsEnabled(false);
    }, [enabled]);
};
