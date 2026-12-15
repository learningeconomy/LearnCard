import { useEffect, useEffectEvent, useState } from 'react';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';
import { AppIcon } from 'learn-card-base/ui/icon';
import {
    alertCircleOutline,
    arrowForwardOutline,
    checkmarkCircleOutline,
    copyOutline,
    documentTextOutline,
    linkOutline,
    openOutline,
    refreshOutline,
    ribbonOutline,
    shieldCheckmarkOutline,
} from 'learn-card-base/icons/ionicons';
import { useLocation, useParams } from 'react-router';
import { currentUserStore, switchedProfileStore, useWallet } from 'learn-card-base';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import type { LCNClient } from '@learncard/network-brain-client';
import { RECOGNITION_BATCH_LIMIT, RecognitionDraftReceiptValidator } from '@learncard/types';

import * as m from '../../paraglide/messages.js';
import {
    RecognitionApprovalSettingsLinks,
    RecognitionScheduleApprovalSettings,
} from './RecognitionScheduleApprovalSettings';

type Batch = Awaited<ReturnType<LCNClient['recognition']['reviewBatch']['query']>>;
type Nomination = Batch['nominations'][number];
type Claim = Extract<Nomination, { status: 'approved' }>['claim'];

const CHATGPT_PROMPT_COPY_ID = 'chatgpt-prompt';
const CHATGPT_PROMPT_COPIED = 'Chat prompt copied.';

const actionClass =
    'inline-flex items-center justify-center gap-2 rounded-[20px] bg-grayscale-900 px-5 py-3 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2';
const secondaryClass =
    'inline-flex items-center justify-center gap-2 rounded-[20px] border border-grayscale-300 bg-white px-4 py-2 text-sm font-medium text-grayscale-700 transition-colors hover:bg-grayscale-10 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2';

const textActionClass =
    'inline-flex min-h-10 items-center gap-2 rounded-[20px] px-2 text-left text-sm font-medium text-grayscale-700 transition-colors hover:bg-grayscale-10 hover:text-grayscale-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-40';

const pageClass =
    'min-h-full bg-grayscale-10 px-4 py-5 font-poppins text-grayscale-900 sm:px-8 sm:py-10';
const contentClass = '@container mx-auto w-full max-w-6xl space-y-6';
const headingClass = 'text-2xl font-semibold leading-tight tracking-tight sm:text-4xl';
const panelClass = 'min-w-0 rounded-[24px] border border-grayscale-200 bg-white';

const ReviewHeader = ({ issuer }: { issuer?: string }) => (
    <header className="relative isolate overflow-hidden rounded-[28px] border border-grayscale-200 bg-linear-to-br from-white via-white to-grayscale-100 px-5 py-6 sm:px-8 sm:py-9">
        <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 [overflow-wrap:anywhere]">
                {issuer && (
                    <p className="mb-2 text-xs font-semibold tracking-wide text-grayscale-700 sm:text-sm">
                        {issuer}
                    </p>
                )}
                <h1 className={headingClass}>Review badge nominations</h1>
            </div>
            <div
                aria-hidden="true"
                className="relative isolate flex h-14 w-14 shrink-0 items-center justify-center rounded-[20px] bg-grayscale-900 text-white shadow-md sm:mr-2 sm:h-20 sm:w-20 sm:rounded-[24px]"
            >
                <div className="absolute -inset-2 -z-10 rounded-[24px] border border-grayscale-300/70 sm:-inset-3 sm:rounded-[30px]" />
                <AppIcon icon={ribbonOutline} className="h-7 w-7 sm:h-10 sm:w-10" />
            </div>
        </div>
    </header>
);

const claimUrl = (claim: Claim): string => {
    const url = new URL('/claim/boost', window.location.origin);
    url.searchParams.set('boostUri', claim.boostUri);
    url.searchParams.set('challenge', claim.challenge);
    return url.href;
};

const getEvidenceLink = (value: string): URL | undefined => {
    try {
        const url = new URL(value);
        if (
            (url.protocol === 'https:' || url.protocol === 'http:') &&
            !url.username &&
            !url.password
        ) {
            return url;
        }
    } catch {
        return undefined;
    }
};

const EvidenceList = ({ refs }: { refs: string[] }) => (
    <div className="border-t border-grayscale-100 px-4 py-4 sm:px-5">
        <p className="mb-2.5 text-xs font-semibold text-grayscale-700">Evidence</p>
        <ul className="space-y-2">
            {refs.map((ref, i) => {
                const link = getEvidenceLink(ref);
                return (
                    <li key={i}>
                        {link ? (
                            <a
                                href={link.href}
                                aria-label={ref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="group flex items-start gap-2.5 rounded-2xl bg-grayscale-10 px-3 py-2.5 text-sm text-grayscale-800 transition-colors hover:bg-grayscale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                            >
                                <AppIcon
                                    icon={linkOutline}
                                    aria-hidden="true"
                                    className="mt-0.5 h-4 w-4 shrink-0 text-grayscale-700"
                                />
                                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                                    <span className="block font-medium">{link.host}</span>
                                    <span className="block text-xs leading-relaxed text-grayscale-700 group-hover:underline">
                                        {link.pathname}
                                        {link.search}
                                        {link.hash}
                                    </span>
                                </span>
                                <AppIcon
                                    icon={openOutline}
                                    aria-hidden="true"
                                    className="mt-0.5 h-4 w-4 shrink-0 text-grayscale-700"
                                />
                            </a>
                        ) : (
                            <span className="flex items-start gap-2.5 rounded-2xl bg-grayscale-10 px-3 py-2.5 text-sm text-grayscale-700 [overflow-wrap:anywhere]">
                                <AppIcon
                                    icon={documentTextOutline}
                                    aria-hidden="true"
                                    className="mt-0.5 h-4 w-4 shrink-0"
                                />
                                {ref}
                            </span>
                        )}
                    </li>
                );
            })}
        </ul>
    </div>
);

const NominationIdentity = ({ item }: { item: Exclude<Nomination, { status: 'unavailable' }> }) => (
    <>
        <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-grayscale-100 text-grayscale-800 sm:h-12 sm:w-12"
        >
            <AppIcon icon={ribbonOutline} className="h-5 w-5 sm:h-6 sm:w-6" />
        </span>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <strong className="block text-base font-semibold leading-snug text-grayscale-900">
                {item.badgeName ?? 'Badge nomination'}
            </strong>
            <span className="mt-1 block text-sm text-grayscale-700">
                To {item.recipientProfileId}
            </span>
        </span>
    </>
);

const ReviewNomination = ({
    item,
    checked,
    fromChatGPT,
    approving,
    copyingDraftId,
    onSelect,
    onCopy,
}: {
    item: Nomination;
    checked: boolean;
    fromChatGPT: boolean;
    approving: boolean;
    copyingDraftId?: string;
    onSelect: (draftId: string, checked: boolean) => void;
    onCopy: (draftId: string, claim: Claim) => void;
}) => {
    const copying = copyingDraftId === item.draftId;

    return (
        <li
            className={`${panelClass} overflow-hidden ${item.status === 'pending' && checked ? 'ring-1 ring-grayscale-700' : ''}`}
        >
            {item.status === 'pending' && (
                <>
                    <label
                        className={`flex items-center gap-3 px-4 py-4 sm:gap-4 sm:px-5 ${fromChatGPT ? '' : 'cursor-pointer transition-colors hover:bg-grayscale-10'}`}
                    >
                        <NominationIdentity item={item} />
                        <input
                            type="checkbox"
                            className="h-5 w-5 shrink-0 accent-grayscale-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed"
                            checked={checked}
                            disabled={approving || fromChatGPT}
                            onChange={event => onSelect(item.draftId, event.currentTarget.checked)}
                        />
                    </label>
                    {item.evidenceRefs.length > 0 && <EvidenceList refs={item.evidenceRefs} />}
                </>
            )}
            {item.status === 'approved' && (
                <div className="space-y-3 px-4 py-4 sm:px-5">
                    <div className="flex items-center gap-3 sm:gap-4">
                        <NominationIdentity item={item} />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-900">
                            <AppIcon
                                icon={checkmarkCircleOutline}
                                aria-hidden="true"
                                className="h-4 w-4"
                            />
                            {item.automatic ? m['recognition.approvedAutomatically']() : 'Approved'}
                        </span>
                        {!fromChatGPT && (
                            <button
                                className={secondaryClass}
                                type="button"
                                disabled={Boolean(copyingDraftId)}
                                onClick={() => onCopy(item.draftId, item.claim)}
                            >
                                {copying ? (
                                    <AppSpinner
                                        name="crescent"
                                        className="h-4 w-4"
                                        aria-hidden="true"
                                    />
                                ) : (
                                    <AppIcon
                                        icon={copyOutline}
                                        className="h-4 w-4"
                                        aria-hidden="true"
                                    />
                                )}
                                {copying ? 'Copying…' : 'Copy claim link'}
                            </button>
                        )}
                    </div>
                </div>
            )}
            {item.status === 'unavailable' && (
                <p className="flex items-center gap-2 px-4 py-4 text-sm text-grayscale-700 sm:px-5">
                    <AppIcon
                        icon={alertCircleOutline}
                        aria-hidden="true"
                        className="h-5 w-5 shrink-0 text-amber-800"
                    />
                    This nomination is unavailable.
                </p>
            )}
        </li>
    );
};

const ReviewBatch = ({
    batchId,
    suggested,
    cardChallenge,
}: {
    batchId: string;
    suggested: string[];
    cardChallenge?: string;
}) => {
    const { initWallet } = useWallet();
    const [batch, setBatch] = useState<Batch>();
    const [selected, setSelected] = useState(() => new Set(suggested));
    const [loading, setLoading] = useState(true);
    const [approving, setApproving] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [revision, setRevision] = useState(0);
    const [connected, setConnected] = useState(false);
    const [copyingId, setCopyingId] = useState<string>();

    const load = useEffectEvent(async (signal: AbortSignal) => {
        try {
            const wallet = await initWallet();
            if (signal.aborted) return;
            const data = await wallet.invoke
                .getLCNClient()
                .recognition.reviewBatch.query({ batchId }, { signal });
            if (!signal.aborted) setBatch(data);
        } catch {
            if (!signal.aborted) {
                setBatch(undefined);
                setError('Could not load this batch. Check your account and try again.');
            }
        } finally {
            if (!signal.aborted) setLoading(false);
        }
    });

    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal);
        return () => controller.abort();
    }, [batchId, revision]);

    const nominations = batch?.nominations ?? [];
    const chosen = nominations.flatMap(item =>
        item.status === 'pending' && selected.has(item.draftId)
            ? [{ draftId: item.draftId, reviewDigest: item.reviewDigest }]
            : []
    );
    const selectionAvailable = !cardChallenge || chosen.length === suggested.length;
    const pendingCount = nominations.filter(item => item.status === 'pending').length;
    const approvedCount = nominations.filter(item => item.status === 'approved').length;
    const unavailableCount = nominations.length - pendingCount - approvedCount;
    const displayNominations = cardChallenge
        ? [
              ...nominations.filter(item => selected.has(item.draftId)),
              ...nominations.filter(item => !selected.has(item.draftId)),
          ]
        : nominations;
    const showSelectionError = !loading && Boolean(batch) && !selectionAvailable && !connected;
    const showAction = Boolean(cardChallenge) || pendingCount > 0;
    const summary = [
        { count: pendingCount, label: 'pending', visible: pendingCount > 0 },
        {
            count: chosen.length,
            label: cardChallenge ? 'selected in chat' : 'selected',
            visible: pendingCount > 0,
        },
        {
            count: approvedCount,
            label: 'approved',
            visible: approvedCount > 0,
            color: 'text-emerald-900',
        },
        {
            count: unavailableCount,
            label: 'unavailable',
            visible: unavailableCount > 0,
            color: 'text-amber-900',
        },
    ].filter(entry => entry.visible);
    const actionLabel = cardChallenge ? 'Connect to chat' : `Approve selected (${chosen.length})`;
    const busyLabel = cardChallenge ? 'Connecting…' : 'Approving…';

    const selectNomination = (draftId: string, checked: boolean) => {
        setSelected(current => {
            const next = new Set(current);
            if (checked) next.add(draftId);
            else next.delete(draftId);
            return next;
        });
    };

    const reload = () => {
        setError('');
        setNotice('');
        setLoading(true);
        setRevision(value => value + 1);
    };

    const approve = async () => {
        if (!batch || loading || approving || chosen.length === 0) return;
        setApproving(true);
        setError('');
        setNotice('');
        try {
            const wallet = await initWallet();
            const { results } = await wallet.invoke
                .getLCNClient()
                .recognition.approveBatch.mutate({ batchId, selected: chosen });
            const outcomes = new Map(results.map(result => [result.draftId, result]));
            setBatch({
                ...batch,
                nominations: batch.nominations.map(item => {
                    const outcome = outcomes.get(item.draftId);
                    if (!outcome || item.status !== 'pending') return item;
                    if (outcome.status !== 'approved') return outcome;
                    return {
                        ...outcome,
                        recipientProfileId: item.recipientProfileId,
                        badgeName: item.badgeName,
                    };
                }),
            });
            setSelected(new Set());
            if (results.some(result => result.status === 'unavailable')) {
                setError('Some drafts changed or expired. Refresh before trying them again.');
            }
        } catch {
            setError(
                'Approval could not be confirmed. Refresh to check which drafts were approved.'
            );
        } finally {
            setApproving(false);
        }
    };

    const connectCard = async () => {
        if (!cardChallenge || !selectionAvailable || approving || connected) return;
        setApproving(true);
        setError('');
        try {
            const wallet = await initWallet();
            await wallet.invoke.getLCNClient().recognition.authorizeCardApproval.mutate({
                batchId,
                challenge: cardChallenge,
                selected: chosen,
            });
            setConnected(true);
        } catch {
            setError('Could not connect this card. Try again or reopen the review from your chat.');
        } finally {
            setApproving(false);
        }
    };

    const copy = async (id: string, text: string, feedback: { success: string; error: string }) => {
        if (copyingId) return;
        setCopyingId(id);
        setNotice('');
        setError('');
        try {
            await navigator.clipboard.writeText(text);
            setNotice(feedback.success);
        } catch {
            setError(feedback.error);
        } finally {
            setCopyingId(undefined);
        }
    };

    const copyClaim = (draftId: string, claim: Claim) =>
        void copy(draftId, claimUrl(claim), {
            success: 'Claim link copied.',
            error: 'Could not copy the claim link.',
        });

    const copyChatGPTPrompt = () =>
        void copy(
            CHATGPT_PROMPT_COPY_ID,
            `Open the Recognition badge nomination review card for batch ${batchId}.`,
            {
                success: CHATGPT_PROMPT_COPIED,
                error: 'Could not copy the chat prompt. Try again.',
            }
        );

    return (
        <main className={pageClass}>
            <div className={contentClass}>
                <ReviewHeader issuer={batch?.issuerName} />

                {loading && (
                    <p
                        className={`${panelClass} flex items-center gap-2.5 p-5 text-sm text-grayscale-700`}
                        role="status"
                    >
                        <AppSpinner name="crescent" className="h-4 w-4" aria-hidden="true" />
                        Loading nominations…
                    </p>
                )}
                {(error || showSelectionError) && (
                    <div
                        className="flex items-start gap-2.5 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-700"
                        role="alert"
                    >
                        <AppIcon
                            icon={alertCircleOutline}
                            aria-hidden="true"
                            className="mt-0.5 h-5 w-5 shrink-0"
                        />
                        <div className="space-y-1">
                            {error && <p>{error}</p>}
                            {showSelectionError && (
                                <p>
                                    The selection changed. Refresh the card in your chat and open it
                                    again.
                                </p>
                            )}
                        </div>
                    </div>
                )}
                {notice && notice !== CHATGPT_PROMPT_COPIED && (
                    <p
                        className="flex items-start gap-2.5 rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm font-medium leading-relaxed text-emerald-900"
                        role="status"
                    >
                        <AppIcon
                            icon={checkmarkCircleOutline}
                            aria-hidden="true"
                            className="mt-0.5 h-5 w-5 shrink-0"
                        />
                        {notice}
                    </p>
                )}
                {!loading && !batch && (
                    <div className="flex flex-wrap items-center gap-3">
                        <button type="button" className={secondaryClass} onClick={reload}>
                            <AppIcon icon={refreshOutline} aria-hidden="true" className="h-4 w-4" />
                            Try again
                        </button>
                        {!cardChallenge && <RecognitionApprovalSettingsLinks />}
                    </div>
                )}
                {!loading && batch && (
                    <div className="grid gap-6 @min-[42rem]:grid-cols-[minmax(0,1fr)_minmax(15rem,0.54fr)]">
                        <section aria-labelledby="recognition-shortlist" className="min-w-0">
                            <h2
                                id="recognition-shortlist"
                                className="mb-3 text-lg font-semibold tracking-tight"
                            >
                                Nominations
                            </h2>
                            <ul aria-label="Badge nominations" className="space-y-3">
                                {displayNominations.map(item => (
                                    <ReviewNomination
                                        key={item.draftId}
                                        item={item}
                                        checked={selected.has(item.draftId)}
                                        fromChatGPT={Boolean(cardChallenge)}
                                        approving={approving}
                                        copyingDraftId={copyingId}
                                        onSelect={selectNomination}
                                        onCopy={copyClaim}
                                    />
                                ))}
                            </ul>
                        </section>

                        <aside
                            aria-labelledby="recognition-approval"
                            className="min-w-0 self-start @min-[42rem]:sticky @min-[42rem]:top-5"
                        >
                            <div className={`${panelClass} p-4 sm:p-5`}>
                                {connected ? (
                                    <div role="status" className="space-y-3">
                                        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-900">
                                            <AppIcon
                                                icon={checkmarkCircleOutline}
                                                aria-hidden="true"
                                                className="h-6 w-6"
                                            />
                                        </span>
                                        <h2
                                            id="recognition-approval"
                                            className="text-lg font-semibold leading-tight"
                                        >
                                            Connected to chat
                                        </h2>
                                        <p className="text-sm leading-relaxed text-grayscale-700">
                                            Return to your chat to approve the selected nominations.
                                        </p>
                                    </div>
                                ) : (
                                    <>
                                        <h2
                                            id="recognition-approval"
                                            className="text-lg font-semibold leading-tight"
                                        >
                                            {cardChallenge ? 'Confirm in LearnCard' : 'Approval'}
                                        </h2>
                                        <ul
                                            aria-label="Batch summary"
                                            className="my-4 space-y-2 border-y border-grayscale-100 py-3 text-sm text-grayscale-700"
                                        >
                                            {summary.map(({ count, label, color }) => (
                                                <li key={label} className={color}>
                                                    <span className="font-semibold tabular-nums">
                                                        {count}
                                                    </span>{' '}
                                                    {label}
                                                </li>
                                            ))}
                                        </ul>
                                        {showAction && (
                                            <>
                                                {selectionAvailable && (
                                                    <p className="mb-3 text-sm leading-relaxed text-grayscale-700">
                                                        {cardChallenge
                                                            ? 'Confirm your account here, then finish approving in your chat.'
                                                            : 'Recipients can claim their badges after you approve.'}
                                                    </p>
                                                )}
                                                <button
                                                    type="button"
                                                    className={`${actionClass} w-full`}
                                                    disabled={
                                                        approving ||
                                                        !selectionAvailable ||
                                                        chosen.length === 0
                                                    }
                                                    aria-busy={approving}
                                                    onClick={() =>
                                                        void (cardChallenge
                                                            ? connectCard()
                                                            : approve())
                                                    }
                                                >
                                                    {approving ? (
                                                        <AppSpinner
                                                            name="crescent"
                                                            className="h-4 w-4"
                                                            aria-hidden="true"
                                                        />
                                                    ) : (
                                                        <AppIcon
                                                            icon={
                                                                cardChallenge
                                                                    ? arrowForwardOutline
                                                                    : shieldCheckmarkOutline
                                                            }
                                                            className="h-4 w-4"
                                                            aria-hidden="true"
                                                        />
                                                    )}
                                                    {approving ? busyLabel : actionLabel}
                                                </button>
                                            </>
                                        )}
                                        <div className="mt-3 flex flex-col items-start gap-0.5">
                                            {!cardChallenge && pendingCount > 0 && (
                                                <button
                                                    type="button"
                                                    className={textActionClass}
                                                    disabled={Boolean(copyingId)}
                                                    onClick={copyChatGPTPrompt}
                                                >
                                                    {copyingId === CHATGPT_PROMPT_COPY_ID ? (
                                                        <AppSpinner
                                                            name="crescent"
                                                            className="h-4 w-4"
                                                            aria-hidden="true"
                                                        />
                                                    ) : (
                                                        <AppIcon
                                                            icon={copyOutline}
                                                            aria-hidden="true"
                                                            className="h-4 w-4"
                                                        />
                                                    )}
                                                    {copyingId === CHATGPT_PROMPT_COPY_ID
                                                        ? 'Copying…'
                                                        : 'Copy chat prompt'}
                                                </button>
                                            )}
                                            {notice === CHATGPT_PROMPT_COPIED && (
                                                <p
                                                    role="status"
                                                    className="px-2 text-sm font-medium text-emerald-900"
                                                >
                                                    {notice}
                                                </p>
                                            )}
                                            <button
                                                type="button"
                                                className={textActionClass}
                                                disabled={approving}
                                                onClick={reload}
                                            >
                                                <AppIcon
                                                    icon={refreshOutline}
                                                    aria-hidden="true"
                                                    className="h-4 w-4"
                                                />
                                                Refresh nominations
                                            </button>
                                        </div>
                                    </>
                                )}
                            </div>
                        </aside>
                    </div>
                )}
                {!cardChallenge && batch && (
                    <RecognitionScheduleApprovalSettings batchId={batchId} />
                )}
            </div>
        </main>
    );
};

const RecognitionBatchReviewPage = () => {
    const { batchId } = useParams<{ batchId: string }>();
    const { hash } = useLocation();
    const accountId = currentUserStore.useTracked.currentUser()?.uid;
    const switchedDid = switchedProfileStore.use.switchedDid();
    const networkUrl = networkStore.use.networkUrl();
    const params = new URLSearchParams(hash.slice(1));
    const suggested = (params.get('selected') ?? '').split(',').filter(Boolean);
    const cardChallenge = params.get('cardChallenge');
    const validCardRequest =
        cardChallenge === null ||
        (/^[0-9a-f]{64}$/.test(cardChallenge) &&
            suggested.length > 0 &&
            suggested.length <= RECOGNITION_BATCH_LIMIT &&
            new Set(suggested).size === suggested.length &&
            suggested.every(
                id => RecognitionDraftReceiptValidator.shape.draftId.safeParse(id).success
            ));

    return (
        <AppPage>
            <AppContent style={{ '--background': 'var(--color-grayscale-10)' }}>
                {batchId && /^[0-9a-f]{64}$/.test(batchId) && validCardRequest ? (
                    <ReviewBatch
                        key={JSON.stringify([batchId, accountId, switchedDid, networkUrl, hash])}
                        batchId={batchId}
                        suggested={suggested}
                        cardChallenge={cardChallenge ?? undefined}
                    />
                ) : (
                    <main className={pageClass}>
                        <div className={contentClass}>
                            <h1 className={headingClass}>This review link is unavailable.</h1>
                        </div>
                    </main>
                )}
            </AppContent>
        </AppPage>
    );
};

export default RecognitionBatchReviewPage;
