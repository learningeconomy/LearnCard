import { useEffect, useEffectEvent, useState } from 'react';
import { IonContent, IonIcon, IonPage, IonSpinner } from '@ionic/react';
import {
    alertCircleOutline,
    checkmarkCircleOutline,
    copyOutline,
    linkOutline,
    openOutline,
    refreshOutline,
    ribbonOutline,
} from 'ionicons/icons';
import { useLocation, useParams } from 'react-router-dom';
import { currentUserStore, switchedProfileStore, useWallet } from 'learn-card-base';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import type { LCNClient } from '@learncard/network-brain-client';
import { RECOGNITION_BATCH_LIMIT, RecognitionDraftReceiptValidator } from '@learncard/types';

type Batch = Awaited<ReturnType<LCNClient['recognition']['reviewBatch']['query']>>;
type Claim = Extract<Batch['nominations'][number], { status: 'approved' }>['claim'];

const actionClass =
    'inline-flex items-center justify-center gap-2 rounded-[20px] bg-grayscale-900 px-5 py-3 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2';
const secondaryClass =
    'inline-flex items-center justify-center gap-2 rounded-[20px] border border-grayscale-300 bg-white px-4 py-2 text-sm font-medium text-grayscale-700 transition-colors hover:bg-grayscale-10 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2';

const pageClass =
    'min-h-full bg-grayscale-10 px-4 py-6 font-poppins text-grayscale-900 sm:px-8 sm:py-10';
const contentClass = 'mx-auto flex w-full max-w-3xl flex-col gap-5';
const headingClass = 'text-2xl font-semibold leading-tight tracking-tight sm:text-3xl';
const nominationClass = 'rounded-[20px] border border-grayscale-200 bg-white p-4 sm:p-5';
const countClass = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium';

const claimUrl = (claim: Claim): string => {
    const url = new URL('/claim/boost', window.location.origin);
    url.searchParams.set('boostUri', claim.boostUri);
    url.searchParams.set('challenge', claim.challenge);
    return url.href;
};

const getEvidenceLink = (value: string): string | undefined => {
    try {
        const url = new URL(value);
        if (
            (url.protocol === 'https:' || url.protocol === 'http:') &&
            !url.username &&
            !url.password
        ) {
            return url.href;
        }
    } catch {
        return undefined;
    }
};

const EvidenceList = ({ refs }: { refs: string[] }) => (
    <div className="mt-4 border-t border-grayscale-100 pt-3 sm:ml-7">
        <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-grayscale-700">
            <IonIcon icon={linkOutline} aria-hidden="true" className="h-4 w-4" />
            Evidence
        </p>
        <ul className="space-y-1.5 text-sm leading-relaxed text-grayscale-600">
            {refs.map((ref, i) => {
                const href = getEvidenceLink(ref);
                return (
                    <li key={i} className="[overflow-wrap:anywhere]">
                        {href ? (
                            <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-sm font-medium text-grayscale-800 underline decoration-grayscale-400 underline-offset-2 transition-colors hover:text-grayscale-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                            >
                                {ref}
                                <IonIcon
                                    icon={openOutline}
                                    aria-hidden="true"
                                    className="ml-1 inline-block h-3 w-3"
                                />
                            </a>
                        ) : (
                            ref
                        )}
                    </li>
                );
            })}
        </ul>
    </div>
);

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
    const [copyingDraftId, setCopyingDraftId] = useState<string>();

    const load = useEffectEvent(async (signal: AbortSignal) => {
        try {
            const wallet = await initWallet();
            if (signal.aborted) return;
            const data = await wallet.invoke
                .getLCNClient()
                .recognition.reviewBatch.query({ batchId }, { signal });
            if (!signal.aborted) setBatch(data);
        } catch {
            if (!signal.aborted)
                setError('Could not load this batch. Check your account and try again.');
        } finally {
            if (!signal.aborted) setLoading(false);
        }
    });

    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal);
        return () => controller.abort();
    }, [batchId, revision]);

    const chosen = (batch?.nominations ?? []).flatMap(item =>
        item.status === 'pending' && selected.has(item.draftId)
            ? [{ draftId: item.draftId, reviewDigest: item.reviewDigest }]
            : []
    );
    const selectionAvailable = !cardChallenge || chosen.length === suggested.length;
    const pendingCount = batch?.nominations.filter(item => item.status === 'pending').length ?? 0;
    const approvedCount = batch?.nominations.filter(item => item.status === 'approved').length ?? 0;
    const unavailableCount = (batch?.nominations.length ?? 0) - pendingCount - approvedCount;
    const showSelectionError = !loading && Boolean(batch) && !selectionAvailable && !connected;
    const actionLabel = cardChallenge
        ? 'Connect to ChatGPT'
        : `Approve selected (${chosen.length})`;
    const busyLabel = cardChallenge ? 'Connecting…' : 'Approving…';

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
            setNotice('Connected. Return to ChatGPT to approve the selected nominations.');
        } catch {
            setError('Could not connect this card. Try again or reopen the review from ChatGPT.');
        } finally {
            setApproving(false);
        }
    };

    const copy = async (draftId: string, claim: Claim) => {
        if (copyingDraftId) return;
        setCopyingDraftId(draftId);
        setNotice('');
        setError('');
        try {
            await navigator.clipboard.writeText(claimUrl(claim));
            setNotice('Claim link copied.');
        } catch {
            setError('Could not copy the claim link.');
        } finally {
            setCopyingDraftId(undefined);
        }
    };

    return (
        <main className={pageClass}>
            <div className={contentClass}>
                <header className="flex items-start gap-4 border-b border-grayscale-200 pb-5 sm:items-center">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-grayscale-100 text-grayscale-900 sm:h-14 sm:w-14">
                        <IonIcon icon={ribbonOutline} aria-hidden="true" className="h-6 w-6" />
                    </div>
                    <div className="min-w-0">
                        <h1 className={headingClass}>Review badge nominations</h1>
                        {batch?.issuerName && (
                            <p className="mt-1 text-sm leading-relaxed text-grayscale-600 [overflow-wrap:anywhere]">
                                For{' '}
                                <span className="font-medium text-grayscale-800">
                                    {batch.issuerName}
                                </span>
                            </p>
                        )}
                    </div>
                </header>

                {loading && (
                    <p
                        className={`${nominationClass} flex items-center gap-2 text-sm text-grayscale-600`}
                        role="status"
                    >
                        <IonSpinner name="crescent" className="h-4 w-4" aria-hidden="true" />
                        Loading nominations…
                    </p>
                )}
                {(error || showSelectionError) && (
                    <div
                        className="flex items-start gap-2.5 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-700"
                        role="alert"
                    >
                        <IonIcon
                            icon={alertCircleOutline}
                            aria-hidden="true"
                            className="mt-0.5 h-5 w-5 shrink-0"
                        />
                        <div className="space-y-1">
                            {error && <p>{error}</p>}
                            {showSelectionError && (
                                <p>
                                    The selection changed. Refresh the card in ChatGPT and open it
                                    again.
                                </p>
                            )}
                        </div>
                    </div>
                )}
                {notice && (
                    <p
                        className="flex items-start gap-2.5 rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm font-medium leading-relaxed text-emerald-800"
                        role="status"
                    >
                        <IonIcon
                            icon={checkmarkCircleOutline}
                            aria-hidden="true"
                            className="mt-0.5 h-5 w-5 shrink-0"
                        />
                        {notice}
                    </p>
                )}
                {!loading && batch && (
                    <>
                        <ul
                            aria-label="Batch summary"
                            className="flex flex-wrap items-center gap-2"
                        >
                            <li className={`${countClass} bg-grayscale-100 text-grayscale-800`}>
                                <span className="font-semibold tabular-nums">{pendingCount}</span>{' '}
                                pending
                            </li>
                            {pendingCount > 0 && (
                                <li
                                    className={`${countClass} border border-grayscale-200 bg-white text-grayscale-700`}
                                >
                                    <span className="font-semibold tabular-nums">
                                        {chosen.length}
                                    </span>{' '}
                                    selected
                                </li>
                            )}
                            {approvedCount > 0 && (
                                <li className={`${countClass} bg-emerald-50 text-emerald-800`}>
                                    <span className="font-semibold tabular-nums">
                                        {approvedCount}
                                    </span>{' '}
                                    approved
                                </li>
                            )}
                            {unavailableCount > 0 && (
                                <li className={`${countClass} bg-amber-50 text-amber-900`}>
                                    <span className="font-semibold tabular-nums">
                                        {unavailableCount}
                                    </span>{' '}
                                    unavailable
                                </li>
                            )}
                        </ul>
                        <ul aria-label="Badge nominations" className="flex flex-col gap-3">
                            {batch.nominations.map(item => (
                                <li
                                    key={item.draftId}
                                    className={`${nominationClass} ${item.status === 'pending' && selected.has(item.draftId) ? 'ring-1 ring-grayscale-300' : ''}`}
                                >
                                    {item.status === 'pending' && (
                                        <>
                                            <label className="flex items-start gap-3">
                                                <input
                                                    type="checkbox"
                                                    className="mt-1 h-4 w-4 shrink-0 accent-grayscale-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed"
                                                    checked={selected.has(item.draftId)}
                                                    disabled={approving || Boolean(cardChallenge)}
                                                    onChange={event => {
                                                        const checked = event.currentTarget.checked;
                                                        setSelected(current => {
                                                            const next = new Set(current);
                                                            if (checked) next.add(item.draftId);
                                                            else next.delete(item.draftId);
                                                            return next;
                                                        });
                                                    }}
                                                />
                                                <span className="flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere]">
                                                    <strong className="font-semibold text-grayscale-900">
                                                        {item.badgeName ?? 'Badge nomination'}
                                                    </strong>
                                                    <span className="text-sm text-grayscale-600">
                                                        {item.recipientProfileId}
                                                    </span>
                                                </span>
                                            </label>
                                            {item.evidenceRefs.length > 0 && (
                                                <EvidenceList refs={item.evidenceRefs} />
                                            )}
                                        </>
                                    )}
                                    {item.status === 'approved' && (
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div className="min-w-0 [overflow-wrap:anywhere]">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <strong className="font-semibold text-grayscale-900">
                                                        {item.badgeName ?? 'Badge nomination'}
                                                    </strong>
                                                    <span
                                                        className={`${countClass} bg-emerald-50 text-emerald-800`}
                                                    >
                                                        <IonIcon
                                                            icon={checkmarkCircleOutline}
                                                            aria-hidden="true"
                                                            className="h-4 w-4"
                                                        />
                                                        Approved
                                                    </span>
                                                </div>
                                                <p className="mt-1 text-sm text-grayscale-600">
                                                    {item.recipientProfileId}
                                                </p>
                                            </div>
                                            {!cardChallenge && (
                                                <button
                                                    className={secondaryClass}
                                                    type="button"
                                                    disabled={Boolean(copyingDraftId)}
                                                    onClick={() =>
                                                        void copy(item.draftId, item.claim)
                                                    }
                                                >
                                                    {copyingDraftId === item.draftId ? (
                                                        <IonSpinner
                                                            name="crescent"
                                                            className="h-4 w-4"
                                                            aria-hidden="true"
                                                        />
                                                    ) : (
                                                        <IonIcon
                                                            icon={copyOutline}
                                                            className="h-4 w-4"
                                                            aria-hidden="true"
                                                        />
                                                    )}
                                                    {copyingDraftId === item.draftId
                                                        ? 'Copying…'
                                                        : 'Copy claim link'}
                                                </button>
                                            )}
                                        </div>
                                    )}
                                    {item.status === 'unavailable' && (
                                        <p className="flex items-center gap-2 text-sm text-grayscale-600">
                                            <IonIcon
                                                icon={alertCircleOutline}
                                                aria-hidden="true"
                                                className="h-4 w-4 shrink-0"
                                            />
                                            This nomination is unavailable.
                                        </p>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </>
                )}
                {!loading && !connected && (
                    <div className="flex flex-col gap-3 border-t border-grayscale-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
                        {batch && (cardChallenge || pendingCount > 0) && (
                            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-3">
                                <button
                                    type="button"
                                    className={`${actionClass} w-full shrink-0 sm:w-auto`}
                                    disabled={
                                        approving || !selectionAvailable || chosen.length === 0
                                    }
                                    aria-busy={approving}
                                    onClick={() => void (cardChallenge ? connectCard() : approve())}
                                >
                                    {approving && (
                                        <IonSpinner
                                            name="crescent"
                                            className="h-4 w-4"
                                            aria-hidden="true"
                                        />
                                    )}
                                    {approving ? busyLabel : actionLabel}
                                </button>
                                {cardChallenge && selectionAvailable && (
                                    <p className="text-sm leading-relaxed text-grayscale-600">
                                        You’ll finish approving these nominations in ChatGPT.
                                    </p>
                                )}
                            </div>
                        )}
                        <button
                            type="button"
                            className={`${secondaryClass} self-start sm:ml-auto sm:self-auto`}
                            disabled={approving}
                            onClick={reload}
                        >
                            <IonIcon icon={refreshOutline} aria-hidden="true" className="h-4 w-4" />
                            Refresh nominations
                        </button>
                    </div>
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
        <IonPage>
            <IonContent className="[--background:var(--color-grayscale-10)]">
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
            </IonContent>
        </IonPage>
    );
};

export default RecognitionBatchReviewPage;
