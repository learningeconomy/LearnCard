import { useEffect } from 'react';
import { useModalsContext } from 'learn-card-base';

import type { RecoverySetupOptions } from '../../providers/AuthCoordinatorProvider';
import {
    markRecoverySetupAutoOpened,
    wasProtectStepOffered,
    wasRecoverySetupAutoOpened,
} from './protectStepFlag';

/**
 * Opens recovery setup once on the dashboard for an account onboarding finished with no
 * way back in (no escrow, no recovery method), or whose escrow is sealed to a school
 * address another student now also has (`contactShared`: its reset codes are refused, so
 * it needs a passkey or recovery phrase even though its PIN still works). It waits until escrow has an answer and no
 * app modal is open: setup is a provider overlay below the modal stack, so it only opens
 * on a bare page. Closing it leaves the dashboard recovery reminder to ask again.
 */
export const useRecoverySetupAutoOpen = (params: {
    did: string | undefined;
    recoverySupported: boolean;
    recoveryMethodCount: number | null;
    /** `undefined` while escrow is still being checked. */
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

    useEffect(() => {
        if (!did || !recoverySupported || !noModalOpen) return;
        if (recoveryMethodCount !== 0 || wasRecoverySetupAutoOpened(did)) return;
        const noWayBackIn =
            escrowEnrollment !== undefined &&
            escrowEnrollment !== 'enrolled' &&
            wasProtectStepOffered(did);
        if (!noWayBackIn && !contactShared) return;
        markRecoverySetupAutoOpened(did);
        openRecoverySetup({ reason: contactShared ? 'shared-contact' : 'no-way-back-in' });
    }, [
        did,
        recoverySupported,
        recoveryMethodCount,
        escrowEnrollment,
        contactShared,
        noModalOpen,
        openRecoverySetup,
    ]);
};
