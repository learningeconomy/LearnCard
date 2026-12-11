import { useEffect, useEffectEvent, useState } from 'react';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';
import { useLocation, useParams } from 'react-router-dom';
import { currentUserStore, switchedProfileStore, useWallet } from 'learn-card-base';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import type { LCNClient } from '@learncard/network-brain-client';

type Batch = Awaited<ReturnType<LCNClient['recognition']['reviewBatch']['query']>>;
type Claim = Extract<Batch['nominations'][number], { status: 'approved' }>['claim'];

const actionClass =
    'rounded-[20px] bg-grayscale-900 px-4 py-3 font-medium text-white disabled:opacity-40';
const secondaryClass =
    'rounded-[20px] border border-grayscale-300 px-4 py-3 font-medium text-grayscale-900 hover:bg-grayscale-10 disabled:opacity-40';

const claimUrl = (claim: Claim): string => {
    const url = new URL('/claim/boost', window.location.origin);
    url.searchParams.set('boostUri', claim.boostUri);
    url.searchParams.set('challenge', claim.challenge);
    return url.href;
};

const ReviewBatch = ({ batchId, suggested }: { batchId: string; suggested: string[] }) => {
    const { initWallet } = useWallet();
    const [batch, setBatch] = useState<Batch>();
    const [selected, setSelected] = useState(() => new Set(suggested));
    const [loading, setLoading] = useState(true);
    const [approving, setApproving] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [revision, setRevision] = useState(0);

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

    const copy = async (claim: Claim) => {
        try {
            await navigator.clipboard.writeText(claimUrl(claim));
            setNotice('Claim link copied.');
        } catch {
            setNotice('Could not copy the claim link.');
        }
    };

    return (
        <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-8 font-poppins">
            <h1 className="text-xl font-semibold text-grayscale-900">Review badge nominations</h1>
            {loading && (
                <p className="flex items-center gap-2 text-sm text-grayscale-600" role="status">
                    <AppSpinner name="crescent" className="h-4 w-4" /> Loading nominations…
                </p>
            )}
            {error && (
                <p
                    className="rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700"
                    role="alert"
                >
                    {error}
                </p>
            )}
            {notice && (
                <p role="status" className="text-sm text-grayscale-600">
                    {notice}
                </p>
            )}
            {!loading && batch && (
                <>
                    {batch.issuerName && (
                        <p className="text-sm text-grayscale-600">For {batch.issuerName}</p>
                    )}
                    <ul className="flex flex-col gap-3">
                        {batch.nominations.map(item => (
                            <li
                                key={item.draftId}
                                className="rounded-xl border border-grayscale-200 bg-white p-4"
                            >
                                {item.status === 'pending' && (
                                    <>
                                        <label className="flex items-start gap-3 text-sm text-grayscale-900">
                                            <input
                                                type="checkbox"
                                                className="mt-1"
                                                checked={selected.has(item.draftId)}
                                                disabled={approving}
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
                                            <span>
                                                <strong>
                                                    {item.badgeName ?? 'Badge nomination'}
                                                </strong>
                                                <br />
                                                {item.recipientProfileId}
                                            </span>
                                        </label>
                                        {item.evidenceRefs.length > 0 && (
                                            <ul className="mt-3 space-y-1 break-all pl-7 text-sm text-grayscale-600">
                                                {item.evidenceRefs.map((ref, i) => (
                                                    <li key={i}>{ref}</li>
                                                ))}
                                            </ul>
                                        )}
                                    </>
                                )}
                                {item.status === 'approved' && (
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="text-sm text-grayscale-900">
                                            <strong>{item.badgeName ?? 'Badge nomination'}</strong>
                                            <p>{item.recipientProfileId}</p>
                                            <p className="font-medium text-emerald-700">Approved</p>
                                        </div>
                                        <button
                                            className={secondaryClass}
                                            type="button"
                                            onClick={() => void copy(item.claim)}
                                        >
                                            Copy claim link
                                        </button>
                                    </div>
                                )}
                                {item.status === 'unavailable' && (
                                    <p className="text-sm text-grayscale-600">
                                        This nomination is unavailable.
                                    </p>
                                )}
                            </li>
                        ))}
                    </ul>
                    <button
                        type="button"
                        className={actionClass}
                        disabled={approving || chosen.length === 0}
                        onClick={() => void approve()}
                    >
                        {approving ? (
                            <span className="inline-flex items-center gap-2">
                                <AppSpinner name="crescent" className="h-4 w-4" /> Approving…
                            </span>
                        ) : (
                            'Approve selected (' + chosen.length + ')'
                        )}
                    </button>
                </>
            )}
            {!loading && (
                <button
                    type="button"
                    className={secondaryClass}
                    disabled={approving}
                    onClick={reload}
                >
                    Refresh nominations
                </button>
            )}
        </main>
    );
};

const RecognitionBatchReviewPage = () => {
    const { batchId } = useParams<{ batchId: string }>();
    const { hash } = useLocation();
    const accountId = currentUserStore.useTracked.currentUser()?.uid;
    const switchedDid = switchedProfileStore.use.switchedDid();
    const networkUrl = networkStore.use.networkUrl();
    const suggested = (new URLSearchParams(hash.slice(1)).get('selected') ?? '').split(',');

    return (
        <AppPage>
            <AppContent style={{ '--background': '#fff' }}>
                {batchId && /^[0-9a-f]{64}$/.test(batchId) ? (
                    <ReviewBatch
                        key={JSON.stringify([batchId, accountId, switchedDid, networkUrl])}
                        batchId={batchId}
                        suggested={suggested}
                    />
                ) : (
                    <p className="p-4 text-grayscale-900">This review link is unavailable.</p>
                )}
            </AppContent>
        </AppPage>
    );
};

export default RecognitionBatchReviewPage;
