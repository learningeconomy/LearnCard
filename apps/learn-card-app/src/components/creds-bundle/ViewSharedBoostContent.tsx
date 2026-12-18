import React, { useMemo, useState, useEffect } from 'react';
import queryString from 'query-string';
import { useLocation, useNavigate } from 'react-router';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { getVCDisplayCardVariant } from '@learncard/react';
import BoostFooterLayout from '../accessibility/AccessibleBoostFooterLayout';
import { useAppAlert } from 'learn-card-base/ui/overlays/useAppAlert';
import { useAppOverlayModal } from 'learn-card-base/ui/overlays/useAppOverlayModal';
import SharedBoostVerificationBlock, {
    SharedBoostVerificationBlockViewMode,
} from './SharedBoostVerificationBlock';
import SharedBoostVerificationSummary from './SharedBoostVerificationSummary';
import VerificationsBox from '../../pages/ids/view-id/IdDetails/VerificationsBox';

import { LoadingSpinner } from 'learn-card-base/components/loaders/LoadingSpinner';
import MainHeader from '../main-header/MainHeader';
import EndorsementRequestModal from '../boost-endorsements/EndorsementRequestModal/EndorsementRequestModal';
import HeaderBranding from 'learn-card-base/components/headerBranding/HeaderBranding';
import VCDisplayCardWrapper2 from 'learn-card-base/components/vcmodal/VCDisplayCardWrapper2';
import ClrTranscriptFullPage from '../clr-transcript/surfaces/ClrTranscriptFullPage';

import { VC, VerificationItem, VP } from '@learncard/types';
import {
    getDefaultCategoryForCredential,
    getEndorsementTargetId,
    getEndorsementsFromPresentations,
    isClrCredential,
    unwrapBoostCredential,
} from 'learn-card-base/helpers/credentialHelpers';
import {
    ClrTranscriptSurface,
    normalizeClrTranscriptDisplayModel,
} from 'learn-card-base/helpers/credentials/clr/renderer';
import { BrandingEnum, useGetCredentialWithEdits, useIsLoggedIn } from 'learn-card-base';
import { getBespokeLearnCard } from 'learn-card-base/helpers/walletHelpers';
import { applyLifecycleStatusToVerifications } from 'learn-card-base/helpers/lifecycleVerification.helpers';
import { prettifyVerificationItems } from 'learn-card-base/helpers/verificationPrettifier';
import {
    getSharedBoostVerificationStatus,
    isMissingBoostAssociation,
} from '../../helpers/boostAssociationVerification';
import {
    deriveLifecycleStatus,
    CredentialLifecycleStatus,
} from '../../hooks/deriveLifecycleStatus';
import endorsementsRequestStore from '../../stores/endorsementsRequestStore';
import EndorsementDraftRequestSuccess from '../boost-endorsements/EndorsementRequestForm/EndorsementDraftRequestSuccess';
import { getAppBaseUrl } from '../../config/bootstrapTenantConfig';
import { createEndorsementShareLinkInfo } from '../boost-endorsements/EndorsementRequestForm/endorsement-request.helpers';
import { verifyClrChildInvitation } from '../boost-endorsements/EndorsementRequestForm/clrChildInvitation';
import { isClrChildEndorsementTargetId } from '../clr-renderer/clrChildEndorsementTarget';
import type { ClrEndorsementView } from '../clr-renderer/ClrChildEndorsements';
import { createClrEndorsementBatchLookup } from '../clr-renderer/clrChildEndorsementSharing';
import { getSingleClrSubject } from 'learn-card-base/helpers/credentials/clr/selectors';
import * as m from '../../paraglide/messages.js';

const websiteLink = `${getAppBaseUrl()}/login`;

import { getLogger } from 'learn-card-base';
import { AppContent, AppHeader, AppPage, AppToolbar } from 'learn-card-base/ui/chrome';
const log = getLogger('view-shared-boost');
const EndorsementFullView = React.lazy(
    () => import('../boost-endorsements/EndorsementsList/EndorsementFullView')
);

const ViewSharedBoost: React.FC<{
    showEndorsementRequest?: boolean;
    showDraftSuccess?: boolean;
}> = ({ showEndorsementRequest, showDraftSuccess }) => {
    const navigate = useNavigate();
    const location = useLocation();
    const isLoggedIn = useIsLoggedIn();
    const { uri: _uri, seed: _seed, pin: _pin } = queryString.parse(location.search);
    const [isFront, setIsFront] = useState(true);
    const [verification, setVerification] = useState<{
        credential: VC;
        items: VerificationItem[];
        lifecycleStatus: CredentialLifecycleStatus;
    }>();
    const [tryRefetch, setTryRefetch] = useState(false);
    const [loading, setLoading] = useState<boolean>(true);

    // endorsements data
    const [shareLinkInfo, setShareLinkInfo] = useState<string>('');
    const [existingEndorsements, setExistingEndorsements] = useState<VC[] | null>(null);
    const [endorsementTargetCredential, setEndorsementTargetCredential] = useState<VC>();
    const [childLearnerDid, setChildLearnerDid] = useState<string>();
    const [childParentTitle, setChildParentTitle] = useState<string>();

    const draftEndorsementRequest = endorsementsRequestStore.useTracked.endorsementRequest();
    const draftEndorseRequestVC = endorsementsRequestStore.useTracked.credentialInfo();

    const credentialInfo =
        showEndorsementRequest || showDraftSuccess ? draftEndorseRequestVC : undefined;
    const uri = credentialInfo?.uri || _uri;
    const seed = credentialInfo?.seed || _seed;
    const pin = credentialInfo?.pin || _pin;
    const endorsementCredentialId = credentialInfo?.credentialId;

    const [presentAlert] = useAppAlert();

    const [boost, setBoost] = useState<VC>();
    const [category, setCategory] = useState<string>('');
    const verificationCredential = verification?.credential;
    const lifecycleStatus = verification?.lifecycleStatus ?? 'active';
    const verificationItems = useMemo(
        () => applyLifecycleStatusToVerifications(verification?.items ?? [], lifecycleStatus),
        [verification, lifecycleStatus]
    );
    const hasMissingAssociation = verificationItems.some(item =>
        isMissingBoostAssociation(item, verificationCredential)
    );
    const verificationStatus = getSharedBoostVerificationStatus(
        verificationItems,
        verificationCredential
    );

    const { credentialWithEdits } = useGetCredentialWithEdits(boost);
    const signedCredential = boost;
    const sharedCredential = signedCredential?.type?.includes('ClrCredential')
        ? signedCredential
        : ((Array.isArray(credentialWithEdits) ? credentialWithEdits[0] : credentialWithEdits) ??
          boost);
    const isSharedClrCredential = sharedCredential
        ? isClrCredential(sharedCredential as VC)
        : false;
    const clrModel = useMemo(
        () =>
            isSharedClrCredential && sharedCredential
                ? normalizeClrTranscriptDisplayModel(
                      sharedCredential as unknown as Record<string, unknown>
                  )
                : null,
        [sharedCredential, isSharedClrCredential]
    );
    const endorsementView = useMemo<ClrEndorsementView | undefined>(
        () =>
            typeof uri === 'string' && typeof seed === 'string' && typeof pin === 'string'
                ? {
                      kind: 'shared',
                      access: {
                          share: { kind: 'legacy', id: uri },
                          linkSecret: `${seed}${pin}`,
                          getBatches: clrModel
                              ? createClrEndorsementBatchLookup([clrModel.canonical])
                              : undefined,
                      },
                  }
                : undefined,
        [uri, seed, pin, clrModel]
    );
    const wholeClrEndorsements = isSharedClrCredential
        ? (existingEndorsements ?? []).filter(
              endorsement => !isClrChildEndorsementTargetId(getSingleClrSubject(endorsement)?.id)
          )
        : [];

    // Get credential from ceramic
    const fetchCredential = async (uri: string, signal: AbortSignal) => {
        setLoading(true);
        const _seed = `${seed}${pin}`;

        try {
            const wallet = await getBespokeLearnCard(_seed);

            const presentation = (await wallet.read.get(uri)) as VP | undefined;
            const credentials = presentation?.verifiableCredential;
            const credentialToVerify = Array.isArray(credentials) ? credentials[0] : credentials;
            if (!credentialToVerify) throw new Error('The presentation has no credential');
            if (signal.aborted) return;
            const results = await wallet.invoke.verifyCredential(credentialToVerify, {}, true);
            const items = prettifyVerificationItems(results ?? []);

            // Derive revoked/suspended lifecycle status from a raw verification check
            // (prettify=false) using the same bespoke wallet, so the shared card can reflect
            // it. Fail-open to 'active' so a check error never renders a valid credential as
            // revoked.
            let lifecycleStatus: CredentialLifecycleStatus = 'active';
            try {
                const rawCheck = await wallet.invoke.verifyCredential(credentialToVerify, {});
                lifecycleStatus = deriveLifecycleStatus(rawCheck);
            } catch {
                // Keep the default lifecycle if the status could not be determined.
            }

            if (signal.aborted) return;
            if (showEndorsementRequest || showDraftSuccess) {
                const markedChild =
                    isClrChildEndorsementTargetId(endorsementCredentialId) ||
                    Boolean(
                        (presentation as (VP & { lcClrChildTarget?: unknown }) | undefined)
                            ?.lcClrChildTarget
                    );
                let targetId: string;
                if (markedChild) {
                    const child = presentation
                        ? await verifyClrChildInvitation(
                              wallet,
                              presentation,
                              endorsementCredentialId
                          )
                        : undefined;
                    if (signal.aborted) return;
                    if (!child) throw new Error('Invalid child endorsement invitation');
                    targetId = child.id;
                    setChildLearnerDid(child.learnerDid);
                    setChildParentTitle(child.parentTitle);
                } else {
                    targetId = await getEndorsementTargetId(credentialToVerify);
                    if (signal.aborted) return;
                    if (endorsementCredentialId && endorsementCredentialId !== targetId) {
                        throw new Error(
                            'The endorsement request does not match the shared credential'
                        );
                    }
                }

                const credentialInfo = {
                    uri: String(uri),
                    seed: String(seed),
                    pin: String(pin),
                    credentialId: targetId,
                };

                setEndorsementTargetCredential({ id: targetId } as VC);
                setShareLinkInfo(createEndorsementShareLinkInfo(credentialInfo));
                endorsementsRequestStore.set.credentialInfo(credentialInfo);
            }

            const endorsements = getEndorsementsFromPresentations(
                Array.isArray(credentials) ? credentials : []
            );
            const unwrappedVc = unwrapBoostCredential(credentialToVerify) as VC;
            const category = getDefaultCategoryForCredential(unwrappedVc);

            setVerification({ credential: credentialToVerify, items, lifecycleStatus });
            setBoost(unwrappedVc);
            setCategory(category);
            setExistingEndorsements(endorsements);
            setLoading(false);
        } catch (error) {
            if (signal.aborted) return;
            setLoading(false);
            log.warn('Unable to open shared credential', error);

            presentAlert({
                backdropDismiss: false,
                cssClass: 'boost-confirmation-alert',
                header: m['endorsement.viewRequest.errorOpening'](),
                buttons: [
                    {
                        text: 'OK',
                        role: 'confirm',
                        handler: async () => {
                            setTryRefetch(!tryRefetch);
                        },
                    },
                    {
                        text: 'Cancel',
                        role: 'cancel',
                        handler: () => {
                            log.info('Cancel clicked');
                        },
                    },
                ],
            });
        }
    };

    useEffect(() => {
        if (pin && seed && uri) {
            const controller = new AbortController();
            setBoost(undefined);
            setVerification(undefined);
            setExistingEndorsements(null);
            setEndorsementTargetCredential(undefined);
            setChildLearnerDid(undefined);
            setChildParentTitle(undefined);
            setShareLinkInfo('');
            void fetchCredential(
                (uri as string).replace('localhost:', 'localhost%3A'),
                controller.signal
            );
            return () => controller.abort();
        }
    }, [pin, seed, uri, endorsementCredentialId, tryRefetch]);

    const [presentModal, dismissModal] = useAppOverlayModal(SharedBoostVerificationBlock, {
        handleCloseModal: () => dismissModal(),
        mode: SharedBoostVerificationBlockViewMode.modal,
        verificationItems,
        verificationCredential,
        boost,
    });

    const openWebsite = async () => {
        if (Capacitor.isNativePlatform()) {
            await Browser?.open({ url: websiteLink });
        } else {
            window?.open(websiteLink);
        }
    };

    const redirectHome = () => navigate('/');

    // Revoked/suspended visual treatment for the shared card. Mirrors the shared
    // getLifecycleTreatment helper (kept inline here to avoid a cross-package import
    // for a distinct card surface). Inline filter style so it applies regardless of
    // Tailwind scanning.
    const isInactiveCredential = lifecycleStatus === 'revoked' || lifecycleStatus === 'suspended';
    const inactiveMediaStyle: React.CSSProperties | undefined = isInactiveCredential
        ? { filter: 'grayscale(1) brightness(0.9)' }
        : undefined;
    const lifecyclePillBg = lifecycleStatus === 'suspended' ? '#D97706' : '#DC2626';
    const lifecyclePillLabel =
        lifecycleStatus === 'suspended' ? m['issue.suspended']() : m['issue.revoked']();
    const isRibbonDisplayCard =
        sharedCredential && getVCDisplayCardVariant(sharedCredential as VC, category) === 'ribbon';
    let previewHorizontalPaddingClass = 'px-[32px]';

    if (category === 'ID') {
        previewHorizontalPaddingClass = 'px-[12px]';
    } else if (isRibbonDisplayCard) {
        previewHorizontalPaddingClass = 'px-0';
    }

    if (showEndorsementRequest) {
        if (loading) return <LoadingSpinner />;
        if (!endorsementTargetCredential)
            return <p role="alert">{m['endorsement.viewRequest.errorOpening']()}</p>;
        return (
            <EndorsementRequestModal
                credential={childLearnerDid ? signedCredential : sharedCredential}
                shareLinkInfo={shareLinkInfo}
                targetCredential={endorsementTargetCredential}
                childLearnerDid={childLearnerDid}
                childParentTitle={childParentTitle}
                existingEndorsements={existingEndorsements}
            />
        );
    }

    if (showDraftSuccess) {
        if (loading) return <LoadingSpinner />;
        if (!endorsementTargetCredential)
            return <p role="alert">{m['endorsement.viewRequest.errorOpening']()}</p>;
        return (
            <EndorsementDraftRequestSuccess
                credential={childLearnerDid ? signedCredential : sharedCredential}
                targetCredential={endorsementTargetCredential}
                childLearnerDid={childLearnerDid}
                childParentTitle={childParentTitle}
                categoryType={category}
                autoSend
            />
        );
    }

    return (
        <AppPage>
            {!isLoggedIn && (
                <AppHeader>
                    <AppToolbar className="flex">
                        <div className="flex justify-between items-center pl-[10px] pr-[10px] py-3 w-full relative">
                            <button
                                type="button"
                                aria-label="Go to LearnCard home"
                                className="cursor-pointer border-0 bg-transparent p-0"
                                onClick={redirectHome}
                            >
                                <HeaderBranding
                                    branding={BrandingEnum.learncard}
                                    className="main-header-branding-public-route"
                                />
                            </button>

                            <div className="flex items-center">
                                <button
                                    type="button"
                                    className="text-grayscale-900 mr-[20px] text-lg"
                                    onClick={redirectHome}
                                >
                                    Login
                                </button>
                                <button
                                    type="button"
                                    className="bg-emerald-600 text-white p-2 rounded-full shadow-bottom normal font-poppins text-xl tracking-wide share-page-get-learncard-btn"
                                    onClick={redirectHome}
                                >
                                    Get LearnCard
                                </button>
                            </div>
                        </div>
                    </AppToolbar>
                </AppHeader>
            )}
            {isLoggedIn && <MainHeader showSideMenuButton />}
            <BoostFooterLayout
                contentOwnsScroll
                footerProps={{
                    handleDetails: isFront ? () => setIsFront(false) : undefined,
                    handleBack: isFront ? undefined : () => setIsFront(true),
                }}
            >
                <AppContent fullscreen className="share-page h-full">
                    {/* verification block */}
                    {boost && verification && !loading && (
                        <SharedBoostVerificationBlock
                            verificationItems={verificationItems}
                            verificationCredential={verificationCredential}
                            boost={boost}
                        />
                    )}

                    {loading && (
                        <div className="relative w-full h-full text-center flex flex-col items-center justify-center">
                            <div className="max-w-[200px] mt-[-50px]">
                                <LoadingSpinner />
                            </div>
                        </div>
                    )}
                    {boost && sharedCredential && verification && !loading && (
                        <section
                            className={`relative w-full min-h-full text-left flex flex-col items-center justify-start pt-4 ${previewHorizontalPaddingClass}`}
                        >
                            {/*
                               // TODO: FIX THE NAV BUTTON FOR CERTIFICATES
                            */}
                            <SharedBoostVerificationBlock
                                mode={SharedBoostVerificationBlockViewMode.mini}
                                verificationItems={verificationItems}
                                verificationCredential={verificationCredential}
                                boost={boost}
                                handleOnClick={presentModal}
                            />

                            {isSharedClrCredential && clrModel && sharedCredential ? (
                                <>
                                    <ClrTranscriptFullPage
                                        model={clrModel}
                                        boost={sharedCredential as VC}
                                        boostUri={typeof uri === 'string' ? uri : undefined}
                                        options={{
                                            viewer: 'student',
                                            surface: ClrTranscriptSurface.Full,
                                        }}
                                        endorsementView={endorsementView}
                                    />
                                    {wholeClrEndorsements.length > 0 && (
                                        <section className="w-full space-y-3 p-4">
                                            <h2 className="text-base font-semibold text-grayscale-900">
                                                {m['endorsement.child.wholeRecordTitle']()}
                                            </h2>
                                            <React.Suspense>
                                                {wholeClrEndorsements.map((endorsement, index) => (
                                                    <EndorsementFullView
                                                        key={endorsement.id ?? index}
                                                        credential={sharedCredential as VC}
                                                        endorsement={endorsement}
                                                        readOnly
                                                    />
                                                ))}
                                            </React.Suspense>
                                        </section>
                                    )}
                                </>
                            ) : (
                                <div className="relative w-full flex flex-col items-center">
                                    {/* Keep the status pill outside the filtered wrapper. */}
                                    {isInactiveCredential && (
                                        <span
                                            className="mb-3 rounded-full px-[14px] py-[4px] text-[12px] font-extrabold uppercase tracking-wide text-white shadow-[0_2px_6px_rgba(0,0,0,0.2)]"
                                            style={{ backgroundColor: lifecyclePillBg }}
                                            data-testid="shared-boost-lifecycle-pill"
                                        >
                                            {lifecyclePillLabel}
                                        </span>
                                    )}
                                    <div
                                        className="w-full flex flex-col items-center"
                                        style={inactiveMediaStyle}
                                    >
                                        <VCDisplayCardWrapper2
                                            credential={sharedCredential}
                                            skipVerification
                                            verificationItems={verificationItems}
                                            customBackFaceVerifications={
                                                hasMissingAssociation ? (
                                                    <VerificationsBox
                                                        verificationItems={verificationItems}
                                                        verificationCredential={
                                                            verificationCredential
                                                        }
                                                    />
                                                ) : undefined
                                            }
                                            customFooterVerification={
                                                hasMissingAssociation ||
                                                verificationStatus === 'Not verified' ? (
                                                    <SharedBoostVerificationSummary
                                                        status={verificationStatus}
                                                        className="text-xs"
                                                    />
                                                ) : undefined
                                            }
                                            hideNavButtons
                                            hideQRCode
                                            hideFrontFaceDetails
                                            isFrontOverride={isFront}
                                            setIsFrontOverride={setIsFront}
                                            lifecycleStatus={lifecycleStatus}
                                        />
                                    </div>
                                </div>
                            )}
                        </section>
                    )}
                </AppContent>
            </BoostFooterLayout>
        </AppPage>
    );
};

export default ViewSharedBoost;
