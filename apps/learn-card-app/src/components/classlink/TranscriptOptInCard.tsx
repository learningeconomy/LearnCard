import React, { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppIcon } from 'learn-card-base/ui/icon';
import {
    alertCircleOutline,
    checkmarkCircleOutline,
    timeOutline,
    documentTextOutline,
} from 'learn-card-base/icons/ionicons';
import type { VC } from '@learncard/types';
import {
    useTranscriptStatus,
    useRequestTranscript,
    useFeatureConfig,
    walletStore,
    switchedProfileStore,
    getLogger,
    useWallet,
    getIssuerDid,
} from 'learn-card-base';
import type { LCR } from 'learn-card-base/types/credential-records';
import { useClassLinkAuthorizeUrl } from 'learn-card-base/react-query/mutations/firebase';
import { useTranscriptArrival } from '../../hooks/useTranscriptArrival';
import { useReceivedTranscript } from '../../hooks/useReceivedTranscript';
import { readTranscriptReceipt, storeTranscriptReceipt } from '../../hooks/transcriptReceipt';
import { tryFetchResolvedCredential } from 'learn-card-base/react-query/queries/credentialResolution';
import PassportCredentialCard from '../../pages/wallet/activity-feed/PassportCredentialCard';
import { getTranscriptCategory } from './transcriptCategory';
import { normalizeClrTranscriptDisplayModel } from 'learn-card-base/helpers/credentials/clr/display';
import { useAnalytics, AnalyticsEvents } from '@analytics';
import * as m from '../../paraglide/messages.js';
import { getLocale } from '../../paraglide/runtime.js';
import { TranscriptDeliveryProgress } from './TranscriptDeliveryProgress';
import { TranscriptUnconfirmedShown } from './TranscriptUnconfirmedShown';
import {
    formatExpectedDelivery,
    getDeliveryPace,
    getStaleAt,
    isTimedBarCurrent,
} from './transcriptDelivery';
import { useDeliveryClock } from './useDeliveryClock';
import { getTranscriptBannerTitle } from './transcriptRecordType';
import { useAppAuth } from '../../providers/AuthCoordinatorProvider';
import { Capacitor } from '@capacitor/core';
import { runClassLinkLogin } from '../../auth/classlink/startClassLinkLogin';
import {
    TranscriptConsentCheckbox,
    TranscriptErrorBanner as ErrorBanner,
    getTranscriptErrorMessage as errorMessage,
} from './TranscriptConsent';

/** After this long without arrival, the card offers manual recovery instead of waiting. */
export const TRANSCRIPT_STALE_AFTER_MS = 24 * 60 * 60 * 1000;
const log = getLogger('transcript-display');
export const TRANSCRIPT_RESOLUTION_WAIT_MS = 10_000;
/** A manual check stays visibly busy at least this long, so the tap always reads as heard. */
export const TRANSCRIPT_CHECK_MIN_FEEDBACK_MS = 800;

/** While the server is still retrying the school, re-read the request this often. */
export const TRANSCRIPT_RETRY_STATUS_REFRESH_MS = 60_000;

type CheckState = 'idle' | 'checking' | 'notYet' | 'failed';

/** Starts `run` now and settles with its result, or `undefined` if it throws or rejects. */
const settle = <T,>(run: () => T | Promise<T>): Promise<T | undefined> => {
    try {
        return Promise.resolve(run()).catch(() => undefined);
    } catch {
        return Promise.resolve(undefined);
    }
};

type RequestResult = {
    status: 'requested' | 'none_yet' | 'failed';
    requestedAt: string;
    requestId?: string;
    expectedBy?: string;
    receivedAt?: string;
    deliveredAt?: string;
    deliveredCredentialUri?: string;
    /** The issuer was unreachable; the server keeps retrying it. */
    retrying?: true;
};

type TranscriptOptInCardProps = {
    /** Where this card is rendered, for `transcript_requested` analytics only. */
    source: 'wallet' | 'school_connect';
    variant?: 'card' | 'banner';
};

const spinner = (
    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
);

const PrimaryButton: React.FC<
    React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; busyText?: string }
> = ({ busy, busyText, children, ...rest }) => (
    <button
        type="button"
        className="w-full py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
        {...rest}
    >
        {busy ? (
            <span className="flex items-center justify-center gap-2">
                {spinner}
                {busyText}
            </span>
        ) : (
            children
        )}
    </button>
);

type ReceivedTranscriptProps = {
    issuerDid: string | undefined;
    requestId: string | undefined;
    receivedAt: string;
};

/**
 * Received state. Mounted only once the server reports `receivedAt`, so the
 * whole-wallet credential lookup below never runs for anyone who has not received
 * a transcript. If the credential has not resolved locally yet, the card still
 * shows "received" (from the server timestamp) rather than the opt-in form.
 */
const ReceivedTranscript: React.FC<ReceivedTranscriptProps> = ({
    issuerDid,
    requestId,
    receivedAt,
}) => {
    const { initWallet } = useWallet();
    const navigate = useNavigate();
    const [timedOut, setTimedOut] = useState(false);
    const {
        entry: transcriptEntry,
        model: transcriptModel,
        accountDid,
    } = useReceivedTranscript({ issuerDid, requestId });
    const resolved = Boolean(transcriptModel);

    React.useEffect(() => {
        setTimedOut(false);
        if (resolved) return;
        const timer = setTimeout(() => {
            setTimedOut(true);
            log.warn('transcript-display.resolution.timeout');
        }, TRANSCRIPT_RESOLUTION_WAIT_MS);
        return () => clearTimeout(timer);
    }, [accountDid, requestId, resolved]);

    // `unreadUpdate` lives on the encrypted wallet index record, not the resolved VC.
    const { data: transcriptRecord } = useQuery({
        queryKey: ['transcriptIndexRecord', accountDid, transcriptEntry?.uri],
        queryFn: async () => {
            const indexWallet = await initWallet();
            const records = await indexWallet.index.LearnCloud.get<LCR>(
                { uri: transcriptEntry?.uri },
                { cache: 'skip-cache' }
            );
            return records.find(record => record.uri === transcriptEntry?.uri) ?? null;
        },
        enabled: Boolean(transcriptEntry?.uri),
    });
    const unreadUpdate = transcriptRecord?.refresh?.unreadUpdate;
    const updatedAt = transcriptRecord?.refresh?.lastUpdatedAt;

    return (
        <div className="space-y-4 animate-fade-in-up">
            <div className="flex items-center gap-2 mb-2">
                <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 text-xs font-medium rounded-full flex items-center gap-1">
                    <AppIcon icon={checkmarkCircleOutline} className="text-emerald-500" />
                    {m['transcriptOptIn.addedToAccount']()}
                </span>
                {unreadUpdate && updatedAt && (
                    <span className="px-2.5 py-1 bg-amber-50 text-amber-700 text-xs font-medium rounded-full">
                        {m['transcriptOptIn.updated']({
                            date: new Date(updatedAt).toLocaleDateString(),
                        })}
                    </span>
                )}
            </div>
            {transcriptModel && transcriptEntry ? (
                <PassportCredentialCard
                    className="w-fit"
                    record={{
                        ...transcriptRecord,
                        uri: transcriptEntry.uri,
                        category: getTranscriptCategory(transcriptEntry.vc, transcriptRecord),
                    }}
                />
            ) : timedOut ? (
                <div className="space-y-3">
                    <p className="text-sm text-grayscale-600">
                        {m['transcriptOptIn.inPassport']()}
                    </p>
                    <PrimaryButton onClick={() => navigate('/passport')}>
                        {m['transcriptOptIn.viewInPassport']()}
                    </PrimaryButton>
                </div>
            ) : (
                <p
                    data-testid="transcript-optin-received-pending"
                    role="status"
                    className="flex items-center gap-2 text-sm text-grayscale-600 leading-relaxed"
                >
                    <span
                        aria-hidden="true"
                        className="w-4 h-4 border-2 border-grayscale-200 border-t-grayscale-600 rounded-full animate-spin"
                    />
                    {m['transcriptOptIn.finishingUp']()}
                </p>
            )}
        </div>
    );
};

/**
 * Wallet / School Connect transcript card. Renders (and fetches) nothing unless the
 * tenant enables `classlinkTranscriptOptIn` and the account is ready; all queries
 * live in the gated inner component so other tenants pay no network cost.
 */
export const TranscriptOptInCard: React.FC<TranscriptOptInCardProps> = ({ source, variant }) => {
    const features = useFeatureConfig();
    const { state: coordinatorState } = useAppAuth();

    if (!features.classlinkTranscriptOptIn || coordinatorState.status !== 'ready') return null;

    return <TranscriptOptInCardContent source={source} variant={variant} />;
};

const TranscriptOptInCardContent: React.FC<TranscriptOptInCardProps> = ({ source, variant }) => {
    const navigate = useNavigate();
    const locale = getLocale();
    const { track } = useAnalytics();

    const status = useTranscriptStatus(true);
    const request = useRequestTranscript();
    const { mutateAsync: getClassLinkAuthorizeUrl } = useClassLinkAuthorizeUrl();

    const [consent, setConsent] = useState(false);
    const [requestResult, setRequestResult] = useState<RequestResult | null>(null);
    const [submitError, setSubmitError] = useState('');
    const [reauthError, setReauthError] = useState('');
    const [reauthing, setReauthing] = useState(false);

    const data = status.data;
    const latest = data?.latest ?? requestResult;

    const { isPollingExhausted, isLinkRejected, hasUnconfirmedRecord, checkAgain } =
        useTranscriptArrival({
            status: latest?.status,
            issuerDid: data?.issuerDid,
            issuerProfileId: data?.issuerProfileId,
            requestId: latest?.requestId,
            requestedAt: latest?.requestedAt,
            receivedAt: latest?.receivedAt,
            deliveredCredentialUri: latest?.deliveredCredentialUri,
        });
    useDeliveryClock(
        latest?.status === 'requested' && !latest.receivedAt ? latest : undefined,
        TRANSCRIPT_STALE_AFTER_MS
    );

    // Manual-check feedback and the long-wait "request again" reveal belong to one request.
    const [checkState, setCheckState] = useState<CheckState>('idle');
    const [showStaleRequest, setShowStaleRequest] = useState(false);
    const trackedRequestId = latest?.requestId;
    React.useEffect(() => {
        setCheckState('idle');
        setShowStaleRequest(false);
    }, [trackedRequestId]);

    // While the server retries the school, keep re-reading the request until the retry
    // settles, even past the arrival hook's polling window: a failed or none_yet outcome
    // sends no push, and "Request again" stays hidden while the request reads as retrying.
    const isRetrying = Boolean(latest?.retrying);
    const refetchStatus = status.refetch;
    React.useEffect(() => {
        if (!isRetrying) return;
        const timer = setInterval(() => {
            if (document.visibilityState === 'visible') void refetchStatus();
        }, TRANSCRIPT_RETRY_STATUS_REFRESH_MS);
        return () => clearInterval(timer);
    }, [isRetrying, refetchStatus]);

    // A FORBIDDEN/NOT_FOUND response means the signed-in user isn't a ClassLink
    // user at all, so the card must hide silently rather than show an error.
    const trpcCode = (status.error as { data?: { code?: string } } | null)?.data?.code;
    if (trpcCode === 'FORBIDDEN' || trpcCode === 'NOT_FOUND') return null;

    if (status.isLoading || (!status.isError && !status.isFetched)) return null;

    if (variant === 'banner') {
        if (!data?.eligible || latest?.receivedAt || status.isError) return null;
        // A record the school sent that could not be confirmed needs the student, not patience.
        const unconfirmed = latest?.status === 'requested' && hasUnconfirmedRecord;
        const waiting = latest?.status === 'requested' && !unconfirmed;
        const failed = unconfirmed || latest?.status === 'failed' || latest?.status === 'none_yet';
        return (
            <section
                data-testid="transcript-optin-banner"
                className={`mb-4 flex items-center gap-3 rounded-[20px] px-4 py-3 font-poppins ${waiting || failed ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}
            >
                <AppIcon
                    icon={waiting ? timeOutline : documentTextOutline}
                    className="shrink-0 text-xl"
                />
                <p className="flex-1 text-sm">
                    {waiting
                        ? latest?.retrying
                            ? m['transcriptOptIn.retrying']()
                            : m['transcriptOptIn.preparingTranscript']()
                        : unconfirmed
                          ? m['transcriptOptIn.unconfirmed.banner']()
                          : failed
                            ? m['transcriptOptIn.bannerFailed']()
                            : getTranscriptBannerTitle(data?.recordType)}
                </p>
                {unconfirmed && latest?.requestId && (
                    <TranscriptUnconfirmedShown
                        requestId={latest.requestId}
                        surface="opt_in_banner"
                    />
                )}
                {!waiting && (
                    <button
                        type="button"
                        className="shrink-0 rounded-[20px] bg-grayscale-900 px-3 py-2 text-sm font-medium text-white hover:opacity-90 transition-opacity"
                        onClick={() => navigate('/school-connect')}
                    >
                        {failed ? m['transcriptOptIn.tryAgain']() : m['transcriptOptIn.getIt']()}
                    </button>
                )}
            </section>
        );
    }

    /** `replaceRequestId`: the request the school answered with a record we couldn't confirm. */
    const submit = async (replaceRequestId?: string) => {
        if (!consent || request.isPending) return;
        setSubmitError('');
        try {
            const result = await request.mutateAsync(
                replaceRequestId ? { replaceRequestId } : undefined
            );
            // Each request (including a retry after `none_yet`) needs its own consent.
            setConsent(false);
            setRequestResult(result);
            if (result.status === 'requested') {
                void track(AnalyticsEvents.TRANSCRIPT_REQUESTED, { source });
            }
        } catch (err) {
            setSubmitError(errorMessage(err));
        }
    };

    const reauth = async () => {
        if (reauthing) return;
        setReauthing(true);
        setReauthError('');
        const outcome = await runClassLinkLogin(
            getClassLinkAuthorizeUrl,
            path => navigate(path),
            window.location.pathname,
            'connect'
        );
        // 'handled' (native sheet closed / timed out): the callback route already shows
        // its own message, so only a genuine failure gets the inline error.
        if (outcome === 'failed') setReauthError(m['transcriptOptIn.error']());
        // On native the callback runs in-app and this card stays mounted underneath it.
        if (outcome !== 'started' || Capacitor.isNativePlatform()) setReauthing(false);
    };

    /**
     * Manual "Check now"/"Check again": busy while the wallet and server are checked. "Not
     * here yet" only once the fresh results were examined and held nothing; a check that
     * could not run says so instead. An arrival re-renders the card into its next state.
     */
    const recheck = async (): Promise<void> => {
        if (checkState === 'checking') return;
        setCheckState('checking');
        const [outcome, statusResult] = await Promise.all([
            settle(checkAgain),
            settle(() => status.refetch()),
            new Promise(resolve => setTimeout(resolve, TRANSCRIPT_CHECK_MIN_FEEDBACK_MS)),
        ]);
        if (!outcome || outcome === 'failed' || !statusResult || statusResult.isError) {
            setCheckState('failed');
        } else setCheckState(outcome === 'found' ? 'idle' : 'notYet');
    };
    const checking = checkState === 'checking';
    const notHereYet =
        checkState === 'notYet' ? (
            <p
                data-testid="transcript-optin-not-here-yet"
                role="status"
                className="text-sm text-grayscale-600 leading-relaxed"
            >
                {m['transcriptOptIn.notHereYet']()}
            </p>
        ) : checkState === 'failed' ? (
            <p
                data-testid="transcript-optin-check-failed"
                role="status"
                className="text-sm text-grayscale-600 leading-relaxed"
            >
                {m['transcriptOptIn.checkFailed']()}
            </p>
        ) : null;

    const requestHeader = data ? (
        <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <AppIcon icon={documentTextOutline} className="text-2xl" />
            </div>
            <div className="flex-1">
                <h2 className="text-xl font-semibold text-grayscale-900 mb-1">
                    {m['transcriptOptIn.title']({ state: data.stateDisplayName })}
                </h2>
                <p className="text-sm text-grayscale-600 leading-relaxed">
                    {m['transcriptOptIn.body']()}
                </p>
            </div>
        </div>
    ) : null;

    let content: React.ReactNode;

    /**
     * Fresh ClassLink authentication (and a state student ID) is only needed to send a
     * NEW request, so this gate is applied where a request would be offered, never in
     * front of an already received or outstanding transcript.
     */
    const renderNewRequestGate = (): React.ReactNode => {
        if (data?.reason === 'reauth_required') {
            return (
                <div className="space-y-4">
                    <h2 className="text-xl font-semibold text-grayscale-900">
                        {m['transcriptOptIn.reauthRequired']()}
                    </h2>
                    {reauthError && <ErrorBanner message={reauthError} />}
                    <PrimaryButton
                        data-testid="transcript-optin-reauth"
                        disabled={reauthing}
                        busy={reauthing}
                        busyText={m['transcriptOptIn.reauthing']()}
                        onClick={reauth}
                    >
                        {m['transcriptOptIn.reauthButton']()}
                    </PrimaryButton>
                </div>
            );
        }
        if (data?.reason === 'no_state_id') {
            return (
                <p className="text-sm text-grayscale-600 leading-relaxed">
                    {m['transcriptOptIn.noStateId']()}
                </p>
            );
        }
        return null;
    };

    /** Consent + submit, shared by the first request and every retry. */
    const renderRequestControls = (
        retry: boolean,
        { replaceRequestId, label }: { replaceRequestId?: string; label?: string } = {}
    ): React.ReactNode => (
        <>
            {submitError && <ErrorBanner message={submitError} />}
            <TranscriptConsentCheckbox
                checked={consent}
                onChange={setConsent}
                stateDisplayName={data?.stateDisplayName ?? ''}
            />
            <div>
                <PrimaryButton
                    data-testid="transcript-optin-submit"
                    disabled={!consent || request.isPending}
                    busy={request.isPending}
                    busyText={m['transcriptOptIn.requesting']()}
                    onClick={() => void submit(replaceRequestId)}
                >
                    {label ??
                        (retry || submitError
                            ? m['transcriptOptIn.tryAgain']()
                            : m['transcriptOptIn.submit']())}
                </PrimaryButton>
            </div>
        </>
    );

    if (status.isError) {
        content = (
            <div className="space-y-4">
                <ErrorBanner message={errorMessage(status.error)} />
                <PrimaryButton onClick={() => status.refetch()}>
                    {m['transcriptOptIn.tryAgain']()}
                </PrimaryButton>
            </div>
        );
    } else {
        if (!data || data.reason === 'not_enabled') return null;

        if (latest?.receivedAt) {
            content = (
                <ReceivedTranscript
                    issuerDid={data.issuerDid}
                    requestId={latest.requestId}
                    receivedAt={latest.receivedAt}
                />
            );
        } else if (latest?.status === 'requested') {
            const now = Date.now();
            const { requestedAt, expectedBy } = latest;
            // Not stale before the issuer's own estimate, even if this session stopped polling.
            const estimatePassed = !expectedBy || now >= Date.parse(expectedBy);
            const pastStaleThreshold =
                now >= getStaleAt(requestedAt, expectedBy, TRANSCRIPT_STALE_AFTER_MS);
            // A rejected server-linked delivery will not be added, so offer the manual path now.
            const isStale =
                (isPollingExhausted && estimatePassed) || isLinkRejected || pastStaleThreshold;
            const pace = getDeliveryPace(requestedAt, expectedBy);
            // A missed short estimate falls back to the plain waiting state, never a stuck bar.
            const timedExpectedBy =
                pace === 'timed' && !isStale && expectedBy && isTimedBarCurrent(expectedBy, now)
                    ? expectedBy
                    : undefined;
            const isUntrackable = !data.issuerDid || !data.issuerProfileId;

            if (hasUnconfirmedRecord && !isUntrackable) {
                // The school answered, but with a record that failed definitively (wrong
                // student, bad signature, revoked). Say so and let the student ask again.
                content = (
                    <div data-testid="transcript-optin-unconfirmed" className="space-y-4">
                        <TranscriptUnconfirmedShown
                            requestId={latest.requestId}
                            surface="opt_in_card"
                        />
                        <div className="flex items-start gap-4">
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                                <AppIcon icon={alertCircleOutline} className="text-2xl" />
                            </div>
                            <div className="flex-1">
                                <h2 className="text-xl font-semibold text-grayscale-900 mb-1">
                                    {m['transcriptOptIn.unconfirmed.title']()}
                                </h2>
                                <p
                                    role="status"
                                    className="text-sm text-grayscale-600 leading-relaxed"
                                >
                                    {m['transcriptOptIn.unconfirmed.body']()}
                                </p>
                            </div>
                        </div>
                        {renderNewRequestGate() ??
                            renderRequestControls(true, {
                                replaceRequestId: latest.requestId,
                                label: m['transcriptOptIn.requestAgain'](),
                            })}
                    </div>
                );
            } else if (latest.deliveredAt && !isUntrackable && !isLinkRejected) {
                // The server matched the delivery to this request; the hook is adding it.
                content = (
                    <div data-testid="transcript-optin-arrived" className="space-y-4">
                        <div className="flex items-center gap-2 mb-2">
                            <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 text-xs font-medium rounded-full flex items-center gap-1">
                                <AppIcon
                                    icon={checkmarkCircleOutline}
                                    className="text-emerald-500"
                                />
                                {m['transcriptOptIn.arrived']()}
                            </span>
                        </div>
                        <p
                            role="status"
                            className="flex items-center gap-2 text-sm text-grayscale-600 leading-relaxed"
                        >
                            <span
                                aria-hidden="true"
                                className="w-4 h-4 border-2 border-grayscale-200 border-t-grayscale-600 rounded-full animate-spin"
                            />
                            {m['transcriptOptIn.addingToPassport']()}
                        </p>
                        {/* It has arrived, so the issuer's estimate no longer matters. */}
                        {(isStale || isPollingExhausted) && (
                            <>
                                <p className="text-sm text-grayscale-600 leading-relaxed">
                                    {m['transcriptOptIn.checkManually']()}
                                </p>
                                <PrimaryButton
                                    data-testid="transcript-optin-check-again"
                                    disabled={checking}
                                    busy={checking}
                                    busyText={m['transcriptOptIn.checking']()}
                                    onClick={() => void recheck()}
                                >
                                    {m['transcriptOptIn.checkAgain']()}
                                </PrimaryButton>
                                <button
                                    type="button"
                                    data-testid="transcript-optin-open-notifications"
                                    className="w-full py-3 px-4 rounded-[20px] border border-grayscale-200 text-grayscale-900 font-medium text-sm hover:bg-grayscale-50 transition-colors"
                                    onClick={() => navigate('/notifications')}
                                >
                                    {m['transcriptOptIn.openNotifications']()}
                                </button>
                            </>
                        )}
                    </div>
                );
            } else if (isUntrackable) {
                content = (
                    <div className="space-y-4">
                        <div className="flex items-start gap-4">
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                                <AppIcon icon={checkmarkCircleOutline} className="text-2xl" />
                            </div>
                            <div className="flex-1">
                                <h2 className="text-xl font-semibold text-grayscale-900 mb-1">
                                    {m['transcriptOptIn.requestSent']()}
                                </h2>
                                <p className="text-sm text-grayscale-600 leading-relaxed">
                                    {m['transcriptOptIn.untrackableBody']()}
                                </p>
                            </div>
                        </div>
                        <PrimaryButton onClick={() => navigate('/notifications')}>
                            {m['transcriptOptIn.openNotifications']()}
                        </PrimaryButton>
                    </div>
                );
            } else {
                content = (
                    <div className="space-y-4">
                        <div className="flex items-center gap-2 mb-2">
                            <span
                                data-testid="transcript-optin-waiting"
                                className="px-2.5 py-1 bg-amber-50 text-amber-700 text-xs font-medium rounded-full flex items-center gap-1"
                            >
                                <AppIcon icon={timeOutline} className="text-amber-500" />
                                {pace === 'later' && expectedBy && !estimatePassed
                                    ? m['transcriptOptIn.delivery.expectedLabel']({
                                          when: formatExpectedDelivery(expectedBy, now, locale),
                                      })
                                    : m['transcriptOptIn.waiting']()}
                            </span>
                        </div>
                        {latest.retrying ? (
                            // The school's records were unreachable; the server keeps trying.
                            <h2
                                data-testid="transcript-optin-retrying"
                                className="text-xl font-semibold text-grayscale-900"
                            >
                                {m['transcriptOptIn.retrying']()}
                            </h2>
                        ) : (
                            <>
                                <h2 className="text-xl font-semibold text-grayscale-900">
                                    {m['transcriptOptIn.preparingTranscript']()}
                                </h2>
                                <p className="text-sm text-grayscale-600 leading-relaxed">
                                    {m['transcriptOptIn.willAddWhenArrives']()}
                                </p>
                            </>
                        )}

                        {isStale ? (
                            <div data-testid="transcript-optin-stale" className="space-y-4 mt-4">
                                <p className="text-sm text-grayscale-600 leading-relaxed">
                                    {m['transcriptOptIn.checkManually']()}
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    <PrimaryButton
                                        data-testid="transcript-optin-check-again"
                                        disabled={checking}
                                        busy={checking}
                                        busyText={m['transcriptOptIn.checking']()}
                                        onClick={() => void recheck()}
                                    >
                                        {m['transcriptOptIn.checkAgain']()}
                                    </PrimaryButton>
                                    <button
                                        type="button"
                                        data-testid="transcript-optin-open-notifications"
                                        className="w-full py-3 px-4 rounded-[20px] border border-grayscale-200 text-grayscale-900 font-medium text-sm hover:bg-grayscale-50 transition-colors"
                                        onClick={() => navigate('/notifications')}
                                    >
                                        {m['transcriptOptIn.openNotifications']()}
                                    </button>
                                </div>
                                {notHereYet}
                                {pastStaleThreshold && !latest.retrying && (
                                    // A day on with nothing: a fresh request is the definite next step.
                                    <div
                                        data-testid="transcript-optin-stale-request"
                                        className="space-y-3 pt-2 border-t border-grayscale-200"
                                    >
                                        <p className="text-sm text-grayscale-600 leading-relaxed">
                                            {m['transcriptOptIn.staleRequestAgain']()}
                                        </p>
                                        {showStaleRequest ? (
                                            (renderNewRequestGate() ??
                                            renderRequestControls(true, {
                                                replaceRequestId: latest.requestId,
                                                label: m['transcriptOptIn.requestAgain'](),
                                            }))
                                        ) : (
                                            <button
                                                type="button"
                                                data-testid="transcript-optin-stale-request-reveal"
                                                className="w-full py-3 px-4 rounded-[20px] border border-grayscale-200 text-grayscale-900 font-medium text-sm hover:bg-grayscale-50 transition-colors"
                                                onClick={() => setShowStaleRequest(true)}
                                            >
                                                {m['transcriptOptIn.requestAgain']()}
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="mt-4">
                                {timedExpectedBy ? (
                                    <div className="mb-4">
                                        <TranscriptDeliveryProgress
                                            requestedAt={requestedAt}
                                            expectedBy={timedExpectedBy}
                                            received={false}
                                            stage={m['transcriptOptIn.flow.preparing']()}
                                        />
                                    </div>
                                ) : (
                                    <div className="w-full h-1 bg-grayscale-200 rounded-full overflow-hidden mb-4">
                                        <div className="h-full bg-amber-400 w-full animate-pulse" />
                                    </div>
                                )}
                                <button
                                    type="button"
                                    data-testid="transcript-optin-check-now"
                                    disabled={checking}
                                    aria-busy={checking}
                                    onClick={() => void recheck()}
                                    className="w-full py-3 px-4 rounded-[20px] border border-grayscale-300 text-grayscale-700 font-medium text-sm hover:bg-grayscale-10 transition-colors disabled:opacity-60"
                                >
                                    {checking
                                        ? m['transcriptOptIn.checking']()
                                        : m['transcriptOptIn.checkNow']()}
                                </button>
                                {notHereYet && <div className="mt-3">{notHereYet}</div>}
                            </div>
                        )}
                    </div>
                );
            }
        } else if (latest?.status === 'none_yet') {
            // `none_yet` never expires server-side, so the student needs an explicit retry
            // (with the same consent as a first request). The server budget throttles it.
            content = (
                <div data-testid="transcript-optin-none-yet" className="space-y-4">
                    {requestHeader}
                    <div className="p-3 bg-grayscale-10 border border-grayscale-200 rounded-2xl">
                        <p className="text-sm text-grayscale-600 leading-relaxed">
                            {m['transcriptOptIn.noneYet']()}
                        </p>
                    </div>
                    {renderNewRequestGate() ?? renderRequestControls(true)}
                </div>
            );
        } else {
            // No outstanding request (or the last attempt failed, which simply re-shows
            // the opt-in so the user can retry), once eligible to request.
            content = renderNewRequestGate() ?? (
                <div className="space-y-4">
                    {requestHeader}
                    {latest?.status === 'failed' && (
                        <ErrorBanner message={m['transcriptOptIn.error']()} />
                    )}
                    {renderRequestControls(latest?.status === 'failed')}
                </div>
            );
        }
    }

    // The Passport card brings its own chrome; nesting it in this card would double it.
    const showsPassportCard = Boolean(data && data.reason !== 'not_enabled' && latest?.receivedAt);
    return (
        <section
            data-testid="transcript-optin-card"
            className={
                showsPassportCard
                    ? 'w-full font-poppins'
                    : 'w-full rounded-[20px] bg-white p-6 shadow-sm border border-grayscale-200 font-poppins'
            }
        >
            {content}
        </section>
    );
};
