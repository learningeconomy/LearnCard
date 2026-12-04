type HeroLoadingInputs = {
    /** The signed-in user's own profile is still resolving (`useIsProfileRestoring`). */
    profileLoading: boolean;
    /** The credential count has no value yet and a request for it is in flight. */
    credentialCountLoading: boolean;
    credentialCountFetching: boolean;
    pathwaysEnabled: boolean;
    /** The saved skill-profile goals are being fetched. */
    savedGoalsLoading: boolean;
};

/**
 * Whether the dashboard hero can't pick a card yet. Until the profile, the credential count and
 * the saved goals are known, "Set your direction" can't be told apart from "not loaded": it would
 * flash for someone who already set a goal, and the Get started checklist would replace it once
 * the count lands.
 *
 * Only while a request is actually in flight, so a failed or paused (offline) load keeps showing
 * today's card instead of a skeleton that never ends. With Pathways the goal lives in a
 * persisted store that is there on first render, so only the profile and the count matter.
 */
export const isHeroLoading = ({
    profileLoading,
    credentialCountLoading,
    credentialCountFetching,
    pathwaysEnabled,
    savedGoalsLoading,
}: HeroLoadingInputs): boolean =>
    profileLoading ||
    (credentialCountLoading && credentialCountFetching) ||
    (!pathwaysEnabled && savedGoalsLoading);
