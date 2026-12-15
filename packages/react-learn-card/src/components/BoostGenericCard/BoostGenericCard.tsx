import React from 'react';
import { BoostGenericCardProps, WalletCategoryTypes } from '../../types';
import { TYPE_TO_IMG_SRC, TYPE_TO_WALLET_DARK_COLOR } from '../../constants';
import { DisplayTypeEnum, getDisplayIcon } from '../../helpers/display.helpers';
import AlignmentSkillsCount from './AlignmentSkillsCount';
import ThreeDotVertical from '../svgs/ThreeDotVertical';
import { CircleCheckButton } from '../CircleCheckButton';
import BadgeThumbnailImg from '../BadgeThumbnailImg/BadgeThumbnailImg';
import { getLifecycleTreatment } from '../../helpers/lifecycle.helpers';
import { useT } from '../../i18n';

export const BoostGenericCard: React.FC<BoostGenericCardProps> = ({
    title,
    customTitle,
    thumbImgSrc,
    customThumbClass = '',
    customHeaderClass = '',
    type = WalletCategoryTypes.achievements,
    className,
    onCheckClick,
    showChecked,
    checkStatus,
    customThumbComponent,
    innerOnClick,
    openDisabled,
    openButtonAttributes,
    'data-iam-anchor': tourAnchor,
    bgImgSrc,
    issuerName,
    customIssuerName,
    dateDisplay,
    customDateDisplay,
    optionsTriggerOnClick,
    verifierBadge,
    credential,
    isInSkillsModal,
    displayType,
    linkedCredentialsCount = 0,
    linkedCredentialsClassName = '',
    checkBtnClass = '',
    lifecycleStatus = 'active',
}) => {
    const t = useT();
    const titleId = React.useId();
    const issuerId = `${titleId}-issuer`;
    const openLabel = openButtonAttributes?.['aria-label'];
    const thumbClass = TYPE_TO_WALLET_DARK_COLOR[type]
        ? `bg-${TYPE_TO_WALLET_DARK_COLOR[type]}`
        : 'bg-grayscale-50';
    const defaultThumbClass = `small-boost-card-thumb flex h-[110px] w-[110px] my-[10px] mx-auto ${thumbClass} overflow-hidden flex-col justify-center items-center rounded-full ${customThumbClass}`;
    const imgSrc = thumbImgSrc?.trim() !== '' ? thumbImgSrc : TYPE_TO_IMG_SRC[type];

    const handleInnerClick = () => innerOnClick?.();
    const handleOptionsClick = () => optionsTriggerOnClick?.();

    // Shared revoked/suspended treatment (see getLifecycleTreatment). Inline styles are
    // used (not Tailwind classes) because the consumer app's Tailwind doesn't scan this
    // package and it ships no utility CSS, so utility classes here have no backing rule.
    const {
        isInactive,
        mediaStyle: inactiveMediaStyle,
        textStyle: inactiveTextStyle,
        pillBg,
    } = getLifecycleTreatment(lifecycleStatus);
    const pillLabel = t(`credential.lifecycle.${lifecycleStatus}`);
    const pillLeft = showChecked ? 'left-[44px]' : 'left-[8px]';

    return (
        <div
            className={`boost-generic-card-wrapper flex bg-white flex-col shadow-bottom relative p-0 w-[160px] h-[285px] rounded-[20px] overflow-hidden ${className}`}
        >
            <button
                data-iam-anchor={tourAnchor}
                id={openButtonAttributes?.id}
                aria-label={openLabel}
                aria-labelledby={openLabel ? undefined : `${titleId} ${issuerId}`}
                type="button"
                disabled={openDisabled}
                className="boost-generic-card-button absolute inset-0 z-10 h-full w-full appearance-none rounded-[20px] border-0 bg-transparent p-0"
                onClick={handleInnerClick}
            />

            {isInactive && (
                <span
                    className={`pointer-events-none absolute top-[8px] ${pillLeft} z-20 rounded-full px-[9px] py-[3px] text-[10px] font-extrabold uppercase tracking-wide text-white`}
                    style={{ backgroundColor: pillBg }}
                >
                    {pillLabel}
                </span>
            )}

            {bgImgSrc && (
                <section
                    className="absolute top-[-50px] left-0 rounded-b-full overflow-hidden z-0"
                    style={inactiveMediaStyle}
                >
                    <img className="h-full w-full object-cover" src={bgImgSrc} />
                </section>
            )}

            {/* Positioned artwork can overlap the opener without intercepting taps. */}
            <div className="pointer-events-none relative flex grow flex-col">
                {/* Preserve the full-width iOS 18 thumbnail and its lifecycle filter (LC-2066). */}
                <div style={{ ...inactiveMediaStyle, width: '100%' }}>
                    {customThumbComponent || (
                        <section className={defaultThumbClass}>
                            {thumbImgSrc?.trim() ? (
                                <BadgeThumbnailImg
                                    className="w-full h-full rounded-full object-cover"
                                    src={thumbImgSrc}
                                    alt="Credential Achievement"
                                />
                            ) : (
                                <img
                                    className="max-w-full p-0 object-cover rounded-full"
                                    src={imgSrc}
                                />
                            )}
                        </section>
                    )}
                </div>

                {/* Details Section: grows to fill available space */}
                <section
                    className={`flex flex-col grow items-center justify-end pt-1 w-full ${
                        linkedCredentialsCount === 0 ? 'pb-[20px]' : ''
                    }`}
                >
                    <div className="px-1 flex flex-col items-center justify-center w-full">
                        {/* Title - dynamically size based on length */}
                        <div id={titleId} className="w-full">
                            {customTitle || (
                                <p
                                    className={`
                                    ${customHeaderClass}
                                    font-medium text-center text-grayscale-900 line-clamp-2
                                    h-[50px] flex items-center justify-center
                                    ${
                                        (title?.length ?? 0) > 35
                                            ? 'text-[13px] leading-tight'
                                            : 'text-[16px]'
                                    }
                                `}
                                    style={inactiveTextStyle}
                                    title={title}
                                >
                                    {title}
                                </p>
                            )}
                        </div>

                        {/* Verifier & Issuer */}
                        <div className="mt-1 w-full px-4 text-center">
                            <div className="line-clamp-2 wrap-break-word text-[12px] leading-snug text-grayscale-700">
                                {verifierBadge && (
                                    <div className="pointer-events-auto relative z-20 mr-1 inline-block align-middle">
                                        {verifierBadge}
                                    </div>
                                )}
                                <div id={issuerId} className="inline">
                                    {customIssuerName || (
                                        <span className="font-bold" style={inactiveTextStyle}>
                                            {issuerName}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Date */}
                        {customDateDisplay || (
                            <span className="text-[11px] text-grayscale-700 mt-1">
                                {dateDisplay}
                            </span>
                        )}

                        {/* Skills count if in modal */}
                        {isInSkillsModal && credential && (
                            <AlignmentSkillsCount credential={credential} className="mt-[16px]" />
                        )}
                    </div>

                    {/* Linked Credentials moved inside details */}
                    {linkedCredentialsCount > 0 && (
                        <div
                            className={`mt-auto flex items-center justify-center py-1 w-full ${linkedCredentialsClassName}`}
                        >
                            {React.createElement(getDisplayIcon(displayType as DisplayTypeEnum), {
                                className: 'h-[20px] w-[20px] text-grayscale-900',
                            })}
                            <span className="ml-1 text-sm font-semibold text-grayscale-900">
                                +{linkedCredentialsCount} Linked
                            </span>
                        </div>
                    )}
                </section>
            </div>

            {optionsTriggerOnClick && (
                <button
                    type="button"
                    aria-label={t('credential.moreOptions')}
                    className="absolute top-[5px] right-[5px] z-20 flex h-[30px] w-[30px] cursor-pointer appearance-none items-center justify-center rounded-full border-0 bg-white/70 p-0"
                    onClick={handleOptionsClick}
                >
                    <ThreeDotVertical className="h-[20px] w-[20px] text-grayscale-900" />
                </button>
            )}

            {/* Optional Check Button overlay */}
            {showChecked && (
                <div className="absolute top-[5px] left-[5px] z-20">
                    <CircleCheckButton
                        checked={checkStatus}
                        onClick={onCheckClick}
                        className={checkBtnClass}
                    />
                </div>
            )}
        </div>
    );
};

export default BoostGenericCard;
