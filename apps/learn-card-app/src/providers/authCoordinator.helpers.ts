import type { UnifiedAuthState } from 'learn-card-base';
import { switchedProfileStore } from 'learn-card-base/stores/walletStore';
import { getContactEmail } from 'learn-card-base/helpers/syntheticEmail';

type AuthStatus = UnifiedAuthState['status'];

// Statuses the coordinator passes through while (re)initializing. The most
// important case: on a hard refresh the private-key-first path reaches 'ready'
// and builds the wallet BEFORE Firebase restores the session; when the real
// authProvider then replaces the noOp stub, the base coordinator is recreated
// and re-runs initialize(), briefly leaving 'ready' through these statuses.
// The already-built wallet (derived from the same cached private key) remains
// valid the whole time — tearing it down here is what used to flash the
// full-screen loader over the already-rendered app.
const TRANSITIONAL_AUTH_STATUSES: ReadonlySet<AuthStatus> = new Set<AuthStatus>([
    'authenticating',
    'authenticated',
    'checking_key_status',
    'deriving_key',
]);

/**
 * Whether an existing wallet must be torn down when the coordinator is in the
 * given status. Settled non-ready statuses (logout, setup, recovery,
 * migration, error) reset the wallet; transitional statuses keep it so a
 * background re-initialization never unmounts the running app.
 */
export const shouldResetWalletOnStatus = (status: AuthStatus): boolean =>
    status !== 'ready' && !TRANSITIONAL_AUTH_STATUSES.has(status);

/**
 * Counts recovery methods deliberately configured by the user. The SSS strategy
 * can synthesize an email entry for the primary sign-in address; only a verified
 * secondary recovery email (identified by its masked value) counts here.
 */
export { countConfiguredRecoveryMethods as countUserConfiguredRecoveryMethods } from 'learn-card-base/auth-coordinator/recoverySetup';

/**
 * Records a recovery method completed during the current setup session.
 * Returns true only for the first completion of each method so updating the
 * same method does not inflate the locally cached method count.
 */
export const registerRecoveryMethodCompletion = <T extends string>(
    completedMethods: Set<T>,
    method: T
): boolean => {
    if (completedMethods.has(method)) return false;

    completedMethods.add(method);
    return true;
};

/**
 * Backfill auth-session identity into the stored current user.
 *
 * On a hard refresh the wallet is built via the private-key-first path before
 * the Firebase session resolves, so currentUser.uid/email/phoneNumber start
 * empty. Previously the post-restore coordinator re-init rebuilt the wallet
 * (repopulating them as a side effect); now that the wallet survives, patch
 * the missing fields in place instead.
 *
 * Returns the updated user, or null when there is nothing to change.
 */
export const mergeAuthUserIntoCurrentUser = <
    T extends { uid: string; email: string; phoneNumber: string },
>(
    currentUser: T | null,
    authUser: { id: string; email?: string; phone?: string } | null | undefined
): T | null => {
    if (!currentUser || !authUser?.id) return null;

    const uid = currentUser.uid || authUser.id;
    // A synthetic ClassLink placeholder persisted from an older session is not an email.
    const email = getContactEmail(currentUser.email) || getContactEmail(authUser.email) || '';
    const phoneNumber = currentUser.phoneNumber || authUser.phone || '';

    if (
        uid === currentUser.uid &&
        email === currentUser.email &&
        phoneNumber === currentUser.phoneNumber
    ) {
        return null;
    }

    return { ...currentUser, uid, email, phoneNumber };
};

/** UI readiness is tied to the account that initialized the wallet, independent of
 * the wallet's selected managed profile. Never treat another account's wallet as ready. */
export const isWalletReadyForAccount = (
    state: UnifiedAuthState,
    walletAccountDid: string | undefined
): boolean => state.status === 'ready' && walletAccountDid === state.did;

/** Reset the in-memory profile selection as well as its persisted storage on session loss. */
export const clearSwitchedProfileSelection = (): void => {
    switchedProfileStore.set.switchedDid(undefined);
    switchedProfileStore.set.profileType(null);
};

export type EscrowRecoveryKind = 'pin' | 'hold';

export type PinPromptAfterReady =
    | { kind: 'pin-sign-in-review' }
    | { kind: 'after-recovery' }
    | { kind: 'after-hold-recovery' }
    | { kind: 'pin-reset-required' }
    | { kind: 'first-time' }
    | { kind: 'reset-banner' }
    | { kind: 'none' };

/**
 * Decides which PIN prompt (if any) to show once the account is ready without a
 * working PIN. PIN prompts only make sense while escrow recovery is enrolled.
 *
 * `first-time` covers enrolled accounts this device has never asked, e.g. users
 * migrated from Web3Auth, who skip the new-user setup that owns the prompt for
 * accounts created in this session. Asking only enrolled accounts keeps the
 * escrow rollout gate in charge of who sees it.
 *
 * `pin-sign-in-review` (the one-time "Did you lose a device…?" sheet after a PIN
 * sign-in) comes first and holds every other prompt back until it is answered.
 */
export const decidePinPromptAfterReady = ({
    recoveredVia,
    pinEnabled,
    enrollment,
    promptFlag,
    pinResetRequired = false,
    newUserThisSession = false,
    pinSignInReview = false,
}: {
    recoveredVia: EscrowRecoveryKind | null;
    pinEnabled: boolean | undefined;
    enrollment: string | undefined;
    promptFlag: string | null | undefined;
    /** Repair stopped because only a new user-chosen PIN can restore automatic recovery. */
    pinResetRequired?: boolean;
    /** The account was created in this session; new-user setup prompts instead. */
    newUserThisSession?: boolean;
    /** A PIN sign-in just kept the account and its review has not been answered. */
    pinSignInReview?: boolean;
}): PinPromptAfterReady => {
    if (pinSignInReview) return { kind: 'pin-sign-in-review' };
    if (pinEnabled !== false) return { kind: 'none' };
    if (pinResetRequired) return { kind: 'pin-reset-required' };
    if (recoveredVia === 'pin') return { kind: 'after-recovery' };
    if (recoveredVia === 'hold') {
        return enrollment === 'enrolled' ? { kind: 'after-hold-recovery' } : { kind: 'none' };
    }
    if (promptFlag === 'set') return { kind: 'reset-banner' };
    if (promptFlag == null && enrollment === 'enrolled' && !newUserThisSession) {
        return { kind: 'first-time' };
    }
    return { kind: 'none' };
};

/**
 * Returns the escrow-recovery marker to keep after a ready render. The first
 * published PIN status (enabled or not) is the one that decides the
 * post-recovery prompt, so it consumes the marker; while the status is still
 * unknown the marker is kept for the publish that follows.
 */
export const settleEscrowRecoveryMarker = (
    recoveredVia: EscrowRecoveryKind | null,
    pinEnabled: boolean | undefined
): EscrowRecoveryKind | null => (pinEnabled === undefined ? recoveredVia : null);

/**
 * Whether "Secure my account" should offer the PIN step. A PIN sign-in proves a PIN
 * exists even before the async escrow refresh publishes `ready.escrowPin`, and an
 * unloaded status (`escrowEnrollment` still undefined) must not skip the step: that
 * would turn the PIN off without asking.
 */
export const secureFlowOffersPin = ({
    afterPinSignIn,
    pinEnabled,
    escrowEnrollment,
}: {
    afterPinSignIn: boolean;
    pinEnabled: boolean | undefined;
    escrowEnrollment: string | undefined;
}): boolean => afterPinSignIn || pinEnabled === true || escrowEnrollment === undefined;

/**
 * Whether the "choose a new PIN" prompt opens on its own. The coordinator sets
 * `escrowPinChangeRequired` while wrong entries are recorded against the current PIN
 * (unless dismissed this session); right after a PIN sign-in the review sheet asks
 * first, so the prompt only opens directly on later renders and app starts.
 */
export const pinChangePromptOpens = ({
    did,
    changeRequired,
    pinSignInPending,
}: {
    did: string | undefined;
    changeRequired: boolean;
    pinSignInPending: boolean;
}): boolean => !!did && changeRequired && !pinSignInPending;

/**
 * Whether a provider-owned overlay is on screen, so other prompts (e.g. the transcript
 * sheet) wait for it instead of stacking on top.
 */
export const isProviderOverlayOpen = (overlays: {
    recoverySetup: boolean;
    secureAccount: boolean;
    pinChange: boolean;
    pinSetupReason: string | null;
    deviceLink: boolean;
    emailLinkGate: boolean;
    pinSignInReview: boolean;
}): boolean => Object.values(overlays).some(open => open !== false && open !== null);
