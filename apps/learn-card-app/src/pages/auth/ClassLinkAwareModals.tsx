import React, { useLayoutEffect, useState } from 'react';
import { Modals, useModal, useModalsContext } from 'learn-card-base';

/** The ordinary host stays mounted across boot/recovery. An explicit account handoff
 * is different: discard prior-session modals without invoking their action callbacks. */
export const ClassLinkAwareModals: React.FC<{ suspended: boolean }> = ({ suspended }) => {
    const { modals } = useModalsContext();
    const { forceCloseModalByToken } = useModal();
    const [dismissedIds, setDismissedIds] = useState<Set<number>>(() => new Set());

    useLayoutEffect(() => {
        if (!suspended) return;
        setDismissedIds(previous => {
            if (modals.every(modal => previous.has(modal.id))) return previous;
            return new Set([...previous, ...modals.map(modal => modal.id)]);
        });
        modals.forEach(modal => {
            if (modal.open) forceCloseModalByToken({ id: modal.id, generation: modal.generation });
        });
    }, [suspended, modals, forceCloseModalByToken]);

    // The shared host's exit animation leaves closed instances in its stack briefly.
    // Do not remount those instances during that interval after the handoff settles.
    const previousModalClosing = modals.some(modal => dismissedIds.has(modal.id));
    return suspended || previousModalClosing ? null : <Modals />;
};
