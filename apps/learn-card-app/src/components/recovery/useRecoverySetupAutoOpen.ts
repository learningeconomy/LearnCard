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
 * way back in (no escrow, no recovery method). It waits until escrow has an answer and no
 * app modal is open: setup is a provider overlay below the modal stack, so it only opens
 * on a bare page. Closing it leaves the dashboard recovery reminder to ask again.
 */
export const useRecoverySetupAutoOpen = (params: {
    did: string | undefined;
    recoverySupported: boolean;
    recoveryMethodCount: number | null;
    /** `undefined` while escrow is still being checked. */
    escrowEnrollment: string | undefined;
    openRecoverySetup: (options: RecoverySetupOptions) => void;
}): void => {
    const { modals } = useModalsContext();
    const { did, recoverySupported, recoveryMethodCount, escrowEnrollment, openRecoverySetup } =
        params;
    const noModalOpen = modals.length === 0;

    useEffect(() => {
        if (!did || !recoverySupported || !noModalOpen) return;
        if (recoveryMethodCount !== 0 || escrowEnrollment === undefined) return;
        if (escrowEnrollment === 'enrolled') return;
        if (!wasProtectStepOffered(did) || wasRecoverySetupAutoOpened(did)) return;
        markRecoverySetupAutoOpened(did);
        openRecoverySetup({});
    }, [
        did,
        recoverySupported,
        recoveryMethodCount,
        escrowEnrollment,
        noModalOpen,
        openRecoverySetup,
    ]);
};
