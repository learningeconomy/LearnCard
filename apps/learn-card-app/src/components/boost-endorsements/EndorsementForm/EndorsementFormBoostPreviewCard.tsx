import React, { type JSX } from 'react';

import SlimCaretRight from '../../svgs/SlimCaretRight';
import { sanitizeImageUrl } from '@learncard/helpers';
import { formatLocaleDate } from '../../../i18n/formatters';
import * as m from '../../../paraglide/messages.js';
import IDDisplayCard from 'learn-card-base/components/id/IDDisplayCard';
import BoostPreview from '../../boost/boostCMS/BoostPreview/BoostPreview';
import NonBoostPreview from '../../boost/boostCMS/BoostPreview/NonBoostPreview';
import CredentialBadgeNew from 'learn-card-base/components/CredentialBadge/CredentialBadgeNew';
import BoostLinkedCredentialsBox from '../../boost/boostLinkedCredentials/BoostLinkedCredentialsBox';
import { createClrRecordNavigator } from '../../clr-renderer/recordNavigation';
import { normalizeClrTranscriptDisplayModel } from 'learn-card-base/helpers/credentials/clr/renderer';

import CredentialVerificationDisplay from 'learn-card-base/components/CredentialBadge/CredentialVerificationDisplay';

import {
    useModal,
    ModalTypes,
    useGetVCInfo,
    DisplayTypeEnum,
    CredentialCategoryEnum,
    CredentialSubjectDisplay,
    BoostCategoryOptionsEnum,
} from 'learn-card-base';
import { VC } from '@learncard/types';
import { ID_CARD_DISPLAY_TYPES } from 'learn-card-base/helpers/credentials/ids';
import {
    formatCredentialDate,
    getCredentialSubject,
    getCredentialSubjectAchievement,
    getClrLinkedCredentials,
    getIssuanceDate,
    getIssuerDid,
    getIssuerName,
    getUrlFromImage,
    isBoostCredential,
} from 'learn-card-base/helpers/credentialHelpers';

export const EndorsementFormBoostPreviewCard: React.FC<{
    credential: VC;
    categoryType: CredentialCategoryEnum;
    className?: string;
    dateFormat?: string;
    showDetails?: boolean;
    existingEndorsements?: VC[];
    clrChild?: { parentTitle?: string };
}> = ({
    credential,
    categoryType,
    className,
    dateFormat = 'MMMM DD YYYY',
    showDetails = false,
    existingEndorsements = [],
    clrChild,
}) => {
    const { newModal, closeModal } = useModal({
        mobile: ModalTypes.FullScreen,
        desktop: ModalTypes.FullScreen,
    });
    const [failedImage, setFailedImage] = React.useState<string>();
    /* eslint-disable prefer-const */
    let {
        issuerName,
        issuerProfile,
        issuerProfileImageElement,

        // subject
        issueeName,
        subjectProfileImageElement,

        // ID overrides
        idDisplayType,
        idIssuerName,
        idIssuerThumbnailSrc,
        showIdIssuerThumbnail,
        idSubjectDID,
        mappedInputs,

        // VC metadata
        title,
        achievementType,
        formattedAchievementType,
        badgeThumbnail,
        isClrCredential,
        linkedCredentialCount,
        address,

        // VC Display Metadata
        displayType,
        idBackgroundImage,
        idDimBackgroundImage,
        idFontColor,
        idAccentColor,
        backgroundImage,
        backgroundColor,

        loading: vcInfoLoading,
    } = useGetVCInfo(credential, categoryType);
    /* eslint-enable prefer-const */

    const isBoost = credential && isBoostCredential(credential);

    const issueDate = formatCredentialDate(credential, dateFormat);

    const isAwardDisplay = displayType === 'award';
    const isCertDisplayType = displayType === 'certificate';
    const isMeritBadge = displayType === 'meritBadge';
    const isID = displayType === DisplayTypeEnum.ID || categoryType === 'ID';

    let customDescription: JSX.Element;

    if (idSubjectDID && idDisplayType === ID_CARD_DISPLAY_TYPES.PermanentResidentCard) {
        customDescription = <CredentialSubjectDisplay credentialSubject={idSubjectDID} />;
    }

    const customLinkedCredentialsComponent =
        linkedCredentialCount > 0 ? (
            <BoostLinkedCredentialsBox
                displayType={displayType}
                credential={credential}
                categoryType={categoryType as BoostCategoryOptionsEnum}
                linkedCredentialCount={linkedCredentialCount}
                linkedCredentials={getClrLinkedCredentials(credential)}
            />
        ) : undefined;

    const previewCredential = () => {
        if (clrChild) {
            // Normalize the disclosed child by itself. The enclosing CLR and its other
            // items are deliberately not included in a child endorsement request.
            const model = normalizeClrTranscriptDisplayModel({
                name: clrChild.parentTitle,
                credentialSubject: { verifiableCredential: [credential] },
            });
            const navigator = createClrRecordNavigator({
                model,
                boost: credential,
                adminMode: false,
                openPanel: panel =>
                    newModal(panel, undefined, {
                        desktop: ModalTypes.Right,
                        mobile: ModalTypes.Right,
                    }),
            });
            navigator.selectRecord(model.records[0]!.id);
            return;
        }

        const earnedBoostIdCardProps = {
            credential: credential,
            categoryType: categoryType,
            issuerOverride: issuerName,
            issueeOverride: issueeName,
            verificationItems: undefined,
            handleCloseModal: () => closeModal(),
            subjectDID: idSubjectDID,
            subjectImageComponent: subjectProfileImageElement,
            issuerImageComponent: issuerProfileImageElement,
            customThumbComponent: isID ? (
                <IDDisplayCard
                    cred={credential}
                    idClassName="p-0 m-0 mt-4 boost-id-preview-body min-h-[160px]"
                    idFooterClassName="p-0 m-0 mt-[-15px] boost-id-preview-footer"
                    customIssuerThumbContainerClass="id-card-issuer-thumb-preview-container"
                    name={title}
                    location={address}
                    issuerThumbnail={idIssuerThumbnailSrc}
                    showIssuerImage={showIdIssuerThumbnail}
                    backgroundImage={idBackgroundImage}
                    dimBackgroundImage={idDimBackgroundImage}
                    fontColor={idFontColor}
                    accentColor={idAccentColor}
                    idIssuerName={idIssuerName}
                    {...mappedInputs}
                />
            ) : (
                <CredentialBadgeNew
                    achievementType={achievementType}
                    boostType={categoryType}
                    badgeThumbnail={badgeThumbnail}
                    badgeCircleCustomClass="w-[170px] h-[170px]"
                />
            ),
            customDescription: customDescription,
            titleOverride: title,
            formattedDisplayType: formattedAchievementType,
            existingEndorsements,
        };

        const earnedBoostModalProps = {
            credential: credential,
            categoryType: categoryType,
            issuerOverride: issuerName,
            issueeOverride: issueeName,
            verificationItems: isBoost ? undefined : [],

            handleCloseModal: () => closeModal(),
            subjectImageComponent: subjectProfileImageElement,
            issuerImageComponent: issuerProfileImageElement,

            customThumbComponent: (
                <CredentialBadgeNew
                    achievementType={achievementType}
                    fallbackCircleText={title}
                    boostType={categoryType}
                    badgeThumbnail={badgeThumbnail}
                    badgeCircleCustomClass="w-[170px] h-[170px]"
                    credential={credential}
                />
            ),
            formattedDisplayType: formattedAchievementType,
            customLinkedCredentialsComponent,
            displayType: displayType,
            existingEndorsements,
        };

        const bgImage = isCertDisplayType || isID || isAwardDisplay ? backgroundImage : undefined;

        const props = isID ? earnedBoostIdCardProps : earnedBoostModalProps;

        if (isBoost) {
            newModal(
                <BoostPreview
                    {...props}
                    showEndorsementBadge
                    existingEndorsements={existingEndorsements}
                />,
                {
                    backgroundImage: bgImage,
                }
            );
        } else {
            newModal(
                <NonBoostPreview
                    {...props}
                    showEndorsementBadge
                    existingEndorsements={existingEndorsements}
                />,
                {
                    backgroundImage: bgImage,
                }
            );
        }
    };

    if (clrChild) {
        const artwork = sanitizeImageUrl(
            getUrlFromImage(credential.image) ||
                getUrlFromImage(getCredentialSubjectAchievement(credential)?.image) ||
                getUrlFromImage(getCredentialSubject(credential)?.image),
            { allowDataUrls: true }
        );
        const sourceIssuer = getIssuerName(credential)?.trim();
        const issuer =
            sourceIssuer && sourceIssuer !== getIssuerDid(credential)
                ? sourceIssuer
                : issuerProfile?.displayName;
        const sourceDate = getIssuanceDate(credential);
        const date = sourceDate ? new Date(sourceDate) : undefined;
        const dateLabel =
            date && Number.isFinite(date.getTime())
                ? formatLocaleDate(date, {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                      timeZone: 'UTC',
                  })
                : undefined;

        return (
            <button
                type="button"
                aria-label={title}
                onClick={previewCredential}
                className="flex w-full items-center gap-3 rounded-[20px] bg-white px-4 py-4 text-start hover:bg-grayscale-50 focus-visible:outline-2 focus-visible:outline-emerald-600"
            >
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="wrap-anywhere text-base leading-snug font-semibold text-grayscale-900">
                        {title}
                    </span>
                    {clrChild.parentTitle && (
                        <span className="wrap-anywhere text-sm text-grayscale-700">
                            {m['endorsement.child.partOf']({ title: clrChild.parentTitle })}
                        </span>
                    )}
                    {(issuer || dateLabel) && (
                        <span className="wrap-anywhere text-sm text-grayscale-600">
                            {issuer && m['endorsement.child.issuedBy']({ issuer })}
                            {issuer && dateLabel && ' · '}
                            {dateLabel && <time dateTime={sourceDate}>{dateLabel}</time>}
                        </span>
                    )}
                </span>
                {artwork && artwork !== failedImage && (
                    <img
                        src={artwork}
                        alt=""
                        className="size-12 shrink-0 rounded-lg object-contain"
                        onError={() => setFailedImage(artwork)}
                    />
                )}
                <span aria-hidden="true" className="shrink-0">
                    <SlimCaretRight className="size-5 text-grayscale-600 rtl:rotate-180" />
                </span>
            </button>
        );
    }

    // The certificate wreath and badge ribbons extend past the badge's layout box.
    const detailPadding = isCertDisplayType
        ? 'pt-4 pb-5'
        : isID || isClrCredential || displayType === DisplayTypeEnum.Media
          ? 'py-4'
          : 'pt-4 pb-6';

    return (
        <button
            type="button"
            aria-label={title}
            onClick={previewCredential}
            className={`mt-2 flex w-full cursor-pointer items-center justify-start gap-4 rounded-[20px] bg-white px-4 text-start shadow-bottom-2-4 focus-visible:outline-2 focus-visible:outline-emerald-600 ${showDetails ? detailPadding : 'pt-2 pb-4'} ${className ?? ''}`}
        >
            <div className="flex shrink-0 items-center justify-start">
                <CredentialBadgeNew
                    achievementType={achievementType}
                    fallbackCircleText={title}
                    boostType={categoryType}
                    badgeThumbnail={badgeThumbnail as string}
                    backgroundImage={backgroundImage as string}
                    backgroundColor={backgroundColor as string}
                    badgeContainerCustomClass={
                        isCertDisplayType || isAwardDisplay || isMeritBadge
                            ? 'hidden'
                            : 'mt-[0px] mb-[8px]'
                    }
                    badgeCircleCustomClass={`w-[80px]! h-[80px] mt-1 ${
                        isAwardDisplay || isMeritBadge ? '' : 'shadow-3xl'
                    }`}
                    badgeRibbonContainerCustomClass={
                        showDetails ? 'left-[34%] bottom-[-20%]' : 'left-[34%] bottom-[-40%]'
                    }
                    badgeRibbonCustomClass="w-[24px]"
                    badgeRibbonIconCustomClass="w-[70%] mt-[4px]"
                    displayType={displayType}
                    credential={credential}
                />
            </div>
            <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                <p className="wrap-anywhere text-left text-sm font-semibold text-grayscale-900">
                    {title}
                </p>
                <p className="text-xs text-grayscale-700 text-left">{formattedAchievementType}</p>
                <p className="flex text-xs text-grayscale-700 text-left">
                    <CredentialVerificationDisplay
                        credential={credential}
                        iconClassName="w-[15px]! h-[15px]! mr-1"
                    />
                    {issuerName} • {issueDate}
                </p>
            </div>
            {showDetails && (
                <span aria-hidden="true" className="shrink-0">
                    <SlimCaretRight className="w-[20px] h-[20px] min-w-[20px] min-h-[20px] text-grayscale-600" />
                </span>
            )}
        </button>
    );
};

export default EndorsementFormBoostPreviewCard;
