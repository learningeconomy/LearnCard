import { isAuthResolving } from './authStatus';
import { useAuthStatus } from './useAuthStatus';

/**
 * True while a signed-in user's own profile isn't known yet: the wallet may already be up (the app
 * is usable) but the session is still resolving or the profile query is still loading, so name,
 * avatar and role aren't known yet. Profile-dependent UI renders a skeleton instead of an empty or default value (a
 * bare "Welcome", a `#` avatar, a "Learner" role).
 *
 * It is false when signed out, when the profile query errored, and when an offline wallet can't
 * confirm a profile, so a skeleton never outlives the load and those cases keep their existing
 * behavior.
 */
export const useIsProfileRestoring = (): boolean => isAuthResolving(useAuthStatus());

export default useIsProfileRestoring;
