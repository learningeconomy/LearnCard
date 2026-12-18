import React, { useState, useMemo, useEffect } from 'react';
import { useKnownDIDRegistry } from 'learn-card-base/hooks/useRegistry';
import BoostFooter from 'learn-card-base/components/boost/boostFooter/BoostFooter';
import CredentialIssuerPopover, {
    useCredentialIssuerPopover,
} from 'learn-card-base/components/CredentialBadge/CredentialIssuerPopover';
import { getVCDisplayCardVariant, VCDisplayCard2 } from '@learncard/react';

import { VC, VerificationItem } from '@learncard/types';
import { useWallet, BoostCategoryOptionsEnum } from 'learn-card-base';
import { useHighlightedCredentials } from '../../../../hooks/useHighlightedCredentials';
import { getRoleFromCred, getScoutsNounForRole } from '../../../../helpers/troop.helpers';
import { AppContent, AppFooter, AppPage } from 'learn-card-base/ui/chrome';
import { AppRow } from 'learn-card-base/ui/layout';

type IssueHistory = {
    id?: string | number;
    name?: string;
    thumb?: string;
    date?: string;
};

type BoostPreviewProps = {
    credential: VC;
    verificationItems?: VerificationItem[];
    categoryType: BoostCategoryOptionsEnum;
    customThumbComponent: React.ReactNode;
    customBodyCardComponent: React.ReactNode;
    customFooterComponent: React.ReactNode;
    issueHistory?: IssueHistory[];
    issueeOverride?: string;
    issuerOverride?: string;
    handleCloseModal: () => void;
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
    handleShareBoost?: () => void;
    unknownVerifierTitle?: string;
};
enum BoostPreviewTypeEnum {
    managed,
    earned,
}

const BoostPreview: React.FC<BoostPreviewProps> = ({
    credential,
    verificationItems,
    categoryType,
    issueHistory,
    issueeOverride,
    issuerOverride,
    handleCloseModal,
    customThumbComponent,
    customBodyCardComponent,
    customFooterComponent,
    unknownVerifierTitle: unknownVerifierTitleProp,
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
    handleShareBoost,
}) => {
    const { initWallet } = useWallet();
    const { credentialIssuerPopoverProps, openCredentialIssuerPopover } =
        useCredentialIssuerPopover();
    const issuerDid =
        typeof credential?.issuer === 'string' ? credential.issuer : credential?.issuer?.id;
    // Extract user ID from DID (e.g., "jpgclub" from "did:web:localhost%3A4000:users:jpgclub")
    const profileID = issuerDid?.split(':').pop();

    const { data: knownDIDRegistry } = useKnownDIDRegistry(profileID);
    const { credentials: highlightedCreds } = useHighlightedCredentials(
        unknownVerifierTitleProp ? undefined : profileID
    );
    const [vcVerifications, setVCVerifications] = useState<VerificationItem[]>([]);
    const [isFront, setIsFront] = useState(true);

    const unknownVerifierTitle = useMemo(() => {
        if (unknownVerifierTitleProp) return unknownVerifierTitleProp;
        if (!highlightedCreds || highlightedCreds.length === 0) return undefined;

        const role = getRoleFromCred(highlightedCreds[0]);
        return getScoutsNounForRole(role); // Just the role, no "Verified" prefix
    }, [highlightedCreds, unknownVerifierTitleProp]);

    useEffect(() => {
        const verify = async () => {
            const wallet = await initWallet();
            const verifications = await wallet?.invoke?.verifyCredential(credential, {}, true);
            setVCVerifications(verifications);
        };

        verify();
    }, [credential]);

    const verifications = showVerifications ? verificationItems || vcVerifications : [];

    const isCertificate = credential?.display?.displayType === 'certificate';
    const isID =
        credential?.display?.displayType === 'id' ||
        categoryType === BoostCategoryOptionsEnum.membership ||
        categoryType === BoostCategoryOptionsEnum.id;
    const shouldUseHostCardPadding = getVCDisplayCardVariant(credential, categoryType) !== 'ribbon';
    let _categoryType = categoryType;

    const bgImage = credential?.display?.backgroundImage;
    const showBackground = bgImage && isCertificate;

    let customRibbonCategoryComponent;

    if (categoryType === BoostCategoryOptionsEnum.socialBadge) {
        customRibbonCategoryComponent = (
            <span className="uppercase text-[14px] font-[600] leading-[25px] select-none text-sp-blue-dark-ocean">
                Boost
            </span>
        );
    } else if (categoryType === BoostCategoryOptionsEnum.membership) {
        customRibbonCategoryComponent = (
            <span
                className={`uppercase text-[14px] font-[600] leading-[12px] select-none text-sp-green-base`}
            >
                Troop
            </span>
        );
        _categoryType = BoostCategoryOptionsEnum.id;
    }

    let handleShare, handleDotMenu;

    return (
        <AppPage>
            <AppContent
                fullscreen
                className={`flex items-center justify-center ion-padding boost-cms-preview transition-colors [&>.app-content-scroll]:px-0 gradient-mask-b-90`}
            >
                <AppRow
                    className={`flex flex-col items-center justify-center overflow-x-auto pb-32 ${boostPreviewWrapperCustomClass} ${
                        shouldUseHostCardPadding ? 'px-1' : ''
                    } ${isCertificate ? 'pt-14 md:pt-20' : ''} ${
                        isID ? 'px-0! mt-[calc(20px+var(--ion-safe-area-top,0px))]' : ''
                    }`}
                >
                    <section
                        className={`w-full mt-[var(--ion-safe-area-top,0px)] ${
                            shouldUseHostCardPadding ? 'px-6' : ''
                        }`}
                    >
                        <VCDisplayCard2
                            credential={credential}
                            issueeOverride={issueeOverride}
                            issuerOverride={issuerOverride}
                            issueHistory={issueHistory}
                            categoryType={categoryType}
                            verificationItems={vcVerifications}
                            customThumbComponent={customThumbComponent}
                            customBodyCardComponent={customBodyCardComponent}
                            customFooterComponent={customFooterComponent}
                            subjectDID={subjectDID}
                            subjectImageComponent={subjectImageComponent}
                            issuerImageComponent={issuerImageComponent}
                            customDescription={customDescription}
                            customCriteria={customCriteria}
                            customIssueHistoryComponent={customIssueHistoryComponent}
                            enableLightbox
                            titleOverride={titleOverride}
                            knownDIDRegistry={knownDIDRegistry}
                            handleXClick={isCertificate ? handleCloseModal : undefined}
                            hideIssueDate={hideIssueDate}
                            customRibbonCategoryComponent={customRibbonCategoryComponent}
                            hideNavButtons
                            isFrontOverride={isFront}
                            setIsFrontOverride={setIsFront}
                            qrCodeOnClick={qrCodeOnClick}
                            hideQRCode={hideQRCode}
                            unknownVerifierTitle={unknownVerifierTitle}
                            onVerifierClick={openCredentialIssuerPopover}
                        />
                    </section>
                </AppRow>
            </AppContent>
            <AppFooter
                mode="ios"
                className="w-full flex justify-center items-center p-[0px] m-[0px] ion-no-border absolute bottom-0"
            >
                <AppRow className="relative z-10 w-full flex justify-center items-center gap-8">
                    <BoostFooter
                        handleX={handleCloseModal}
                        handleDetails={isFront ? () => setIsFront(!isFront) : undefined}
                        handleBack={!isFront ? () => setIsFront(!isFront) : undefined}
                        handleShare={handleShareBoost}
                        handleDotMenu={onDotsClick}
                    />
                </AppRow>
            </AppFooter>
            <CredentialIssuerPopover {...credentialIssuerPopoverProps} />
        </AppPage>
    );
};

export default BoostPreview;
