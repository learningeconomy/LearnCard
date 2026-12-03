import React, { useEffect, useId, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import isEqual from 'lodash-es/isEqual';

import { IonPage } from '@ionic/react';
import { getVCDisplayCardVariant, VCDisplayCard2 } from '@learncard/react';
import VCDisplayCardWrapper2 from 'learn-card-base/components/vcmodal/VCDisplayCardWrapper2';
import * as m from '../../../../paraglide/messages.js';
import { BoostPreviewTabsEnum } from '../../../boost-preview-tabs/boost-preview-tabs.helpers';
import { boostPreviewStore } from 'learn-card-base';
import { prettifyVerificationItems } from 'learn-card-base/helpers/verificationPrettifier';
import { applyLifecycleStatusToVerifications } from 'learn-card-base/helpers/lifecycleVerification.helpers';
import BoostMediaPreview from './BoostMediaPreview';
import BoostDetailsSideBar from './BoostDetailsSideBar';
import BoostDetailsSideMenu from './BoostDetailsSideMenu';
import RenderMethodDisplay from '../../../render-method/RenderMethodDisplay';
import VerifiedChildCLRFooter from './VerifiedChildCLRFooter';
import PreviewCredentialFooter from './PreviewCredentialFooter';
import EndorsementBadge from '../../../boost-endorsements/EndorsementBadge';
import BoostFooterLayout from '../../../accessibility/AccessibleBoostFooterLayout';
import AccessibleCredentialCard from '../../../accessibility/AccessibleCredentialCard';
import ReactCredentialIssuerPopover, {
    useReactCredentialIssuerPopover,
} from 'learn-card-base/components/CredentialBadge/ReactCredentialIssuerPopover';

import { VC, UnsignedVC, VerificationItem } from '@learncard/types';
import {
    useModal,
    useWallet,
    ModalTypes,
    useDeviceTypeByWidth,
    useGetCredentialWithEdits,
    DisplayTypeEnum,
    BoostCategoryOptionsEnum,
    PreviewTypeEnum,
} from 'learn-card-base';
import { useKnownDIDRegistry } from 'learn-card-base/hooks/useRegistry';

import {
    getAchievementType,
    getCredentialName,
    isBoostCredential,
    unwrapBoostCredential,
} from 'learn-card-base/helpers/credentialHelpers';
import { getSvgMustacheRenderMethod } from '@learncard/render-method-plugin';
import { BoostPreviewDisplayViewEnum } from 'learn-card-base/stores/boostPreviewStore';
import { AnalyticsEvents, useAnalytics } from '@analytics';

export type IssueHistory = {
    id?: string | number;
    name?: string;
    thumb?: string;
    date?: string;
};

export type BoostPreviewProps = {
    credential: VC;
    boostUri?: string;
    verificationItems: VerificationItem[];
    lifecycleStatus?: 'active' | 'revoked' | 'suspended';
    categoryType: BoostCategoryOptionsEnum;
    customThumbComponent: React.ReactNode;
    customBodyCardComponent: React.ReactNode;
    customFooterComponent: React.ReactNode;
    issueHistory?: IssueHistory[];
    issueeOverride?: string;
    issuerOverride?: string;
    subjectDID?: string;
    subjectImageComponent?: React.ReactNode;
    issuerImageComponent?: React.ReactNode;
    showVerifications?: boolean;
    boostPreviewWrapperCustomClass?: string;
    customCriteria?: React.ReactNode;
    customDescription?: React.ReactNode;
    customIssueHistoryComponent: React.ReactNode;
    titleOverride?: string;
    hideIssueDate?: boolean;
    onDotsClick?: () => void;
    qrCodeOnClick?: () => void;
    hideQRCode?: boolean;
    handleCloseModal?: () => void;
    handleShareBoost?: () => void;
    formattedDisplayType?: string;
    skipVerification?: boolean;
    customLinkedCredentialsComponent?: React.ReactNode;
    displayType?: DisplayTypeEnum;
    showEndorsementBadge?: boolean;
    existingEndorsements?: VC[];
    previewType?: PreviewTypeEnum;
    isEarnedBoost?: boolean;
    isClrChildCredential?: boolean;
    issuancesSummaryComponent?: React.ReactNode;
    isPreview?: boolean;
    /** Display an immutable shared original without account verification or edit lookups. */
    sharedOriginal?: boolean;
};

const useVerification = (credential: VC, enabled = true) => {
    const [verificationCredential, setVerificationCredential] = useState(credential);
    const [verificationResult, setVerificationResult] = useState<{
        credential: VC;
        items: VerificationItem[];
    }>();
    const { initWallet } = useWallet();

    // A reissued or modified payload can keep the same ID and proof.
    if (enabled && !isEqual(credential, verificationCredential)) {
        setVerificationCredential(credential);
    }

    useEffect(() => {
        if (!enabled) return;
        let cancelled = false;
        const verify = async () => {
            const wallet = await initWallet();
            const verifications = await wallet?.invoke?.verifyCredential(
                verificationCredential,
                {},
                true
            );
            if (!cancelled) {
                setVerificationResult({
                    credential: verificationCredential,
                    items: prettifyVerificationItems(verifications ?? []),
                });
            }
        };
        verify();
        return () => {
            cancelled = true;
        };
    }, [verificationCredential, enabled]);
    return enabled && verificationResult?.credential === verificationCredential
        ? verificationResult
        : undefined;
};

const RibbonCategory: React.FC<{ categoryType: BoostCategoryOptionsEnum }> = ({ categoryType }) => {
    switch (categoryType) {
        case BoostCategoryOptionsEnum.socialBadge:
            return (
                <span className="text-[12px] font-semibold text-blue-500">
                    {m['wallet.categoriesSingular.socialBadges']()}
                </span>
            );
        case BoostCategoryOptionsEnum.achievement:
            return (
                <span className="text-[12px] font-semibold text-pink-400">
                    {m['wallet.categoriesSingular.achievements']()}
                </span>
            );
        case BoostCategoryOptionsEnum.qualifications:
            return (
                <span className="text-[12px] font-semibold text-orange-700">
                    {m['wallet.categoriesSingular.qualifications']()}
                </span>
            );
        case BoostCategoryOptionsEnum.learningHistory:
            return (
                <span className="text-[12px] font-semibold text-emerald-600">
                    {m['wallet.categoriesSingular.studies']()}
                </span>
            );
        case BoostCategoryOptionsEnum.workHistory:
            return (
                <span className="text-[12px] font-semibold text-cyan-500">
                    {m['wallet.categoriesSingular.experiences']()}
                </span>
            );
        case BoostCategoryOptionsEnum.accommodation:
            return (
                <span className="text-[12px] font-semibold text-violet-500">
                    {m['wallet.categoriesSingular.assistance']()}
                </span>
            );
        case BoostCategoryOptionsEnum.accomplishment:
            return (
                <span className="text-[12px] font-semibold text-yellow-500">
                    {m['wallet.categoriesSingular.portfolio']()}
                </span>
            );
        default:
            return;
    }
};

const BoostPreview: React.FC<BoostPreviewProps> = ({
    credential: _credential,
    boostUri,
    verificationItems,
    lifecycleStatus,
    categoryType,
    issueHistory,
    issueeOverride,
    issuerOverride,
    customThumbComponent,
    customBodyCardComponent,
    customFooterComponent,
    subjectDID,
    subjectImageComponent,
    issuerImageComponent,
    showVerifications = true,
    boostPreviewWrapperCustomClass = '',
    customCriteria,
    customDescription,
    customIssueHistoryComponent,
    titleOverride,
    hideIssueDate,
    onDotsClick,
    qrCodeOnClick,
    hideQRCode = false,
    handleCloseModal,
    handleShareBoost,
    formattedDisplayType,
    skipVerification = false,
    customLinkedCredentialsComponent,
    showEndorsementBadge,
    displayType,
    existingEndorsements,
    previewType,
    isEarnedBoost,
    isClrChildCredential = false,
    issuancesSummaryComponent,
    isPreview = false,
    sharedOriginal = false,
}) => {
    const { track } = useAnalytics();
    const previewContentId = useId();
    const unwrappedCredential = unwrapBoostCredential(_credential);
    const { credentialWithEdits } = useGetCredentialWithEdits(
        sharedOriginal ? undefined : unwrappedCredential
    );
    const renderMethod = getSvgMustacheRenderMethod(_credential as VC);
    const selectedDisplayView = boostPreviewStore.useTracked.selectedDisplayView();

    useEffect(() => {
        // Reset to Details tab whenever the credential changes
        boostPreviewStore.set.updateSelectedTab(BoostPreviewTabsEnum.Details);
    }, [credentialWithEdits?.id]);
    useEffect(() => {
        boostPreviewStore.set.updateSelectedDisplayView(
            renderMethod ? BoostPreviewDisplayViewEnum.Issuer : BoostPreviewDisplayViewEnum.Default
        );
    }, [credentialWithEdits?.id, renderMethod?.template]);
    const credential = credentialWithEdits ?? unwrappedCredential;
    // Preserve verification if the original or displayed credential has a proof.
    const isUnsignedPreview = isPreview && !_credential?.proof && !credential?.proof;
    const { newModal, closeModal } = useModal();
    const { credentialIssuerPopoverProps, openCredentialIssuerPopover } =
        useReactCredentialIssuerPopover();

    const profileID =
        typeof credential?.issuer === 'string' ? credential.issuer : credential?.issuer?.id;
    const { data: knownDIDRegistry } = useKnownDIDRegistry(profileID);

    // Verify the original signed payload. Display edits create a new object on each render.
    const verificationResult = useVerification(
        unwrappedCredential,
        !sharedOriginal && !isUnsignedPreview && !skipVerification
    );
    const [isFront, setIsFront] = useState(true);
    const viewedCredentialIdRef = useRef<string | undefined>(undefined);

    useEffect(() => {
        if (!isEarnedBoost || isPreview) return;

        const viewedCredentialId = credential?.id;
        if (!viewedCredentialId || viewedCredentialIdRef.current === viewedCredentialId) return;

        viewedCredentialIdRef.current = viewedCredentialId;
        track(AnalyticsEvents.CREDENTIAL_VIEWED, {
            credential_type: getAchievementType(_credential),
            category: categoryType,
            surface: 'wallet',
        });
    }, [categoryType, credential?.id, isEarnedBoost, isPreview, track, _credential]);

    let verifications: VerificationItem[] = [];
    if (isClrChildCredential) {
        verifications = [];
    } else if (showVerifications && verificationItems && verificationItems.length > 0) {
        verifications = verificationItems;
    } else if (showVerifications) {
        verifications = verificationResult?.items ?? [];
    }

    // Reflect the authoritative revoked/suspended status in the side-panel verifications
    // list (the client status check can't see a set suspension bit).
    verifications = applyLifecycleStatusToVerifications(verifications, lifecycleStatus);

    const detailVerificationItems = isClrChildCredential ? verificationItems : verifications;
    // A legacy wrapper's inner proof or externally supplied rows don't establish this pairing.
    const verificationCredential =
        !isClrChildCredential && !verificationItems?.length && unwrappedCredential === _credential
            ? verificationResult?.credential
            : undefined;

    const selectedCredential = credential;
    const isCertificate =
        displayType === DisplayTypeEnum.Certificate ||
        credential?.display?.displayType === 'certificate';
    const isID =
        displayType === DisplayTypeEnum.ID ||
        credential?.display?.displayType === 'id' ||
        categoryType === 'ID';
    const isIssuerViewSelected =
        Boolean(renderMethod) && selectedDisplayView === BoostPreviewDisplayViewEnum.Issuer;
    const shouldUseHostCardPadding =
        isIssuerViewSelected ||
        getVCDisplayCardVariant(credential, categoryType, formattedDisplayType) !== 'ribbon';

    const { isMobile } = useDeviceTypeByWidth();

    useEffect(() => {
        if (!isFront) {
            setIsFront(!isFront);
            if (isMobile) {
                openDetailsSideModal();
            }
        }
    }, [isFront]);

    const openDetailsSideModal = () => {
        // ! this prevents the modal from opening if there are no verifications
        // ! on desktop this opens regardless, commenting out for now
        // ! to keep things consistent across mobile and desktop
        // if (vcVerifications?.length === 0 && !skipVerification) {
        //     return;
        // }
        newModal(
            <BoostDetailsSideMenu
                credential={selectedCredential}
                endorsementCredential={_credential}
                shareCredentialUri={boostUri}
                categoryType={categoryType}
                verificationItems={detailVerificationItems}
                verificationCredential={verificationCredential}
                customLinkedCredentialsComponent={customLinkedCredentialsComponent}
                displayType={displayType}
                existingEndorsements={existingEndorsements}
                isEarnedBoost={isEarnedBoost}
                isClrChildCredential={isClrChildCredential}
                renderMethodCredential={_credential as VC | UnsignedVC}
                issuancesSummaryComponent={issuancesSummaryComponent}
                hideEndorsementRequestCard={sharedOriginal}
                isPreview={isUnsignedPreview}
            />,
            {
                className: 'bg-transparent!',
                hideButton: true,
            },
            { desktop: ModalTypes.Right, mobile: ModalTypes.Right }
        );
    };

    const endorsementBadge = showEndorsementBadge ? (
        <EndorsementBadge
            credential={_credential}
            categoryType={categoryType}
            onClick={() => {
                if (isMobile) {
                    openDetailsSideModal();
                }
            }}
        />
    ) : null;

    if (displayType === DisplayTypeEnum.Media || previewType === PreviewTypeEnum.Media) {
        return (
            <BoostMediaPreview
                credential={credential}
                endorsementCredential={_credential}
                shareCredentialUri={boostUri}
                openDetailsSideModal={openDetailsSideModal}
                handleShareBoost={handleShareBoost}
                onDotsClick={onDotsClick}
                verifications={verifications}
                verificationCredential={verificationCredential}
                handleCloseModal={handleCloseModal}
            />
        );
    }

    const credentialDisplay = (
        <AccessibleCredentialCard
            label={
                titleOverride ||
                getCredentialName(credential) ||
                m['claim.modal.credentialFallback']()
            }
        >
            {sharedOriginal && !isBoostCredential(_credential) ? (
                // Match the normal non-Boost detail view, including its generic VC
                // title/category/image fallbacks (e.g. a saved LER résumé).
                <VCDisplayCardWrapper2
                    credential={credential}
                    categoryType={categoryType}
                    skipVerification
                    verificationItems={verifications}
                    issueeOverride={issueeOverride}
                    issuerOverride={issuerOverride}
                    subjectImageComponent={subjectImageComponent}
                    issuerImageComponent={issuerImageComponent}
                    customFooterComponent={
                        isUnsignedPreview ? <PreviewCredentialFooter /> : customFooterComponent
                    }
                    customLinkedCredentialsComponent={customLinkedCredentialsComponent}
                    hideNavButtons
                    hideQRCode={hideQRCode}
                    setIsFrontOverride={setIsFront}
                    enableLightbox
                />
            ) : (
                <VCDisplayCard2
                    credential={credential}
                    issueeOverride={issueeOverride}
                    issuerOverride={issuerOverride}
                    issueHistory={issueHistory}
                    categoryType={categoryType}
                    verificationItems={verifications}
                    customThumbComponent={customThumbComponent}
                    customBodyCardComponent={customBodyCardComponent}
                    customFooterComponent={
                        isUnsignedPreview ? (
                            <PreviewCredentialFooter />
                        ) : isClrChildCredential ? (
                            <VerifiedChildCLRFooter />
                        ) : (
                            customFooterComponent
                        )
                    }
                    subjectDID={subjectDID}
                    subjectImageComponent={subjectImageComponent}
                    issuerImageComponent={issuerImageComponent}
                    customDescription={customDescription}
                    customCriteria={customCriteria}
                    customIssueHistoryComponent={customIssueHistoryComponent}
                    enableLightbox
                    titleOverride={titleOverride}
                    knownDIDRegistry={knownDIDRegistry}
                    handleXClick={isCertificate ? closeModal : undefined}
                    hideIssueDate={hideIssueDate}
                    customRibbonCategoryComponent={<RibbonCategory categoryType={categoryType} />}
                    hideNavButtons
                    setIsFrontOverride={setIsFront}
                    qrCodeOnClick={qrCodeOnClick}
                    hideQRCode={hideQRCode}
                    formattedDisplayType={formattedDisplayType}
                    customLinkedCredentialsComponent={customLinkedCredentialsComponent}
                    customBodyContentSlot={endorsementBadge}
                    onVerifierClick={openCredentialIssuerPopover}
                />
            )}
        </AccessibleCredentialCard>
    );

    return (
        <IonPage
            className={sharedOriginal ? 'sentry-block ph-no-capture' : undefined}
            data-html2canvas-ignore={sharedOriginal || undefined}
        >
            <h1 className="sr-only">
                {titleOverride ||
                    getCredentialName(credential) ||
                    m['claim.modal.credentialFallback']()}
            </h1>
            <BoostFooterLayout
                contentOwnsScroll
                footerProps={{
                    handleClose: handleCloseModal,
                    handleDetails: isMobile ? () => openDetailsSideModal() : undefined,
                    handleShare: handleShareBoost,
                    handleDotMenu: onDotsClick,
                    useFullCloseButton: !isMobile || !handleShareBoost,
                }}
            >
                <div className="flex h-full">
                    <section
                        id={`credential-preview-content-${previewContentId}`}
                        aria-label={m['nativeCredentials.credentialDetails']()}
                        className="flex h-full overflow-y-scroll flex-1 items-start justify-center relative boost-cms-preview [&::part(scroll)]:px-0"
                    >
                        <div
                            className={`w-full flex flex-col items-center justify-center overflow-x-auto ${boostPreviewWrapperCustomClass} ${
                                isCertificate ? 'certificate-display-zoom' : ''
                            } ${isID ? 'px-0! mt-[calc(20px+var(--ion-safe-area-top,0px))]' : ''}`}
                        >
                            <section
                                className={`w-full mt-[var(--ion-safe-area-top,0px)] overflow-y-auto max-h-full disable-scrollbars ${
                                    shouldUseHostCardPadding ? 'px-6' : ''
                                } ${Capacitor.isNativePlatform() ? 'pt-0' : 'pt-[30px]'}`}
                            >
                                {isIssuerViewSelected && renderMethod ? (
                                    <RenderMethodDisplay
                                        vc={credential}
                                        renderMethod={renderMethod}
                                        fallback={credentialDisplay}
                                        className="w-full"
                                    />
                                ) : (
                                    credentialDisplay
                                )}
                            </section>
                        </div>
                    </section>
                    {!isMobile && (
                        <BoostDetailsSideBar
                            credential={selectedCredential}
                            endorsementCredential={_credential}
                            shareCredentialUri={boostUri}
                            categoryType={categoryType}
                            verificationItems={detailVerificationItems}
                            verificationCredential={verificationCredential}
                            customLinkedCredentialsComponent={customLinkedCredentialsComponent}
                            displayType={displayType}
                            existingEndorsements={existingEndorsements}
                            isEarnedBoost={isEarnedBoost}
                            isClrChildCredential={isClrChildCredential}
                            renderMethodCredential={_credential as VC | UnsignedVC}
                            issuancesSummaryComponent={issuancesSummaryComponent}
                            hideEndorsementRequestCard={sharedOriginal}
                            isPreview={isUnsignedPreview}
                        />
                    )}
                    <ReactCredentialIssuerPopover {...credentialIssuerPopoverProps} />
                </div>
            </BoostFooterLayout>
        </IonPage>
    );
};

export default BoostPreview;
