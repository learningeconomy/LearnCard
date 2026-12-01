import { useGetProfile } from '../react-query/queries/queries';
import { connectivityStore } from '../stores/connectivityStore';

import { isAuthResolving } from './authStatus';
import { useAuthStatus } from './useAuthStatus';

/**
 * True while a signed-in user's own profile isn't known yet: the wallet may already be up (the app
 * is usable) but the session is still resolving or the profile query is still loading, so name,
 * avatar and role aren't known yet. Profile-dependent UI renders a skeleton instead of an empty or
 * default value (a bare "Welcome", a `#` avatar, a "Learner" role).
 *
 * It is false when signed out, when the profile query errored, and when an offline wallet can't
 * confirm a profile, so a skeleton never outlives the load and those cases keep their existing
 * behavior.
 *
 * It is also false when the profile query is waiting rather than loading: offline with no cached
 * profile, React Query pauses the request and it stays `pending` until reconnect. The auth status
 * still reports that as `loading` (the onboarding gate must keep holding), but nothing is being
 * restored, so the presentation doesn't skeleton forever.
 */
export const useIsProfileRestoring = (): boolean => {
    const status = useAuthStatus();
    const { fetchStatus } = useGetProfile();
    const isOffline = connectivityStore.use.status() === 'offline';

    const profileWaiting =
        status.tag === 'ready' &&
        status.profile.tag === 'loading' &&
        (fetchStatus === 'paused' || isOffline);

    return !profileWaiting && isAuthResolving(status);
};

export default useIsProfileRestoring;
