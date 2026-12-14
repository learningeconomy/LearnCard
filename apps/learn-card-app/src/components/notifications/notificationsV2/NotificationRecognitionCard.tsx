import React, { useId } from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import { arrowForwardOutline, ribbonOutline, readerOutline } from 'learn-card-base/icons/ionicons';
import { useNavigate } from 'react-router';
import { resolveNotificationRoute, useMarkNotificationRead, useModal } from 'learn-card-base';
import type { NotificationType } from '@learncard/lca-api-plugin';

import * as m from '../../../paraglide/messages.js';
import { getLocale } from '../../../paraglide/runtime.js';
import { notificationCardStyles } from './types';

type Props = { notification: NotificationType; className?: string };

export const NotificationRecognitionCard = ({ notification, className }: Props) => {
    const titleId = useId();
    const navigate = useNavigate();
    const { closeAllModals } = useModal();
    const { mutate: markRead } = useMarkNotificationRead();
    const destination = resolveNotificationRoute(notification);
    const claimReady = notification.type === 'RECOGNITION_CLAIM_READY';
    const approvedAutomatically = notification.type === 'RECOGNITION_AUTOMATIC_APPROVALS';
    const title = approvedAutomatically
        ? m['recognition.automaticApprovals']()
        : claimReady
          ? m['recognition.claimReady']()
          : m['recognition.reviewPending']();
    const action = approvedAutomatically
        ? m['recognition.viewApprovals']()
        : claimReady
          ? m['recognition.claimBadge']()
          : m['recognition.reviewNomination']();
    const sentAt = notification.sent ? new Date(notification.sent) : undefined;
    const validDate = sentAt && Number.isFinite(sentAt.getTime()) ? sentAt : undefined;

    const open = () => {
        if (notification._id && !notification.read) markRead({ notificationId: notification._id });
        closeAllModals();
        void navigate(destination);
    };

    return (
        <article
            aria-labelledby={titleId}
            className={`${notificationCardStyles.shell} items-center gap-3 !border !border-grayscale-200 !bg-white !p-4 font-poppins ${className ?? ''}`}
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
                className={`${notificationCardStyles.iconChip} border ${
                    claimReady
                        ? 'border-emerald-100 bg-emerald-50 text-emerald-700'
                        : 'border-grayscale-200 bg-grayscale-100 text-grayscale-900'
                }`}
            >
                <AppIcon
                    icon={claimReady ? ribbonOutline : readerOutline}
                    aria-hidden="true"
                    className="h-6 w-6"
                />
            </div>
            <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-[1_1_12rem] text-start">
                    <h3
                        id={titleId}
                        className="text-sm font-semibold leading-snug text-grayscale-900 [overflow-wrap:anywhere]"
                    >
                        {title}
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
                </div>
                {destination !== '/notifications' && (
                    <button
                        type="button"
                        onClick={open}
                        className="inline-flex min-h-10 min-w-0 max-w-full items-center gap-2 rounded-[20px] border border-grayscale-200 bg-grayscale-10 px-3 py-2 text-left text-xs font-medium text-grayscale-900 transition-colors hover:bg-grayscale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                        {action}
                        <AppIcon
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
