import React, { useState, useEffect, useMemo, useCallback } from 'react';

import IDDisplayCard from '../id/IDDisplayCard';
import { VCDisplayCard2 } from '@learncard/react';
import FamilyBoostPreview from './FamilyBoostPreview/FamilyBoostPreview';

import useVerifyCredential from 'learn-card-base/hooks/useVerifyCredential';
import { useKnownDIDRegistry } from 'learn-card-base/hooks/useRegistry';
import useCurrentUser from 'learn-card-base/hooks/useGetCurrentUser';
import { useGetVCInfo } from 'learn-card-base/hooks/useGetVCInfo';

import {
    BoostCategoryOptionsEnum,
    BrandingEnum,
    CredentialBadge,
    CredentialSubjectDisplay,
} from 'learn-card-base';

import { VC, VerificationItem, CredentialRecord } from '@learncard/types';
import { applyLifecycleStatusToVerifications } from 'learn-card-base/helpers/lifecycleVerification.helpers';
import {
    unwrapBoostCredential,
    getDefaultCategoryForCredential,
    getExistingAttachmentsOrEvidence,
} from 'learn-card-base/helpers/credentialHelpers';
import { ID_CARD_DISPLAY_TYPES } from 'learn-card-base/helpers/credentials/ids';
import { formatDid } from 'learn-card-base/helpers/didHelpers';
import { openAttachmentUrl } from '../../helpers/openAttachmentUrl';
import CredentialIssuerPopover, {
    useCredentialIssuerPopover,
} from '../CredentialBadge/CredentialIssuerPopover';

//TODO rewrite this whole thing
// it was written preboost and once the boost stuff came in
// things were quite different and all the different cases got quite messy

type VCDisplayCardWrapper2Props = {
    credential: VC;
    cr?: CredentialRecord;
    walletDid?: string;
    overrideCardImageUrl?: string;
    overrideCardTitle?: string;
    overrideDetails?: React.ReactNode;
    overrideIssueName?: string;
    customBodyCardComponent?: React.ReactNode;
    customFooterComponent?: React.ReactNode;
    customRibbonComponent?: React.ReactNode;
    checkProof?: boolean;
    /** Use caller-supplied verification results without re-verifying the credential. */
    skipVerification?: boolean;
    brandingEnum?: BrandingEnum;
    hideAwardedTo?: boolean;
    handleClose?: () => void;
    isFrontOverride?: boolean;
    setIsFrontOverride?: (value: boolean) => void;
    hideNavButtons?: boolean;
    showDetailsBtn?: boolean;
    hideQRCode?: boolean;
    hideFrontFaceDetails?: boolean;
    onMediaClick?: (url: string) => void;
    handleClaim?: () => void;
    claimStatusText?: string;
    bottomButton?: React.ReactNode;
    categoryType?: BoostCategoryOptionsEnum;
    customLinkedCredentialsComponent?: React.ReactNode;
    useCurrentUserName?: boolean;
    customBodyContentSlot?: React.ReactNode;
    unknownVerifierTitle?: string;
    issueeOverride?: string;
    issuerOverride?: string;
    issueHistory?: any[];
    verificationItems?: VerificationItem[];
    customBackFaceVerifications?: React.ReactNode;
    customFooterVerification?: React.ReactNode;
    customThumbComponent?: React.ReactNode;
    subjectDID?: string;
    subjectImageComponent?: React.ReactNode;
    issuerImageComponent?: React.ReactNode;
    customDescription?: React.ReactNode;
    customCriteria?: React.ReactNode;
    customIssueHistoryComponent?: React.ReactNode;
    enableLightbox?: boolean;
    titleOverride?: string;
    qrCodeOnClick?: () => void;
    onDotsClick?: () => void;
    /**
     * Authoritative lifecycle status of the credential. When revoked/suspended it
     * overrides the client-verified "Status" row in the verifications panel — the
     * DIDKit status-list check enforces revocation but doesn't surface a set
     * suspension bit, so without this the panel would read "Not Revoked" for a
     * suspended credential even though the card is desaturated.
     */
    lifecycleStatus?: 'active' | 'revoked' | 'suspended';
};

export const VCDisplayCardWrapper2: React.FC<VCDisplayCardWrapper2Props> = ({
    credential: _credential,
    cr,
    walletDid: _walletDid,
    overrideCardImageUrl,
    overrideCardTitle,
    overrideIssueName,
    customBodyCardComponent = null,
    customFooterComponent = null,
    checkProof = true,
    skipVerification = false,
    brandingEnum = BrandingEnum.learncard,
    handleClose,
    isFrontOverride,
    setIsFrontOverride,
    hideNavButtons,
    hideAwardedTo,
    showDetailsBtn = false,
    hideQRCode = false,
    hideFrontFaceDetails = false,
    onMediaClick,
    bottomButton,
    claimStatusText,
    handleClaim,
    categoryType,
    customLinkedCredentialsComponent,
    useCurrentUserName,
    customBodyContentSlot,
    unknownVerifierTitle,
    issueeOverride,
    issuerOverride,
    issueHistory,
    verificationItems,
    customBackFaceVerifications,
    customFooterVerification,
    lifecycleStatus,
    customThumbComponent,
    subjectDID,
    subjectImageComponent,
    issuerImageComponent,
    customDescription: customDescriptionProp,
    customCriteria,
    customIssueHistoryComponent,
    enableLightbox,
    titleOverride,
    qrCodeOnClick,
    onDotsClick,
}) => {
    const currentUser = useCurrentUser();

    const handleMediaAttachmentClick = useCallback(
        async (url: string, type: 'photo' | 'document' | 'video' | 'link') => {
            if (type !== 'document' && type !== 'link') return;
            if (!url) return;
            await openAttachmentUrl(url);
        },
        []
    );

    const credential = useMemo(() => unwrapBoostCredential(_credential), [_credential]);

    const { verifyCredential } = useVerifyCredential(checkProof);

    const [VcCategory, setVcCategory] = useState<any | null | undefined>();
    const [vcVerification, setVCVerification] = useState<VerificationItem[]>([]);

    useEffect(() => {
        const getCategory = async () => {
            if (categoryType) {
                setVcCategory(categoryType);
            } else {
                const cat = getDefaultCategoryForCredential(credential);
                setVcCategory(cat);
            }
        };

        getCategory();
    }, [credential, categoryType]);

    const category = cr?.category || VcCategory || 'Achievement';
    let _category = category;

    const {
        issuerName,
        issuerProfileImageElement,
        issuerProfile,
        issuerDid,

        // subject
        issueeName,
        issueeProfile,
        subjectProfileImageElement,

        // ID overrides
        idDisplayType,
        idIssuerThumbnailSrc,
        showIdIssuerThumbnail,
        idSubjectDID,
        mappedInputs,

        // VC metadata
        title,
        achievementType,
        formattedAchievementType,
        badgeThumbnail,
        address,

        // VC Display Metadata
        displayType,
        subtype,
        accentColor,
        backgroundColor,
        backgroundImage,
        idFontColor,
        idAccentColor,
        idDisplayBackgroundImage,
        idDisplayDimBackgroundImage,
    } = useGetVCInfo(credential, categoryType || _category);

    const { data: knownDIDRegistry } = useKnownDIDRegistry(issuerDid);

    useEffect(() => {
        if (skipVerification) return;
        verifyCredential(credential, (verificationItems: VerificationItem[]) => {
            setVCVerification(verificationItems);
        });
    }, [credential, skipVerification]);

    // Override the client-verified "Status" row with the authoritative lifecycle status
    // (the WASM status-list check doesn't surface a set suspension bit — see helper).
    const displayedVerifications = useMemo<VerificationItem[]>(
        () =>
            applyLifecycleStatusToVerifications(
                skipVerification ? (verificationItems ?? []) : vcVerification,
                lifecycleStatus
            ),
        [skipVerification, verificationItems, vcVerification, lifecycleStatus]
    );

    const isID = category === BoostCategoryOptionsEnum.id;
    const isMembership = category === BoostCategoryOptionsEnum.membership;
    const isTroopID = [
        BoostCategoryOptionsEnum.globalAdminId,
        BoostCategoryOptionsEnum.nationalNetworkAdminId,
        BoostCategoryOptionsEnum.troopLeaderId,
        BoostCategoryOptionsEnum.scoutId,
    ].includes(category);

    let customRibbonCategoryComponent = undefined;
    let customDescription = customDescriptionProp;

    if (idSubjectDID && idDisplayType === ID_CARD_DISPLAY_TYPES.PermanentResidentCard) {
        customDescription = <CredentialSubjectDisplay credentialSubject={idSubjectDID} />;
    }

    if (brandingEnum === BrandingEnum.scoutPass) {
        if (category === BoostCategoryOptionsEnum.socialBadge) {
            customRibbonCategoryComponent = (
                <span
                    className={`uppercase font-poppins text-[12px] font-[600] leading-[12px] select-none text-sp-purple-base`}
                >
                    Badge
                </span>
            );
        } else if (category === BoostCategoryOptionsEnum.membership) {
            customRibbonCategoryComponent = (
                <span
                    className={`uppercase font-poppins text-[12px] font-[600] leading-[12px] select-none text-sp-green-base`}
                >
                    Troop
                </span>
            );
            _category = BoostCategoryOptionsEnum.id;
        }
    }

    if (brandingEnum === BrandingEnum.learncard) {
        if (category === BoostCategoryOptionsEnum.achievement) {
            customRibbonCategoryComponent = (
                <span
                    className={`uppercase font-poppins text-[12px] font-[600] leading-[12px] text-pink-400`}
                >
                    Achievement
                </span>
            );
        } else if (category === BoostCategoryOptionsEnum.learningHistory) {
            customRibbonCategoryComponent = (
                <span
                    className={`uppercase text-[12px] font-[600] leading-[12px] select-none text-emerald-600`}
                >
                    Study
                </span>
            );
        } else if (category === BoostCategoryOptionsEnum.workHistory) {
            customRibbonCategoryComponent = (
                <span
                    className={`uppercase text-[12px] font-[600] leading-[12px] select-none text-blue-600`}
                >
                    Experience
                </span>
            );
        } else if (category === BoostCategoryOptionsEnum.accomplishment) {
            customRibbonCategoryComponent = (
                <span
                    className={`uppercase text-[12px] font-[600] leading-[12px] select-none text-lime-600`}
                >
                    Portfolio
                </span>
            );
        }
    }

    const isCertificate = displayType === 'certificate';
    const isFamily = category === BoostCategoryOptionsEnum.family;
    const { credentialIssuerPopoverProps, openCredentialIssuerPopover } =
        useCredentialIssuerPopover();

    // VCDisplayCard2 overloads `formattedDisplayType` as BOTH the visual face
    // selector and the subtitle text. Pin `display.displayType` so the face
    // stays stable, freeing `formattedDisplayType` to carry the achievement
    // label (e.g. "Degree") — matching the boost preview path.
    const displayCredential = useMemo(() => {
        if (!credential) return credential;

        // Derive media only for rendering; verification and other operations keep the signed input.
        let mediaCredential = credential;
        if (!credential.attachments?.length && Array.isArray(credential.evidence)) {
            const attachments = getExistingAttachmentsOrEvidence(
                credential.attachments ?? [],
                credential.evidence
            )
                .filter(attachment => {
                    if (!['photo', 'video', 'document', 'link'].includes(attachment.type))
                        return false;
                    if (
                        typeof attachment.url !== 'string' ||
                        !attachment.url.trim() ||
                        /\s/.test(attachment.url)
                    )
                        return false;

                    try {
                        // A validation-only base accepts relative URLs; rendering keeps the original URL.
                        const { protocol } = new URL(attachment.url, 'https://example.invalid/');
                        return ['https:', 'http:', 'data:', 'blob:'].includes(protocol);
                    } catch {
                        return false;
                    }
                })
                .map(attachment => ({
                    ...attachment,
                    title: typeof attachment.title === 'string' ? attachment.title : '',
                }));
            if (attachments.length > 0) mediaCredential = { ...credential, attachments };
        }

        if (credential.display?.displayType || !displayType) return mediaCredential;
        return {
            ...mediaCredential,
            display: {
                ...(credential.display ?? {}),
                displayType: String(displayType).toLowerCase(),
                ...(backgroundColor ? { backgroundColor } : {}),
                ...(backgroundImage ? { backgroundImage } : {}),
            },
        };
    }, [credential, displayType, backgroundColor, backgroundImage]);

    const subtitleDisplayType = achievementType ? formattedAchievementType : displayType;

    if (isFamily) {
        return (
            <FamilyBoostPreview
                credential={{
                    ...credential,
                    issuer:
                        issuerProfile?.displayName ||
                        issuerProfile?.profileId ||
                        issuerName ||
                        formatDid(issuerDid!),
                }}
                handleClaim={handleClaim}
                isFront={isFrontOverride}
                claimStatusText={claimStatusText}
                hideFrontFaceDetails={hideFrontFaceDetails}
            />
        );
    }

    return (
        <>
            <VCDisplayCard2
                categoryType={_category}
                credential={displayCredential}
                issueeOverride={overrideIssueName ?? issueeOverride ?? issueeName}
                issuerOverride={issuerOverride ?? issuerName}
                customThumbComponent={
                    isID || isMembership || isTroopID ? (
                        <IDDisplayCard
                            idClassName="p-0 m-0 mt-4 boost-id-preview-body min-h-[160px]"
                            idFooterClassName="p-0 m-0 mt-[-15px] boost-id-preview-footer"
                            name={overrideCardTitle || title}
                            location={address}
                            issueeThumbnail={issueeProfile?.image}
                            issueeName={useCurrentUserName ? currentUser?.name : issueeName}
                            issuerThumbnail={idIssuerThumbnailSrc}
                            showIssuerImage={showIdIssuerThumbnail}
                            backgroundImage={idDisplayBackgroundImage}
                            dimBackgroundImage={idDisplayDimBackgroundImage}
                            fontColor={idFontColor}
                            accentColor={idAccentColor}
                            idIssuerName={issuerName}
                            customIssuerThumbContainerClass="id-card-issuer-thumb-preview-container"
                            {...mappedInputs}
                        />
                    ) : (
                        <CredentialBadge
                            achievementType={achievementType}
                            subtype={subtype}
                            accentColor={accentColor}
                            fallbackCircleText={overrideCardTitle || title}
                            boostType={category}
                            badgeThumbnail={overrideCardImageUrl || badgeThumbnail!}
                            badgeCircleCustomClass="w-[170px] h-[170px]"
                            branding={brandingEnum}
                        />
                    )
                }
                issuerImageComponent={issuerImageComponent ?? issuerProfileImageElement}
                subjectDID={subjectDID ?? idSubjectDID}
                subjectImageComponent={subjectImageComponent ?? subjectProfileImageElement}
                verificationItems={displayedVerifications}
                customBackFaceVerifications={customBackFaceVerifications}
                customFooterVerification={customFooterVerification}
                customBodyCardComponent={customBodyCardComponent}
                customFooterComponent={customFooterComponent}
                customRibbonCategoryComponent={customRibbonCategoryComponent}
                titleOverride={overrideCardTitle || title}
                customDescription={customDescription}
                handleXClick={isCertificate ? handleClose : undefined}
                knownDIDRegistry={knownDIDRegistry}
                isFrontOverride={isFrontOverride}
                setIsFrontOverride={setIsFrontOverride}
                hideNavButtons={hideNavButtons}
                hideAwardedTo={hideAwardedTo}
                showDetailsBtn={showDetailsBtn}
                hideQRCode={hideQRCode}
                onMediaClick={onMediaClick}
                onMediaAttachmentClick={handleMediaAttachmentClick}
                enableLightbox={true}
                bottomButton={bottomButton}
                customLinkedCredentialsComponent={customLinkedCredentialsComponent}
                customBodyContentSlot={customBodyContentSlot}
                onDotsClick={onDotsClick}
                unknownVerifierTitle={unknownVerifierTitle}
                formattedDisplayType={subtitleDisplayType}
                onVerifierClick={openCredentialIssuerPopover}
            />
            <CredentialIssuerPopover {...credentialIssuerPopoverProps} />
        </>
    );
};

export default VCDisplayCardWrapper2;
