import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import {
    BoostCategoryOptionsEnum,
    currentUserStore,
    switchedProfileStore,
    useIsLoggedIn,
    useWallet,
} from 'learn-card-base';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import {
    RecognitionPersonalBadgeProposalValidator,
    type LCNVisibleProfile,
    type RecognitionPersonalBadgeProposal,
} from '@learncard/types';

import { LCNBoostStatusEnum } from '../../components/boost/boost';
import { addBoostSomeone } from '../../components/boost/boostHelpers';
import { sha256Hex } from '../../helpers/sha256Hex';
import { m } from '../../paraglide/messages.js';

type Proposal = RecognitionPersonalBadgeProposal;
type Wallet = Awaited<ReturnType<ReturnType<typeof useWallet>['initWallet']>>;
type Profiles = {
    sender: { profileId: string; displayName: string; did: string };
    recipient: { profileId: string; displayName: string; did: string };
};
type SendState = 'loading' | 'review' | 'sending' | 'sent' | 'unavailable' | 'unknown' | 'error';

const PROPOSAL_STORAGE_KEY = 'recognition:pending-personal-badge';
const MAX_PROPOSAL_LENGTH = 8192;

const parseProposal = (hash: string): Proposal | undefined => {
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
    const senderFingerprint = sha256Hex(JSON.stringify([proposal.proposalId, wallet.id.did()]));
    if (senderFingerprint !== proposal.senderFingerprint) return;

    const sender = await wallet.invoke.getProfile();
    if (!isPersonalProfile(sender, proposal.senderProfileId)) return;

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

const createWalletBadge = (wallet: Wallet, proposal: Proposal, senderDid: string) => {
    const credential = wallet.invoke.newCredential({
        type: 'boost',
        subject: senderDid,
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

    return wallet.invoke.createBoost(credential, {
        name: proposal.name,
        type: 'Badge',
        category: BoostCategoryOptionsEnum.socialBadge,
        status: LCNBoostStatusEnum.live,
    });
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
    const [status, setStatus] = useState<SendState>('loading');
    const [profiles, setProfiles] = useState<Profiles>();
    const clicked = useRef(false);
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
            const previous = window.localStorage.getItem(sendKey);
            if (previous === 'sent') setStatus('sent');
            else if (previous) setStatus('unknown');
            else setStatus(isExpired(proposal) ? 'unavailable' : 'review');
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
        if (clicked.current || status !== 'review' || !profiles) return;
        clicked.current = true;
        setStatus('sending');
        const walletIdentity = getWalletIdentity();
        const canSend = () =>
            !switchedProfileStore.get.switchedDid() &&
            !isExpired(proposal) &&
            getWalletIdentity() === walletIdentity;
        let attempted = false;

        const send = async (): Promise<SendState> => {
            const previous = window.localStorage.getItem(sendKey);
            if (previous) return previous === 'sent' ? 'sent' : 'unknown';
            if (!canSend()) return 'unavailable';

            const wallet = await initWallet();
            const current = await readProfiles(wallet, proposal);
            if (
                !current ||
                current.sender.did !== profiles.sender.did ||
                current.recipient.did !== profiles.recipient.did ||
                current.recipient.displayName !== profiles.recipient.displayName ||
                !canSend()
            ) {
                return 'unavailable';
            }

            const boostUri = await createWalletBadge(wallet, proposal, current.sender.did);
            if (!canSend()) return 'unavailable';

            const competingAttempt = window.localStorage.getItem(sendKey);
            if (competingAttempt) return competingAttempt === 'sent' ? 'sent' : 'unknown';

            // Only delivery can leave the recipient's outcome unknown.
            window.localStorage.setItem(sendKey, 'started');
            attempted = true;
            if (!(await addBoostSomeone(wallet, proposal.recipientProfileId, boostUri))) {
                throw new Error('Badge send did not return a receipt');
            }
            window.localStorage.setItem(sendKey, 'sent');
            return 'sent';
        };

        try {
            const result = navigator.locks
                ? await navigator.locks.request(sendKey, send)
                : await send();
            setStatus(result);
        } catch {
            setStatus(attempted ? 'unknown' : 'error');
        }
    };

    if (status === 'unavailable' || status === 'error' || status === 'loading') {
        const message = {
            unavailable: m['recognition.personalSend.unavailable'](),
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

    if (status === 'sent' || status === 'unknown') {
        return (
            <div
                role={status === 'sent' ? 'status' : 'alert'}
                className="rounded-2xl bg-emerald-50 p-4 text-sm leading-relaxed text-grayscale-800"
            >
                {status === 'sent'
                    ? m['recognition.personalSend.sent']()
                    : m['recognition.personalSend.unknown']()}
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
                        <bdi>{profiles.recipient.displayName}</bdi>
                        {' · '}
                        <bdi>@{profiles.recipient.profileId}</bdi>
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
            <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                <button
                    type="button"
                    onClick={() => void confirmSend()}
                    disabled={status === 'sending'}
                    className="rounded-full bg-grayscale-900 px-5 py-3 text-sm font-semibold text-white hover:bg-grayscale-800 disabled:opacity-60"
                >
                    {status === 'sending'
                        ? m['recognition.personalSend.sending']()
                        : m['recognition.personalSend.send']()}
                </button>
                {status === 'review' && (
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

const RecognitionPersonalSendPage = () => {
    const { hash } = useLocation();
    const isLoggedIn = useIsLoggedIn();
    const accountId = currentUserStore.useTracked.currentUser()?.uid;
    const switchedDid = switchedProfileStore.use.switchedDid();
    const networkUrl = networkStore.use.networkUrl();
    const proposalHash = readProposalHash(hash);
    const proposal = React.useMemo(() => parseProposal(proposalHash), [proposalHash]);

    return (
        <AppPage>
            <AppContent className="[--background:var(--color-grayscale-10)]">
                <main className="mx-auto flex w-full max-w-lg flex-col gap-4 px-4 pb-8 pt-6 font-poppins sm:pt-12">
                    <section className="flex flex-col gap-5 rounded-3xl border border-grayscale-100 bg-white p-5 shadow-sm sm:p-7">
                        <h1 className="text-xl font-semibold text-grayscale-900">
                            {m['recognition.personalSend.title']()}
                        </h1>
                        {!proposal || switchedDid || (!isLoggedIn && isExpired(proposal)) ? (
                            <p role="alert" className="text-sm text-grayscale-700">
                                {m['recognition.personalSend.unavailable']()}
                            </p>
                        ) : isLoggedIn ? (
                            <PersonalSend
                                key={JSON.stringify([
                                    proposalHash,
                                    accountId,
                                    switchedDid,
                                    networkUrl,
                                ])}
                                proposal={proposal}
                                hash={proposalHash}
                                networkUrl={networkUrl}
                            />
                        ) : (
                            <SignIn hash={proposalHash} />
                        )}
                    </section>
                </main>
            </AppContent>
        </AppPage>
    );
};

export default RecognitionPersonalSendPage;
