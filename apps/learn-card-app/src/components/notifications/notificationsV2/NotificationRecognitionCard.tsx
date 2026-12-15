import React, { useId } from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import { arrowForwardOutline, ribbonOutline, readerOutline } from 'learn-card-base/icons/ionicons';
import { useNavigate } from 'react-router';
import {
    resolveNotificationRoute,
    ToastTypeEnum,
    useMarkNotificationRead,
    useModal,
    useToast,
    useUpdateNotification,
} from 'learn-card-base';
import X from 'learn-card-base/svgs/X';
import type { NotificationType } from '@learncard/lca-api-plugin';

import * as m from '../../../paraglide/messages.js';
import { getLocale } from '../../../paraglide/runtime.js';
import ArrowArcLeft from '../../../assets/images/ArrowArcLeft.svg';
import { notificationCardStyles, NotificationTypeEnum, NotificationTypeStyles } from './types';

type Props = { notification: NotificationType; className?: string };

export const NotificationRecognitionCard = ({ notification, className }: Props) => {
    const titleId = useId();
    const navigate = useNavigate();
    const { closeAllModals } = useModal();
    const { mutate: markRead } = useMarkNotificationRead();
    const { mutateAsync: updateNotification, isPending: isUpdating } = useUpdateNotification();
    const { presentToast } = useToast();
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

    const unreadIndicator = !notification.read && (
        <>
            <span aria-hidden="true" className="notification-count-mobile unread-indicator-dot" />
            <span className="sr-only">{m['alerts.newAlert']()}</span>
        </>
    );
    const formattedDate = validDate
        ? new Intl.DateTimeFormat(getLocale(), {
              dateStyle: 'medium',
              timeStyle: 'short',
          }).format(validDate)
        : undefined;

    if (claimReady) {
        const { iconCircleStyles, textStyles, unclaimedButtonStyles } =
            NotificationTypeStyles[NotificationTypeEnum.SocialBadges];
        const toggleArchive = async (): Promise<void> => {
            if (!notification._id || isUpdating) return;
            try {
                const updated = await updateNotification({
                    notificationId: notification._id,
                    payload: { archived: !notification.archived, read: true },
                });
                if (!updated) throw new Error('Notification update was not acknowledged');
            } catch {
                // The optimistic update can remove the card before the request finishes.
                presentToast(m['alerts.updateFailed'](), {
                    type: ToastTypeEnum.Error,
                    hasDismissButton: true,
                });
            }
        };

        return (
            <article
                aria-labelledby={titleId}
                className={`${notificationCardStyles.shell} min-h-[120px] items-center gap-3 font-poppins ${className ?? ''}`}
            >
                {unreadIndicator}
                <div
                    aria-hidden="true"
                    className={`flex size-[72px] shrink-0 items-center justify-center rounded-full border-4 border-white text-white min-[360px]:size-[90px] ${iconCircleStyles}`}
                >
                    <AppIcon icon={ribbonOutline} className="h-10 w-10" />
                </div>
                <div className="flex min-w-0 flex-1 flex-col items-start text-start">
                    <h3 id={titleId} className={notificationCardStyles.title}>
                        {title}
                    </h3>
                    <p className={`${notificationCardStyles.meta} ${textStyles} mt-2`}>
                        {m['wallet.categoriesSingular.socialBadges']()}
                        {validDate && (
                            <time
                                dateTime={validDate.toISOString()}
                                className={notificationCardStyles.date}
                            >
                                {' • '}
                                {formattedDate}
                            </time>
                        )}
                    </p>
                    {(destination !== '/notifications' || notification._id) && (
                        <div className="mt-3 flex w-full items-center justify-between gap-1 min-[360px]:gap-2">
                            {destination !== '/notifications' && (
                                <button
                                    type="button"
                                    onClick={open}
                                    className={`${notificationCardStyles.primaryButton} ${unclaimedButtonStyles} min-h-[42px] min-w-0 [overflow-wrap:anywhere] max-[359px]:px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500`}
                                >
                                    {action}
                                </button>
                            )}
                            {notification._id && (
                                <button
                                    type="button"
                                    aria-label={
                                        notification.archived
                                            ? m['alerts.restore']()
                                            : m['alerts.archive']()
                                    }
                                    className={`${notificationCardStyles.iconButton} ms-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-40`}
                                    disabled={isUpdating}
                                    onClick={toggleArchive}
                                >
                                    {notification.archived ? (
                                        <img
                                            src={ArrowArcLeft}
                                            alt=""
                                            className="notification-card-x"
                                        />
                                    ) : (
                                        <X
                                            aria-hidden="true"
                                            className="notification-card-x h-5 w-5 text-grayscale-700"
                                        />
                                    )}
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </article>
        );
    }

    return (
        <article
            aria-labelledby={titleId}
            className={`${notificationCardStyles.shell} items-center gap-3 !border !border-grayscale-200 !bg-white !p-4 font-poppins ${className ?? ''}`}
        >
            {unreadIndicator}
            <div
                className={`${notificationCardStyles.iconChip} border border-grayscale-200 bg-grayscale-100 text-grayscale-900`}
            >
                <AppIcon icon={readerOutline} aria-hidden="true" className="h-6 w-6" />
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
                            {formattedDate}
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
