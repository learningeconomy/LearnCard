import React, { useId } from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import { ribbonOutline, readerOutline } from 'learn-card-base/icons/ionicons';
import { useHistory } from 'react-router-dom';
import { resolveNotificationRoute, useMarkNotificationRead, useModal } from 'learn-card-base';
import type { NotificationType } from '@learncard/lca-api-plugin';

import * as m from '../../../paraglide/messages.js';
import { getLocale } from '../../../paraglide/runtime.js';
import { notificationCardStyles } from './types';

type Props = { notification: NotificationType; className?: string };

export const NotificationRecognitionCard = ({ notification, className }: Props) => {
    const titleId = useId();
    const history = useHistory();
    const { closeAllModals } = useModal();
    const { mutate: markRead } = useMarkNotificationRead();
    const destination = resolveNotificationRoute(notification);
    const claimReady = notification.type === 'RECOGNITION_CLAIM_READY';
    const sentAt = notification.sent ? new Date(notification.sent) : undefined;
    const validDate = sentAt && Number.isFinite(sentAt.getTime()) ? sentAt : undefined;

    const open = () => {
        if (notification._id && !notification.read) markRead({ notificationId: notification._id });
        closeAllModals();
        history.push(destination);
    };

    return (
        <article
            aria-labelledby={titleId}
            className={`${notificationCardStyles.shell} min-h-[100px] gap-3 font-poppins ${className ?? ''}`}
        >
            {!notification.read && (
                <>
                    <span
                        aria-hidden="true"
                        className="notification-count-mobile unread-indicator-dot"
                    />
                    <span className="sr-only">{m['alerts.newAlert']()}</span>
                </>
            )}
            <div
                className={`${notificationCardStyles.iconChip} rounded-full! ${
                    claimReady
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-grayscale-100 text-grayscale-800'
                }`}
            >
                <AppIcon
                    icon={claimReady ? ribbonOutline : readerOutline}
                    aria-hidden="true"
                    className="h-6 w-6"
                />
            </div>
            <div className="min-w-0 flex-1 text-start">
                <h3 id={titleId} className={notificationCardStyles.title}>
                    {claimReady ? m['recognition.claimReady']() : m['recognition.reviewPending']()}
                </h3>
                {validDate && (
                    <time
                        dateTime={validDate.toISOString()}
                        className={`${notificationCardStyles.date} mt-1.5 block`}
                    >
                        {new Intl.DateTimeFormat(getLocale(), {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                        }).format(validDate)}
                    </time>
                )}
                {destination !== '/notifications' && (
                    <div className="mt-3 flex">
                        <button
                            type="button"
                            onClick={open}
                            className={`${notificationCardStyles.primaryButton} min-h-11 min-w-0 border-grayscale-300 bg-white text-grayscale-900 hover:bg-grayscale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500`}
                        >
                            {claimReady
                                ? m['recognition.claimBadge']()
                                : m['recognition.reviewNomination']()}
                        </button>
                    </div>
                )}
            </div>
        </article>
    );
};
