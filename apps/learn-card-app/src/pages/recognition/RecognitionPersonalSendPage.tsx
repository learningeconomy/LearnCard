import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import {
    BoostCategoryOptionsEnum,
    currentUserStore,
    switchedProfileStore,
    useIsLoggedIn,
    useSigningAuthority,
    useWallet,
} from 'learn-card-base';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import {
    RecognitionPersonalBadgeProposalValidator,
    RecognitionPersonalEmailBadgeProposalValidator,
    type LCNVisibleProfile,
    type RecognitionPersonalBadgeProposal,
    type RecognitionPersonalEmailBadgeProposal,
} from '@learncard/types';

import { LCNBoostStatusEnum } from '../../components/boost/boost';
import { addBoostSomeone } from '../../components/boost/boostHelpers';
import { sha256Hex } from '../../helpers/sha256Hex';
import { m } from '../../paraglide/messages.js';

type Proposal = RecognitionPersonalBadgeProposal | RecognitionPersonalEmailBadgeProposal;
type Wallet = Awaited<ReturnType<ReturnType<typeof useWallet>['initWallet']>>;
type Person = { profileId: string; displayName: string; did: string };
type Profiles = {
    sender: Person;
    recipient?: Person;
};
type DeliveryState = 'sent' | 'emailPending' | 'emailLimit' | 'unavailable' | 'unknown';
type SendState =
    | 'loading'
    | 'review'
    | 'sending'
    | 'emailRetry'
    | 'signingUnavailable'
    | DeliveryState
    | 'error';

const PROPOSAL_STORAGE_KEY = 'recognition:pending-personal-badge';
const MAX_PROPOSAL_LENGTH = 8192;

const parseProposal = (hash: string): RecognitionPersonalBadgeProposal | undefined => {
    const encoded = /^#proposal=([A-Za-z0-9_-]+)$/.exec(hash)?.[1];
    if (!encoded || encoded.length > MAX_PROPOSAL_LENGTH) return;

    try {
        const bytes = Uint8Array.from(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')), char =>
            char.charCodeAt(0)
        );
        const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
        const parsed = RecognitionPersonalBadgeProposalValidator.safeParse(data);
        if (parsed.success) return parsed.data;
    } catch {
        // Invalid links cannot open a send.
    }
};

const readEmailEnvelope = (hash: string): string | undefined => {
    if (hash.length > MAX_PROPOSAL_LENGTH) return;
    return /^#emailProposal=([A-Za-z0-9_-]+\.\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/u.exec(
        hash
    )?.[1];
};

const getEmail = (proposal: Proposal) =>
    'recipientEmail' in proposal ? proposal.recipientEmail : undefined;

const getSavedState = (
    key: string,
    emailSend: boolean
): 'sent' | 'emailPending' | 'unknown' | undefined => {
    const value = window.localStorage.getItem(key);
    if (value === 'sent' || value === 'emailPending') return value;
    // Older clients wrote this marker before submitting a keyed email confirmation.
    if (value && !(emailSend && value === 'started')) return 'unknown';
};

const isExpired = (proposal: Proposal) => proposal.expiresAt * 1000 <= Date.now();

const readProposalHash = (hash: string) => {
    if (hash) return hash;

    try {
        return window.sessionStorage.getItem(PROPOSAL_STORAGE_KEY) ?? '';
    } catch {
        return '';
    }
};

const forgetProposalHash = (hash: string) => {
    try {
        if (window.sessionStorage.getItem(PROPOSAL_STORAGE_KEY) === hash) {
            window.sessionStorage.removeItem(PROPOSAL_STORAGE_KEY);
        }
    } catch {
        // Navigation can still proceed if this browser blocks session storage.
    }
};

const isPersonalProfile = (
    profile: LCNVisibleProfile | undefined,
    profileId: string
): profile is Extract<LCNVisibleProfile, { did: string }> =>
    !!profile &&
    'did' in profile &&
    !!profile.did &&
    profile.profileId === profileId &&
    !profile.isServiceProfile &&
    (profile.type === 'person' || profile.type === undefined);

const readProfiles = async (wallet: Wallet, proposal: Proposal): Promise<Profiles | undefined> => {
    if (!('recipientEmail' in proposal)) {
        const senderFingerprint = sha256Hex(
            JSON.stringify([proposal.proposalId, wallet.id.did('key')])
        );
        if (senderFingerprint !== proposal.senderFingerprint) return;
    }

    const sender = await wallet.invoke.getProfile();
    if (!isPersonalProfile(sender, proposal.senderProfileId)) return;
    if ('recipientEmail' in proposal) return { sender };

    const recipient = await wallet.invoke.getProfile(proposal.recipientProfileId);
    if (
        !isPersonalProfile(recipient, proposal.recipientProfileId) ||
        recipient.profileId === sender.profileId ||
        recipient.did === sender.did
    ) {
        return;
    }

    return { sender, recipient };
};

const getWalletIdentity = () =>
    JSON.stringify([
        currentUserStore.get.currentUser()?.uid,
        switchedProfileStore.get.switchedDid(),
        networkStore.get.networkUrl(),
    ]);

const sendWalletBadge = async (
    wallet: Wallet,
    proposal: Proposal,
    sender: Person,
    hash: string,
    beginDelivery: () => DeliveryState | undefined
): Promise<DeliveryState> => {
    if ('recipientEmail' in proposal) {
        const envelope = readEmailEnvelope(hash);
        if (!envelope) return 'unavailable';
        const blocked = beginDelivery();
        if (blocked) return blocked;
        try {
            const result = await wallet.invoke
                .getLCNClient()
                .recognitionOAuth.confirmPersonalEmailProposal.mutate({ envelope });
            return result.status;
        } catch (error) {
            const code = (error as { data?: { code?: string } } | null)?.data?.code;
            if (code === 'TOO_MANY_REQUESTS') return 'emailLimit';
            throw error;
        }
    }

    const credential = wallet.invoke.newCredential({
        type: 'boost',
        subject: sender.did,
        issuanceDate: new Date().toISOString(),
        boostName: proposal.name,
        achievementType: 'Badge',
        achievementName: proposal.name,
        achievementDescription: proposal.description,
        achievementNarrative: proposal.description,
        display: {
            displayType: 'badge',
            previewType: 'default',
            emoji: {
                activeSkinTone: '',
                unified: '',
                unifiedWithoutSkinTone: '',
                names: [],
                imageUrl: '',
            },
        },
    });

    const boostUri = await wallet.invoke.createBoost(credential, {
        name: proposal.name,
        type: 'Badge',
        category: BoostCategoryOptionsEnum.socialBadge,
        status: LCNBoostStatusEnum.live,
    });

    const blocked = beginDelivery();
    if (blocked) return blocked;
    if (!(await addBoostSomeone(wallet, proposal.recipientProfileId, boostUri))) {
        throw new Error('Badge send did not return a receipt');
    }
    return 'sent';
};

const SignIn = ({ hash }: { hash: string }) => {
    const [saved, setSaved] = useState<boolean>();

    useEffect(() => {
        try {
            window.sessionStorage.setItem(PROPOSAL_STORAGE_KEY, hash);
            setSaved(true);
        } catch {
            setSaved(false);
        }
    }, [hash]);

    if (saved) return <Navigate replace to="/login?redirectTo=%2Frecognition%2Fsend" />;
    return (
        <p role={saved === false ? 'alert' : 'status'} className="text-sm text-grayscale-700">
            {saved === false
                ? m['recognition.personalSend.unavailable']()
                : m['recognition.personalSend.loading']()}
        </p>
    );
};

const PersonalSend = ({
    proposal,
    hash,
    networkUrl,
}: {
    proposal: Proposal;
    hash: string;
    networkUrl: string;
}) => {
    const { initWallet } = useWallet();
    const { getRegisteredSigningAuthority } = useSigningAuthority();
    const [status, setStatus] = useState<SendState>('loading');
    const [profiles, setProfiles] = useState<Profiles>();
    const clicked = useRef(false);
    const recipientEmail = getEmail(proposal);
    const emailSend = recipientEmail !== undefined;
    const sendKey = JSON.stringify(['recognition:personal-send', networkUrl, proposal.proposalId]);

    const loadReview = useEffectEvent(async (signal: AbortSignal) => {
        try {
            const wallet = await initWallet();
            const people = await readProfiles(wallet, proposal);
            if (signal.aborted) return;
            if (!people) {
                setStatus('unavailable');
                return;
            }

            setProfiles(people);
            const previous = getSavedState(sendKey, emailSend);
            setStatus(previous ?? (isExpired(proposal) ? 'unavailable' : 'review'));
        } catch {
            if (!signal.aborted) setStatus('error');
        }
    });

    useEffect(() => {
        const controller = new AbortController();
        void loadReview(controller.signal);
        return () => controller.abort();
    }, [proposal]);

    const confirmSend = async () => {
        if (clicked.current || (status !== 'review' && status !== 'emailRetry') || !profiles) {
            return;
        }
        clicked.current = true;
        setStatus('sending');
        const walletIdentity = getWalletIdentity();
        const canSend = () =>
            !switchedProfileStore.get.switchedDid() &&
            !isExpired(proposal) &&
            getWalletIdentity() === walletIdentity;
        let attempted = false;

        const send = async (): Promise<SendState> => {
            const previous = getSavedState(sendKey, emailSend);
            if (previous) return previous;
            if (!canSend()) return 'unavailable';

            const wallet = await initWallet();
            const current = await readProfiles(wallet, proposal);
            if (
                !current ||
                current.sender.did !== profiles.sender.did ||
                current.recipient?.did !== profiles.recipient?.did ||
                current.recipient?.displayName !== profiles.recipient?.displayName ||
                !canSend()
            ) {
                return 'unavailable';
            }

            if (recipientEmail) {
                const primary = await wallet.invoke.getPrimaryRegisteredSigningAuthority();
                if (!primary) {
                    const registered = await wallet.invoke.getRegisteredSigningAuthorities();
                    if (registered.length) return 'signingUnavailable';
                    if (!canSend()) return 'unavailable';
                    await getRegisteredSigningAuthority(wallet);
                    if (!(await wallet.invoke.getPrimaryRegisteredSigningAuthority())) {
                        return 'signingUnavailable';
                    }
                }
            }

            const beginDelivery = (): DeliveryState | undefined => {
                if (!canSend()) return 'unavailable';
                const competingAttempt = getSavedState(sendKey, emailSend);
                if (competingAttempt) return competingAttempt;

                // Email confirmation is keyed by proposal in Brain. A username send still
                // needs the local guard because retrying after delivery could duplicate it.
                if (!emailSend) window.localStorage.setItem(sendKey, 'started');
                attempted = true;
            };
            const sent = await sendWalletBadge(
                wallet,
                proposal,
                current.sender,
                hash,
                beginDelivery
            );
            if (attempted && (sent === 'sent' || sent === 'emailPending')) {
                window.localStorage.setItem(sendKey, sent);
                forgetProposalHash(hash);
            }
            return sent;
        };

        try {
            const result = navigator.locks
                ? await navigator.locks.request(sendKey, send)
                : await send();
            setStatus(result);
        } catch {
            if (emailSend && attempted) {
                clicked.current = false;
                setStatus(canSend() ? 'emailRetry' : 'unavailable');
            } else {
                setStatus(attempted ? 'unknown' : 'error');
            }
        }
    };

    if (
        status === 'unavailable' ||
        status === 'signingUnavailable' ||
        status === 'emailLimit' ||
        status === 'error' ||
        status === 'loading'
    ) {
        const message = {
            unavailable: m['recognition.personalSend.unavailable'](),
            signingUnavailable: m['recognition.personalSend.signingUnavailable'](),
            emailLimit: m['recognition.personalSend.emailLimit'](),
            error: m['recognition.personalSend.error'](),
            loading: m['recognition.personalSend.loading'](),
        }[status];

        return (
            <p
                role={status === 'loading' ? 'status' : 'alert'}
                className="text-sm leading-relaxed text-grayscale-700"
            >
                {message}
            </p>
        );
    }

    if (status === 'sent' || status === 'emailPending' || status === 'unknown') {
        const message = {
            sent: m['recognition.personalSend.sent'](),
            emailPending: m['recognition.personalSend.emailPending'](),
            unknown: m['recognition.personalSend.unknown'](),
        }[status];
        return (
            <div
                role={status === 'unknown' ? 'alert' : 'status'}
                className="rounded-2xl bg-emerald-50 p-4 text-sm leading-relaxed text-grayscale-800"
            >
                {message}
            </div>
        );
    }

    if (!profiles) return null;

    return (
        <>
            <div className="rounded-2xl bg-emerald-50 px-4 py-3">
                <p className="text-sm font-semibold text-emerald-900">
                    {m['recognition.personalSend.fromYou']()}
                </p>
                <p className="mt-1 text-sm leading-relaxed text-grayscale-800">
                    {m['recognition.personalSend.issuer']()}
                </p>
                <p className="mt-1 break-words text-sm font-medium text-grayscale-900">
                    <bdi>{profiles.sender.displayName}</bdi>
                    {' · '}
                    <bdi>@{profiles.sender.profileId}</bdi>
                </p>
            </div>
            <dl className="grid gap-4">
                <div>
                    <dt className="text-xs font-semibold text-grayscale-700">
                        {m['recognition.personalSend.recipient']()}
                    </dt>
                    <dd className="mt-1 break-words font-medium text-grayscale-900">
                        {recipientEmail ? (
                            <bdi>{recipientEmail}</bdi>
                        ) : (
                            profiles.recipient && (
                                <>
                                    <bdi>{profiles.recipient.displayName}</bdi>
                                    {' · '}
                                    <bdi>@{profiles.recipient.profileId}</bdi>
                                </>
                            )
                        )}
                    </dd>
                </div>
                <div>
                    <dt className="text-xs font-semibold text-grayscale-700">
                        {m['recognition.personalSend.badge']()}
                    </dt>
                    <dd className="mt-1 break-words text-grayscale-900">
                        <p className="font-semibold" dir="auto">
                            {proposal.name}
                        </p>
                        <p
                            className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-grayscale-700"
                            dir="auto"
                        >
                            {proposal.description}
                        </p>
                    </dd>
                </div>
            </dl>
            {recipientEmail && (
                <p className="text-sm leading-relaxed text-grayscale-700">
                    {m['recognition.personalSend.emailDisclosure']()}
                </p>
            )}
            {status === 'emailRetry' && (
                <p role="alert" className="text-sm leading-relaxed text-grayscale-700">
                    {m['recognition.personalSend.emailRetry']()}
                </p>
            )}
            <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                <button
                    type="button"
                    onClick={() => void confirmSend()}
                    disabled={status === 'sending'}
                    className="rounded-full bg-grayscale-900 px-5 py-3 text-sm font-semibold text-white hover:bg-grayscale-800 disabled:opacity-60"
                >
                    {status === 'sending'
                        ? m['recognition.personalSend.sending']()
                        : status === 'emailRetry'
                          ? m['common.tryAgain']()
                          : emailSend
                            ? m['recognition.personalSend.sendEmail']()
                            : m['recognition.personalSend.send']()}
                </button>
                {(status === 'review' || status === 'emailRetry') && (
                    <Link
                        to="/wallet"
                        onClick={() => forgetProposalHash(hash)}
                        className="rounded-full px-5 py-3 text-center text-sm font-semibold text-grayscale-700 hover:bg-grayscale-100"
                    >
                        {m['common.cancel']()}
                    </Link>
                )}
            </div>
        </>
    );
};

const OpenEmailProposal = ({
    envelope,
    hash,
    networkUrl,
}: {
    envelope: string;
    hash: string;
    networkUrl: string;
}) => {
    const { initWallet } = useWallet();
    const [proposal, setProposal] = useState<RecognitionPersonalEmailBadgeProposal>();
    const [unavailable, setUnavailable] = useState(false);
    const loadProposal = useEffectEvent(async (signal: AbortSignal) => {
        try {
            const wallet = await initWallet();
            if (signal.aborted) return;
            const data = await wallet.invoke
                .getLCNClient()
                .recognitionOAuth.openPersonalEmailProposal.mutate({ envelope }, { signal });
            if (signal.aborted) return;
            const parsed = RecognitionPersonalEmailBadgeProposalValidator.safeParse(data);
            if (parsed.success) setProposal(parsed.data);
            else setUnavailable(true);
        } catch {
            if (!signal.aborted) setUnavailable(true);
        }
    });

    useEffect(() => {
        const controller = new AbortController();
        void loadProposal(controller.signal);
        return () => controller.abort();
    }, [envelope]);

    if (proposal) return <PersonalSend proposal={proposal} hash={hash} networkUrl={networkUrl} />;

    return (
        <p role={unavailable ? 'alert' : 'status'} className="text-sm text-grayscale-700">
            {unavailable
                ? m['recognition.personalSend.unavailable']()
                : m['recognition.personalSend.loading']()}
        </p>
    );
};

const RecognitionPersonalSendPage = () => {
    const { hash } = useLocation();
    const isLoggedIn = useIsLoggedIn();
    const accountId = currentUserStore.useTracked.currentUser()?.uid;
    const switchedDid = switchedProfileStore.use.switchedDid();
    const networkUrl = networkStore.use.networkUrl();
    const proposalHash = readProposalHash(hash);
    const proposal = React.useMemo(() => parseProposal(proposalHash), [proposalHash]);
    const emailEnvelope = readEmailEnvelope(proposalHash);
    const reviewKey = JSON.stringify([proposalHash, accountId, switchedDid, networkUrl]);
    const unavailable = switchedDid || (!proposal && !emailEnvelope);

    return (
        <AppPage>
            <AppContent className="[--background:var(--color-grayscale-10)]">
                <main className="mx-auto flex w-full max-w-lg flex-col gap-4 px-4 pb-8 pt-6 font-poppins sm:pt-12">
                    <section className="sentry-block ph-no-capture flex flex-col gap-5 rounded-3xl border border-grayscale-100 bg-white p-5 shadow-sm sm:p-7">
                        <h1 className="text-xl font-semibold text-grayscale-900">
                            {m['recognition.personalSend.title']()}
                        </h1>
                        {unavailable || (!isLoggedIn && proposal && isExpired(proposal)) ? (
                            <p role="alert" className="text-sm text-grayscale-700">
                                {m['recognition.personalSend.unavailable']()}
                            </p>
                        ) : !isLoggedIn ? (
                            <SignIn hash={proposalHash} />
                        ) : emailEnvelope ? (
                            <OpenEmailProposal
                                key={reviewKey}
                                envelope={emailEnvelope}
                                hash={proposalHash}
                                networkUrl={networkUrl}
                            />
                        ) : proposal ? (
                            <PersonalSend
                                key={reviewKey}
                                proposal={proposal}
                                hash={proposalHash}
                                networkUrl={networkUrl}
                            />
                        ) : null}
                    </section>
                </main>
            </AppContent>
        </AppPage>
    );
};

export default RecognitionPersonalSendPage;
