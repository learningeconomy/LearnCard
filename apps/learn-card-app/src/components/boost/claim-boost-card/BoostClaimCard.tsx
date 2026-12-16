import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router';
import { Capacitor } from '@capacitor/core';
import { getVCDisplayCardVariant } from '@learncard/react';
import { getLogger } from 'learn-card-base';
import { getClrLearnerProfile } from '../../clr-renderer/clrLearnerIdentity';
const log = getLogger('boost-claim-card');

import { useAppAlert } from 'learn-card-base/ui/overlays/useAppAlert';

import VCDisplayCardWrapper2 from 'learn-card-base/components/vcmodal/VCDisplayCardWrapper2';
import RenderMethodDisplay from '../../render-method/RenderMethodDisplay';

import { LoadingSpinner } from 'learn-card-base/components/loaders/LoadingSpinner';
import BoostFooterLayout from '../../accessibility/AccessibleBoostFooterLayout';
import AccessibleCredentialCard from '../../accessibility/AccessibleCredentialCard';
import BoostDetailsSideMenu from '../boostCMS/BoostPreview/BoostDetailsSideMenu';
import BoostDetailsSideBar from '../boostCMS/BoostPreview/BoostDetailsSideBar';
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
import { useIsLoggedIn } from 'learn-card-base/stores/currentUserStore';
import { useGetResolvedCredential, useToast, ToastTypeEnum } from 'learn-card-base';

import {
    CredentialCategoryEnum,
    useAcceptCredentialMutation,
    useModal,
    useWallet,
    ModalTypes,
    useDeviceTypeByWidth,
    boostPreviewStore,
} from 'learn-card-base';
import { LCNNotification, VC, VP, VerificationItem } from '@learncard/types';
import {
    isEndorsementCredential,
    getAchievementType,
    getDefaultCategoryForCredential,
    parseShareLinkParams,
    isClrCredential,
    getClrLinkedCredentials,
    getClrLinkedCredentialCounts,
    getCredentialName,
    unwrapBoostCredential,
} from 'learn-card-base/helpers/credentialHelpers';
import { getUserHandleFromDid } from 'learn-card-base/helpers/walletHelpers';
import ClrAchievementsSummaryBox from '../boostLinkedCredentials/ClrAchievementsSummaryBox';
import BoostLinkedCredentialsBox from '../boostLinkedCredentials/BoostLinkedCredentialsBox';
import { BoostCategoryOptionsEnum } from 'learn-card-base';
import ViewEndorsementRequest from '../../boost-endorsements/EndorsementRequestForm/ViewEndorsementRequest';
import { getSvgMustacheRenderMethod } from '@learncard/render-method-plugin';
import { BoostPreviewDisplayViewEnum } from 'learn-card-base/stores/boostPreviewStore';
import * as m from '../../../paraglide/messages.js';
import { useDuplicateCredentialGuard } from '../../credentials/duplicate-credential/useDuplicateCredentialGuard';
import type { DuplicateCredentialLookup } from '../../credentials/duplicate-credential/findDuplicateCredential';
import ClrTranscriptFullPage from '../../clr-transcript/surfaces/ClrTranscriptFullPage';
import {
    ClrTranscriptSurface,
    normalizeClrTranscriptDisplayModel,
} from 'learn-card-base/helpers/credentials/clr/renderer';
import { getSingleClrSubject } from 'learn-card-base/helpers/credentials/clr/selectors';
import {
    isClrChildEndorsementTargetId,
    type ClrChildEndorsementTarget,
} from '../../clr-renderer/clrChildEndorsementTarget';
import { setSharedClrChildEndorsement } from '../../clr-renderer/clrChildEndorsementSharing';
import {
    stageClrChildEndorsement,
    type StagedClrChildEndorsement,
} from './indexClrChildEndorsement';
import { AppPage } from 'learn-card-base/ui/chrome';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';

type BoostClaimCardProps = {
    credential: VC | VP;
    showFooter?: boolean;
    credentialUri?: string;
    showBoostFooter?: boolean;
    handleClaimBoostCredential?: () => boolean;
    isLoading?: boolean;
    acceptCredentialLoading?: boolean;
    acceptCredentialCompleted?: boolean;
    successCallback?: () => void;
    onDismiss?: () => void;
    onDismissEndorsement?: () => void;
    notification?: LCNNotification;
    duplicateLookup?: DuplicateCredentialLookup;
    hideEndorsementRequestCard?: boolean;
    lifecycleStatus?: 'active' | 'revoked' | 'suspended';
};

export const BoostClaimCard: React.FC<BoostClaimCardProps> = ({
    credential: _credential,
    showFooter = true,
    showBoostFooter = false,
    isLoading = false,
    acceptCredentialCompleted,
    credentialUri,
    successCallback,
    onDismiss,
    notification,
    onDismissEndorsement,
    duplicateLookup,
    hideEndorsementRequestCard,
    lifecycleStatus,
}) => {
    const navigate = useNavigate();
    const isLoggedIn = useIsLoggedIn();
    const { newModal, closeModal } = useModal();
    const { initWallet } = useWallet();
    const { isMobile } = useDeviceTypeByWidth();
    const [credential, setCredential] = useState(_credential);
    const [verificationResult, setVerificationResult] = useState<{
        credential: VC;
        items: VerificationItem[];
    }>();
    const currentVerification =
        verificationResult && verificationResult.credential === credential
            ? verificationResult
            : undefined;
    const vcVerifications = currentVerification?.items ?? [];
    const { data: resolvedCredential } = useGetResolvedCredential(credentialUri, !credential);

    const metadata = notification?.data?.metadata;
    const sharedUri = typeof metadata?.sharedUri === 'string' ? metadata.sharedUri : undefined;
    const { seed, pin, uri } = parseShareLinkParams(sharedUri ?? '');
    const rawRelationship = metadata?.relationship;
    const relationship =
        rawRelationship &&
        typeof rawRelationship === 'object' &&
        'label' in rawRelationship &&
        typeof rawRelationship.label === 'string' &&
        'type' in rawRelationship &&
        typeof rawRelationship.type === 'string'
            ? { label: rawRelationship.label, type: rawRelationship.type }
            : undefined;
    const credentialId =
        typeof metadata?.credentialId === 'string' ? metadata.credentialId : undefined;
    const claimedChildId = credential && getSingleClrSubject(credential)?.id;
    const [verifiedChild, setVerifiedChild] = useState<ClrChildEndorsementTarget | null>(null);
    const isChildEndorsement =
        isClrChildEndorsementTargetId(claimedChildId) ||
        isClrChildEndorsementTargetId(credentialId);

    useEffect(() => {
        if (resolvedCredential) {
            setCredential(resolvedCredential);
        }
    }, [resolvedCredential]);

    useEffect(() => {
        if (!credential) return;
        let cancelled = false;
        const verify = async () => {
            const wallet = await initWallet();
            const verifications = await wallet?.invoke?.verifyCredential(credential, {}, true);
            if (!cancelled) setVerificationResult({ credential, items: verifications });
        };

        verify();
        return () => {
            cancelled = true;
        };
    }, [credential]);

    const { track } = useAnalytics();
    const { capture, snapshotRef } = useProfileSnapshotCapture();
    const flowStartedAt = useRef(Date.now());
    const claimAttemptRef = useRef<FlowLifecycle | null>(null);
    const presentedCredentialKeyRef = useRef<string | null>(null);

    const [isFront, setIsFront] = useState(true);
    const [isClaimLoading, setIsClaimLoading] = useState(false);
    const [isClaimed, setIsClaimed] = useState(acceptCredentialCompleted);
    const [selectedImage, setSelectedImage] = useState<string | null>(null);
    const {
        mutate,
        isPending: acceptCredentialLoading,
        isSuccess: acceptCredentialSuccess,
    } = useAcceptCredentialMutation();
    const { addVCtoWallet } = useWallet();

    const [presentAlert, dismissAlert] = useAppAlert();
    const { presentToast } = useToast();
    const { isCheckingDuplicate, requestDuplicateResolution, duplicateCredentialPrompt } =
        useDuplicateCredentialGuard();

    const category = getDefaultCategoryForCredential(credential);
    const achievementType = getAchievementType(credential);
    const issuerId =
        typeof credential?.issuer === 'string' ? credential.issuer : credential?.issuer?.id;
    const partnerId = (() => {
        const profileId = getUserHandleFromDid(issuerId ?? '');
        if (profileId) return profileId;

        try {
            return issuerId ? new URL(issuerId).host || undefined : undefined;
        } catch {
            return undefined;
        }
    })();
    const renderMethod = getSvgMustacheRenderMethod(credential as VC);
    const selectedDisplayView = boostPreviewStore.useTracked.selectedDisplayView();
    const displayCredential = useMemo(
        () => unwrapBoostCredential(credential as VC) as VC,
        [credential]
    );

    const _isClr = isClrCredential(displayCredential);
    const clrModel = useMemo(
        () =>
            _isClr
                ? normalizeClrTranscriptDisplayModel(
                      displayCredential as unknown as Record<string, unknown>
                  )
                : null,
        [_isClr, displayCredential]
    );
    const linkedCredentialCount = _isClr ? getClrLinkedCredentialCounts(credential) : 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
    const clrAchievements: any[] =
        _isClr && Array.isArray(credential?.credentialSubject?.achievement)
            ? credential.credentialSubject.achievement
            : [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
    const clrAssociations: any[] =
        _isClr && Array.isArray(credential?.credentialSubject?.association)
            ? credential.credentialSubject.association
            : [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
    const clrDisplayType = (credential as any)?.display?.displayType;

    const customLinkedCredentialsComponent =
        linkedCredentialCount > 0 ? (
            <BoostLinkedCredentialsBox
                credential={credential as VC}
                categoryType={category as unknown as BoostCategoryOptionsEnum}
                linkedCredentialCount={linkedCredentialCount}
                linkedCredentials={getClrLinkedCredentials(credential)}
                displayType={clrDisplayType}
            />
        ) : clrAchievements.length > 0 ? (
            <ClrAchievementsSummaryBox
                achievements={clrAchievements}
                associations={clrAssociations}
            />
        ) : undefined;

    const _isEndorsement = isEndorsementCredential(credential) ?? false;

    const getClaimErrorCode = (e: unknown): string =>
        (e as { code?: string })?.code ??
        (e instanceof Error && e.name !== 'Error' ? e.name : 'unknown');

    // A credential that fails verification because it's revoked can't be claimed
    // (the backend rejects acceptCredential with "Credential has been revoked").
    const isRevoked = (verificationResult?.items ?? []).some(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
        (v: any) =>
            v?.status !== 'Success' &&
            /revoked/i.test(`${v?.message ?? ''} ${v?.details ?? ''} ${v?.check ?? ''}`)
    );

    const beginClaimAttempt = () => {
        const attempt = createFlowLifecycle();
        claimAttemptRef.current = attempt;

        track(AnalyticsEvents.CREDENTIAL_CLAIM_STARTED, {
            flow_id: attempt.id,
            entry_point: 'claim_modal',
            credential_type: achievementType,
            category,
            partner_id: partnerId,
            credential_count: 1,
        });

        return attempt;
    };

    const completeClaimAttempt = (
        eventName:
            | typeof AnalyticsEvents.CREDENTIAL_CLAIM_SUCCEEDED
            | typeof AnalyticsEvents.CREDENTIAL_CLAIM_FAILED
            | typeof AnalyticsEvents.CREDENTIAL_CLAIM_CANCELLED,
        extraProps?: { error_code?: string }
    ) => {
        const attempt = claimAttemptRef.current;
        if (!attempt || !attempt.terminate()) return;

        track(eventName, {
            flow_id: attempt.id,
            entry_point: 'claim_modal',
            credential_type: achievementType,
            category,
            partner_id: partnerId,
            credential_count: 1,
            duration_ms: attempt.durationMs(),
            ...extraProps,
        });

        claimAttemptRef.current = null;
    };

    useEffect(() => {
        const presentedKey = credential?.id ?? credentialUri ?? notification?.id ?? null;
        if (
            !credential ||
            isClaimed ||
            !presentedKey ||
            presentedCredentialKeyRef.current === presentedKey
        ) {
            return;
        }

        presentedCredentialKeyRef.current = presentedKey;
        track(AnalyticsEvents.CREDENTIAL_CLAIM_PRESENTED, {
            flow_id: newFlowId(),
            entry_point: 'claim_modal',
            credential_type: achievementType,
            category,
            partner_id: partnerId,
            credential_count: 1,
        });
    }, [
        credential,
        isClaimed,
        credentialUri,
        notification?.id,
        track,
        achievementType,
        category,
        partnerId,
    ]);

    const handleBoostCredential = async (visibility?: boolean) => {
        const wallet = await initWallet();
        const child = isChildEndorsement ? verifiedChild : null;
        if (
            isChildEndorsement &&
            (!child ||
                child.id !== claimedChildId ||
                child.id !== credentialId ||
                child.learnerDid !== (await getClrLearnerProfile(wallet).catch(() => undefined)))
        ) {
            presentToast(m['endorsement.child.unavailable'](), { type: ToastTypeEnum.Error });
            return;
        }

        if (isRevoked) {
            presentToast(m['claim.revokedToast'](), {
                duration: 4000,
                type: ToastTypeEnum.Error,
            });
            return;
        }

        if (!acceptCredentialLoading && !isClaimLoading && !isCheckingDuplicate && !isClaimed) {
            const duplicateResolution = _isEndorsement
                ? ({ action: 'save', isDuplicate: false } as const)
                : await requestDuplicateResolution(credential as VC, duplicateLookup);
            if (duplicateResolution.action === 'cancel') return;

            const tracksClaimAttempt = _isEndorsement || duplicateResolution.action === 'save';
            if (tracksClaimAttempt) {
                beginClaimAttempt();
                // LC-1853: freeze pre-mutation profile snapshot for accurate totalItemsAfter.
                capture();
            }
            const handleSaveFailure = (error: unknown) => {
                if (tracksClaimAttempt) {
                    completeClaimAttempt(AnalyticsEvents.CREDENTIAL_CLAIM_FAILED, {
                        error_code: getClaimErrorCode(error),
                    });
                }
                setIsClaimLoading(false);
                log.error('Unable to save credential', error);
                presentToast(m['toasts.claimOops'](), {
                    duration: 4000,
                    type: ToastTypeEnum.Error,
                });
            };
            setIsClaimLoading(true);
            let stagedEndorsement: StagedClrChildEndorsement | undefined;
            if (child) {
                try {
                    if (!credentialUri) throw new Error('Missing endorsement delivery URI');
                    stagedEndorsement = await stageClrChildEndorsement({
                        wallet,
                        deliveryUri: credentialUri,
                        endorsement: credential as VC,
                        targetId: child.id,
                        relationship,
                        sharedUri,
                    });
                } catch (error) {
                    handleSaveFailure(error);
                    return;
                }
            }
            try {
                mutate(
                    { uri: credentialUri, metadata: notification?.data?.metadata },
                    {
                        async onSuccess(accepted) {
                            try {
                                if (child && stagedEndorsement) {
                                    if (!accepted) throw new Error('Endorsement was not accepted');
                                    await stagedEndorsement.promote();
                                    if (visibility) {
                                        try {
                                            await setSharedClrChildEndorsement(
                                                wallet.invoke,
                                                child,
                                                stagedEndorsement.id,
                                                { endorsement: credential as VC, relationship }
                                            );
                                        } catch (error) {
                                            log.warn('clr.endorsement.publish-failed', error);
                                            presentToast(m['endorsement.child.publishFailed'](), {
                                                type: ToastTypeEnum.Error,
                                            });
                                        }
                                    }
                                } else if (_isEndorsement) {
                                    await wallet.invoke.storeEndorsement(credential as VC, {
                                        credentialId,
                                        relationship,
                                        sharedUri,
                                        visibility: visibility ? 'public' : 'private',
                                    });
                                } else if (duplicateResolution.action === 'save') {
                                    const addedToWallet = await addVCtoWallet({
                                        uri: credentialUri,
                                        boostUri: duplicateLookup?.boostUri,
                                    });
                                    if (!addedToWallet) {
                                        throw new Error('Credential was not added to LearnCard');
                                    }
                                }
                            } catch (error) {
                                handleSaveFailure(error);
                                return;
                            }

                            if (credential && tracksClaimAttempt) {
                                track(AnalyticsEvents.CLAIM_BOOST, {
                                    category: category,
                                    boostType: achievementType,
                                    method: 'Notification',
                                    msSinceMethodStarted: Date.now() - flowStartedAt.current,
                                });

                                const now = Date.now();
                                const sessionStart = Number(
                                    localStorage.getItem(SESSION_START_KEY) ?? now
                                );
                                const accountCreatedAt = Number(
                                    localStorage.getItem(ACCOUNT_CREATED_AT_KEY) ?? now
                                );
                                track(AnalyticsEvents.PROFILE_ITEM_ADDED, {
                                    method: ProfileBuildMethod.Notification,
                                    itemType: 'credential',
                                    itemCount: 1,
                                    totalItemsAfter: snapshotRef.current.credentialCount + 1,
                                    msSinceAccountCreated: now - accountCreatedAt,
                                    msSinceSessionStart: now - sessionStart,
                                });
                                completeClaimAttempt(AnalyticsEvents.CREDENTIAL_CLAIM_SUCCEEDED);
                            }

                            setIsClaimed(true);
                            presentToast(
                                duplicateResolution.action === 'skip'
                                    ? m['claim.duplicate.skippedToast']()
                                    : m['toasts.credentialClaimed'](),
                                {
                                    duration: 3000,
                                    type: ToastTypeEnum.Success,
                                }
                            );
                            setIsClaimLoading(false);

                            try {
                                await successCallback?.();

                                if (category === CredentialCategoryEnum.family) {
                                    navigate(
                                        `/families?boostUri=${credentialUri}&showPreview=true`,
                                        { replace: true }
                                    );
                                }

                                closeModal();
                            } catch (error) {
                                log.error('Unable to finish accepted credential flow', error);
                            }
                        },
                        onError(err) {
                            if (tracksClaimAttempt) {
                                completeClaimAttempt(AnalyticsEvents.CREDENTIAL_CLAIM_FAILED, {
                                    error_code: getClaimErrorCode(err),
                                });
                            }
                            setIsClaimLoading(false);
                            presentToast(
                                m['claim.failedToClaim']({
                                    message:
                                        err instanceof Error
                                            ? err.message
                                            : m['claim.pleaseTryAgain'](),
                                }),
                                { duration: 4000, type: ToastTypeEnum.Error }
                            );
                        },
                    }
                );
            } catch (err) {
                if (tracksClaimAttempt) {
                    completeClaimAttempt(AnalyticsEvents.CREDENTIAL_CLAIM_FAILED, {
                        error_code: getClaimErrorCode(err),
                    });
                }
                log.info('acceptCredential::error', err);
                presentAlert({
                    backdropDismiss: false,
                    cssClass: 'boost-confirmation-alert',
                    header: m['claim.errorWithMessage']({
                        message: err instanceof Error ? err.message : '',
                    }),
                    buttons: [
                        {
                            text: m['contacts.okay'](),
                            role: 'cancel',
                            handler: () => {
                                dismissAlert();
                            },
                        },
                    ],
                });
                setIsClaimLoading(false);
            }
        }
    };

    const handleImageClick = useCallback((url: string) => {
        setSelectedImage(url);
    }, []);

    const isID = credential?.display?.displayType === 'id' || false;
    const isFamily = category === CredentialCategoryEnum.family;
    const selectedCredential = credential;

    let claimStatusText;
    const disableClaimButton =
        acceptCredentialLoading || isClaimLoading || isCheckingDuplicate || isClaimed || isRevoked;

    if (!isClaimLoading && !isCheckingDuplicate && isLoggedIn && credential && isClaimed) {
        claimStatusText = m['contacts.claimed']();
        if (isFamily) claimStatusText = m['contacts.joined']();
    }
    if ((isClaimLoading || isCheckingDuplicate) && isLoggedIn) {
        claimStatusText = m['contacts.saving']();
        if (isFamily) claimStatusText = m['contacts.joining']();
    }

    if (!isClaimLoading && !isCheckingDuplicate && isLoggedIn && credential && !isClaimed) {
        claimStatusText = m['common.accept']();
        if (isFamily) claimStatusText = m['contacts.joinBoost']();
    }

    if (isRevoked) {
        claimStatusText = m['common.revoked']();
    }

    useEffect(() => {
        boostPreviewStore.set.updateSelectedDisplayView(
            renderMethod ? BoostPreviewDisplayViewEnum.Issuer : BoostPreviewDisplayViewEnum.Default
        );
    }, [credential?.id, renderMethod?.template]);

    useEffect(() => {
        if (!isFront) {
            setIsFront(!isFront);
            if (isMobile) {
                openDetailsSideModal();
            }
        }
    }, [isFront]);

    const isIssuerViewSelected =
        Boolean(renderMethod) && selectedDisplayView === BoostPreviewDisplayViewEnum.Issuer;
    const shouldUseHostCardPadding =
        !clrModel &&
        (!credential ||
            isIssuerViewSelected ||
            getVCDisplayCardVariant(displayCredential, category) !== 'ribbon');

    const credentialDisplay = clrModel ? (
        <ClrTranscriptFullPage
            model={clrModel}
            boost={displayCredential}
            certifiedWrapper={credential !== displayCredential ? credential : undefined}
            boostUri={credentialUri}
            options={{ viewer: 'student', surface: ClrTranscriptSurface.Full }}
        />
    ) : (
        <AccessibleCredentialCard
            label={getCredentialName(credential as VC) || m['claim.modal.credentialFallback']()}
        >
            <VCDisplayCardWrapper2
                credential={credential}
                hideNavButtons
                lifecycleStatus={lifecycleStatus}
                // isFrontOverride={isFront}
                setIsFrontOverride={setIsFront}
                onMediaClick={handleImageClick}
                customLinkedCredentialsComponent={customLinkedCredentialsComponent}
                bottomButton={
                    isID ? (
                        <button
                            type="button"
                            aria-busy={isClaimLoading}
                            onClick={e => {
                                e.stopPropagation();
                                handleBoostCredential();
                            }}
                            className="bg-teal-400 rounded-[30px] w-full p-[7px] font-poppins text-white text-[17px] font-[600] leading-[24px] tracking-[0.25px] mt-[10px] disabled:opacity-60"
                            disabled={disableClaimButton}
                        >
                            {claimStatusText}
                        </button>
                    ) : undefined
                }
                hideFrontFaceDetails={false}
                claimStatusText={claimStatusText}
                handleClaim={handleBoostCredential}
            />
        </AccessibleCredentialCard>
    );

    const openDetailsSideModal = () => {
        if (vcVerifications.length === 0) {
            return;
        }
        newModal(
            <BoostDetailsSideMenu
                credential={selectedCredential}
                // categoryType={categoryType}
                verificationItems={vcVerifications}
                verificationCredential={currentVerification?.credential}
                hideEndorsementRequestCard={hideEndorsementRequestCard}
                customLinkedCredentialsComponent={customLinkedCredentialsComponent}
                renderMethodCredential={credential as VC}
            />,
            {
                className: 'bg-transparent!',
                hideButton: true,
            },
            { desktop: ModalTypes.Right, mobile: ModalTypes.Right }
        );
    };

    if (_isEndorsement) {
        return (
            <ViewEndorsementRequest
                sharedLink={{ seed: seed ?? '', pin: pin ?? '', uri: uri ?? '', credentialId }}
                notification={notification}
                endorsementVC={credential}
                handleSaveEndorsement={handleBoostCredential}
                isClaimed={isClaimed}
                isLoading={isClaimLoading || isCheckingDuplicate}
                onVerifiedChildTarget={setVerifiedChild}
                onDismissEndorsement={
                    isChildEndorsement && onDismissEndorsement
                        ? () => {
                              onDismissEndorsement();
                              closeModal();
                          }
                        : undefined
                }
            />
        );
    }

    return (
        <AppPage className="flex items-center justify-center boost-cms-preview">
            <h1 className="sr-only">
                {getCredentialName(credential as VC) || m['claim.modal.credentialFallback']()}
            </h1>
            {duplicateCredentialPrompt}
            <BoostFooterLayout
                contentOwnsScroll
                footerProps={{
                    handleClose: () => {
                        completeClaimAttempt(AnalyticsEvents.CREDENTIAL_CLAIM_CANCELLED);
                        onDismiss?.();
                        closeModal();
                    },
                    handleDetails: isMobile ? () => openDetailsSideModal() : undefined,
                    handleClaim: handleBoostCredential,
                    claimBtnText: claimStatusText,
                    disableClaimButton,
                    isIdClaim: isID,
                    useFullCloseButton: !isMobile,
                }}
            >
                <div className="flex h-full w-full">
                    {(isClaimLoading || isCheckingDuplicate) && (
                        <div
                            role="status"
                            aria-live="polite"
                            className="absolute w-full h-full top-0 left-0 z-[10001] flex items-center justify-center flex-col boost-loading-wrapper"
                        >
                            <div className="w-[180px] h-full m-auto mt-[5px] flex items-center justify-center">
                                <LoadingSpinner size="xl" label="Loading credential" />
                            </div>
                        </div>
                    )}
                    <section className="flex flex-1 h-full overflow-y-auto items-start justify-center relative boost-cms-preview">
                        <section className="flex flex-col items-center justify-center w-full">
                            <section
                                className={`boost-preview-display w-full mt-[var(--ion-safe-area-top,0px)] max-h-full disable-scrollbars ${
                                    shouldUseHostCardPadding ? 'px-6' : ''
                                } ${Capacitor.isNativePlatform() ? 'pt-0' : 'pt-[30px]'}`}
                            >
                                {credential && !selectedImage && (
                                    <>
                                        {!clrModel && isIssuerViewSelected && renderMethod ? (
                                            <RenderMethodDisplay
                                                vc={displayCredential}
                                                renderMethod={renderMethod}
                                                fallback={credentialDisplay}
                                                className="w-full"
                                            />
                                        ) : (
                                            credentialDisplay
                                        )}
                                    </>
                                )}
                                {selectedImage && (
                                    <div className="fixed inset-0 bg-black/50  flex items-center justify-center z-50">
                                        <div className="relative max-w-full max-h-[80vh]">
                                            <img
                                                src={selectedImage}
                                                alt={m['claim.fullSizeAttachment']()}
                                                className="max-w-full max-h-[80vh] object-contain"
                                            />
                                        </div>
                                    </div>
                                )}
                                {!credential && isLoading && (
                                    <section className="flippy-wrapper-container">
                                        <section className="flex overflow-hidden flex-col items-center justify-between relative max-w-[400px] h-full max-h-[600px] min-h-[600px] p-7 w-full rounded-3xl shadow-3xl bg-white vc-display-card-full-container">
                                            <div className="w-full grow h-full flex items-center justify-center bg-white">
                                                <section className="loading-spinner-container flex flex-col items-center justify-center h-full w-full opacity-50 ">
                                                    <AppSpinner
                                                        role="status"
                                                        aria-label={m['common.loading']()}
                                                        color="dark"
                                                    />
                                                </section>
                                            </div>
                                        </section>
                                    </section>
                                )}
                            </section>
                        </section>
                    </section>
                    {!isMobile && (
                        <BoostDetailsSideBar
                            credential={selectedCredential}
                            // categoryType={categoryType}
                            verificationItems={vcVerifications}
                            verificationCredential={currentVerification?.credential}
                            hideEndorsementRequestCard={hideEndorsementRequestCard}
                            customLinkedCredentialsComponent={customLinkedCredentialsComponent}
                            renderMethodCredential={credential as VC}
                        />
                    )}
                </div>
            </BoostFooterLayout>
        </AppPage>
    );
};

export default BoostClaimCard;
