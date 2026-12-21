import { useEffect, useState } from 'react';
import { useModalsContext } from 'learn-card-base';

import type { RecoverySetupOptions } from '../../providers/AuthCoordinatorProvider';
import {
    markRecoverySetupAutoOpened,
    wasProtectStepOffered,
    wasRecoverySetupAutoOpened,
} from './protectStepFlag';

/**
 * Longest the prompt waits for escrow to report on an account onboarding flagged. A failed
 * enrollment check never publishes a status, so without this bound setup would never open.
 */
export const ESCROW_ANSWER_WAIT_MS = 15_000;

/**
 * Opens recovery setup once for an account onboarding finished with no way back in (no
 * escrow, no recovery method), and once more, separately, if its escrow is sealed to a
 * school address another student now also has (`contactShared`: its reset codes are
 * refused, so it needs a passkey or recovery phrase even though its PIN still works).
 * Mounted app-wide (AppRouter), so it also runs when onboarding ends somewhere other than
 * the dashboard (a pending claim, a consent flow). It waits until escrow has an answer (at
 * most `ESCROW_ANSWER_WAIT_MS`) and no app modal is open: setup is a provider overlay below
 * the modal stack, so it only opens on a bare page. Closing it leaves the dashboard
 * recovery reminder to ask again.
 */
export const useRecoverySetupAutoOpen = (params: {
    did: string | undefined;
    recoverySupported: boolean;
    recoveryMethodCount: number | null;
    /** `undefined` while escrow is still being checked (or its check failed). */
    escrowEnrollment: string | undefined;
    /** `AuthUser.recoveryContactShared` (LC-2485). */
    contactShared?: boolean;
    openRecoverySetup: (options: RecoverySetupOptions) => void;
}): void => {
    const { modals } = useModalsContext();
    const {
        did,
        recoverySupported,
        recoveryMethodCount,
        escrowEnrollment,
        contactShared = false,
        openRecoverySetup,
    } = params;
    const noModalOpen = modals.length === 0;
    const flagged = did ? wasProtectStepOffered(did) : false;
    const [escrowWaitOverFor, setEscrowWaitOverFor] = useState<string | undefined>();

    // Bound the wait for an escrow answer on a flagged account.
    useEffect(() => {
        if (!did || !flagged || escrowEnrollment !== undefined) return;
        const timer = setTimeout(() => setEscrowWaitOverFor(did), ESCROW_ANSWER_WAIT_MS);
        return () => clearTimeout(timer);
    }, [did, flagged, escrowEnrollment]);

    useEffect(() => {
        if (!did || !recoverySupported || !noModalOpen || recoveryMethodCount !== 0) return;
        if (contactShared && !wasRecoverySetupAutoOpened(did, 'shared-contact')) {
            markRecoverySetupAutoOpened(did, 'shared-contact');
            // An account that is now asked about the shared address need not be asked
            // about the earlier condition as well.
            markRecoverySetupAutoOpened(did, 'no-way-back-in');
            openRecoverySetup({ reason: 'shared-contact' });
            return;
        }
        const escrowAnswered = escrowEnrollment !== undefined || escrowWaitOverFor === did;
        const noWayBackIn = flagged && escrowAnswered && escrowEnrollment !== 'enrolled';
        if (!noWayBackIn || wasRecoverySetupAutoOpened(did, 'no-way-back-in')) return;
        markRecoverySetupAutoOpened(did, 'no-way-back-in');
        openRecoverySetup({ reason: 'no-way-back-in' });
    }, [
        did,
        recoverySupported,
        recoveryMethodCount,
        escrowEnrollment,
        escrowWaitOverFor,
        flagged,
        contactShared,
        noModalOpen,
        openRecoverySetup,
    ]);
};
