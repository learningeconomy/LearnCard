import React, { useLayoutEffect, useRef } from 'react';
import { useHistory } from 'react-router-dom';
import { InAppMessageHost, useMyCampaigns } from 'learn-card-base';
import { useIsLoggedIn } from 'learn-card-base/stores/currentUserStore';
import { switchedProfileStore, walletStore } from 'learn-card-base/stores/walletStore';
import { clearInAppMessageRequest } from 'learn-card-base/in-app-messages/deepLinkRequestStore';
import { useAnalytics } from './context';
import { AnalyticsEvents } from './events';
import { useCampaignTestDelivery } from '../pages/campaigns/useCampaignTestDelivery';
import { useAppAuth } from '../providers/AuthCoordinatorProvider';

/** Mount below AnalyticsContextProvider so telemetry respects the app's consent settings. */
const ActiveInAppMessagesAnalyticsHost: React.FC = () => {
    const campaigns = useMyCampaigns();
    const { track } = useAnalytics();
    const history = useHistory();
    const testDelivery = useCampaignTestDelivery();
    return (
        <InAppMessageHost
            testDelivery={testDelivery}
            campaignSource={campaigns}
            onOpenApp={(listingId, path) => {
                const query = new URLSearchParams({ launch: '1' });
                if (path !== undefined) query.set('path', path);
                history.push(`/app/${encodeURIComponent(listingId)}?${query}`);
            }}
            onEvent={event => {
                if (event.source === 'override' || event.source === 'test') return;
                const names = {
                    shown: AnalyticsEvents.IN_APP_MESSAGE_SHOWN,
                    action: AnalyticsEvents.IN_APP_MESSAGE_ACTION,
                    dismissed: AnalyticsEvents.IN_APP_MESSAGE_DISMISSED,
                };
                track(names[event.type], {
                    messageId: event.messageId,
                    presentation: event.presentation,
                    source: event.source,
                    ...(event.actionIndex !== undefined ? { actionIndex: event.actionIndex } : {}),
                    ...(event.actionSource !== undefined
                        ? { actionSource: event.actionSource }
                        : {}),
                    ...(event.actionType !== undefined ? { actionType: event.actionType } : {}),
                    ...(event.stepIndex !== undefined ? { stepIndex: event.stepIndex } : {}),
                });
            }}
        />
    );
};

/** Keep campaign queries, message presentation and impression tracking unmounted until
 * the ClassLink account handoff has settled. School Connect keeps its existing behavior. */
export const InAppMessagesAnalyticsHost: React.FC = () => {
    const { classLinkSignInHandoff } = useAppAuth();
    // Observe the same profile identity as the shared message host, even while
    // its presentation and campaign queries are intentionally unmounted.
    const isLoggedIn = useIsLoggedIn();
    const switchedDid = switchedProfileStore.use.switchedDid();
    const wallet = walletStore.use.wallet();
    const accountDid = isLoggedIn ? (switchedDid ?? wallet?.id.did() ?? null) : null;
    const previous = useRef({ accountDid, handoff: classLinkSignInHandoff });
    useLayoutEffect(() => {
        if (
            (previous.current.handoff || classLinkSignInHandoff) &&
            previous.current.accountDid &&
            previous.current.accountDid !== accountDid
        ) {
            clearInAppMessageRequest();
        }
        previous.current = { accountDid, handoff: classLinkSignInHandoff };
    }, [accountDid, classLinkSignInHandoff]);
    return classLinkSignInHandoff ? null : <ActiveInAppMessagesAnalyticsHost />;
};
