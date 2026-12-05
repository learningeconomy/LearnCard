import React from 'react';
import { IonIcon } from '@ionic/react';
import { arrowForwardOutline, ribbonOutline, readerOutline } from 'ionicons/icons';
import { useHistory } from 'react-router-dom';
import { resolveNotificationRoute, useMarkNotificationRead, useModal } from 'learn-card-base';
import type { NotificationType } from '@learncard/lca-api-plugin';

import { m } from '../../../paraglide/messages.js';
import { notificationCardStyles } from './types';

type Props = { notification: NotificationType; className?: string };

export const NotificationRecognitionCard = ({ notification, className }: Props) => {
    const history = useHistory();
    const { closeAllModals } = useModal();
    const { mutate: markRead } = useMarkNotificationRead();
    const destination = resolveNotificationRoute(notification);
    const claimReady = notification.type === 'RECOGNITION_CLAIM_READY';

    const open = () => {
        if (notification._id && !notification.read) markRead({ notificationId: notification._id });
        closeAllModals();
        history.push(destination);
    };

    return (
        <article
            className={`${notificationCardStyles.shell} items-center gap-3 !border !border-grayscale-200 !bg-white !p-4 font-poppins ${className ?? ''}`}
        >
            <div
                className={`${notificationCardStyles.iconChip} border ${
                    claimReady
                        ? 'border-emerald-100 bg-emerald-50 text-emerald-700'
                        : 'border-grayscale-200 bg-grayscale-100 text-grayscale-900'
                }`}
            >
                <IonIcon
                    icon={claimReady ? ribbonOutline : readerOutline}
                    aria-hidden="true"
                    className="h-6 w-6"
                />
            </div>
            <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
                <h3 className="min-w-0 flex-[1_1_12rem] text-sm font-semibold leading-snug text-grayscale-900 [overflow-wrap:anywhere]">
                    {claimReady ? m['recognition.claimReady']() : m['recognition.reviewPending']()}
                    {!notification.read && (
                        <span
                            className="ml-2 inline-block h-2 w-2 rounded-full bg-emerald-600"
                            aria-label={m['alerts.newAlert']()}
                        />
                    )}
                </h3>
                {destination !== '/notifications' && (
                    <button
                        type="button"
                        onClick={open}
                        className="inline-flex min-h-10 min-w-0 max-w-full items-center gap-2 rounded-[20px] border border-grayscale-200 bg-grayscale-10 px-3 py-2 text-left text-xs font-medium text-grayscale-900 transition-colors hover:bg-grayscale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                        {claimReady
                            ? m['recognition.claimBadge']()
                            : m['recognition.reviewNomination']()}
                        <IonIcon
                            icon={arrowForwardOutline}
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0 rtl:rotate-180"
                        />
                    </button>
                )}
            </div>
        </article>
    );
};
