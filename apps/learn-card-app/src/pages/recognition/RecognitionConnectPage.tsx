import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { IonContent, IonIcon, IonPage, IonSpinner } from '@ionic/react';
import { alertCircleOutline } from 'ionicons/icons';
import { useLocation } from 'react-router-dom';
import { currentUserStore, switchedProfileStore, useWallet } from 'learn-card-base';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import type { LCNClient } from '@learncard/network-brain-client';

import * as m from '../../paraglide/messages.js';

type RecognitionOAuth = LCNClient['recognitionOAuth'];
type Consent = Awaited<ReturnType<RecognitionOAuth['getConsent']['query']>>;
type BadgeList = Awaited<ReturnType<RecognitionOAuth['listBadges']['query']>>;
type Selection = { organizationId: string; boostId: string };
type Load<T> = T | 'error' | undefined;

const selectClass =
    'w-full rounded-xl border border-grayscale-300 bg-white px-3 py-3 text-sm text-grayscale-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-40';
const buttonClass =
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-[20px] px-4 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-40';

const ErrorNotice = ({ message }: { message: string }) => (
    <div
        role="alert"
        className="flex items-start gap-2 rounded-2xl border border-red-100 bg-red-50 p-3 text-sm text-red-700"
    >
        <IonIcon icon={alertCircleOutline} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span>{message}</span>
    </div>
);

const Loading = ({ message }: { message: string }) => (
    <p role="status" className="flex items-center gap-2 text-sm text-grayscale-600">
        <IonSpinner name="crescent" aria-hidden="true" className="h-4 w-4" />
        {message}
    </p>
);

export const validatedRecognitionRedirect = (value: string): URL => {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) {
        throw new Error('Invalid Recognition callback');
    }
    return url;
};

const RecognitionConsent = ({ request }: { request: string }) => {
    const { initWallet } = useWallet();
    const [consent, setConsent] = useState<Load<Consent>>();
    const [badges, setBadges] = useState<Load<BadgeList>>();
    const [organizationId, setOrganizationId] = useState('');
    const [boostId, setBoostId] = useState('');
    const [consentAttempt, setConsentAttempt] = useState(0);
    const [badgeAttempt, setBadgeAttempt] = useState(0);
    const [decision, setDecision] = useState<'allow' | 'deny'>();
    const [decisionFailed, setDecisionFailed] = useState(false);
    const deciding = useRef<AbortController>(null);

    const getOAuthClient = async () =>
        (await initWallet(undefined, true)).invoke.getLCNClient().recognitionOAuth;

    const loadConsent = useEffectEvent(async (signal: AbortSignal) => {
        try {
            const client = await getOAuthClient();
            if (signal.aborted) return;
            const data = await client.getConsent.query({ request }, { signal });
            if (!signal.aborted) setConsent(data);
        } catch {
            if (!signal.aborted) setConsent('error');
        }
    });

    const loadBadges = useEffectEvent(
        async (selectedOrganizationId: string, signal: AbortSignal) => {
            try {
                const client = await getOAuthClient();
                if (signal.aborted) return;
                const data = await client.listBadges.query(
                    { request, organizationId: selectedOrganizationId },
                    { signal }
                );
                if (!signal.aborted) setBadges(data);
            } catch {
                if (!signal.aborted) setBadges('error');
            }
        }
    );

    useEffect(() => {
        const controller = new AbortController();
        void loadConsent(controller.signal);
        return () => controller.abort();
    }, [consentAttempt]);

    useEffect(() => {
        if (!organizationId) return;
        const controller = new AbortController();
        void loadBadges(organizationId, controller.signal);
        return () => controller.abort();
    }, [organizationId, badgeAttempt]);

    useEffect(() => () => deciding.current?.abort(), []);

    const decide = async (selection?: Selection) => {
        if (deciding.current) return;
        const controller = new AbortController();
        deciding.current = controller;
        setDecision(selection ? 'allow' : 'deny');
        setDecisionFailed(false);

        try {
            const client = await getOAuthClient();
            if (controller.signal.aborted) return;
            const { redirectUrl } = await client.decide.mutate(
                { request, ...(selection ? { selection } : {}) },
                { signal: controller.signal }
            );
            if (!controller.signal.aborted) {
                // The authorization server validates the registered callback before returning it.
                window.location.replace(validatedRecognitionRedirect(redirectUrl).href);
            }
        } catch {
            if (controller.signal.aborted) return;
            deciding.current = null;
            setDecision(undefined);
            setDecisionFailed(true);
        }
    };

    const chooseOrganization = (id: string) => {
        setOrganizationId(id);
        setBoostId('');
        setBadges(undefined);
        setDecisionFailed(false);
    };

    if (!consent) return <Loading message={m['recognitionConnect.loading']()} />;
    if (consent === 'error') {
        return (
            <>
                <ErrorNotice message={m['recognitionConnect.loadError']()} />
                <button
                    type="button"
                    className={`${buttonClass} border border-grayscale-300 text-grayscale-700`}
                    onClick={() => {
                        setConsent(undefined);
                        setConsentAttempt(attempt => attempt + 1);
                    }}
                >
                    {m['common.tryAgain']()}
                </button>
            </>
        );
    }

    return (
        <>
            <p className="text-sm leading-relaxed text-grayscale-600">
                {m['recognitionConnect.description']({ app: consent.clientName })}
            </p>
            {consent.organizations.length === 0 ? (
                <p className="text-sm text-grayscale-700">
                    {m['recognitionConnect.noOrganizations']()}
                </p>
            ) : (
                <label className="block space-y-1.5 text-sm font-medium text-grayscale-700">
                    <span>{m['recognitionConnect.organization']()}</span>
                    <select
                        className={selectClass}
                        value={organizationId}
                        disabled={Boolean(decision)}
                        onChange={event => chooseOrganization(event.target.value)}
                    >
                        <option value="">{m['recognitionConnect.chooseOrganization']()}</option>
                        {consent.organizations.map(org => (
                            <option key={org.profileId} value={org.profileId}>
                                {org.displayName}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {organizationId && !badges && (
                <Loading message={m['recognitionConnect.loadingBadges']()} />
            )}
            {organizationId && badges === 'error' && (
                <>
                    <ErrorNotice message={m['recognitionConnect.badgesError']()} />
                    <button
                        type="button"
                        className={`${buttonClass} border border-grayscale-300 text-grayscale-700`}
                        disabled={Boolean(decision)}
                        onClick={() => {
                            setBadges(undefined);
                            setBadgeAttempt(attempt => attempt + 1);
                        }}
                    >
                        {m['common.tryAgain']()}
                    </button>
                </>
            )}
            {badges &&
                badges !== 'error' &&
                (badges.badges.length === 0 ? (
                    <p className="text-sm text-grayscale-700">
                        {m['recognitionConnect.noBadges']()}
                    </p>
                ) : (
                    <label className="block space-y-1.5 text-sm font-medium text-grayscale-700">
                        <span>{m['recognitionConnect.badge']()}</span>
                        <select
                            className={selectClass}
                            value={boostId}
                            disabled={Boolean(decision)}
                            onChange={event => setBoostId(event.target.value)}
                        >
                            <option value="">{m['recognitionConnect.chooseBadge']()}</option>
                            {badges.badges.map(badge => (
                                <option key={badge.boostId} value={badge.boostId}>
                                    {badge.name}
                                </option>
                            ))}
                        </select>
                    </label>
                ))}
            {decisionFailed && <ErrorNotice message={m['recognitionConnect.decisionError']()} />}
            <div className="flex flex-wrap gap-2">
                <button
                    type="button"
                    className={`${buttonClass} flex-1 border border-grayscale-300 text-grayscale-700 hover:bg-grayscale-10`}
                    disabled={Boolean(decision)}
                    onClick={() => void decide()}
                >
                    {decision === 'deny' && (
                        <IonSpinner name="crescent" aria-hidden="true" className="h-4 w-4" />
                    )}
                    {decision === 'deny'
                        ? m['recognitionConnect.returning']()
                        : m['recognitionConnect.deny']()}
                </button>
                <button
                    type="button"
                    className={`${buttonClass} flex-1 bg-grayscale-900 text-white hover:opacity-90`}
                    disabled={Boolean(decision) || !organizationId || !boostId}
                    onClick={() => void decide({ organizationId, boostId })}
                >
                    {decision === 'allow' && (
                        <IonSpinner name="crescent" aria-hidden="true" className="h-4 w-4" />
                    )}
                    {decision === 'allow'
                        ? m['recognitionConnect.connecting']()
                        : m['recognitionConnect.allow']()}
                </button>
            </div>
        </>
    );
};

const RecognitionConnectPage = () => {
    const { search } = useLocation();
    const requests = new URLSearchParams(search).getAll('request');
    const request =
        requests.length === 1 && /^[A-Za-z0-9_-]{43}$/u.test(requests[0] ?? '')
            ? requests[0]
            : undefined;
    const accountId = currentUserStore.useTracked.currentUser()?.uid;
    const switchedDid = switchedProfileStore.use.switchedDid();
    const networkUrl = networkStore.use.networkUrl();

    return (
        <IonPage>
            <IonContent className="[--background:#fbfbfc]">
                <main className="mx-auto w-full max-w-[480px] px-4 py-8 font-poppins">
                    <section className="flex flex-col gap-4 rounded-[20px] border border-grayscale-200 bg-white p-6">
                        <h1 className="text-xl font-semibold text-grayscale-900">
                            {m['recognitionConnect.heading']()}
                        </h1>
                        {request ? (
                            <RecognitionConsent
                                key={JSON.stringify([request, accountId, switchedDid, networkUrl])}
                                request={request}
                            />
                        ) : (
                            <ErrorNotice message={m['recognitionConnect.invalidRequest']()} />
                        )}
                    </section>
                </main>
            </IonContent>
        </IonPage>
    );
};

export default RecognitionConnectPage;
