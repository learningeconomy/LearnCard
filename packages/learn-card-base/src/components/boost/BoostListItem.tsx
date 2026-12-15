import React, { useMemo } from 'react';
import moment from 'moment';
import useGetIssuerName from 'learn-card-base/hooks/useGetIssuerName';
import { useKnownDIDRegistry } from 'learn-card-base/hooks/useRegistry';
import ThreeDots from 'learn-card-base/svgs/ThreeDots';
import CredentialVerificationDisplay from '../CredentialBadge/CredentialVerificationDisplay';
import BadgeThumbnailImg from '../CredentialBadge/BadgeThumbnailImg';
import { isDid, formatDidDisplayName, getLifecycleTreatment } from '@learncard/react';
import {
    getAchievementType,
    getAchievementTypeDisplayText,
    getIssuer,
    getIssuanceDate,
    getCredentialName,
} from 'learn-card-base/helpers/credentialHelpers';
import { CredentialCategory, CredentialCategoryEnum, categoryMetadata } from 'learn-card-base';
import { VC } from '@learncard/types';
import BoostTextSkeleton, { BoostSkeleton } from './boostSkeletonLoaders/BoostSkeletons';
import { BrandingEnum } from '../headerBranding/headerBrandingHelpers';
import {
    DisplayTypeEnum,
    getAttachmentTypeIcon,
    getDisplayIcon,
} from 'learn-card-base/helpers/display.helpers';
import CredentialMediaBadge from '../CredentialBadge/CredentialMediaBadge';
import { BoostMediaOptionsEnum } from './boost';
import { newCredsStore } from 'learn-card-base/stores/newCredsStore';
import DotIcon from '../../svgs/DotIcon';
import { CredentialLifecycleStatus } from '../CredentialBadge/CredentialStatusSealIcon';
import { useI18nLocale, useT } from 'learn-card-base/i18n';
import {
    getCredentialExpirationDate,
    hasCredentialExpired,
} from '../../helpers/credentialExpiration';
import { AppRow } from 'learn-card-base/ui/layout';

const DISPLAY_TYPE_KEYS: Record<string, string> = {
    Badge: 'badge',
    Boost: 'badge',
    Qualification: 'qualifications',
    Qualifications: 'qualifications',
    Family: 'family',
    Achievement: 'achievement',
    Course: 'course',
    Study: 'course',
    Membership: 'membership',
    Skill: 'skill',
    ID: 'id',
    Experience: 'experience',
    'Work History': 'experience',
    Portfolio: 'portfolio',
    Accomplishment: 'portfolio',
    Assistance: 'assistance',
    Accommodation: 'assistance',
};

export const formatRelativeDate = (date: string, locale: string, now = Date.now()): string => {
    const timestamp = new Date(date).getTime();
    if (Number.isNaN(timestamp)) return '';

    const seconds = Math.round((timestamp - now) / 1000);
    const units: [Intl.RelativeTimeFormatUnit, number][] = [
        ['year', 31_536_000],
        ['month', 2_592_000],
        ['week', 604_800],
        ['day', 86_400],
        ['hour', 3_600],
        ['minute', 60],
        ['second', 1],
    ];
    const [unit, divisor] = units.find(([, size]) => Math.abs(seconds) >= size) ?? units.at(-1)!;

    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
        Math.round(seconds / divisor),
        unit
    );
};

type BoostListItemProps = {
    title?: string;
    issuerName?: string;
    categoryType?: CredentialCategory;
    onClick?: () => void;
    'data-iam-anchor'?: string;
    onOptionsClick?: () => void;
    credential: VC;
    loading?: boolean;
    branding?: BrandingEnum;
    linkedCredentialsCount?: number;
    linkedCredentialsClassName?: string;
    displayType?: string;
    thumbImgSrc?: string;
    managedBoost?: boolean;
    uri?: string;
    indicatorColor?: string;
    unknownVerifierTitle?: string;
    relativeDate?: boolean;
    compact?: boolean;
    lifecycleStatus?: CredentialLifecycleStatus;
    trustedVerifierOnly?: boolean;
};

const DEFAULT_BG_COLOR = 'bg-white';

const BoostListItem: React.FC<BoostListItemProps> = ({
    title,
    issuerName: resolvedIssuerName,
    credential,
    categoryType = CredentialCategoryEnum.achievement,
    onClick,
    onOptionsClick,
    'data-iam-anchor': tourAnchor,
    loading,
    branding,
    linkedCredentialsCount = 0,
    linkedCredentialsClassName,
    displayType,
    thumbImgSrc,
    managedBoost,
    uri,
    indicatorColor,
    unknownVerifierTitle,
    relativeDate = false,
    compact = false,
    lifecycleStatus = 'active',
    trustedVerifierOnly = false,
}) => {
    const t = useT();
    const activeLocale = useI18nLocale();
    // Shared revoked/suspended treatment (kept in sync with the grid card).
    const {
        isInactive,
        mediaStyle: inactiveMediaStyle,
        pillBg,
    } = getLifecycleTreatment(lifecycleStatus);
    const pillLabel = t(`credential.lifecycle.${lifecycleStatus}`);

    const newCreds = newCredsStore.use.newCreds();
    const newCredsForCategory = newCreds?.[categoryType as CredentialCategory] ?? [];
    const showNewItemIndicator = newCredsForCategory?.includes(uri) ?? false;

    const achievementType = useMemo(() => getAchievementType(credential), [credential]);
    const boostTypeDisplayName = useMemo(
        () => getAchievementTypeDisplayText(achievementType, categoryType),
        [achievementType, categoryType]
    );
    const localizedBoostTypeDisplayName =
        DISPLAY_TYPE_KEYS[boostTypeDisplayName] != null
            ? t(`credential.category.${DISPLAY_TYPE_KEYS[boostTypeDisplayName]}`)
            : boostTypeDisplayName;

    const issuanceDateDisplay = useMemo(() => {
        if (relativeDate) {
            return formatRelativeDate(getIssuanceDate(credential), activeLocale);
        }

        const dateValue = credential?.issuanceDate || credential?.validFrom;
        return moment(dateValue).locale(activeLocale).format('MMMM DD YYYY');
    }, [activeLocale, credential, relativeDate]);
    const expirationDate = getCredentialExpirationDate(credential);
    const isExpired = hasCredentialExpired(credential);

    const { subColor } = categoryMetadata[categoryType];

    const fallbackIssuerName = useGetIssuerName(credential, !resolvedIssuerName);
    const displayTitle = title || getCredentialName(credential);

    const bgColors = useMemo(() => {
        const baseColors = {
            [CredentialCategoryEnum.learningHistory]: 'bg-emerald-500',
            [CredentialCategoryEnum.socialBadge]: 'bg-cyan-500',
            [CredentialCategoryEnum.achievement]: 'bg-orange-300',
            [CredentialCategoryEnum.qualifications]: 'bg-emerald-500',
            [CredentialCategoryEnum.accomplishment]: 'bg-lime-300',
            [CredentialCategoryEnum.workHistory]: 'bg-blue-300',
            [CredentialCategoryEnum.accommodation]: 'bg-amber-300',
            [CredentialCategoryEnum.id]: 'bg-teal-400',
            [CredentialCategoryEnum.membership]: 'bg-teal-400',
            [CredentialCategoryEnum.meritBadge]: 'bg-teal-400',
        };

        if (branding === BrandingEnum.scoutPass) {
            baseColors[CredentialCategoryEnum.socialBadge] = 'bg-sp-white-opacity-95';
            baseColors[CredentialCategoryEnum.membership] = 'bg-sp-white-opacity-95';
            baseColors[CredentialCategoryEnum.meritBadge] = 'bg-sp-white-opacity-95';
        }

        return baseColors;
    }, [branding]);

    const issuerId = useMemo(() => {
        const issuer = getIssuer(credential);
        return typeof issuer === 'string' ? issuer : issuer?.id;
    }, [credential]);
    const issuerDid = issuerId && isDid(issuerId) ? issuerId : undefined;
    const { data: issuerRegistry } = useKnownDIDRegistry(issuerId);
    const trustedIssuerName =
        issuerRegistry?.source === 'trusted'
            ? issuerRegistry.results.matchingIssuers?.[0]?.issuer?.federation_entity
                  ?.organization_name
            : undefined;
    const resolvedName = resolvedIssuerName?.trim();
    const hasResolvedDisplayName =
        resolvedName &&
        resolvedName !== issuerId &&
        !isDid(resolvedName) &&
        !/^(?:https?:\/\/|urn:)/i.test(resolvedName);
    const issuerName =
        (hasResolvedDisplayName ? resolvedIssuerName : undefined) ||
        trustedIssuerName ||
        resolvedIssuerName ||
        fallbackIssuerName;
    const issuerNode: React.ReactNode =
        issuerName && !isDid(issuerName) ? (
            issuerName
        ) : issuerDid ? (
            <>
                <span className="font-semibold text-grayscale-900">Digital ID:</span>{' '}
                <span className="text-grayscale-500 underline">
                    {formatDidDisplayName(issuerDid)}
                </span>
            </>
        ) : null;

    const backgroundColor = useMemo(
        () => (loading ? 'bg-white' : DEFAULT_BG_COLOR),
        [loading, bgColors, categoryType]
    );

    const DisplayIcon = getDisplayIcon(displayType as DisplayTypeEnum);

    const isMediaDisplay = displayType === DisplayTypeEnum.Media;
    // Compact rows can't fit the 120px media preview badge; they fall back to the
    // standard small circular thumbnail like every other row.
    const showMediaBadge = isMediaDisplay && !compact;
    const attachments = credential?.attachments ?? [];
    const attachment = attachments?.[0];
    const { AttachmentIcon, title: attachmentTitle } = getAttachmentTypeIcon(
        attachment?.type as BoostMediaOptionsEnum,
        attachment?.fileType
    );
    const attachmentFileName = attachment?.fileName;
    const attachmentUrl = attachment?.url;
    const compactMediaThumb =
        isMediaDisplay && compact
            ? attachments.find(a => a.type === BoostMediaOptionsEnum.photo)?.url
            : undefined;

    if (loading) {
        return (
            <AppRow
                className={`rounded-[15px] p-[8px] w-full flex gap-[10px] items-center ${backgroundColor}`}
                data-testid="boost-list-item-loading"
            >
                <div className="relative h-[40px] w-[40px]">
                    <BoostSkeleton
                        containerClassName="w-full h-full"
                        skeletonStyles={{ borderRadius: '100%' }}
                    />
                </div>

                <div className="flex flex-col items-start text-[14px] font-poppins w-[50%] space-y-v3-1">
                    <BoostTextSkeleton
                        containerClassName="w-[60%]"
                        skeletonStyles={{ width: '100%' }}
                    />
                    <BoostTextSkeleton
                        containerClassName="w-[40%]"
                        skeletonStyles={{ width: '100%' }}
                    />
                    <BoostTextSkeleton
                        containerClassName="w-[40%]"
                        skeletonStyles={{ width: '100%' }}
                    />
                </div>
            </AppRow>
        );
    }

    const newItemIndicator = showNewItemIndicator ? (
        <span className="inline-block mr-[2px]">
            <DotIcon className={`text-${indicatorColor}`} />
        </span>
    ) : null;

    const rowPadding = showMediaBadge ? '' : compact ? 'p-[4px]' : 'p-[8px]';
    const rowGap = compact ? 'gap-[8px]' : 'gap-[10px]';
    const thumbSize = compact ? 'h-[34px] w-[34px]' : 'h-[40px] w-[40px]';
    const textBlockSize = compact ? 'text-[13px]' : 'text-[14px]';
    const verificationIconClass = compact
        ? 'w-[14px]! h-[14px]! min-w-[14px]! min-h-[14px]! mr-1 z-50'
        : 'w-[20px]! h-[20px]! min-w-[20px]! min-h-[20px]! mr-1 z-50';

    const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
        if (event.target !== event.currentTarget) return;
        if (!onClick || (event.key !== 'Enter' && event.key !== ' ')) return;

        event.preventDefault();
        event.currentTarget.click();
    };

    return (
        <AppRow
            className={`${rowPadding} rounded-[15px] relative overflow-hidden w-full flex ${rowGap} items-center ${backgroundColor} z-[2] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                onClick ? 'cursor-pointer' : ''
            }`}
            onClick={onClick}
            role={onClick ? 'button' : undefined}
            tabIndex={onClick ? 0 : undefined}
            onKeyDown={onClick ? handleKeyDown : undefined}
            data-iam-anchor={tourAnchor}
            data-testid="boost-list-item"
        >
            {showMediaBadge ? (
                <div
                    className="relative min-h-[100px] max-w-[100px] flex-1 flex items-center justify-center relative"
                    style={inactiveMediaStyle}
                >
                    <CredentialMediaBadge
                        credential={credential}
                        backgroundColor={backgroundColor}
                        badgeContainerCustomClass="m-0!"
                        showIcon={false}
                        playIconClassName="w-[30px]! h-[30px]!"
                    />
                </div>
            ) : (
                <div
                    className={`relative ${thumbSize} rounded-full bg-${subColor}`}
                    style={inactiveMediaStyle}
                >
                    <BadgeThumbnailImg
                        src={
                            thumbImgSrc ||
                            compactMediaThumb ||
                            (typeof credential?.image === 'string' && credential.image) ||
                            credential?.credentialSubject?.image ||
                            credential?.boostCredential?.image ||
                            ''
                        }
                        className="rounded-full object-cover h-full w-full"
                    />
                </div>
            )}

            <div
                className={`flex flex-col items-start ${textBlockSize} font-poppins flex-1 min-w-0`}
            >
                {showMediaBadge && (
                    <h3 className="text-grayscale-900 font-semibold truncate w-full leading-tight">
                        {displayTitle}
                    </h3>
                )}
                {showMediaBadge && (
                    <>
                        {attachmentFileName ? (
                            <span className="text-grayscale-500 font-normal">
                                {newItemIndicator} {attachmentTitle}
                            </span>
                        ) : (
                            <a
                                onClick={e => e.stopPropagation()}
                                href={attachmentUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-grayscale-500 font-normal truncate w-full"
                            >
                                {newItemIndicator} {attachmentUrl}
                            </a>
                        )}
                    </>
                )}
                {!showMediaBadge && (
                    <div className="flex items-center gap-1.5 w-full min-w-0">
                        <h3 className="text-grayscale-900 font-semibold truncate min-w-0 leading-tight">
                            {displayTitle}
                        </h3>
                        {isInactive && (
                            <span
                                className="shrink-0 rounded-full px-[6px] py-[1px] text-[9px] font-extrabold uppercase tracking-wide text-white"
                                style={{ backgroundColor: pillBg }}
                            >
                                {pillLabel}
                            </span>
                        )}
                    </div>
                )}
                {!showMediaBadge && !compact && (
                    <span className="text-grayscale-500 font-normal">
                        {newItemIndicator} {boostTypeDisplayName}
                    </span>
                )}

                <span
                    className={`font-normal flex items-center w-full min-w-0 ${
                        compact
                            ? 'text-grayscale-600 text-xs leading-tight mt-0.5'
                            : 'text-grayscale-800'
                    }`}
                >
                    {(isMediaDisplay || displayType !== DisplayTypeEnum.Media) && !managedBoost && (
                        <CredentialVerificationDisplay
                            managedBoost={managedBoost}
                            credential={credential}
                            iconClassName={verificationIconClass}
                            unknownVerifierTitle={unknownVerifierTitle}
                            lifecycleStatus={lifecycleStatus}
                            trustedOnly={trustedVerifierOnly}
                        />
                    )}
                    {compact ? (
                        <>
                            {newItemIndicator}
                            {localizedBoostTypeDisplayName && (
                                <span className="truncate min-w-0">
                                    {localizedBoostTypeDisplayName}
                                </span>
                            )}
                            {localizedBoostTypeDisplayName && (
                                <span className="shrink-0 mx-1 text-grayscale-400">·</span>
                            )}
                            <span className="shrink-0 whitespace-nowrap">
                                {issuanceDateDisplay}
                            </span>
                        </>
                    ) : (
                        <>
                            {issuerNode && <span className="truncate min-w-0">{issuerNode}</span>}
                            {issuerNode && (
                                <span className="shrink-0 px-1.5 text-grayscale-400">•</span>
                            )}
                            <span className="shrink-0 whitespace-nowrap">
                                {issuanceDateDisplay}
                            </span>
                        </>
                    )}
                </span>
                {expirationDate && (
                    <span
                        className={`text-xs ${isExpired ? 'text-amber-700 font-semibold' : 'text-grayscale-500'}`}
                    >
                        {t(isExpired ? 'credential.lifecycle.expired' : 'credential.expires')}{' '}
                        {new Intl.DateTimeFormat(activeLocale, { dateStyle: 'medium' }).format(
                            new Date(expirationDate)
                        )}
                    </span>
                )}
            </div>

            {onOptionsClick && (
                <div
                    onClick={e => e.stopPropagation()}
                    className={`self-stretch flex items-center bg-white ${
                        isMediaDisplay ? 'p-[8px]' : ''
                    }`}
                >
                    <button
                        onClick={e => {
                            e.stopPropagation();
                            onOptionsClick();
                        }}
                        className="flex h-full! items-start justify-start h-[20px] w-[20px] ml-auto bg-white"
                        aria-label="More options"
                    >
                        <ThreeDots className="text-grayscale-900" />
                    </button>
                </div>
            )}

            {linkedCredentialsCount > 0 && (
                <div
                    className={`flex-1 absolute right-0 bottom-0 w-[66px] h-[35px] flex items-center justify-center z-[3] rounded-tl-[10px]  ${linkedCredentialsClassName}`}
                >
                    {/* Dynamic display-type icon selected from the established icon registry. */}
                    {/* eslint-disable-next-line react-hooks/static-components */}
                    <DisplayIcon className="w-[20px] h-[20px]" />
                    <span className="text-white font-semibold text-[14px] ml-1">
                        +{linkedCredentialsCount}
                    </span>
                </div>
            )}
        </AppRow>
    );
};

export default BoostListItem;
