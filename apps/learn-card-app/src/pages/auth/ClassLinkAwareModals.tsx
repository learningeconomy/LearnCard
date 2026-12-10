import React, { useLayoutEffect, useState } from 'react';
import { Modals, useModal, useModalsContext } from 'learn-card-base';

/** The ordinary host stays mounted across boot/recovery. An explicit account handoff
 * is different: discard prior-session modals without invoking their action callbacks. */
export const ClassLinkAwareModals: React.FC<{ suspended: boolean }> = ({ suspended }) => {
    const { modals } = useModalsContext();
    const { forceCloseModalByToken } = useModal();
    const [dismissedIds, setDismissedIds] = useState<Set<number>>(() => new Set());

    useLayoutEffect(() => {
        // Modal IDs increase monotonically within their provider. Retain just the
        // still-present closing instances, so the handoff state cannot grow forever.
        setDismissedIds(previous => {
            const retained = new Set(
                modals.filter(modal => suspended || previous.has(modal.id)).map(modal => modal.id)
            );
            if (retained.size === previous.size && [...retained].every(id => previous.has(id))) {
                return previous;
            }
            return retained;
        });
        if (!suspended) return;
        modals.forEach(modal => {
            if (modal.open) forceCloseModalByToken({ id: modal.id, generation: modal.generation });
        });
    }, [suspended, modals, forceCloseModalByToken]);

    // The shared host's exit animation leaves closed instances in its stack briefly.
    // Do not remount those instances during that interval after the handoff settles.
    const previousModalClosing = modals.some(modal => dismissedIds.has(modal.id));
    return suspended || previousModalClosing ? null : <Modals />;
};
