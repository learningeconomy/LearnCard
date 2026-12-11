import React, { useMemo, useState, useEffect, useRef } from 'react';
import { useStore } from '@nanostores/react';
import { m } from '../../../paraglide/messages.js';
import {
    aiPassportFetch,
    useDeviceTypeByWidth,
    useKeyboardHeight,
    isPlatformIOS,
} from 'learn-card-base';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import { getLogger } from 'learn-card-base';

import {
    useAnalytics,
    AnalyticsEvents,
    newFlowId,
    createFlowLifecycle,
    type FlowLifecycle,
} from '@analytics';

import ChatHeader from './ChatHeader';
import ChatInput from './ChatInput';
import CaretDown from '../../svgs/CaretDown';
import AiChatLoading from './AiChatLoading';
import AiSessionPlan from './AiSessionPlan';
import AiSessionLoader from '../AiSessionLoader';
import AiSessionErrorHandler from '../AiSessionErrorHandler';
import { MessageWithQuestions, StreamingMessage } from './MessageWithQuestions';
import { TutorRecognitionCheck } from './TutorRecognitionCheck';
import ChatBotTypingIndicator from '../NewAiSessionChatBot/helpers/TypingIndicator';

import {
    messages,
    startTopic,
    startTopicWithUri,
    startLearningPathway,
    currentThreadId,
    isLoading,
    isTyping,
    lastAiError,
    isEndingSession,
    showEndingSessionLoader,
    disconnectWebSocket,
    startInsightsSession,
    streamingMessage,
    credentialPreloadUnavailable,
} from 'learn-card-base/stores/nanoStores/chatStore';
import { auth } from 'learn-card-base/stores/nanoStores/authStore';

import type { ChatMessage } from 'learn-card-base/types/ai-chat';

import { getSessionWrapUpText, AiSessionMode } from '../newAiSession.helpers';
import {
    AiPassportAppContractUri,
    AiPassportAppsEnum,
    getAiPassportAppByContractUri,
} from '../../ai-passport-apps/aiPassport-apps.helpers';
import { AiFeatureGate } from '../../ai-feature-gate/AiFeatureGate';
import { useStickToBottom } from '../../../hooks/useStickToBottom';
import { preloadMarkdownRenderer } from '../../ai-assessment/AiAssessment/helpers/LazyMarkdownRenderer';

const log = getLogger('learn-card-ai-chat-bot');

export const getBackendUrl = (): string => networkStore.get.aiServiceUrl();

type LearnCardAiChatBotProps = {
    initialMessages: ChatMessage[];
    initialTopic?: string | undefined;
    initialTopicUri?: string | undefined;
    /**
     * Optional AI Learning Pathway URI to seed the session with. When
     * provided alongside `initialTopicUri`, the chatbot calls
     * `startLearningPathway(topicUri, pathwayUri)` instead of the
     * plain `startTopicWithUri(topicUri)`.
     *
     * Historically this was only read from `window.location.search`
     * (the `?pathwayUri=` query param). Accepting it as a prop lets
     * callers like the Pathways Map modal dispatcher seed pathway
     * context without having to rewrite the browser URL — which
     * matters when the chatbot mounts as a modal *over* the existing
     * route (e.g. `/pathways/:id/node/:nodeId`).
     */
    initialPathwayUri?: string | undefined;
    contractUri?: string | undefined;
    handleStartOver?: () => void;
    mode?: AiSessionMode;
};

export const LearnCardAiChatBot: React.FC<LearnCardAiChatBotProps> = ({
    initialMessages = [],
    initialTopic = undefined,
    initialTopicUri: _initialTopicUri = undefined,
    initialPathwayUri: _initialPathwayUri = undefined,
    contractUri = AiPassportAppContractUri.learncardapp,
    handleStartOver: _handleStartOver,
    mode = AiSessionMode.tutor,
}) => {
    const { isDesktop } = useDeviceTypeByWidth();
    // iOS Capacitor's WebView resizes natively when the keyboard opens, so we
    // only manually offset on Android — same pattern as TopicInput.
    const kbHeight = useKeyboardHeight();
    const keyboardInset = isPlatformIOS() ? 0 : kbHeight;
    const aiApp = useMemo(() => getAiPassportAppByContractUri(contractUri), [contractUri]);
    const [showInitialMessages, setShowInitialMessages] = useState(true);
    const [topicInitialized, setTopicInitialized] = useState(() => {
        try {
            const existingThread = currentThreadId.get?.();
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
            const existingMsgs = (messages as any).get?.() as ChatMessage[] | undefined;
            return (
                Boolean(existingThread) ||
                Boolean(existingMsgs && existingMsgs.length > 0) ||
                initialMessages.length > 0
            );
        } catch {
            return initialMessages.length > 0;
        }
    });
    const allMessages = useStore(messages);
    const isEnding = useStore(isEndingSession);
    const showEndingLoader = useStore(showEndingSessionLoader);
    const loading = useStore(isLoading);
    const typing = useStore(isTyping);
    const authState = useStore(auth);
    const threadId = useStore(currentThreadId);
    const aiServiceUrl = networkStore.useTracked.aiServiceUrl();
    const streaming = useStore(streamingMessage);
    const aiError = useStore(lastAiError);
    const preloadUnavailable = useStore(credentialPreloadUnavailable);

    const chatContainerRef = useRef<HTMLDivElement>(null);
    const chatContentRef = useRef<HTMLDivElement>(null);
    // autoFollow: false — AI responses are long-form; the user should read
    // top-down from the pinned last-user-message, not be yanked to the bottom.
    const { isAtBottom, scrollToBottom } = useStickToBottom(chatContainerRef, {
        threshold: 64,
        contentRef: chatContentRef,
        autoFollow: false,
    });

    // Pin-user-message refs
    const lastUserMessageRef = useRef<HTMLDivElement | null>(null);
    const prevUserCountRef = useRef(0);

    const { track } = useAnalytics();
    const aiFlowIdRef = useRef(newFlowId());
    const aiMessageIndexRef = useRef(0);
    const aiResponseQueueRef = useRef<Array<{ lifecycle: FlowLifecycle; messageIndex: number }>>(
        []
    );
    const aiPrevUserCountRef = useRef(0);
    const aiBaselineInitializedRef = useRef(false);
    const aiPrevStreamingRef = useRef(false);
    const aiMountedAtRef = useRef(Date.now());
    const aiHandledErrorAtRef = useRef<number | null>(null);
    const aiSuppressNextStreamCompletionRef = useRef(false);

    // Viewport height for min-height pin calculation
    const [viewportAllowance, setViewportAllowance] = useState(0);

    // Handle initial topic or topicUri when component mounts (and when auth is ready)
    useEffect(() => {
        const urlParams = new URLSearchParams(window.location.search);
        const initialTopicUri = _initialTopicUri || urlParams.get('topicUri');
        // Prop wins over URL. Pathways Map modal launches seed this
        // via prop so we don't have to rewrite the browser URL while
        // the user is sitting on `/pathways/:id/node/:nodeId`.
        const pathwayUri = _initialPathwayUri || urlParams.get('pathwayUri');

        // If there is already an active thread or messages, do not re-initialize
        const existingThread = currentThreadId.get?.();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
        const existingMsgs = (messages as any).get?.() as ChatMessage[] | undefined;
        if (existingThread || (existingMsgs && existingMsgs.length > 0)) {
            setTopicInitialized(true);
            return;
        }

        // If already initialized, do nothing
        if (topicInitialized) return;

        // Start by topic URI if provided, but only after DID is available
        if (initialTopicUri) {
            if (!authState?.did) return; // Wait for auth to be ready

            setTopicInitialized(true);
            if (pathwayUri) {
                startLearningPathway(initialTopicUri, pathwayUri);
            } else {
                startTopicWithUri(initialTopicUri);
            }
            return;
        }

        // Otherwise fall back to starting by a plain topic string (also wait for DID)
        if (initialTopic) {
            if (!authState?.did) return; // Wait for auth to be ready

            setTopicInitialized(true);

            if (mode === AiSessionMode.insights) {
                startInsightsSession(initialTopic);
            } else {
                startTopic(initialTopic, mode);
            }
        }
    }, [initialTopic, _initialTopicUri, _initialPathwayUri, topicInitialized, authState?.did]);

    // notify backend on visibility change (hidden/visible) for session management
    // Only trigger after being hidden for a substantial period to avoid brief tab switches
    useEffect(() => {
        let hiddenTimer: NodeJS.Timeout | null = null;

        const handleVisibility = () => {
            const threadId = currentThreadId.get();
            const { did } = auth.get();
            log.debug('visibility change', document.visibilityState, threadId, did);

            if (threadId && did) {
                if (document.visibilityState === 'hidden') {
                    // Only send "hidden" event after being hidden for 5 minutes
                    // This prevents brief tab switches from triggering auto-summary
                    // Also, only set the timer if one is not already running to prevent leaks.
                    if (!hiddenTimer) {
                        hiddenTimer = setTimeout(
                            () => {
                                const form = new FormData();
                                form.append('threadId', threadId);
                                form.append('event', 'hidden');
                                void aiPassportFetch(
                                    '/threads/visibility',
                                    { method: 'POST', body: form, keepalive: true },
                                    did
                                ).catch(error => log.warn('Failed to send hidden event', error));
                                log.debug('sent beacon after 5min hidden');
                                // After the timer fires, reset it to null so a new one can be created.
                                hiddenTimer = null;
                            },
                            5 * 60 * 1000
                        ); // 5 minutes
                    }
                } else if (document.visibilityState === 'visible') {
                    // Cancel the hidden timer if user comes back
                    if (hiddenTimer) {
                        clearTimeout(hiddenTimer);
                        hiddenTimer = null;
                    }
                    // Send visible event immediately to cancel any existing timers
                    const form = new FormData();
                    form.append('threadId', threadId);
                    form.append('event', 'visible');
                    void aiPassportFetch(
                        '/threads/visibility',
                        { method: 'POST', body: form, keepalive: true },
                        did
                    ).catch(error => log.warn('Failed to send visible event', error));
                    log.debug('sent beacon visible');
                }
            }
        };

        document.addEventListener('visibilitychange', handleVisibility);
        return () => {
            document.removeEventListener('visibilitychange', handleVisibility);
            if (hiddenTimer) {
                clearTimeout(hiddenTimer);
            }
        };
    }, []);

    // Cleanup WebSocket on unmount to avoid overlapping streams when navigating away
    useEffect(() => {
        return () => {
            disconnectWebSocket();
        };
    }, []);

    // Warm the markdown renderer chunk before the first assistant token arrives,
    // so streaming doesn't flash the Suspense "Rendering…" fallback.
    useEffect(() => {
        preloadMarkdownRenderer();
    }, []);

    // Track viewport height for pin-user-message min-height
    useEffect(() => {
        const update = () => {
            if (chatContainerRef.current) {
                setViewportAllowance(chatContainerRef.current.clientHeight);
            }
        };
        update();
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
    }, []);

    useEffect(() => {
        if (initialMessages?.length > 0) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
            const existingMsgs = (messages as any).get?.() as ChatMessage[] | undefined;
            if (!existingMsgs || existingMsgs.length === 0) {
                messages.set(initialMessages);
            }
        }
        setShowInitialMessages(false);
    }, [initialMessages]);

    const messagesToShow = (showInitialMessages ? initialMessages : allMessages) ?? [];
    const firstLearnerReply = allMessages.findIndex(
        message => message.role === 'user' && message.content?.trim()
    );
    const hasTutorExchange =
        !showInitialMessages &&
        firstLearnerReply >= 0 &&
        allMessages.some(
            (message, index) =>
                index > firstLearnerReply && message.role === 'assistant' && message.content?.trim()
        );

    const lastUserIdx = useMemo(() => {
        for (let i = messagesToShow.length - 1; i >= 0; i--) {
            if (messagesToShow[i].role === 'user') return i;
        }
        return -1;
    }, [messagesToShow]);

    useEffect(() => {
        const userCount = messagesToShow.filter(m => m.role === 'user').length;
        if (!aiBaselineInitializedRef.current) {
            // Wait until the message source has switched from the (possibly
            // empty) initialMessages prop to the store — otherwise a resumed
            // thread hydrating asynchronously baselines at 0 and its history
            // gets counted as fresh sends.
            if (showInitialMessages) return;
            aiBaselineInitializedRef.current = true;
            aiPrevUserCountRef.current = userCount;
            return;
        }
        if (userCount > aiPrevUserCountRef.current) {
            const delta = userCount - aiPrevUserCountRef.current;
            aiPrevUserCountRef.current = userCount;
            // A real send appends exactly one user message and synchronously
            // sets isTyping (sendMessageWithQuestion). Thread hydration
            // (loadThread) bulk-sets history with isTyping false — resync
            // the baseline without emitting.
            if (delta > 1 || !isTyping.get()) return;
            aiMessageIndexRef.current += 1;
            aiResponseQueueRef.current.push({
                lifecycle: createFlowLifecycle(),
                messageIndex: aiMessageIndexRef.current,
            });
            track(AnalyticsEvents.AI_MESSAGE_SENT, {
                flow_id: aiFlowIdRef.current,
                surface: 'ai_chat',
                message_index: aiMessageIndexRef.current,
            });
        }
    }, [messagesToShow, showInitialMessages, track]);

    useEffect(() => {
        const isNowStreaming = Boolean(streaming);
        const hasCurrentError = Boolean(
            aiError &&
            aiError.at >= aiMountedAtRef.current &&
            aiError.at !== aiHandledErrorAtRef.current
        );
        if (aiPrevStreamingRef.current && !isNowStreaming) {
            if (aiSuppressNextStreamCompletionRef.current) {
                aiSuppressNextStreamCompletionRef.current = false;
            } else if (!hasCurrentError) {
                const response = aiResponseQueueRef.current[0];
                if (response?.lifecycle.terminate()) {
                    track(AnalyticsEvents.AI_RESPONSE_COMPLETED, {
                        flow_id: aiFlowIdRef.current,
                        surface: 'ai_chat',
                        message_index: response.messageIndex,
                        duration_ms: response.lifecycle.durationMs(),
                    });
                    aiResponseQueueRef.current.shift();
                }
            }
        }
        aiPrevStreamingRef.current = isNowStreaming;
    }, [aiError, streaming, track]);

    useEffect(() => {
        // Ignore errors that predate this mount (the atom persists across sessions).
        if (
            !aiError ||
            aiError.at < aiMountedAtRef.current ||
            aiError.at === aiHandledErrorAtRef.current
        ) {
            return;
        }

        const response = aiResponseQueueRef.current[0];
        if (!response?.lifecycle.terminate()) {
            aiHandledErrorAtRef.current = aiError.at;
            return;
        }
        track(AnalyticsEvents.AI_RESPONSE_FAILED, {
            flow_id: aiFlowIdRef.current,
            surface: 'ai_chat',
            message_index: response.messageIndex,
            error_code:
                aiError.event === 'ai_error' ? (aiError.rawCode ?? aiError.code) : aiError.code,
            duration_ms: response.lifecycle.durationMs(),
        });
        if (streaming) {
            aiSuppressNextStreamCompletionRef.current = true;
        }
        aiResponseQueueRef.current.shift();
        aiHandledErrorAtRef.current = aiError.at;
    }, [aiError, streaming, track]);

    useEffect(() => {
        const userCount = messagesToShow.filter(m => m.role === 'user').length;
        if (userCount > prevUserCountRef.current) {
            prevUserCountRef.current = userCount;
            lastUserMessageRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        } else {
            prevUserCountRef.current = userCount;
        }
    }, [messagesToShow.length]);

    return (
        <AiFeatureGate>
            <div
                className="relative flex flex-col h-full min-h-0 w-full bg-white"
                style={keyboardInset > 0 ? { paddingBottom: keyboardInset } : undefined}
            >
                <AiSessionErrorHandler />
                {isEnding && showEndingLoader && (
                    <AiSessionLoader
                        contractUri={contractUri}
                        overrideText={getSessionWrapUpText()}
                        // !force user to wait
                        // showActionButton={true}
                        // actionButtonText="Back to AI Sessions"
                        // actionButtonHandler={() => {
                        //     closeModal();
                        //     if (isDesktop) {
                        //         handleStartOver?.();
                        //     }
                        //     history.push('/ai/topics');
                        // }}
                        // containerClassName="flex-col"
                        // showCloseButton={true}
                        // closeButtonHandler={() => {
                        //     showEndingSessionLoader.set(false);
                        // }}
                    />
                )}

                {loading && mode === AiSessionMode.insights && (
                    <AiChatLoading contractUri={contractUri} />
                )}

                {(!loading || mode !== AiSessionMode.insights) && (
                    <>
                        <ChatHeader mode={mode} aiApp={aiApp} initialTopic={initialTopic} />
                        <div className="flex flex-col flex-1 min-h-0 min-w-0 w-full max-w-[829px] mx-auto sm:pb-[30px]">
                            <div
                                ref={chatContainerRef}
                                className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col px-4 relative"
                            >
                                <div ref={chatContentRef} className="flex flex-col min-w-0">
                                    {mode !== AiSessionMode.insights && <AiSessionPlan />}

                                    {messagesToShow.map((msg, index) => {
                                        const isLastUser = index === lastUserIdx;
                                        const isTail = index === messagesToShow.length - 1;
                                        // Reserve viewport space on whichever block renders last.
                                        // Streaming and typing indicators own this space while active;
                                        // otherwise the tail message keeps the latest user bubble pinned.
                                        const pinStyle =
                                            isTail && !streaming && !typing && viewportAllowance > 0
                                                ? {
                                                      minHeight: `${Math.max(
                                                          0,
                                                          viewportAllowance - 24
                                                      )}px`,
                                                  }
                                                : undefined;

                                        return (
                                            <div
                                                key={msg.id ?? index}
                                                ref={isLastUser ? lastUserMessageRef : undefined}
                                                className="w-full"
                                                style={pinStyle}
                                            >
                                                <MessageWithQuestions message={msg} aiApp={aiApp} />
                                            </div>
                                        );
                                    })}

                                    {streaming && (
                                        <div
                                            className="w-full"
                                            style={
                                                viewportAllowance > 0
                                                    ? {
                                                          minHeight: `${Math.max(
                                                              0,
                                                              viewportAllowance - 24
                                                          )}px`,
                                                      }
                                                    : undefined
                                            }
                                        >
                                            <StreamingMessage aiApp={aiApp} />
                                        </div>
                                    )}

                                    {typing && !streaming && !aiError && (
                                        <div
                                            role="status"
                                            aria-label="AI is responding"
                                            className="w-full transition-opacity duration-150"
                                            style={
                                                viewportAllowance > 0
                                                    ? {
                                                          minHeight: `${Math.max(
                                                              0,
                                                              viewportAllowance - 24
                                                          )}px`,
                                                      }
                                                    : undefined
                                            }
                                        >
                                            <ChatBotTypingIndicator />
                                        </div>
                                    )}
                                </div>

                                {(!isAtBottom || streaming) && (
                                    <div className="sticky bottom-[20px] left-1/2 transform -translate-x-1/2 w-fit">
                                        <button
                                            onClick={() => scrollToBottom('smooth')}
                                            className="relative p-[11px] bg-white rounded-full border-solid border border-grayscale-200 shadow-button-bottom text-grayscale-900"
                                            aria-label={
                                                streaming
                                                    ? 'AI is responding — scroll to bottom'
                                                    : 'Scroll to bottom'
                                            }
                                        >
                                            {streaming && (
                                                <span
                                                    className="pointer-events-none absolute inset-[-3px] rounded-full border-2 border-transparent border-t-emerald-700 animate-spin"
                                                    aria-hidden="true"
                                                />
                                            )}
                                            <CaretDown version="2" />
                                        </button>
                                    </div>
                                )}
                            </div>

                            <div className="sm:px-4">
                                {preloadUnavailable && (
                                    <p
                                        role="status"
                                        aria-live="polite"
                                        aria-atomic="true"
                                        className="mx-4 mb-2 rounded-2xl border border-amber-100 bg-amber-50 px-3 py-2 text-sm leading-relaxed text-amber-900 sm:mx-0"
                                    >
                                        {m['aiSession.chat.personalizedSuggestionsUnavailable']()}
                                    </p>
                                )}
                                {mode === AiSessionMode.tutor &&
                                    aiApp?.type === AiPassportAppsEnum.learncardapp &&
                                    authState.did &&
                                    threadId &&
                                    hasTutorExchange && (
                                        <TutorRecognitionCheck
                                            did={authState.did}
                                            threadId={threadId}
                                            aiServiceUrl={aiServiceUrl}
                                        />
                                    )}
                                {!loading && <ChatInput />}
                            </div>
                        </div>
                    </>
                )}
            </div>
        </AiFeatureGate>
    );
};

export default LearnCardAiChatBot;
