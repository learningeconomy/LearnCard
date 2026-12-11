import React, { useState, useEffect, useEffectEvent, useRef } from 'react';
import { useNavigate } from 'react-router';
import { Capacitor } from '@capacitor/core';
import { getVCDisplayCardVariant } from '@learncard/react';
import { useQueryClient } from '@tanstack/react-query';
import moment from 'moment';
import { getLogger } from 'learn-card-base';
const log = getLogger('claim-boost');

// import MainHeader from '../../components/main-header/MainHeader';
import BoostFooterLayout from '../../components/accessibility/AccessibleBoostFooterLayout';
import AccessibleCredentialCard from '../../components/accessibility/AccessibleCredentialCard';
import VCDisplayCardWrapper2 from 'learn-card-base/components/vcmodal/VCDisplayCardWrapper2';
import RenderMethodDisplay from '../../components/render-method/RenderMethodDisplay';
import ClaimBoostLoggedOutPrompt from 'learn-card-base/components/boost/claimBoostLoggedOutPrompt/ClaimBoostLoggedOutPrompt';
import BoostDetailsSideMenu from '../../components/boost/boostCMS/BoostPreview/BoostDetailsSideMenu';
import BoostDetailsSideBar from '../../components/boost/boostCMS/BoostPreview/BoostDetailsSideBar';
import CredentialVerificationDisplay from 'learn-card-base/components/CredentialBadge/CredentialVerificationDisplay';

import {
    useWallet,
    usePathQuery,
    useIsLoggedIn,
    redirectStore,
    ProfilePicture,
    CredentialCategoryEnum,
    useGetCredentialWithEdits,
    useGetVCInfo,
    useDeviceTypeByWidth,
    useModal,
    ModalTypes,
    useToast,
    ToastTypeEnum,
    boostPreviewStore,
    connectionPromptKeys,
    currentUserStore,
    switchedProfileStore,
    invalidateCredentialIndexQueries,
} from 'learn-card-base';

import {
    useAnalytics,
    AnalyticsEvents,
    ProfileBuildMethod,
    useProfileSnapshotCapture,
    ACCOUNT_CREATED_AT_KEY,
    SESSION_START_KEY,
    createFlowLifecycle,
    newFlowId,
    type FlowLifecycle,
} from '@analytics';
import useCurrentUser from 'learn-card-base/hooks/useGetCurrentUser';
import useLCNGatedAction from '../../components/network-prompts/hooks/useLCNGatedAction';
import { useUploadVcFromText } from '../../hooks/useUploadVcFromText';
import { useClaimSuccessToast } from '../../feedback/useClaimSuccessToast';
import { useDuplicateCredentialGuard } from '../../components/credentials/duplicate-credential/useDuplicateCredentialGuard';
import {
    getClaimRequest,
    recoverClaim,
    type ClaimAttempt,
    type ClaimProgress,
} from './claimRecovery';
import { getSavedClaimRecord, saveClaimToCollection } from './claimCollection';

import { getEmojiFromDidString, getUserHandleFromDid } from 'learn-card-base/helpers/walletHelpers';
import { UnsignedVCValidator, VC, VCValidator, VerificationItem } from '@learncard/types';
import { networkStore } from 'learn-card-base/stores/NetworkStore';

import {
    getAchievementType,
    getCredentialName,
    getDefaultCategoryForCredential,
    unwrapBoostCredential,
} from 'learn-card-base/helpers/credentialHelpers';
import { getSvgMustacheRenderMethod } from '@learncard/render-method-plugin';
import { BoostPreviewDisplayViewEnum } from 'learn-card-base/stores/boostPreviewStore';
import * as m from '../../paraglide/messages.js';
import { AppPage } from 'learn-card-base/ui/chrome';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';
import { AppSkeletonText } from 'learn-card-base/ui/feedback/AppSkeletonText';
import { useAuthSettled } from '../../providers/useAuthSettled';

class ClaimContextChangedError extends Error {
    constructor() {
        super('Claim context changed');
        this.name = 'ClaimContextChangedError';
    }
}

const ClaimBoostBodyPreviewOverride: React.FC<{
    boostVC: VC;
    vc?: VC;
    authSettled: boolean;
}> = ({ boostVC, vc, authSettled }) => {
    const isLoggedIn = useIsLoggedIn();
    const currentUser = useCurrentUser();

    const { issuerName, issuerProfileImageElement } = useGetVCInfo(vc || boostVC || {}, undefined, {
        walletQueries: authSettled,
    });

    let issueDate = moment(boostVC?.issuanceDate).format('MMM DD, YYYY');
    if (vc) {
        issueDate = moment(vc?.issuanceDate).format('MMM DD, YYYY');
    }

    const issueDetails = (
        <div className="vc-issue-details mt-[10px] flex flex-col justify-center items-center text-center font-montserrat text-[14px] leading-[20px]">
            <span className="created-at text-grayscale-700">{issueDate}</span>
            <span className="issued-by text-grayscale-900 font-medium">
                {m['claim.by']()} <strong className="font-bold capitalize">{issuerName}</strong>
            </span>
        </div>
    );

    // Until sign-in settles we don't know whether to show the recipient (signed in) or the issuer
    // (signed out) here, so hold that spot instead of guessing and swapping it.
    if (!authSettled) {
        return (
            <>
                <AppSkeletonText animated className="h-[60px] w-[60px] rounded-full" />
                {issueDetails}
            </>
        );
    }

    if (isLoggedIn) {
        return (
            <>
                <h3 className="text-[25px] leading-[130%] text-grayscale-900 capitalize">
                    {currentUser?.name}
                </h3>
                <div className="relative">
                    <div className="vc-issuee-image h-[60px] w-[60px] rounded-full overflow-hidden">
                        <ProfilePicture
                            customImageClass="w-full h-full object-cover"
                            customContainerClass="flex items-center justify-center h-full text-white font-medium text-4xl"
                            customSize={500}
                        />
                    </div>
                    <div className="vc-issuer-image h-[30px] w-[30px] rounded-full overflow-hidden absolute bottom-[-12px] right-[-12px]">
                        {issuerProfileImageElement ? (
                            issuerProfileImageElement
                        ) : (
                            <div className="flex flex-row items-center justify-center h-full w-full overflow-hidden bg-grayscale-100 text-emerald-700 font-semibold text-xl">
                                {getEmojiFromDidString(issuerName)}
                            </div>
                        )}
                    </div>
                </div>
                <div className="vc-issue-details mt-[10px] flex flex-col gap-[13px] items-center font-montserrat text-[14px] leading-[20px]">
                    <div className="vc-issue-details mt-[10px] flex flex-col justify-center items-center text-center font-montserrat text-[14px] leading-[20px]">
                        <span className="created-at text-grayscale-700">{issueDate}</span>
                        <span className="issued-by text-grayscale-900 font-medium">
                            {m['claim.by']()}{' '}
                            <strong className="font-bold capitalize">{issuerName}</strong>
                        </span>
                    </div>
                    <CredentialVerificationDisplay
                        credential={boostVC}
                        showText
                        className="claim-boost-verification-status"
                    />
                </div>
            </>
        );
    }

    return (
        <>
            <div className="relative">
                <div className="vc-issuee-image h-[60px] w-[60px] rounded-full overflow-hidden">
                    {issuerProfileImageElement}
                </div>
            </div>
            {issueDetails}
        </>
    );
};

const ClaimBoost: React.FC<{
    uri?: string;
    claimChallenge?: string;
    dismissClaimModal?: () => void;
    vc?: VC | null;
}> = ({ uri, claimChallenge, dismissClaimModal = () => {}, vc }) => {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const query = usePathQuery();
    const isLoggedIn = useIsLoggedIn();
    // This page renders before sign-in settles (routing/authGate). The boost loads without a wallet;
    // claiming, verifying and the recipient's details wait for this.
    const authSettled = useAuthSettled();
    const { initWallet, addVCtoWallet, syncCredentialToContracts } = useWallet();
    const { track } = useAnalytics();
    const { capture, snapshotRef } = useProfileSnapshotCapture();
    const flowStartedAt = useRef(Date.now());
    const claimAttemptRef = useRef<FlowLifecycle | null>(null);
    const presentedClaimKeyRef = useRef<string | null>(null);
    const { newModal, closeModal } = useModal();
    const { isMobile } = useDeviceTypeByWidth();

    const { uploadVcFromTextAndAddToWallet } = useUploadVcFromText();
    const { gate } = useLCNGatedAction();

    const resolvePartnerId = (issuerId?: string) => {
        const profileId = getUserHandleFromDid(issuerId ?? '');
        if (profileId) return profileId;

        try {
            return issuerId ? new URL(issuerId).host || undefined : undefined;
        } catch {
            return undefined;
        }
    };

    const getClaimErrorCode = (e: unknown): string =>
        (e as { code?: string })?.code ??
        (e instanceof Error && e.name !== 'Error' ? e.name : 'unknown');

    const rawBoostUri = query.get('boostUri') || uri;
    const boostUri = rawBoostUri ? decodeURIComponent(rawBoostUri) : rawBoostUri;
    const challenge = query.get('challenge') || claimChallenge;
    const recognitionChallenge = challenge?.startsWith('recognition-v1.') ? challenge : undefined;
    const isRecognitionLink = Boolean(recognitionChallenge);
    const accountId = currentUserStore.useTracked.currentUser()?.uid;
    const switchedDid = switchedProfileStore.use.switchedDid();
    const networkUrl = networkStore.use.networkUrl();
    // Recognition previews resolve through the wallet, so they wait for sign-in to settle: before
    // that, isLoggedIn can't say whether to ask for sign-in or start the wallet (routing/authGate).
    const recognitionSignInRequired = Boolean(
        authSettled && recognitionChallenge && boostUri && !vc && !isLoggedIn
    );
    const recognitionPreviewKey =
        authSettled && recognitionChallenge && boostUri && !vc && isLoggedIn
            ? JSON.stringify([boostUri, recognitionChallenge, accountId, switchedDid, networkUrl])
            : undefined;

    const [legacyLoading, setLegacyLoading] = useState(false);
    const [isClaimLoading, setIsClaimLoading] = useState<boolean>(false);
    const [isClaimed, setIsClaimed] = useState<boolean>(false);
    const [legacyBoost, setLegacyBoost] = useState<VC | null>(null);
    const [recognitionPreview, setRecognitionPreview] = useState<{
        key: string;
        boost: VC | null;
    }>();
    const boost = recognitionChallenge
        ? recognitionPreviewKey === recognitionPreview?.key
            ? (recognitionPreview?.boost ?? null)
            : null
        : legacyBoost;
    const loading = recognitionChallenge
        ? !authSettled ||
          Boolean(recognitionPreviewKey && recognitionPreviewKey !== recognitionPreview?.key)
        : legacyLoading;
    const [isFront, setIsFront] = useState(true);
    const [verificationResult, setVerificationResult] = useState<{
        credential: VC;
        items: VerificationItem[];
    }>();
    const currentVerification =
        verificationResult && verificationResult.credential === boost
            ? verificationResult
            : undefined;
    const vcVerifications = currentVerification?.items ?? [];
    const { presentToast } = useToast();
    const presentClaimSuccessToast = useClaimSuccessToast();
    const { isCheckingDuplicate, requestDuplicateResolution, duplicateCredentialPrompt } =
        useDuplicateCredentialGuard();
    const [claimProgress, setClaimProgress] = useState<ClaimProgress>({ status: 'idle' });
    const claimSessionRef = useRef<{
        context: string;
        networkUrl: string;
        cloudUrl: string;
        collectionDid: string;
        storageKey: string;
        attempt: ClaimAttempt;
    } | null>(null);
    const claimBusyRef = useRef(false);
    const mountedRef = useRef(true);
    const verificationRequestRef = useRef(0);
    const statusRef = useRef<HTMLElement>(null);
    const claimTriggerRef = useRef<Element | null>(null);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    useEffect(() => {
        if (!['failed', 'pending', 'terminal', 'context-changed'].includes(claimProgress.status))
            return;
        const focused = document.activeElement;
        if (focused === document.body || focused === claimTriggerRef.current) {
            statusRef.current?.focus({ preventScroll: true });
        }
    }, [claimProgress]);

    const { credentialWithEdits } = useGetCredentialWithEdits(authSettled ? boost : null);

    const handleRedirectTo = () => {
        const redirectTo = `/claim/boost?boostUri=${encodeURIComponent(
            boostUri
        )}&challenge=${challenge}`;
        redirectStore.set.lcnRedirect(redirectTo);
        closeModal();
        handleCancel();
    };

    const verify = async (credential: VC, signal?: AbortSignal) => {
        const request = ++verificationRequestRef.current;
        const wallet = await initWallet();
        const verifications = await wallet?.invoke?.verifyCredential(credential, {}, true);

        if (mountedRef.current && !signal?.aborted && request === verificationRequestRef.current) {
            setVerificationResult({ credential, items: verifications });
        }
    };

    const getLegacyBoost = useEffectEvent(async () => {
        if (!boostUri) return;
        try {
            setLegacyLoading(true);

            const result = await fetch(
                `${networkStore.get.networkApiUrl()}/storage/resolve?uri=${encodeURIComponent(
                    boostUri
                )}${challenge ? `&challenge=${encodeURIComponent(challenge)}` : ''}`
            );

            if (result.status !== 200) throw new Error('Error resolving boost');

            const boostVC: VC = await result.json();

            // Verifying waits for sign-in to settle (the effect below), not this fetch.
            setLegacyBoost(boostVC);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
        } catch (error: any) {
            log.error(error);
        } finally {
            setLegacyLoading(false);
        }
    });

    const getRecognitionBoost = useEffectEvent(
        async (key: string, uri: string, challenge: string, signal: AbortSignal) => {
            try {
                const wallet = await initWallet();
                if (signal.aborted) return;

                const result = await wallet.invoke
                    .getLCNClient()
                    .storage.resolve.query({ uri, challenge }, { signal });
                if (signal.aborted) return;

                const signed = VCValidator.safeParse(result);
                // The Boost display accepts template fields before the recipient claims the signed badge.
                const boost = signed.success
                    ? signed.data
                    : (UnsignedVCValidator.parse(result) as VC);
                setRecognitionPreview({ key, boost });

                if (
                    signed.success &&
                    (!Array.isArray(signed.data.proof) || signed.data.proof.length > 0)
                ) {
                    void verify(signed.data, signal).catch(() =>
                        log.error('Could not verify recognition preview')
                    );
                }
            } catch {
                if (!signal.aborted) setRecognitionPreview({ key, boost: null });
            }
        }
    );

    const handleCancel = () => {
        if (claimBusyRef.current) return;
        const flow = claimAttemptRef.current;
        if (flow) {
            const claimCredential = boost ?? vc;
            const claimCategory = claimCredential
                ? getDefaultCategoryForCredential(claimCredential)
                : undefined;
            const claimType = claimCredential ? getAchievementType(claimCredential) : undefined;
            const issuerId =
                typeof claimCredential?.issuer === 'string'
                    ? claimCredential.issuer
                    : claimCredential?.issuer?.id;

            if (flow.terminate()) {
                track(AnalyticsEvents.CREDENTIAL_CLAIM_CANCELLED, {
                    flow_id: flow.id,
                    entry_point: 'claim_link',
                    credential_type: claimType,
                    category: claimCategory,
                    partner_id: resolvePartnerId(issuerId),
                    credential_count: 1,
                    duration_ms: flow.durationMs(),
                });
            }

            claimAttemptRef.current = null;
        }

        dismissClaimModal?.();
        navigate('/');
    };

    const beginClaimAttempt = (claimCredential?: VC) => {
        if (!claimCredential) return null;

        const attempt = createFlowLifecycle();
        const issuerId =
            typeof claimCredential.issuer === 'string'
                ? claimCredential.issuer
                : claimCredential.issuer?.id;

        claimAttemptRef.current = attempt;
        track(AnalyticsEvents.CREDENTIAL_CLAIM_STARTED, {
            flow_id: attempt.id,
            entry_point: 'claim_link',
            credential_type: getAchievementType(claimCredential),
            category: getDefaultCategoryForCredential(claimCredential),
            partner_id: resolvePartnerId(issuerId),
            credential_count: 1,
        });

        return attempt;
    };

    const completeClaimAttempt = (
        claimCredential: VC | undefined,
        eventName:
            | typeof AnalyticsEvents.CREDENTIAL_CLAIM_SUCCEEDED
            | typeof AnalyticsEvents.CREDENTIAL_CLAIM_FAILED,
        errorCode?: string
    ) => {
        const attempt = claimAttemptRef.current;
        if (!attempt || !claimCredential || !attempt.terminate()) return;

        const issuerId =
            typeof claimCredential.issuer === 'string'
                ? claimCredential.issuer
                : claimCredential.issuer?.id;

        track(eventName, {
            flow_id: attempt.id,
            entry_point: 'claim_link',
            credential_type: getAchievementType(claimCredential),
            category: getDefaultCategoryForCredential(claimCredential),
            partner_id: resolvePartnerId(issuerId),
            credential_count: 1,
            duration_ms: attempt.durationMs(),
            error_code: errorCode,
        });

        claimAttemptRef.current = null;
    };

    useEffect(() => {
        const claimCredential = boost ?? vc;
        const presentedKey = claimCredential?.id ?? boostUri ?? null;

        if (
            !claimCredential ||
            isClaimed ||
            !presentedKey ||
            presentedClaimKeyRef.current === presentedKey
        ) {
            return;
        }

        const issuerId =
            typeof claimCredential.issuer === 'string'
                ? claimCredential.issuer
                : claimCredential.issuer?.id;

        presentedClaimKeyRef.current = presentedKey;
        track(AnalyticsEvents.CREDENTIAL_CLAIM_PRESENTED, {
            // Intentionally uncorrelated with the `..._started` flow that may
            // follow — presented/started are counted as independent funnel
            // steps, so this id carries no join value.
            flow_id: newFlowId(),
            entry_point: 'claim_link',
            credential_type: getAchievementType(claimCredential),
            category: getDefaultCategoryForCredential(claimCredential),
            partner_id: resolvePartnerId(issuerId),
            credential_count: 1,
        });
    }, [boost, vc, isClaimed, boostUri, track]);

    const handleClaimBoost = async () => {
        // The footer and the card's Join button both land here: nothing runs while restoring.
        if (!authSettled) return;
        if (claimBusyRef.current || isClaimed || !boost || !boostUri || !challenge) return;
        if (claimProgress.status === 'terminal' || claimProgress.status === 'context-changed')
            return;
        claimBusyRef.current = true;
        claimTriggerRef.current = document.activeElement;
        setIsClaimLoading(true);

        try {
            if (!claimSessionRef.current) {
                const duplicateResolution = await requestDuplicateResolution(boost, { boostUri });
                if (!mountedRef.current || duplicateResolution.action === 'cancel') return;
                if (duplicateResolution.action === 'skip') {
                    setIsClaimed(true);
                    dismissClaimModal?.();
                    navigate('/', { replace: true });
                    presentToast(m['claim.duplicate.skippedToast'](), {
                        type: ToastTypeEnum.Success,
                        hasDismissButton: true,
                    });
                    return;
                }
                const { prompted } = await gate();
                if (!mountedRef.current || prompted) return;
            }
            if (!claimAttemptRef.current) {
                beginClaimAttempt(boost);
                capture();
            }

            const networkUrl = networkStore.get.networkUrl();
            const cloudUrl = networkStore.get.cloudUrl();
            const collectionDid = switchedProfileStore.get.switchedDid() ?? '';
            const assertSettings = () => {
                if (
                    !mountedRef.current ||
                    networkStore.get.networkUrl() !== networkUrl ||
                    networkStore.get.cloudUrl() !== cloudUrl ||
                    (switchedProfileStore.get.switchedDid() ?? '') !== collectionDid
                ) {
                    throw new ClaimContextChangedError();
                }
            };
            if (
                claimSessionRef.current &&
                (claimSessionRef.current.networkUrl !== networkUrl ||
                    claimSessionRef.current.cloudUrl !== cloudUrl ||
                    claimSessionRef.current.collectionDid !== collectionDid)
            ) {
                throw new ClaimContextChangedError();
            }
            const wallet = await initWallet();
            const did = wallet.id.did();
            const context = JSON.stringify([did, networkUrl, boostUri, challenge]);
            const assertActive = async () => {
                assertSettings();
                const currentWallet = await initWallet();
                assertSettings();
                if (currentWallet.id.did() !== did) throw new ClaimContextChangedError();
            };
            await assertActive();
            if (
                claimSessionRef.current &&
                (claimSessionRef.current.context !== context ||
                    claimSessionRef.current.cloudUrl !== cloudUrl ||
                    claimSessionRef.current.collectionDid !== collectionDid)
            ) {
                throw new ClaimContextChangedError();
            }
            if (!claimSessionRef.current) {
                const { key, requestId } = await getClaimRequest(context);
                await assertActive();
                claimSessionRef.current = {
                    context,
                    networkUrl,
                    cloudUrl,
                    collectionDid,
                    storageKey: key,
                    attempt: { requestId, saved: false, running: false, complete: false },
                };
            }
            const session = claimSessionRef.current;
            const completed = await recoverClaim(
                session.attempt,
                {
                    check: async () => {
                        await assertActive();
                        const result = await wallet.invoke.getClaimBoostWithLinkStatus(
                            boostUri,
                            challenge,
                            session.attempt.requestId
                        );
                        await assertActive();
                        return result;
                    },
                    claim: async () => {
                        await assertActive();
                        const credentialUri = await wallet.invoke.claimBoostWithLink(
                            boostUri,
                            challenge,
                            session.attempt.requestId
                        );
                        await assertActive();
                        return credentialUri;
                    },
                    save: async credentialUri => {
                        await assertActive();
                        await saveClaimToCollection(
                            wallet,
                            credentialUri,
                            boostUri,
                            async input => {
                                await assertActive();
                                return addVCtoWallet(input);
                            }
                        );
                        await assertActive();
                    },
                    refresh: async credentialUri => {
                        await assertActive();
                        const record = await getSavedClaimRecord(wallet, credentialUri);
                        await assertActive();
                        if (!session.attempt.synced) {
                            session.attempt.syncedContractTerms ??= new Set<string>();
                            await syncCredentialToContracts(
                                { record, category: record.category },
                                wallet,
                                session.attempt.syncedContractTerms
                            );
                            session.attempt.synced = true;
                        }
                        await assertActive();
                        // Mark all of this actor's cached counts/lists stale without fetching
                        // unrelated categories or cache-only entries with no query function.
                        await queryClient.invalidateQueries({
                            predicate: query =>
                                query.queryKey[1] === collectionDid &&
                                query.queryKey[3] === did &&
                                (query.queryKey[0] === 'useGetCredentialList' ||
                                    query.queryKey[0] === 'useGetCredentialCount'),
                            refetchType: 'none',
                        });
                        await assertActive();
                        await Promise.all([
                            queryClient.refetchQueries(
                                {
                                    type: 'active',
                                    predicate: query =>
                                        query.queryKey[1] === collectionDid &&
                                        query.queryKey[3] === did &&
                                        (query.queryKey[0] === 'useGetCredentialList' ||
                                            query.queryKey[0] === 'useGetCredentialCount') &&
                                        typeof query.options.queryFn === 'function' &&
                                        (!query.queryKey[2] ||
                                            query.queryKey[2] === record.category),
                                },
                                { throwOnError: true }
                            ),
                            queryClient.invalidateQueries(
                                { queryKey: connectionPromptKeys.pending(collectionDid) },
                                { throwOnError: true }
                            ),
                        ]);
                        // LC-2383: skills/IDs/useGetCredentials are sticky for 5 minutes, and the
                        // deferred save skipped useWallet's refresh. Counts were handled above;
                        // fire-and-forget so an unrelated index read can't fail the claim.
                        void invalidateCredentialIndexQueries(queryClient, collectionDid, {
                            includeCount: false,
                        });
                        await assertActive();
                    },
                },
                progress => {
                    if (!mountedRef.current) return;
                    setClaimProgress(progress);
                    if (progress.status === 'pending' || progress.status === 'terminal') {
                        const code =
                            progress.status === 'terminal'
                                ? `claim_link_${progress.reason}`
                                : 'claim_pending';
                        log.info('Claim link confirmation outcome', { code });
                        completeClaimAttempt(boost, AnalyticsEvents.CREDENTIAL_CLAIM_FAILED, code);
                    }
                },
                (stage, error) => {
                    log.warn('Claim link recovery failed', error, { stage });
                    // Pending already ended this activation; lifecycle termination is idempotent.
                    completeClaimAttempt(
                        boost,
                        AnalyticsEvents.CREDENTIAL_CLAIM_FAILED,
                        error instanceof ClaimContextChangedError
                            ? 'claim_context_changed'
                            : getClaimErrorCode(error)
                    );
                    if (mountedRef.current && error instanceof ClaimContextChangedError) {
                        setClaimProgress({ status: 'context-changed' });
                    }
                }
            );
            if (!completed || !mountedRef.current) return;
            completeClaimAttempt(boost, AnalyticsEvents.CREDENTIAL_CLAIM_SUCCEEDED);
            const category = getDefaultCategoryForCredential(boost);
            track(AnalyticsEvents.CLAIM_BOOST, {
                boostType: category,
                achievementType: getAchievementType(boost),
                method: 'Claim Modal',
                msSinceMethodStarted: Date.now() - flowStartedAt.current,
            });
            const now = Date.now();
            track(AnalyticsEvents.PROFILE_ITEM_ADDED, {
                method: ProfileBuildMethod.ClaimLink,
                itemType: 'credential',
                itemCount: 1,
                totalItemsAfter: snapshotRef.current.credentialCount + 1,
                msSinceAccountCreated:
                    now - Number(localStorage.getItem(ACCOUNT_CREATED_AT_KEY) ?? now),
                msSinceSessionStart: now - Number(localStorage.getItem(SESSION_START_KEY) ?? now),
            });
            setIsClaimed(true);
            try {
                await assertActive();
            } catch (error) {
                log.warn('Claim completed; navigation context could not be confirmed', error);
                if (mountedRef.current && error instanceof ClaimContextChangedError) {
                    setClaimProgress({ status: 'context-changed' });
                }
                return;
            }

            sessionStorage.removeItem(session.storageKey);
            dismissClaimModal?.();
            navigate(
                category === CredentialCategoryEnum.family
                    ? `/families?boostUri=${encodeURIComponent(session.attempt.credentialUri!)}&showPreview=true`
                    : '/',
                { replace: true }
            );
            presentClaimSuccessToast();
        } catch (error) {
            log.warn('Claim link activation failed', error);
            completeClaimAttempt(
                boost ?? vc ?? undefined,
                AnalyticsEvents.CREDENTIAL_CLAIM_FAILED,
                error instanceof ClaimContextChangedError
                    ? 'claim_context_changed'
                    : getClaimErrorCode(error)
            );
            if (mountedRef.current) {
                const saved = claimSessionRef.current?.attempt.saved ?? false;
                setClaimProgress(
                    error instanceof ClaimContextChangedError
                        ? { status: 'context-changed' }
                        : { status: 'failed', stage: saved ? 'refreshing' : 'checking', saved }
                );
            }
        } finally {
            claimBusyRef.current = false;
            if (mountedRef.current) setIsClaimLoading(false);
        }
    };

    const handleClaimRawCredential = async () => {
        if (isClaimed || isCheckingDuplicate || !vc) return;

        const duplicateResolution = await requestDuplicateResolution(vc);
        if (duplicateResolution.action === 'cancel') return;
        if (duplicateResolution.action === 'skip') {
            setIsClaimed(true);
            dismissClaimModal?.();
            navigate('/', { replace: true });
            presentToast(m['claim.duplicate.skippedToast'](), {
                type: ToastTypeEnum.Success,
                hasDismissButton: true,
            });
            return;
        }

        const { prompted } = await gate();
        if (prompted) return;

        try {
            beginClaimAttempt(vc);
            setIsClaimLoading(true);
            const result = await uploadVcFromTextAndAddToWallet(vc);
            if (!result?.success) throw new Error('Credential was not added to LearnCard');
            completeClaimAttempt(vc, AnalyticsEvents.CREDENTIAL_CLAIM_SUCCEEDED);

            setIsClaimed(true);
            setIsClaimLoading(false);
            dismissClaimModal?.();

            navigate('/', { replace: true });

            presentClaimSuccessToast();
        } catch (e) {
            completeClaimAttempt(vc, AnalyticsEvents.CREDENTIAL_CLAIM_FAILED, getClaimErrorCode(e));
            setIsClaimLoading(false);

            presentToast(m['toasts.credentialClaimFailed'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
        }
    };

    useEffect(() => {
        if (!isRecognitionLink) void getLegacyBoost();
    }, [isRecognitionLink]);

    useEffect(() => {
        if (!recognitionPreviewKey || !boostUri || !recognitionChallenge) return;

        const controller = new AbortController();
        void getRecognitionBoost(
            recognitionPreviewKey,
            boostUri,
            recognitionChallenge,
            controller.signal
        );
        return () => {
            controller.abort();
            setRecognitionPreview(undefined);
        };
    }, [recognitionPreviewKey, boostUri, recognitionChallenge]);

    useEffect(() => {
        // Verifying uses the signed-in wallet, so wait for it rather than racing its start-up.
        // Recognition previews verify themselves once their authenticated fetch returns.
        if (isRecognitionLink || !legacyBoost || !authSettled || !isLoggedIn) return;
        verify(legacyBoost).catch(error => log.error(error));
    }, [isRecognitionLink, legacyBoost, authSettled, isLoggedIn]);

    const _boost = credentialWithEdits ?? boost;

    const handleClaimBoostAction = async () => {
        if (isLoggedIn && !loading) {
            handleClaimBoost();
        }
        if (!isLoggedIn && !loading) {
            newModal(
                <ClaimBoostLoggedOutPrompt
                    handleCloseModal={closeModal}
                    handleRedirectTo={handleRedirectTo}
                />,
                {
                    hideButton: true,
                    // Ionic pages do not provide an intrinsic height for a centered surface.
                    sectionClassName: 'h-[600px]',
                },
                { desktop: ModalTypes.Center, mobile: ModalTypes.Center }
            );
        }
    };

    const credentialBodyOverride = (
        <ClaimBoostBodyPreviewOverride boostVC={_boost} vc={vc} authSettled={authSettled} />
    );

    let category = null;
    if (boost) category = getDefaultCategoryForCredential(boost);

    const isFamily = category === CredentialCategoryEnum.family;
    const renderMethodSource = (_boost ?? boost ?? vc) as VC | undefined;
    const renderMethod = renderMethodSource ? getSvgMustacheRenderMethod(renderMethodSource) : null;
    const selectedDisplayView = boostPreviewStore.useTracked.selectedDisplayView();
    const displayCredential = unwrapBoostCredential(renderMethodSource as VC) as VC;

    let actionButtonText = m['common.accept']();

    if (isCheckingDuplicate || isClaimLoading) {
        actionButtonText = m['common.loading']();
        if (isFamily) actionButtonText = m['contacts.joining']();
    } else if (isClaimed) {
        actionButtonText = m['claim.boost.accepted']();
        if (isFamily) actionButtonText = m['contacts.joined']();
    } else {
        actionButtonText = m['common.accept']();
        if (isFamily) actionButtonText = m['contacts.joinBoost']();
    }
    if (recognitionSignInRequired) actionButtonText = m['common.login']();
    let claimStatusMessage = '';
    if (!vc) {
        if (claimProgress.status === 'working') {
            const stages = {
                checking: m['claim.recovery.checking'](),
                claiming: m['claim.recovery.claiming'](),
                saving: m['claim.recovery.saving'](),
                refreshing: m['claim.recovery.refreshing'](),
            };
            actionButtonText = stages[claimProgress.stage];
            claimStatusMessage = actionButtonText;
        } else if (claimProgress.status === 'failed') {
            const failures = {
                checking: [m['claim.recovery.checkFailed'](), m['claim.recovery.tryAgain']()],
                claiming: [m['claim.recovery.claimUncertain'](), m['claim.recovery.check']()],
                saving: [m['claim.recovery.saveFailed'](), m['claim.recovery.save']()],
                refreshing: [m['claim.recovery.refreshFailed'](), m['claim.recovery.refresh']()],
            };
            [claimStatusMessage, actionButtonText] = failures[claimProgress.stage];
        } else if (claimProgress.status === 'pending') {
            claimStatusMessage = m['claim.recovery.pending']();
            actionButtonText = m['claim.recovery.check']();
        } else if (claimProgress.status === 'context-changed') {
            claimStatusMessage = isClaimed
                ? m['claim.recovery.savedToOriginalAccount']()
                : m['claim.recovery.contextChanged']();
        } else if (claimProgress.status === 'terminal') {
            const terminalMessages = {
                expired: m['claim.recovery.expired'](),
                exhausted: m['claim.recovery.exhausted'](),
                unavailable: m['claim.recovery.unavailable'](),
            };
            claimStatusMessage = terminalMessages[claimProgress.reason];
        }
    }

    useEffect(() => {
        boostPreviewStore.set.updateSelectedDisplayView(
            renderMethod ? BoostPreviewDisplayViewEnum.Issuer : BoostPreviewDisplayViewEnum.Default
        );
    }, [renderMethod?.template, renderMethodSource?.id]);

    const appearance = boost?.display;
    const wallpaperImage = appearance?.backgroundImage;
    const wallpaperBackgroundColor = appearance?.backgroundColor;
    const isWallpaperFaded = appearance?.fadeBackgroundImage;
    const isWallpaperTiled = appearance?.repeatBackgroundImage;

    let backgroundStyles = {
        backgroundPosition: 'center',
        backgroundAttachment: 'fixed',
        backgroundSize: 'cover',
        backgroundImage: `url(${wallpaperImage})`,
        backgroundRepeat: 'no-repeat',
    };

    if (isWallpaperFaded) {
        backgroundStyles = {
            ...backgroundStyles,
            backgroundImage: `linear-gradient(#353E6480, #353E6480), url(${wallpaperImage})`,
        };

        if (wallpaperBackgroundColor) {
            backgroundStyles = {
                ...backgroundStyles,
                backgroundImage: `linear-gradient(${wallpaperBackgroundColor}80, ${wallpaperBackgroundColor}80), url(${wallpaperImage})`,
            };
        }
    }

    if (isWallpaperTiled) {
        backgroundStyles = {
            ...backgroundStyles,
            backgroundRepeat: 'repeat',
            backgroundSize: 'auto',
        };
    }

    if (!isWallpaperFaded) {
        backgroundStyles.backgroundColor = wallpaperBackgroundColor;
    }

    const isIssuerViewSelected =
        Boolean(renderMethod) && selectedDisplayView === BoostPreviewDisplayViewEnum.Issuer;
    const shouldUseHostCardPadding =
        !renderMethodSource ||
        isIssuerViewSelected ||
        getVCDisplayCardVariant(displayCredential, category ?? undefined) !== 'ribbon';

    // Shared by the footer and the credential card's Join button.
    const claimDisabled =
        !authSettled ||
        loading ||
        isClaimLoading ||
        isCheckingDuplicate ||
        isClaimed ||
        (!vc &&
            ((!boost && !recognitionSignInRequired) ||
                claimProgress.status === 'terminal' ||
                claimProgress.status === 'context-changed'));

    const renderClaimCredentialDisplay = (credentialToDisplay: VC) => (
        <AccessibleCredentialCard
            label={getCredentialName(credentialToDisplay) || m['claim.modal.credentialFallback']()}
        >
            <VCDisplayCardWrapper2
                useCurrentUserName
                credential={credentialToDisplay}
                customBodyCardComponent={credentialBodyOverride}
                customFooterComponent={<div />}
                checkProof={false}
                // isFrontOverride={isFront}
                setIsFrontOverride={setIsFront}
                hideNavButtons
                hideFrontFaceDetails={false}
                claimStatusText={actionButtonText}
                handleClaim={handleClaimBoost}
                claimDisabled={claimDisabled}
                deferWalletQueries={!authSettled}
            />
        </AccessibleCredentialCard>
    );
    const boostCredentialWithId = boost
        ? ({ ...((_boost ?? boost) as VC), boostId: boostUri } as VC)
        : undefined;

    const openDetailsSideModal = () => {
        newModal(
            <BoostDetailsSideMenu
                credential={boostCredentialWithId as VC}
                categoryType={category}
                verificationItems={vcVerifications}
                verificationCredential={currentVerification?.credential}
                renderMethodCredential={renderMethodSource as VC}
            />,
            {
                className: 'bg-transparent!',
                hideButton: true,
            },
            { desktop: ModalTypes.Right, mobile: ModalTypes.Right }
        );
    };

    return (
        <AppPage className="claim-boost-a11y-surface">
            <h1 className="sr-only">
                {getCredentialName((renderMethodSource ?? {}) as VC) ||
                    m['claim.modal.credentialFallback']()}
            </h1>
            {duplicateCredentialPrompt}
            {/* <MainHeader
                showBackButton={false}
                customClassName="bg-white"
                customHeaderClass="main-header-branding-public-route"
            /> */}
            <BoostFooterLayout
                contentOwnsScroll
                footerProps={{
                    handleClose: isClaimLoading ? undefined : handleCancel,
                    handleDetails: isMobile ? () => openDetailsSideModal() : undefined,
                    handleClaim: vc ? handleClaimRawCredential : handleClaimBoostAction,
                    claimBtnText: actionButtonText,
                    disableClaimButton: claimDisabled,
                    useFullCloseButton: !isMobile,
                }}
            >
                <div className="flex h-full bg-grayscale-100">
                    <section
                        style={{
                            ...backgroundStyles,
                        }}
                        className="flex h-full overflow-y-scroll flex-1 items-start justify-center relative boost-cms-preview"
                    >
                        {/* <div
                        style={{
                            ...backgroundStyles,
                        }}
                        className="flex flex-col items-center justify-center px-2 overflow-x-auto h-full pt-[30px]"
                    > */}
                        <section
                            className={`w-full mt-[var(--ion-safe-area-top,0px)] overflow-y-auto max-h-full disable-scrollbars ${
                                shouldUseHostCardPadding ? 'px-6' : ''
                            } ${Capacitor.isNativePlatform() ? 'pt-0' : 'pt-[30px]'}`}
                        >
                            <div className="pb-4 vc-preview-modal-safe-area h-full w-full">
                                <section
                                    ref={statusRef}
                                    role="status"
                                    aria-live="polite"
                                    aria-atomic="true"
                                    tabIndex={-1}
                                    className={
                                        claimStatusMessage
                                            ? 'mb-5 p-4 bg-white border border-grayscale-200 rounded-2xl font-poppins text-sm text-grayscale-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500'
                                            : 'sr-only'
                                    }
                                >
                                    {claimStatusMessage}
                                </section>
                                {loading && (
                                    <section
                                        role="status"
                                        aria-live="polite"
                                        className="relative loading-spinner-container flex flex-col items-center justify-center h-full w-full"
                                    >
                                        <AppSpinner aria-hidden="true" color="black" />
                                        <p className="mt-2 font-bold text-lg">
                                            {m['common.loading']()}
                                        </p>
                                    </section>
                                )}
                                {recognitionSignInRequired && (
                                    <p className="text-center text-sm text-grayscale-600">
                                        {m['claim.didAuth.loginRequired']()}
                                    </p>
                                )}
                                {!loading && !boost && !vc && !recognitionSignInRequired && (
                                    <section className="h-full flex flex-col pt-[10px] px-[20px] text-center justify-center">
                                        <h1 className="text-center text-xl font-bold text-grayscale-800">
                                            {m['claim.notFound.title']()}
                                        </h1>
                                        <strong className="text-center font-medium text-grayscale-600">
                                            {m['claim.notFound.message']()}
                                        </strong>
                                    </section>
                                )}

                                {boost && !loading && !vc && (
                                    <div>
                                        {isIssuerViewSelected && renderMethod ? (
                                            <RenderMethodDisplay
                                                vc={displayCredential}
                                                renderMethod={renderMethod}
                                                fallback={
                                                    boostCredentialWithId
                                                        ? renderClaimCredentialDisplay(
                                                              boostCredentialWithId
                                                          )
                                                        : null
                                                }
                                                className="w-full"
                                            />
                                        ) : boostCredentialWithId ? (
                                            renderClaimCredentialDisplay(boostCredentialWithId)
                                        ) : null}
                                    </div>
                                )}

                                {vc && !loading && (
                                    <>
                                        {isIssuerViewSelected && renderMethod ? (
                                            <RenderMethodDisplay
                                                vc={displayCredential}
                                                renderMethod={renderMethod}
                                                fallback={renderClaimCredentialDisplay(vc)}
                                                className="w-full"
                                            />
                                        ) : (
                                            renderClaimCredentialDisplay(vc)
                                        )}
                                    </>
                                )}
                            </div>
                        </section>
                        {/* </div> */}
                    </section>

                    {!isMobile && (
                        <BoostDetailsSideBar
                            verificationItems={vcVerifications}
                            verificationCredential={currentVerification?.credential}
                            credential={boost}
                            categoryType={category}
                            renderMethodCredential={renderMethodSource as VC}
                        />
                    )}
                </div>
            </BoostFooterLayout>
        </AppPage>
    );
};

export default ClaimBoost;
