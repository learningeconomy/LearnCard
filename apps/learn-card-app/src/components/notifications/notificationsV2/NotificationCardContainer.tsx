import React, { useState } from 'react';
import moment from 'moment';
import { LCNConnectionPromptMetadataValidator } from '@learncard/types';
import {
    ConnectionPromptNotificationCard,
    useUpdateNotification,
    useAcceptConnectionRequestMutation,
    useMarkNotificationRead,
    useGetProfile,
    useGetCurrentLCNUser,
    useWallet,
    useToast,
    ToastTypeEnum,
} from 'learn-card-base';
import { getConnectionPromptCopy } from '../../../helpers/connectionPromptCopy';
import { NotificationType } from 'packages/plugins/lca-api-plugin/src/types';
import { notificationCardStyles } from './types';
import NotificationBoostCard from './NotificationBoostCard';
import ConnectionRequestCard from './ConnectionRequestCard';
import NotificationConsentFlowCard from './NotificationConsentFlowCard';
import NotificationContractUpdateCard from './NotificationContractUpdateCard';
import NotificationProfileApprovalCard from './NotificationProfileApprovalCard';
import NotificationAppStoreCard from './NotificationAppStoreCard';
import NotificationGuardianApprovalCard from './NotificationGuardianApprovalCard';
import NotificationGuardianOutcomeCard from './NotificationGuardianOutcomeCard';
import NotificationAppNotificationCard from './NotificationAppNotificationCard';
import NotificationCredentialStatusCard from './NotificationCredentialStatusCard';
import NotificationCredentialRefreshedCard from './NotificationCredentialRefreshedCard';
import { NotificationAnnouncementCard } from './NotificationAnnouncementCard';
import { NotificationRecognitionCard } from './NotificationRecognitionCard';
import { useQueryClient } from '@tanstack/react-query';

type NotificationCardProps = {
    className?: string;
    notification: NotificationType;
};

type NotificationPage = {
    notifications?: NotificationType[];
    [key: string]: unknown;
};

type NotificationPages = {
    pages?: NotificationPage[];
    [key: string]: unknown;
};

export const NOTIFICATION_TYPES = {
    CONNECTION_REQUEST: 'CONNECTION_REQUEST',
    CONNECTION_REQUEST_EXPIRED_INVITE: 'CONNECTION_REQUEST_EXPIRED_INVITE',
    CONNECTION_ACCEPTED: 'CONNECTION_ACCEPTED',
    BOOST_RECEIVED: 'BOOST_RECEIVED',
    BOOST_ACCEPTED: 'BOOST_ACCEPTED',
    CONSENT_FLOW_TRANSACTION: 'CONSENT_FLOW_TRANSACTION',
    CONSENT_FLOW_CONTRACT_UPDATED: 'CONSENT_FLOW_CONTRACT_UPDATED',
    CREDENTIAL_RECEIVED: 'CREDENTIAL_RECEIVED',
    PROFILE_PARENT_APPROVED: 'PROFILE_PARENT_APPROVED',
    APP_LISTING_SUBMITTED: 'APP_LISTING_SUBMITTED',
    APP_LISTING_APPROVED: 'APP_LISTING_APPROVED',
    APP_LISTING_REJECTED: 'APP_LISTING_REJECTED',
    GUARDIAN_APPROVAL_PENDING: 'GUARDIAN_APPROVAL_PENDING',
    GUARDIAN_APPROVED: 'GUARDIAN_APPROVED',
    GUARDIAN_REJECTED: 'GUARDIAN_REJECTED',
    APP_NOTIFICATION: 'APP_NOTIFICATION',
    ANNOUNCEMENT: 'ANNOUNCEMENT',
    CREDENTIAL_REVOKED: 'CREDENTIAL_REVOKED',
    CREDENTIAL_SUSPENDED: 'CREDENTIAL_SUSPENDED',
    CREDENTIAL_UNSUSPENDED: 'CREDENTIAL_UNSUSPENDED',
    CREDENTIAL_REFRESHED: 'CREDENTIAL_REFRESHED',
    CREDENTIAL_SUGGESTED: 'CREDENTIAL_SUGGESTED',
    RECOGNITION_REVIEW_PENDING: 'RECOGNITION_REVIEW_PENDING',
    RECOGNITION_AUTOMATIC_APPROVALS: 'RECOGNITION_AUTOMATIC_APPROVALS',
    RECOGNITION_CLAIM_READY: 'RECOGNITION_CLAIM_READY',
};

import { getLogger } from 'learn-card-base';
const log = getLogger('notification-card-container');

const StandardNotificationCardContainer: React.FC<NotificationCardProps> = ({
    className,
    notification: _notification,
}) => {
    const { data, isLoading } = useGetProfile(_notification.from.profileId);

    const notification = data ? { ..._notification, from: data, message: {} } : _notification;

    if (data && _notification.message) {
        if (_notification.message.title) {
            notification!.message!.title = _notification.message.title.replace(
                _notification.from.displayName,
                data.displayName
            );
        }

        if (_notification.message.body) {
            notification!.message!.body = _notification.message.body.replace(
                _notification.from.displayName,
                data.displayName
            );
        }
    }

    const { type, message, from, to, sent } = notification;
    const displayDate = moment(sent).format('MMMM Do, YYYY');
    const messageBody = message && 'body' in message ? (message.body ?? '') : '';
    const parsedPrompt = LCNConnectionPromptMetadataValidator.safeParse(
        notification.data?.metadata?.connectionPrompt
    );

    const queryClient = useQueryClient();
    const { mutateAsync: acceptConnectionRequest, isPending: acceptConnectionLoading } =
        useAcceptConnectionRequestMutation();
    const { mutate: updateNotification, mutateAsync: updateNotificationAsync } =
        useUpdateNotification();

    const { mutate: markNotificationAsRead } = useMarkNotificationRead();
    const { refetch: refetchCurrentLCNUser } = useGetCurrentLCNUser();
    const { initWallet } = useWallet();
    const { presentToast } = useToast();

    const handleArchiveNotification = () => {
        updateNotification(
            {
                notificationId: notification?._id,
                payload: { archived: !notification?.archived, read: true },
            },
            {
                onError: error => {
                    log.error('Error archiving notification:', error);
                },
            }
        );
    };

    // Archiving a suggestion the person has not accepted also dismisses it, so it
    // leaves their incoming credentials. Archive only once the dismissal succeeded;
    // on failure the card stays so the person can retry.
    const handleDismissSuggestion = async () => {
        const uri = notification?.data?.vcUris?.[0];
        if (uri && !notification?.archived && notification?.actionStatus !== 'COMPLETED') {
            try {
                const wallet = await initWallet();
                await wallet.invoke.dismissContractSuggestion(uri);
            } catch (error) {
                log.warn('Could not dismiss suggested credential', error);
                presentToast('Could not dismiss this suggestion. Try again.', {
                    type: ToastTypeEnum.Error,
                    hasDismissButton: true,
                });
                return;
            }
        }
        handleArchiveNotification();
    };

    const handleMarkAsRead = async () => {
        await markNotificationAsRead({
            notificationId: notification?._id,
        });
    };

    // Local accepted state is the source of truth for the button after the user
    // clicks Accept. The server does not round-trip `actionStatus` on the
    // notifications refetch triggered by updateNotification, so relying on the
    // refetched notification would revert the button to "Accept".
    const [locallyAccepted, setLocallyAccepted] = useState(false);

    const finalizeAcceptedUi = async () => {
        try {
            await updateNotificationAsync({
                notificationId: notification?._id,
                payload: { actionStatus: 'COMPLETED', read: true },
            });
        } catch (error) {
            log.warn('Failed to persist notification meta after accept', error);
        }

        queryClient.setQueriesData<NotificationPages>(
            { queryKey: ['useGetUserNotifications'] },
            old => {
                if (!old?.pages) return old;

                return {
                    ...old,
                    pages: old.pages.map(page => ({
                        ...page,
                        notifications: page.notifications?.map(item =>
                            item._id === notification?._id
                                ? { ...item, actionStatus: 'COMPLETED', read: true }
                                : item
                        ),
                    })),
                };
            }
        );

        queryClient.invalidateQueries({ queryKey: ['useGetUnreadUserNotifications'] });

        [
            'connections',
            'getConnectionRequests',
            'paginatedConnections',
            'paginatedPendingConnections',
            'paginatedConnectionRequests',
        ].forEach(key => queryClient.invalidateQueries({ queryKey: [key] }));
    };

    const handleConnectionRequest = async () => {
        if (
            locallyAccepted ||
            notification?.actionStatus === 'COMPLETED' ||
            acceptConnectionLoading
        ) {
            return;
        }

        // Optimistically flip the button. The server occasionally rejects the
        // accept *after* creating the connection (e.g. a post-write notification
        // step fails), so we treat both success and "already connected" as
        // accepted, and only roll back on a genuine failure.
        setLocallyAccepted(true);

        try {
            await acceptConnectionRequest({ profileId: notification?.from?.profileId });
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);

            if (!message.includes('Profiles are already connected')) {
                setLocallyAccepted(false);
                log.error('Failed to accept connection request', err);
                return;
            }
        }

        await finalizeAcceptedUi();
    };

    /* Someone has sent you a connection request to accept */
    if (type === NOTIFICATION_TYPES.CONNECTION_REQUEST) {
        const actionStatus = notification?.actionStatus === 'COMPLETED' || locallyAccepted;
        return (
            <ConnectionRequestCard
                title={message?.body ?? ''}
                acceptStatus={actionStatus}
                notification={notification}
                handleRead={handleMarkAsRead}
                handleCancelClick={handleArchiveNotification}
                isLoading={acceptConnectionLoading}
                handleButtonClick={handleConnectionRequest}
                issueDate={displayDate}
                cardLoading={isLoading}
            />
        );
    }
    /* Someone has sent you a connection request from an expired invite */
    if (type === NOTIFICATION_TYPES.CONNECTION_REQUEST_EXPIRED_INVITE) {
        const actionStatus = notification?.actionStatus === 'COMPLETED' || locallyAccepted;
        return (
            <ConnectionRequestCard
                title={message?.body ?? ''}
                acceptStatus={actionStatus}
                notification={notification}
                handleRead={handleMarkAsRead}
                handleCancelClick={handleArchiveNotification}
                isLoading={acceptConnectionLoading}
                handleButtonClick={handleConnectionRequest}
                issueDate={displayDate}
                cardLoading={isLoading}
            />
        );
    }
    /* If someone has accepted your request */
    if (type === NOTIFICATION_TYPES.CONNECTION_ACCEPTED) {
        return (
            <ConnectionRequestCard
                title={message?.body ?? ''}
                handleRead={handleMarkAsRead}
                acceptStatus={true}
                notification={notification}
                handleCancelClick={handleArchiveNotification}
                issueDate={displayDate}
                cardLoading={isLoading}
            />
        );
    }
    /* Parent/Guardian approval notification */
    if (type === NOTIFICATION_TYPES.PROFILE_PARENT_APPROVED) {
        return (
            <NotificationProfileApprovalCard
                notification={notification}
                onRead={async () => {
                    await handleMarkAsRead();
                    await refetchCurrentLCNUser();
                }}
            />
        );
    }
    if (type === NOTIFICATION_TYPES.BOOST_ACCEPTED && parsedPrompt.success) {
        return (
            <ConnectionPromptNotificationCard
                notificationId={notification._id!}
                promptMetadata={parsedPrompt.data}
                counterpart={
                    typeof notification.from === 'string'
                        ? { profileId: parsedPrompt.data.counterpartProfileId }
                        : notification.from
                }
                title={messageBody}
                issueDate={displayDate}
                copy={getConnectionPromptCopy()}
            />
        );
    }
    /* If someone has accepted your boost*/
    if (type === NOTIFICATION_TYPES.BOOST_ACCEPTED) {
        const claimStatus = true;
        return (
            <NotificationBoostCard
                notification={notification}
                handleRead={handleMarkAsRead}
                claimStatus={claimStatus}
                handleArchive={handleArchiveNotification}
                issueDate={displayDate}
                cardLoading={isLoading}
            />
        );
    }
    /* Someone has sent you a boost to accept */
    if (type === NOTIFICATION_TYPES.BOOST_RECEIVED) {
        // Assumption made here, we are only checking the first uri in the vcUris array
        const claimStatus = notification?.actionStatus === 'COMPLETED' ? true : false;
        return (
            <NotificationBoostCard
                notification={notification}
                handleRead={handleMarkAsRead}
                claimStatus={claimStatus}
                handleArchive={handleArchiveNotification}
                issueDate={displayDate}
                cardLoading={isLoading}
            />
        );
    }
    /*Someone has sent you a credential to accept */
    if (type === NOTIFICATION_TYPES.CREDENTIAL_RECEIVED) {
        const claimStatus = notification?.actionStatus === 'COMPLETED' ? true : false;
        return (
            <NotificationBoostCard
                notification={notification}
                handleRead={handleMarkAsRead}
                claimStatus={claimStatus}
                handleArchive={handleArchiveNotification}
                issueDate={displayDate}
                cardLoading={isLoading}
            />
        );
    }
    /* A contract app suggested a credential (LC-2423): accept claims it, archive dismisses it */
    if (type === NOTIFICATION_TYPES.CREDENTIAL_SUGGESTED) {
        const claimStatus = notification?.actionStatus === 'COMPLETED' ? true : false;
        return (
            <NotificationBoostCard
                notification={notification}
                handleRead={handleMarkAsRead}
                claimStatus={claimStatus}
                handleArchive={handleDismissSuggestion}
                issueDate={displayDate}
                cardLoading={isLoading}
            />
        );
    }
    if (type === NOTIFICATION_TYPES.CONSENT_FLOW_CONTRACT_UPDATED) {
        return (
            <NotificationContractUpdateCard
                notification={notification}
                handleArchive={handleArchiveNotification}
            />
        );
    }
    /* Someone made a transaction on your ConsentFlow contract (e.g. Accepted / updated) */
    if (type === NOTIFICATION_TYPES.CONSENT_FLOW_TRANSACTION) {
        const claimStatus = notification?.actionStatus === 'COMPLETED' ? true : false;
        return (
            <NotificationConsentFlowCard
                notification={notification}
                handleRead={handleMarkAsRead}
                claimStatus={claimStatus}
                handleArchive={handleArchiveNotification}
                cardLoading={isLoading}
            />
        );
    }

    /* App Store: A new listing was submitted for review (admin notification) */
    if (type === NOTIFICATION_TYPES.APP_LISTING_SUBMITTED) {
        return (
            <NotificationAppStoreCard
                notification={notification}
                onRead={handleMarkAsRead}
                variant="submitted"
            />
        );
    }

    /* App Store: Your listing was approved */
    if (type === NOTIFICATION_TYPES.APP_LISTING_APPROVED) {
        return (
            <NotificationAppStoreCard
                notification={notification}
                onRead={handleMarkAsRead}
                variant="approved"
            />
        );
    }

    /* App Store: Your listing was rejected / needs changes */
    if (type === NOTIFICATION_TYPES.APP_LISTING_REJECTED) {
        return (
            <NotificationAppStoreCard
                notification={notification}
                onRead={handleMarkAsRead}
                variant="rejected"
            />
        );
    }

    /* Guardian credential approval request */
    if (type === NOTIFICATION_TYPES.GUARDIAN_APPROVAL_PENDING) {
        return (
            <NotificationGuardianApprovalCard
                notification={notification}
                onRead={handleMarkAsRead}
            />
        );
    }
    /* Guardian approved a credential for the student */
    if (type === NOTIFICATION_TYPES.GUARDIAN_APPROVED) {
        return (
            <NotificationGuardianOutcomeCard
                notification={notification}
                variant="approved"
                onRead={handleMarkAsRead}
            />
        );
    }
    /* Guardian rejected a credential for the student */
    if (type === NOTIFICATION_TYPES.GUARDIAN_REJECTED) {
        return (
            <NotificationGuardianOutcomeCard
                notification={notification}
                variant="rejected"
                onRead={handleMarkAsRead}
            />
        );
    }
    /* App notification from an installed app */
    if (type === NOTIFICATION_TYPES.APP_NOTIFICATION) {
        return (
            <NotificationAppNotificationCard
                notification={notification}
                onRead={handleMarkAsRead}
                onArchive={handleArchiveNotification}
            />
        );
    }

    /* A credential you hold was revoked by its issuer */
    if (type === NOTIFICATION_TYPES.CREDENTIAL_REVOKED) {
        return (
            <NotificationCredentialStatusCard
                notification={notification}
                variant="revoked"
                onRead={handleMarkAsRead}
            />
        );
    }

    /* A credential you hold was suspended by its issuer */
    if (type === NOTIFICATION_TYPES.CREDENTIAL_SUSPENDED) {
        return (
            <NotificationCredentialStatusCard
                notification={notification}
                variant="suspended"
                onRead={handleMarkAsRead}
            />
        );
    }

    /* A previously-suspended credential was restored (unsuspended) */
    if (type === NOTIFICATION_TYPES.CREDENTIAL_UNSUSPENDED) {
        return (
            <NotificationCredentialStatusCard
                notification={notification}
                variant="unsuspended"
                onRead={handleMarkAsRead}
            />
        );
    }

    /* A credential you hold was updated by its issuer (managed refresh) */
    if (type === NOTIFICATION_TYPES.CREDENTIAL_REFRESHED) {
        return (
            <NotificationCredentialRefreshedCard
                notification={notification}
                onRead={handleMarkAsRead}
            />
        );
    }

    return (
        <div className={`${notificationCardStyles.fallbackShell} ${className}`}>Notification</div>
    );
};

// Announcements carry authored copy and may come from a service DID. Do not resolve a
// sender profile or run the legacy sender-name substitution on their title/body.
export const NotificationCardContainer: React.FC<NotificationCardProps> = props => {
    switch (props.notification.type) {
        case NOTIFICATION_TYPES.ANNOUNCEMENT:
            return <NotificationAnnouncementCard {...props} />;
        case NOTIFICATION_TYPES.RECOGNITION_REVIEW_PENDING:
        case NOTIFICATION_TYPES.RECOGNITION_AUTOMATIC_APPROVALS:
        case NOTIFICATION_TYPES.RECOGNITION_CLAIM_READY:
            return <NotificationRecognitionCard {...props} />;
        default:
            return <StandardNotificationCardContainer {...props} />;
    }
};

export default NotificationCardContainer;
