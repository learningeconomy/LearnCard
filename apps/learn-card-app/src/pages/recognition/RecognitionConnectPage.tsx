import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';
import { AppIcon } from 'learn-card-base/ui/icon';
import { alertCircleOutline, ribbonOutline } from 'learn-card-base/icons/ionicons';
import { useLocation } from 'react-router';
import {
    currentUserStore,
    shouldPromptProfileOnboarding,
    switchedProfileStore,
    useAuthGateState,
    useGetProfile,
    useSwitchProfile,
    walletStore,
} from 'learn-card-base';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import type { LCNClient } from '@learncard/network-brain-client';

import * as m from '../../paraglide/messages.js';
import useJoinLCNetworkModal from '../../components/network-prompts/hooks/useJoinLCNetworkModal';
import { formatLocaleNumber } from '../../i18n/formatters';
import { useSigningAuthority } from 'learn-card-base/hooks/useSigningAuthority';

type RecognitionOAuth = LCNClient['recognitionOAuth'];
type Consent = Awaited<ReturnType<RecognitionOAuth['getConsent']['query']>>;
type BadgeList = Awaited<ReturnType<RecognitionOAuth['listBadges']['query']>>;
type ConsentDecision =
    | { action: 'allow'; selection: { organizationId: string; boostId: string } }
    | { action: 'session'; sessionAward: string }
    | { action: 'sessionDesign'; sessionDesign: string }
    | { action: 'personal'; personalSend: true }
    | { action: 'personalChat'; personalSendInChat: true; personalTemplates?: true }
    | { action: 'deny' };
type ConsentIdentity = {
    accountId: string | undefined;
    networkUrl: string;
    profileId: string;
    wallet: NonNullable<ReturnType<typeof walletStore.get.wallet>>;
};

const selectClass =
    'w-full rounded-xl border border-grayscale-300 bg-white px-3 py-3 text-sm text-grayscale-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-40';
const LOOPBACK_CALLBACK_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost']);

const buttonClass =
    'inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-[20px] px-4 py-3 text-center text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40';

const ErrorNotice = ({ message }: { message: string }) => (
    <div
        role="alert"
        className="flex items-start gap-2 rounded-2xl border border-red-100 bg-red-50 p-3 text-sm text-red-700"
    >
        <AppIcon icon={alertCircleOutline} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span>{message}</span>
    </div>
);

const Loading = ({ message }: { message: string }) => (
    <p role="status" className="flex items-center gap-2 text-sm text-grayscale-600">
        <AppSpinner name="crescent" aria-hidden="true" className="h-4 w-4" />
        {message}
    </p>
);

export const validatedRecognitionRedirect = (value: string): URL => {
    const url = new URL(value);
    const isLoopback = url.protocol === 'http:' && LOOPBACK_CALLBACK_HOSTS.has(url.hostname);
    if (
        (!isLoopback && url.protocol !== 'https:') ||
        url.username ||
        url.password ||
        value.includes('#')
    ) {
        throw new Error('Invalid Recognition callback');
    }
    return url;
};

const isUnavailableRequest = (error: unknown): boolean =>
    (error as { data?: { code?: string } } | null)?.data?.code === 'NOT_FOUND';

const useRecognitionPages = <Page extends { nextCursor?: string }>(
    readPage: (cursor: string | undefined, signal: AbortSignal) => Promise<Page>,
    append: (previous: Page, incoming: Page) => Page,
    onUnavailable: () => void
) => {
    const [page, setPage] = useState<Page>();
    const [attempt, setAttempt] = useState<{ cursor?: string }>({});
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);

    const load = useEffectEvent(async (cursor: string | undefined, signal: AbortSignal) => {
        try {
            const incoming = await readPage(cursor, signal);
            if (!signal.aborted) {
                setPage(previous => (cursor && previous ? append(previous, incoming) : incoming));
            }
        } catch (error) {
            if (signal.aborted) return;
            if (isUnavailableRequest(error)) onUnavailable();
            else setFailed(true);
        } finally {
            if (!signal.aborted) setLoading(false);
        }
    });

    useEffect(() => {
        const controller = new AbortController();
        void load(attempt.cursor, controller.signal);
        return () => controller.abort();
    }, [attempt]);

    const requestPage = (cursor?: string) => {
        if (loading) return;
        setFailed(false);
        setLoading(true);
        setAttempt({ cursor });
    };

    return {
        page,
        loading,
        failed,
        retry: () => requestPage(attempt.cursor),
        next: () => requestPage(page?.nextCursor),
    };
};

const PageAction = ({
    loading,
    failed,
    loadingMessage,
    errorMessage,
    nextLabel,
    onRetry,
    onNext,
    disabled,
}: {
    loading: boolean;
    failed: boolean;
    loadingMessage: string;
    errorMessage: string;
    nextLabel?: string;
    onRetry: () => void;
    onNext?: () => void;
    disabled?: boolean;
}) => {
    if (loading) return <Loading message={loadingMessage} />;
    if (!failed && !onNext) return null;

    return (
        <>
            {failed && <ErrorNotice message={errorMessage} />}
            <button
                type="button"
                className={`${buttonClass} border border-grayscale-300 text-grayscale-700`}
                onClick={failed ? onRetry : onNext}
                disabled={disabled}
            >
                {failed ? m['common.tryAgain']() : nextLabel}
            </button>
        </>
    );
};

const RecognitionBadgePicker = ({
    request,
    organizationId,
    boostId,
    disabled,
    getClient,
    onChoose,
    onUnavailable,
}: {
    request: string;
    organizationId: string;
    boostId: string;
    disabled: boolean;
    getClient: () => RecognitionOAuth;
    onChoose: (boostId: string) => void;
    onUnavailable: () => void;
}) => {
    const { page, loading, failed, next, retry } = useRecognitionPages<BadgeList>(
        (cursor, signal) =>
            getClient().listBadges.query({ request, organizationId, cursor }, { signal }),
        (previous, incoming) => ({ ...incoming, badges: [...previous.badges, ...incoming.badges] }),
        onUnavailable
    );

    return (
        <>
            {page &&
                (page.badges.length > 0 ? (
                    <label className="block space-y-1.5 text-sm font-medium text-grayscale-700">
                        <span>{m['recognitionConnect.badge']()}</span>
                        <select
                            className={selectClass}
                            value={boostId}
                            disabled={disabled}
                            onChange={event => onChoose(event.target.value)}
                        >
                            <option value="">{m['recognitionConnect.chooseBadge']()}</option>
                            {page.badges.map(badge => (
                                <option key={badge.boostId} value={badge.boostId}>
                                    {badge.name}
                                </option>
                            ))}
                        </select>
                    </label>
                ) : (
                    !page.nextCursor && (
                        <p className="text-sm text-grayscale-700">
                            {m['recognitionConnect.noBadges']()}
                        </p>
                    )
                ))}
            <PageAction
                loading={loading}
                failed={failed}
                loadingMessage={m['recognitionConnect.loadingBadges']()}
                errorMessage={m['recognitionConnect.badgesError']()}
                nextLabel={m['recognitionConnect.loadMoreBadges']()}
                onRetry={retry}
                onNext={page?.nextCursor ? next : undefined}
                disabled={disabled}
            />
        </>
    );
};

const SessionConsentOption = ({
    title,
    description,
    allowLabel,
    design,
    options,
    declineAction,
    pending,
    disabled,
    onAllow,
}: {
    title: string;
    description: string;
    allowLabel: string;
    design?: { chatApp: string; issuer: string; weeklyLimit: number };
    options?: ReactNode;
    declineAction?: ReactNode;
    pending: boolean;
    disabled: boolean;
    onAllow: () => void;
}) => (
    <section
        className={
            design
                ? 'flex min-w-0 flex-col gap-5 sm:gap-6'
                : 'flex min-w-0 flex-col gap-4 rounded-2xl border border-grayscale-200 p-4 sm:p-5'
        }
    >
        <h2 className="text-lg font-semibold leading-snug text-grayscale-900 sm:text-xl">
            {title}
        </h2>
        {design && (
            <dl className="grid gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1 rounded-2xl bg-grayscale-100 px-4 py-3">
                    <dt className="text-xs font-medium text-grayscale-700">
                        {m['recognitionConnect.sessionDesignChatApp']()}
                    </dt>
                    <dd className="text-sm font-semibold text-grayscale-900 [overflow-wrap:anywhere]">
                        <bdi>{design.chatApp}</bdi>
                    </dd>
                </div>
                <div className="min-w-0 space-y-1 rounded-2xl bg-grayscale-100 px-4 py-3">
                    <dt className="text-xs font-medium text-grayscale-700">
                        {m['recognitionConnect.sessionDesignIssuer']()}
                    </dt>
                    <dd className="text-sm font-semibold text-grayscale-900 [overflow-wrap:anywhere]">
                        <bdi>{design.issuer}</bdi>
                    </dd>
                </div>
            </dl>
        )}
        <p className="text-sm leading-relaxed text-grayscale-700">{description}</p>
        {design && (
            <dl className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-3.5 text-sm text-grayscale-900">
                <dt className="min-w-0 font-medium">
                    {m['recognitionConnect.sessionDesignWeeklyLimit']()}
                </dt>
                <dd className="shrink-0 rounded-full bg-white px-3 py-1 font-semibold text-emerald-900 tabular-nums">
                    {formatLocaleNumber(design.weeklyLimit)}
                </dd>
            </dl>
        )}
        {options}
        <div className="flex flex-col gap-3 sm:flex-row">
            <button
                type="button"
                className={`${buttonClass} bg-grayscale-900 text-white hover:opacity-90`}
                disabled={disabled}
                onClick={onAllow}
            >
                {pending && (
                    <AppSpinner name="crescent" aria-hidden="true" className="h-4 w-4 shrink-0" />
                )}
                {pending ? m['recognitionConnect.connecting']() : allowLabel}
            </button>
            {declineAction}
        </div>
    </section>
);

const RecognitionConsent = ({
    request,
    identity,
}: {
    request: string;
    identity: ConsentIdentity;
}) => {
    const { getRegisteredSigningAuthority } = useSigningAuthority();
    const [organizationId, setOrganizationId] = useState('');
    const [boostId, setBoostId] = useState('');
    const [personalTemplates, setPersonalTemplates] = useState(false);
    const [decision, setDecision] = useState<ConsentDecision['action']>();
    const [decisionFailed, setDecisionFailed] = useState(false);
    const [unavailable, setUnavailable] = useState(false);
    const deciding = useRef<AbortController>(null);

    const getOAuthClient = (): RecognitionOAuth => {
        if (
            switchedProfileStore.get.switchedDid() ||
            walletStore.get.wallet() !== identity.wallet ||
            currentUserStore.get.currentUser()?.uid !== identity.accountId ||
            networkStore.get.networkUrl() !== identity.networkUrl
        ) {
            throw new Error('Recognition account changed');
        }
        return identity.wallet.invoke.getLCNClient().recognitionOAuth;
    };

    const {
        page: consent,
        loading,
        failed,
        next,
        retry,
    } = useRecognitionPages<Consent>(
        async (cursor, signal) => {
            const page = await getOAuthClient().getConsent.query({ request, cursor }, { signal });
            if (page.actorProfileId !== identity.profileId) {
                throw new Error('Recognition profile changed');
            }
            return page;
        },
        (previous, incoming) => ({
            ...incoming,
            organizations: [...previous.organizations, ...incoming.organizations],
        }),
        () => setUnavailable(true)
    );

    useEffect(() => () => deciding.current?.abort(), []);

    const decide = async ({ action, ...approval }: ConsentDecision) => {
        if (deciding.current) return;
        const controller = new AbortController();
        deciding.current = controller;
        setDecision(action);
        setDecisionFailed(false);

        try {
            if (action === 'personalChat') {
                const wallet = identity.wallet;
                getOAuthClient();
                if (!(await wallet.invoke.getPrimaryRegisteredSigningAuthority())) {
                    const registered = await wallet.invoke.getRegisteredSigningAuthorities();
                    if (registered.length > 0) {
                        throw new Error('Select a primary LearnCard signing authority first');
                    }
                    if (controller.signal.aborted) return;
                    getOAuthClient();
                    await getRegisteredSigningAuthority(wallet);
                }
            }
            if (controller.signal.aborted) return;
            const { redirectUrl } = await getOAuthClient().decide.mutate(
                { request, ...approval },
                { signal: controller.signal }
            );
            if (!controller.signal.aborted) {
                // The issuer verifies the registered callback before returning it.
                window.location.replace(validatedRecognitionRedirect(redirectUrl).href);
            }
        } catch (error) {
            if (controller.signal.aborted) return;
            deciding.current = null;
            setDecision(undefined);
            if (isUnavailableRequest(error)) setUnavailable(true);
            else setDecisionFailed(true);
        }
    };

    const chooseOrganization = (id: string) => {
        setOrganizationId(id);
        setBoostId('');
        setDecisionFailed(false);
    };

    if (unavailable) return <ErrorNotice message={m['recognitionConnect.invalidRequest']()} />;

    const sessionAward = consent?.sessionAward;
    const sessionDesign = consent?.sessionDesign;
    const personalSend = consent?.personalSendAvailable;
    const personalChat = consent?.personalSendInChatAvailable;
    const hasAlternativeConsent = Boolean(sessionAward || sessionDesign || personalSend);
    const showDraftConsent =
        consent &&
        (!hasAlternativeConsent || consent.organizations.length > 0 || Boolean(consent.nextCursor));
    const designOnly = sessionDesign && !sessionAward && !personalSend && !showDraftConsent;
    const declineAction = (
        <button
            type="button"
            className={`${buttonClass} border border-grayscale-300 bg-white text-grayscale-700 hover:bg-grayscale-10`}
            disabled={Boolean(decision)}
            onClick={() => void decide({ action: 'deny' })}
        >
            {decision === 'deny' && (
                <AppSpinner name="crescent" aria-hidden="true" className="h-4 w-4 shrink-0" />
            )}
            {decision === 'deny'
                ? m['recognitionConnect.returning']()
                : m['recognitionConnect.deny']()}
        </button>
    );

    return (
        <>
            {decisionFailed && <ErrorNotice message={m['recognitionConnect.decisionError']()} />}
            {consent && personalSend && (
                <SessionConsentOption
                    title={m['recognitionConnect.personalTitle']()}
                    description={
                        personalChat
                            ? m['recognitionConnect.personalChatDescription']({
                                  app: consent.clientName,
                              })
                            : m['recognitionConnect.personalDescription']({
                                  app: consent.clientName,
                              })
                    }
                    allowLabel={
                        personalChat
                            ? m['recognitionConnect.personalChatAllow']()
                            : m['recognitionConnect.personalAllow']()
                    }
                    options={
                        personalChat && (
                            <label className="flex min-h-11 items-start gap-3 rounded-xl bg-grayscale-100 p-3 text-sm text-grayscale-700">
                                <input
                                    type="checkbox"
                                    className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                    checked={personalTemplates}
                                    disabled={Boolean(decision)}
                                    onChange={event => setPersonalTemplates(event.target.checked)}
                                />
                                {m['recognitionConnect.personalTemplatesOptIn']()}
                            </label>
                        )
                    }
                    pending={decision === 'personal' || decision === 'personalChat'}
                    disabled={Boolean(decision)}
                    onAllow={() =>
                        void (personalChat
                            ? decide({
                                  action: 'personalChat',
                                  personalSendInChat: true,
                                  ...(personalTemplates && { personalTemplates: true }),
                              })
                            : decide({ action: 'personal', personalSend: true }))
                    }
                />
            )}
            {consent && sessionDesign && (
                <SessionConsentOption
                    title={m['recognitionConnect.sessionDesignHeading']()}
                    description={m['recognitionConnect.sessionDesignDescription']()}
                    allowLabel={m['recognitionConnect.allowSessionDesign']()}
                    design={{
                        chatApp: consent.clientName,
                        issuer: sessionDesign.organizationName,
                        weeklyLimit: sessionDesign.weeklyLimit,
                    }}
                    declineAction={designOnly ? declineAction : undefined}
                    pending={decision === 'sessionDesign'}
                    disabled={Boolean(decision)}
                    onAllow={() =>
                        void decide({
                            action: 'sessionDesign',
                            sessionDesign: sessionDesign.enrollmentId,
                        })
                    }
                />
            )}
            {consent && sessionAward && (
                <SessionConsentOption
                    title={m['recognitionConnect.sessionAwardHeading']()}
                    description={m['recognitionConnect.sessionAwardDescription']({
                        app: consent.clientName,
                        badge: sessionAward.badgeName,
                        organization: sessionAward.organizationName,
                    })}
                    allowLabel={m['recognitionConnect.allowSessionAward']()}
                    pending={decision === 'session'}
                    disabled={Boolean(decision)}
                    onAllow={() =>
                        void decide({
                            action: 'session',
                            sessionAward: sessionAward.enrollmentId,
                        })
                    }
                />
            )}
            {showDraftConsent && (
                <>
                    <p className="text-sm leading-relaxed text-grayscale-600">
                        {m['recognitionConnect.description']({ app: consent.clientName })}
                    </p>
                    {consent.organizations.length > 0 ? (
                        <label className="block space-y-1.5 text-sm font-medium text-grayscale-700">
                            <span>{m['recognitionConnect.organization']()}</span>
                            <select
                                className={selectClass}
                                value={organizationId}
                                disabled={Boolean(decision)}
                                onChange={event => chooseOrganization(event.target.value)}
                            >
                                <option value="">
                                    {m['recognitionConnect.chooseOrganization']()}
                                </option>
                                {consent.organizations.map(org => {
                                    const name = org.displayName.trim();
                                    const handle = `@${org.profileId}`;
                                    return (
                                        <option key={org.profileId} value={org.profileId}>
                                            {name ? `${name} (${handle})` : handle}
                                        </option>
                                    );
                                })}
                            </select>
                        </label>
                    ) : (
                        !consent.nextCursor && (
                            <p className="text-sm text-grayscale-700">
                                {m['recognitionConnect.noOrganizations']()}
                            </p>
                        )
                    )}
                </>
            )}
            <PageAction
                loading={loading}
                failed={failed}
                loadingMessage={m['recognitionConnect.loading']()}
                errorMessage={m['recognitionConnect.loadError']()}
                nextLabel={m['recognitionConnect.loadMoreOrganizations']()}
                onRetry={retry}
                onNext={consent?.nextCursor ? next : undefined}
                disabled={Boolean(decision)}
            />
            {organizationId && (
                <RecognitionBadgePicker
                    key={organizationId}
                    request={request}
                    organizationId={organizationId}
                    boostId={boostId}
                    disabled={Boolean(decision)}
                    getClient={getOAuthClient}
                    onChoose={setBoostId}
                    onUnavailable={() => setUnavailable(true)}
                />
            )}
            {consent && !designOnly && (
                <div className="flex flex-col gap-3 sm:flex-row">
                    {showDraftConsent && (
                        <button
                            type="button"
                            className={`${buttonClass} bg-grayscale-900 text-white hover:opacity-90`}
                            disabled={Boolean(decision) || !organizationId || !boostId}
                            onClick={() =>
                                void decide({
                                    action: 'allow',
                                    selection: { organizationId, boostId },
                                })
                            }
                        >
                            {decision === 'allow' && (
                                <AppSpinner
                                    name="crescent"
                                    aria-hidden="true"
                                    className="h-4 w-4"
                                />
                            )}
                            {decision === 'allow'
                                ? m['recognitionConnect.connecting']()
                                : hasAlternativeConsent
                                  ? m['recognitionConnect.allowNominations']()
                                  : m['recognitionConnect.allow']()}
                        </button>
                    )}
                    {declineAction}
                </div>
            )}
        </>
    );
};

const SwitchToPrimaryProfile = () => {
    const { handleSwitchBackToParentAccount, isSwitching } = useSwitchProfile();
    const [failed, setFailed] = useState(false);

    const switchProfile = async () => {
        setFailed(false);
        try {
            await handleSwitchBackToParentAccount();
        } catch {
            setFailed(true);
        }
    };

    return (
        <>
            <p className="text-sm leading-relaxed text-grayscale-600">
                {m['recognitionConnect.primaryProfileRequired']()}
            </p>
            {failed && <ErrorNotice message={m['recognitionConnect.switchProfileError']()} />}
            <button
                type="button"
                className={`${buttonClass} bg-grayscale-900 text-white hover:opacity-90`}
                disabled={isSwitching}
                onClick={() => void switchProfile()}
            >
                {isSwitching && (
                    <AppSpinner name="crescent" aria-hidden="true" className="h-4 w-4" />
                )}
                {isSwitching
                    ? m['recognitionConnect.switchingProfile']()
                    : m['recognitionConnect.switchToPrimaryProfile']()}
            </button>
        </>
    );
};

const RecognitionProfileSetup = ({ onComplete }: { onComplete: () => void }) => {
    const { handlePresentJoinNetworkModal } = useJoinLCNetworkModal();
    return (
        <>
            <p className="text-sm leading-relaxed text-grayscale-600">
                {m['recognitionConnect.profileRequired']()}
            </p>
            <button
                type="button"
                className={`${buttonClass} bg-grayscale-900 text-white hover:opacity-90`}
                onClick={() => void handlePresentJoinNetworkModal(onComplete)}
            >
                {m['hcp.profile.setUp']()}
            </button>
        </>
    );
};

const ActiveProfileConsent = ({ request }: { request: string }) => {
    const accountId = currentUserStore.useTracked.currentUser()?.uid;
    const networkUrl = networkStore.use.networkUrl();
    const wallet = walletStore.use.wallet();
    const profile = useGetProfile();
    const status = useAuthGateState(profile.status, Boolean(profile.data));

    if (shouldPromptProfileOnboarding(status)) {
        return <RecognitionProfileSetup onComplete={() => void profile.refetch()} />;
    }

    if (status.tag === 'ready') {
        if (status.profile.tag === 'present' && profile.data && wallet) {
            const { profileId } = profile.data;
            return (
                <RecognitionConsent
                    key={JSON.stringify([request, accountId, profileId, networkUrl])}
                    request={request}
                    identity={{ accountId, profileId, networkUrl, wallet }}
                />
            );
        }

        if (status.profile.tag === 'error' || status.profile.tag === 'unconfirmed') {
            return (
                <PageAction
                    loading={profile.isFetching}
                    failed
                    loadingMessage={m['recognitionConnect.loading']()}
                    errorMessage={m['recognitionConnect.loadError']()}
                    onRetry={() => void profile.refetch()}
                />
            );
        }
    }

    return <Loading message={m['recognitionConnect.loading']()} />;
};

const RecognitionConnectPage = () => {
    const { search } = useLocation();
    const requests = new URLSearchParams(search).getAll('request');
    const request =
        requests.length === 1 && /^[A-Za-z0-9_-]{43}$/u.test(requests[0] ?? '')
            ? requests[0]
            : undefined;
    const switchedDid = switchedProfileStore.use.switchedDid();

    return (
        <AppPage>
            <AppContent>
                <div className="min-h-full bg-grayscale-10 px-4 py-6 font-poppins sm:px-8 sm:py-12">
                    <section className="mx-auto w-full max-w-3xl rounded-[28px] border border-grayscale-200 bg-white shadow-sm">
                        <header className="flex items-center gap-4 border-b border-grayscale-200 px-5 py-5 sm:gap-5 sm:px-8 sm:py-7">
                            <span
                                aria-hidden="true"
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-900 sm:h-14 sm:w-14"
                            >
                                <AppIcon icon={ribbonOutline} className="h-6 w-6 sm:h-7 sm:w-7" />
                            </span>
                            <h1 className="min-w-0 text-2xl font-semibold leading-tight tracking-tight text-grayscale-900 sm:text-3xl">
                                {m['recognitionConnect.heading']()}
                            </h1>
                        </header>
                        <div className="flex flex-col gap-5 px-5 py-6 sm:gap-6 sm:p-8">
                            {!request ? (
                                <ErrorNotice message={m['recognitionConnect.invalidRequest']()} />
                            ) : switchedDid ? (
                                <SwitchToPrimaryProfile />
                            ) : (
                                <ActiveProfileConsent request={request} />
                            )}
                        </div>
                    </section>
                </div>
            </AppContent>
        </AppPage>
    );
};

export default RecognitionConnectPage;
