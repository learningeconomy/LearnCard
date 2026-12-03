import React from 'react';
import { IonIcon } from '@ionic/react';
import { ribbonOutline, readerOutline } from 'ionicons/icons';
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
            className={`${notificationCardStyles.shell} items-center gap-3 font-poppins ${className ?? ''}`}
        >
            <div className={`${notificationCardStyles.iconChip} bg-emerald-50 text-emerald-700`}>
                <IonIcon
                    icon={claimReady ? ribbonOutline : readerOutline}
                    aria-hidden="true"
                    className="h-6 w-6"
                />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
                <h3 className={notificationCardStyles.title}>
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
                        className={`${notificationCardStyles.primaryButton} border-grayscale-900 bg-grayscale-900 text-white`}
                    >
                        {claimReady
                            ? m['recognition.claimBadge']()
                            : m['recognition.reviewNomination']()}
                    </button>
                )}
            </div>
        </article>
    );
};
