import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useLDClient } from 'launchdarkly-react-client-sdk';
import type { InAppMessage } from '@learncard/types';

import { isCampaignInWindow } from './campaignMessages';
import type { CampaignMessageSource } from './useMyCampaigns';
import { useInAppMessages } from './useInAppMessages';
import { markMessageSeen, onDismissalsReset } from './dismissalStore';
import { iamDebug } from './debug';
import { installInAppMessagesDebugGlobals } from './debugGlobals';
import { useInAppMessageOverride, setInAppMessageOverride } from './debugOverrideStore';
import {
    useInAppMessagePresentationGate,
    type PresentationGateOptions,
} from './usePresentationGate';
import { InAppMessageModal } from './InAppMessageModal';
import { InAppMessageBanner } from './InAppMessageBanner';
import { DEFAULT_SUPPRESSED_ROUTE_PREFIXES } from './routeSuppression';
import { InAppMessageTour } from './InAppMessageTour';
import { InAppMessageToast } from './InAppMessageToast';
import { emitAppOpenedOnce } from './inAppMessageEvents';
import { isFatigueControlled, recordBlockingShown } from './fatigueStore';
import { useI18nLocale } from '../i18n';
import { localizeMessage } from './localizeMessage';
import { InAppMessageRichPresentation } from './InAppMessageSurface';
import { isInAppMessagePresentationSupported } from './presentationSupport';
import { clearInAppMessageRequest, useInAppMessageRequest } from './deepLinkRequestStore';
import { MessageNavigationContext } from './MessageNavigationContext';
import type {
    InAppMessagePresentationEvent,
    MessageInteraction,
    MessagePresentationProps,
} from './presentationTypes';

export interface InAppMessageHostProps extends PresentationGateOptions {
    campaignSource?: CampaignMessageSource;
    onEvent?: (event: InAppMessagePresentationEvent) => void;
    onOpenApp?: (listingId: string, path?: string) => void;
    /** Account-bound private test; respects the presentation gate but records no engagement. */
    testDelivery?: {
        accountDid: string;
        message: InAppMessage;
        onShown: () => void;
        onClose: () => void;
    };
}

export const InAppMessageHost: React.FC<InAppMessageHostProps> = ({
    onEvent,
    onOpenApp,
    testDelivery,
    campaignSource,
    ...gateOptions
}) => {
    const locale = useI18nLocale();
    const eventRef = useRef(onEvent);
    useLayoutEffect(() => {
        eventRef.current = onEvent;
    }, [onEvent]);
    const [closedIds, setClosedIds] = useState<Set<string>>(() => new Set());
    const { message, messages, credentialFacts, report, context } = useInAppMessages(undefined, {
        campaigns: campaignSource?.campaigns,
        closedIds,
    });
    const campaignReady = !campaignSource || campaignSource.ready;
    const campaignById = useMemo(
        () => new Map(campaignSource?.campaigns.map(item => [item.campaign.id, item]) ?? []),
        [campaignSource?.campaigns]
    );
    const matchingCampaignIds = useMemo(
        () =>
            report.diagnostics
                .filter(
                    item =>
                        item.source === 'campaign' &&
                        item.enabled &&
                        item.matched &&
                        item.presentationSupported
                )
                .map(item => item.id),
        [report.diagnostics]
    );
    useEffect(() => {
        if (!campaignSource || campaignSource.accountDid !== credentialFacts.accountDid) return;
        for (const id of matchingCampaignIds) void campaignSource.enroll(id);
    }, [campaignSource, credentialFacts.accountDid, matchingCampaignIds]);
    const campaignAvailable = (id: string): boolean => {
        const item = campaignById.get(id);
        return !item || Boolean(context && isCampaignInWindow(item, context.now));
    };
    // While a tour's navigation is pending, keep the tour on its origin and destination.
    // Once it arrives, only retain the destination while it settles.
    const [navigation, setNavigation] = useState<{
        key: string;
        pathname?: string;
        originPathname?: string;
    } | null>(null);
    const { canPresent, reason, pathname } = useInAppMessagePresentationGate(gateOptions);
    const override = useInAppMessageOverride();
    const request = useInAppMessageRequest();
    const launchDarklyClient = useLDClient();
    const [initializedLaunchDarklyClient, setInitializedLaunchDarklyClient] =
        useState<typeof launchDarklyClient>();
    useEffect(() => {
        let canceled = false;

        launchDarklyClient
            ?.waitForInitialization()
            .then(() => {
                if (!canceled) setInitializedLaunchDarklyClient(launchDarklyClient);
            })
            .catch(() => undefined);

        return () => {
            canceled = true;
        };
    }, [launchDarklyClient]);
    const flagDeliveryReady =
        Boolean(launchDarklyClient) && initializedLaunchDarklyClient === launchDarklyClient;
    const previousAccount = useRef(credentialFacts.accountDid);
    useEffect(() => {
        if (previousAccount.current && previousAccount.current !== credentialFacts.accountDid) {
            clearInAppMessageRequest();
        }
        previousAccount.current = credentialFacts.accountDid;
    }, [credentialFacts.accountDid]);
    const requestedMessage = request
        ? messages.find(
              item =>
                  item.id === request.messageId &&
                  item.enabled &&
                  campaignAvailable(item.id) &&
                  isInAppMessagePresentationSupported(item)
          )
        : undefined;
    useEffect(() => {
        if (!request || requestedMessage || !flagDeliveryReady || !campaignReady) return;
        const timer = setTimeout(
            () => clearInAppMessageRequest(request.token),
            Math.max(0, request.requestedAt + 5000 - Date.now())
        );
        return () => clearTimeout(timer);
    }, [flagDeliveryReady, campaignReady, request, requestedMessage]);
    const [opening, setOpening] = useState({
        accountDid: credentialFacts.accountDid,
        ready: false,
    });
    if (opening.accountDid !== credentialFacts.accountDid) {
        setOpening({ accountDid: credentialFacts.accountDid, ready: false });
    }
    const [presented, setPresented] = useState<{
        message: InAppMessage;
        accountDid?: string;
    } | null>(null);

    const shownRef = useRef<string | null>(null);
    const shownOverrideRef = useRef<string | null>(null);
    const gateReasonRef = useRef<string | null>(null);

    useEffect(() => {
        installInAppMessagesDebugGlobals();
    }, []);

    // Without this, "Reset seen state" (debug panel / __inAppMessages.reset())
    // clears the persisted store but a message closed this session would still
    // be blocked by the in-memory closedIds gate, making the reset look broken.
    useEffect(() => {
        return onDismissalsReset(() => {
            setClosedIds(new Set());
            setPresented(null);
            shownRef.current = null;
            shownOverrideRef.current = null;
        });
    }, []);

    useEffect(() => {
        if (gateReasonRef.current === reason) return;

        gateReasonRef.current = reason;
        iamDebug('gate', { canPresent, reason });
    }, [canPresent, reason]);

    useEffect(() => {
        const did = credentialFacts.accountDid;

        if (!canPresent) return;

        if (did) emitAppOpenedOnce(did);
        // Let the event subscription reach evaluation before consuming an impression.
        let canceled = false;
        queueMicrotask(() => {
            if (!canceled) setOpening({ accountDid: did, ready: true });
        });
        return () => {
            canceled = true;
        };
    }, [canPresent, credentialFacts.accountDid]);

    const accountDid = credentialFacts.accountDid ?? undefined;
    const retained =
        presented?.accountDid === accountDid
            ? messages.find(
                  current =>
                      current.id === presented?.message.id &&
                      current.enabled &&
                      campaignAvailable(current.id)
              )
            : undefined;
    const candidate = retained ?? message;
    const realActive =
        candidate && !closedIds.has(`${accountDid ?? 'anonymous'}:${candidate.id}`)
            ? candidate
            : null;
    const openingReady = opening.accountDid === credentialFacts.accountDid && opening.ready;
    const pendingTest =
        testDelivery &&
        testDelivery.accountDid === accountDid &&
        isInAppMessagePresentationSupported(testDelivery.message) &&
        !closedIds.has(`${accountDid}:${testDelivery.message.id}`)
            ? testDelivery.message
            : null;
    const selected = pendingTest ?? (request ? requestedMessage : realActive);
    const selectionKey = JSON.stringify([
        accountDid,
        pendingTest ? 'test' : (request?.token ?? 'flag'),
        selected?.id,
        selected?.presentation,
    ]);
    const continuing =
        reason === 'settling' &&
        navigation?.key === selectionKey &&
        (selected?.presentation === 'story' ||
            navigation.pathname === pathname ||
            navigation.originPathname === pathname);
    const requested = override ?? (openingReady && (canPresent || continuing) ? selected : null);
    // Preview overrides bypass targeting and frequency, never platform security policy.
    const active = requested && isInAppMessagePresentationSupported(requested) ? requested : null;
    const isOverride = Boolean(override);
    const isTest = !isOverride && Boolean(pendingTest && active === pendingTest);
    const isDeepLink = !isOverride && !isTest && Boolean(requestedMessage && request);
    const localized = active ? localizeMessage(active, locale) : null;
    const emit = useCallback(
        (type: InAppMessagePresentationEvent['type'], details: MessageInteraction = {}) => {
            if (!active) return;
            try {
                const campaignId =
                    !isOverride && !isTest && campaignById.has(active.id) ? active.id : undefined;
                const event: InAppMessagePresentationEvent = {
                    type,
                    messageId: active.id,
                    presentation: active.presentation,
                    source: isOverride
                        ? 'override'
                        : isTest
                          ? 'test'
                          : isDeepLink
                            ? 'deepLink'
                            : campaignId
                              ? 'campaign'
                              : 'flag',
                    ...(campaignId ? { campaignId } : {}),
                    ...details,
                };
                if (!isTest) campaignSource?.record(event, matchingCampaignIds.includes(active.id));
                eventRef.current?.(event);
            } catch {
                // Optional telemetry must never prevent presentation or dismissal.
            }
        },
        [active, isOverride, isTest, isDeepLink, campaignSource, campaignById, matchingCampaignIds]
    );

    // Retain a presented message after its own impression makes it ineligible.
    if (presented && !retained) setPresented(null);
    if (!presented && active && !isOverride && !isTest && !isDeepLink)
        setPresented({ message: active, accountDid });

    const close = useCallback(
        (id: string) => {
            if (override) {
                iamDebug('override:cleared', { id });
                setInAppMessageOverride(null);

                return;
            }

            iamDebug('closed', { id });
            if (isTest) testDelivery?.onClose();
            if (isDeepLink && request) clearInAppMessageRequest(request.token);
            setPresented(current =>
                current?.message.id === id && current.accountDid === accountDid ? null : current
            );

            setClosedIds(prev => {
                const next = new Set(prev);

                next.add(`${accountDid ?? 'anonymous'}:${id}`);

                return next;
            });
        },
        [
            accountDid,
            override,
            isTest,
            testDelivery,
            isDeepLink,
            request,
            setPresented,
            setClosedIds,
        ]
    );

    const onShown = useCallback(() => {
        // Clearing a preview permits another preview without forgetting the retained campaign.
        if (!isOverride) shownOverrideRef.current = null;
        if (!active) return;

        const key = isOverride
            ? `override:${active.id}:${active.presentation}`
            : `${accountDid ?? 'anonymous'}:${active.id}:${isDeepLink ? request?.token : 'flag'}`;

        const shown = isOverride ? shownOverrideRef : shownRef;
        if (shown.current === key) return;

        shown.current = key;
        iamDebug('shown', {
            id: active.id,
            presentation: active.presentation,
            override: isOverride,
        });

        // Marked seen on first render, not on interaction. Safe because this
        // only runs post-gate (auth settled + route allowed + settleDelayMs of
        // stability), so a transient boot/navigation flicker cannot burn a
        // "once" impression. If the gate's settle debounce is ever removed,
        // revisit this.
        if (isTest) testDelivery?.onShown();
        if (!isOverride && !isTest) {
            markMessageSeen(active.id, active.frequency, Date.now(), accountDid);

            if (isFatigueControlled(active)) recordBlockingShown(Date.now(), accountDid);
        }
        emit('shown');
    }, [accountDid, active, isOverride, isTest, testDelivery, isDeepLink, request, emit]);

    const onRichShown = useCallback(() => {
        if (!isOverride && active?.presentation === 'story') {
            setNavigation(current =>
                current?.key === selectionKey ? current : { key: selectionKey }
            );
        }
        onShown();
    }, [active?.presentation, isOverride, selectionKey, onShown]);

    useLayoutEffect(() => {
        if (!active || !['story', 'iframe', 'tour'].includes(active.presentation)) onShown();
    }, [active, onShown]);

    // AnimatePresence must live here, in the always-mounted host: the
    // presented component is removed wholesale on close, so exit animations
    // only play if the presence boundary survives that unmount.
    const key = active
        ? `${accountDid ?? 'anonymous'}:${isOverride}:${isDeepLink ? request?.token : 'flag'}:${active.id}:${active.presentation}`
        : null;
    const onClose: MessagePresentationProps['onClose'] = (reason = 'dismissed', details): void => {
        if (!active) return;
        if (reason === 'dismissed') emit('dismissed', details);
        close(active.id);
    };
    const onAction = (details: MessageInteraction): void => emit('action', details);

    if (navigation && (!active || isOverride || navigation.key !== selectionKey)) {
        setNavigation(null);
    } else if (navigation?.originPathname && navigation.pathname === pathname) {
        setNavigation({ key: navigation.key, pathname });
    }

    return (
        <MessageNavigationContext.Provider value={{ openApp: onOpenApp }}>
            {localized?.presentation === 'tour' && localized.tour && (
                <InAppMessageTour
                    key={key}
                    steps={localized.tour.steps}
                    canShowFirstStep={isOverride || canPresent}
                    suppressedRoutePrefixes={
                        gateOptions.suppressedRoutePrefixes ?? DEFAULT_SUPPRESSED_ROUTE_PREFIXES
                    }
                    onNavigate={destination => {
                        if (!isOverride)
                            setNavigation({
                                key: selectionKey,
                                pathname: destination,
                                originPathname: pathname,
                            });
                    }}
                    onShown={onShown}
                    onClose={(reason, details) => {
                        if (reason === 'action') onAction({ ...details, actionSource: 'step' });
                        onClose(reason, details);
                    }}
                />
            )}
            <AnimatePresence>
                {localized && localized.presentation === 'toast' && (
                    <InAppMessageToast
                        key={key}
                        message={localized}
                        onClose={onClose}
                        onAction={onAction}
                    />
                )}

                {localized && localized.presentation === 'banner' && (
                    <InAppMessageBanner
                        key={key}
                        message={localized}
                        onClose={onClose}
                        onAction={onAction}
                    />
                )}

                {localized && localized.presentation === 'modal' && (
                    <InAppMessageModal
                        key={key}
                        message={localized}
                        onClose={onClose}
                        onAction={onAction}
                    />
                )}
                {localized &&
                    (localized.presentation === 'story' || localized.presentation === 'iframe') && (
                        <InAppMessageRichPresentation
                            key={key}
                            message={localized}
                            onClose={onClose}
                            onShown={onRichShown}
                            onAction={onAction}
                        />
                    )}
            </AnimatePresence>
        </MessageNavigationContext.Provider>
    );
};

export default InAppMessageHost;
