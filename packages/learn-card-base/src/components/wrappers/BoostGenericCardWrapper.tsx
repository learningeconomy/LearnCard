import React from 'react';

import { BoostGenericCard } from '@learncard/react';
import BoostListItem from '../boost/BoostListItem';

import { VC } from '@learncard/types';
import { CredentialCategory } from 'learn-card-base/types/credentials';
import { WalletCategoryTypes } from '../IssueVC/types';
import { BoostCategoryOptionsEnum } from 'learn-card-base';
import {
    BoostPageViewMode,
    BoostPageViewModeType,
} from '../earned-and-managed-tabs/EarnedAndManagedTabs';
import CredentialVerificationDisplay from '../CredentialBadge/CredentialVerificationDisplay';
import { CredentialLifecycleStatus } from '../CredentialBadge/CredentialStatusSealIcon';
import { BrandingEnum } from '../headerBranding/headerBrandingHelpers';

type BoostGenericCardWrapperProps = {
    title?: string;
    customTitle?: React.ReactNode | undefined;
    className?: string;
    type?: WalletCategoryTypes;
    categoryType?: CredentialCategory;
    thumbImgSrc?: string;
    customThumbClass?: string;
    customHeaderClass?: string;
    showChecked?: boolean;
    checkStatus?: boolean;
    onCheckClick?: () => void;
    customThumbComponent?: React.ReactNode;
    innerOnClick?: () => void;
    openDisabled?: boolean;
    openButtonAttributes?: Pick<React.ComponentPropsWithoutRef<'button'>, 'id' | 'aria-label'>;
    bgImgSrc?: string;
    issuerName?: string;
    customIssuerName?: React.ReactNode | undefined;
    optionsTriggerOnClick?: () => void;
    dateDisplay?: string;
    customDateDisplay?: React.ReactNode | undefined;
    boostPageViewMode?: BoostPageViewModeType;
    credential?: VC;
    loading?: boolean;
    branding?: BrandingEnum;
    isInSkillsModal?: boolean;
    linkedCredentialsCount?: number;
    linkedCredentialsClassName?: string;
    displayType?: string;
    uri?: string;
    indicatorColor?: string;
    unknownVerifierTitle?: string;
    relativeDate?: boolean;
    compact?: boolean;
    isCLR?: boolean;
    lifecycleStatus?: CredentialLifecycleStatus;
    trustedVerifierOnly?: boolean;
};

export const BoostGenericCardWrapper: React.FC<BoostGenericCardWrapperProps> = ({
    title,
    customTitle,
    thumbImgSrc,
    customThumbClass = '',
    customHeaderClass = '',
    type = WalletCategoryTypes.achievements,
    categoryType,
    className,
    onCheckClick,
    showChecked,
    checkStatus,
    customThumbComponent,
    innerOnClick,
    openDisabled,
    openButtonAttributes,
    bgImgSrc,
    issuerName,
    customIssuerName,
    dateDisplay,
    customDateDisplay,
    optionsTriggerOnClick,
    boostPageViewMode = BoostPageViewMode.Card,
    credential,
    loading,
    branding,
    isInSkillsModal,
    linkedCredentialsCount,
    linkedCredentialsClassName,
    displayType,
    uri,
    indicatorColor,
    unknownVerifierTitle,
    relativeDate,
    compact,
    isCLR,
    lifecycleStatus = 'active',
    trustedVerifierOnly,
}) => {
    const tourAnchor = isCLR && innerOnClick && !loading ? 'learning-history.detail' : undefined;
    if (boostPageViewMode === BoostPageViewMode.List) {
        return (
            <BoostListItem
                data-iam-anchor={tourAnchor}
                credential={credential}
                title={title}
                issuerName={issuerName}
                categoryType={categoryType}
                onClick={innerOnClick}
                onOptionsClick={optionsTriggerOnClick}
                loading={loading}
                branding={branding}
                linkedCredentialsCount={linkedCredentialsCount}
                linkedCredentialsClassName={linkedCredentialsClassName}
                displayType={displayType}
                thumbImgSrc={thumbImgSrc}
                indicatorColor={indicatorColor}
                uri={uri}
                unknownVerifierTitle={unknownVerifierTitle}
                relativeDate={relativeDate}
                compact={compact}
                lifecycleStatus={lifecycleStatus}
                trustedVerifierOnly={trustedVerifierOnly}
            />
        );
    }

    return (
        <BoostGenericCard
            data-iam-anchor={tourAnchor}
            innerOnClick={innerOnClick}
            openDisabled={openDisabled}
            openButtonAttributes={openButtonAttributes}
            onCheckClick={onCheckClick}
            showChecked={showChecked}
            checkStatus={checkStatus}
            optionsTriggerOnClick={optionsTriggerOnClick}
            className={`${className} h-[275px]! shadow-box-bottom!`}
            customHeaderClass={customHeaderClass}
            customThumbClass={customThumbClass}
            thumbImgSrc={thumbImgSrc}
            dateDisplay={dateDisplay}
            issuerName={issuerName}
            bgImgSrc={bgImgSrc}
            customThumbComponent={customThumbComponent}
            title={title}
            type={type ?? WalletCategoryTypes.achievements}
            boostPageViewMode={boostPageViewMode}
            customTitle={customTitle}
            customDateDisplay={customDateDisplay}
            customIssuerName={customIssuerName}
            verifierBadge={
                loading || isCLR ? null : (
                    <CredentialVerificationDisplay
                        credential={credential}
                        iconClassName="w-[15px]! h-[15px]!"
                        showText={!!unknownVerifierTitle}
                        unknownVerifierTitle={unknownVerifierTitle}
                        lifecycleStatus={lifecycleStatus}
                        trustedOnly={trustedVerifierOnly}
                    />
                )
            }
            credential={credential}
            lifecycleStatus={lifecycleStatus}
            isInSkillsModal={isInSkillsModal}
            linkedCredentialsCount={linkedCredentialsCount ?? 0}
            linkedCredentialsClassName={linkedCredentialsClassName}
            displayType={displayType}
        />
    );
};

export default BoostGenericCardWrapper;
