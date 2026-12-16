import React, { useEffect, useEffectEvent, useState } from 'react';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import { Link, useNavigate, useParams } from 'react-router';
import { RecognitionDraftReceiptValidator } from '@learncard/types';
import { currentUserStore, switchedProfileStore, useWallet } from 'learn-card-base';
import { networkStore } from 'learn-card-base/stores/NetworkStore';

import { m } from '../../paraglide/messages.js';

const Claim = ({ draftId }: { draftId: string }) => {
    const { initWallet } = useWallet();
    const navigate = useNavigate();
    const [status, setStatus] = useState<'loading' | 'unavailable' | 'error'>('loading');
    const [attempt, setAttempt] = useState(0);

    const openClaim = useEffectEvent(async (signal: AbortSignal) => {
        try {
            const wallet = await initWallet();
            if (signal.aborted) return;
            const claim = await wallet.invoke
                .getLCNClient()
                .recognition.getMyRecognitionClaim.query({ draftId }, { signal });
            if (signal.aborted) return;

            if (!claim) {
                setStatus('unavailable');
                return;
            }

            const params = new URLSearchParams({
                boostUri: claim.boostUri,
                challenge: claim.challenge,
            });
            void navigate(`/claim/boost?${params}`, { replace: true });
        } catch {
            if (!signal.aborted) setStatus('error');
        }
    });

    useEffect(() => {
        const controller = new AbortController();
        void openClaim(controller.signal);
        return () => controller.abort();
    }, [draftId, attempt]);

    if (status === 'loading') {
        return (
            <p role="status" className="flex items-center gap-2 text-sm text-grayscale-600">
                <span
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin rounded-full border-2 border-grayscale-200 border-t-grayscale-900"
                />
                {m['recognition.openingClaim']()}
            </p>
        );
    }

    if (status === 'error') {
        return (
            <>
                <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
                    {m['recognition.claimError']()}
                </p>
                <button
                    type="button"
                    className="w-fit rounded-[20px] bg-grayscale-900 px-4 py-3 text-sm font-medium text-white"
                    onClick={() => {
                        setStatus('loading');
                        setAttempt(previous => previous + 1);
                    }}
                >
                    {m['common.tryAgain']()}
                </button>
            </>
        );
    }

    return <p className="text-sm text-grayscale-600">{m['recognition.claimUnavailable']()}</p>;
};

const RecognitionClaimPage = () => {
    const { draftId } = useParams<{ draftId: string }>();
    const accountId = currentUserStore.useTracked.currentUser()?.uid;
    const switchedDid = switchedProfileStore.use.switchedDid();
    const networkUrl = networkStore.use.networkUrl();
    const id = RecognitionDraftReceiptValidator.shape.draftId.safeParse(draftId);

    return (
        <AppPage>
            <AppContent className="[--background:#fff]">
                <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-8 font-poppins">
                    <h1 className="text-xl font-semibold text-grayscale-900">
                        {m['recognition.claimBadge']()}
                    </h1>
                    {id.success ? (
                        <Claim
                            key={JSON.stringify([id.data, accountId, switchedDid, networkUrl])}
                            draftId={id.data}
                        />
                    ) : (
                        <p className="text-sm text-grayscale-600">
                            {m['recognition.claimUnavailable']()}
                        </p>
                    )}
                    <Link
                        to="/notifications"
                        className="w-fit text-sm font-medium text-grayscale-700 underline"
                    >
                        {m['recognition.backToNotifications']()}
                    </Link>
                </main>
            </AppContent>
        </AppPage>
    );
};

export default RecognitionClaimPage;
