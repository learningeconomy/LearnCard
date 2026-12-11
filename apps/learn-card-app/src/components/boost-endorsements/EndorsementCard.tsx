import React from 'react';

import EndorsementButton from './EndorsementButton';
import { IDsIconSolid } from 'learn-card-base/svgs/wallet/IDsIcon';
import CredentialBadgeNew from 'learn-card-base/components/CredentialBadge/CredentialBadgeNew';

import {
    BoostCategoryOptionsEnum,
    CredentialCategoryEnum,
    getBoostMetadata,
    useGetCurrentLCNUser,
    useGetVCInfo,
    useIsLoggedIn,
} from 'learn-card-base';

import { VC } from '@learncard/types';
import { hasEndorsedCredential } from 'learn-card-base/helpers/credentialHelpers';
import * as m from '../../paraglide/messages.js';
import { TransP } from '../../i18n/TransP';

export const EndorsementCard: React.FC<{
    shareCredentialUri?: string;
    credential: VC;
    categoryType: CredentialCategoryEnum;
    existingEndorsements?: VC[];
    clrChild?: React.ComponentProps<typeof EndorsementButton>['clrChild'];
    showRequestHelper?: boolean;
}> = ({
    credential,
    shareCredentialUri,
    categoryType,
    existingEndorsements = [],
    clrChild,
    showRequestHelper = true,
}) => {
    const isLoggedIn = useIsLoggedIn();
    const { currentLCNUser } = useGetCurrentLCNUser();
    const { title, badgeThumbnail, achievementType, displayType, isCurrentUserSubject } =
        useGetVCInfo(credential, categoryType);

    const hasEndorsed =
        currentLCNUser?.did && existingEndorsements?.length > 0
            ? hasEndorsedCredential(existingEndorsements, currentLCNUser?.did)
            : false;

    if (hasEndorsed || !isLoggedIn) return <></>;

    const isIDCategory = categoryType === CredentialCategoryEnum.id;
    const isCertificateDisplayType = displayType === 'certificate';
    const isAwardDisplayType = displayType === 'award';
    const isMediaDisplayType = displayType === 'media';
    const isMeritStyleBadge =
        isAwardDisplayType || categoryType === CredentialCategoryEnum.meritBadge;
    const badgeScaleClass = isCertificateDisplayType
        ? 'w-[120px] min-w-[120px] scale-[0.7]'
        : isMeritStyleBadge
          ? 'w-[138px] min-w-[138px] scale-[0.8]'
          : 'w-full';

    const categoryMeta = getBoostMetadata(
        (categoryType as unknown as BoostCategoryOptionsEnum) ??
            BoostCategoryOptionsEnum.socialBadge
    );
    const CategoryIcon = categoryMeta?.SolidIconComponent ?? categoryMeta?.IconComponent;
    const categoryCircleColor = categoryMeta?.badgeBackgroundColor ?? 'gray-500';

    const renderCredentialBadge = () => {
        if (isIDCategory) {
            return (
                <div className="w-[90px] h-[90px] min-w-[90px] min-h-[90px] rounded-full bg-blue-400 border-4 border-solid border-white flex items-center justify-center overflow-hidden">
                    {badgeThumbnail ? (
                        <img
                            src={badgeThumbnail}
                            alt=""
                            className="w-[70%] h-[70%] rounded-full object-cover border-4 border-solid border-white"
                        />
                    ) : (
                        <IDsIconSolid className="w-[36px] h-[36px] text-white" />
                    )}
                </div>
            );
        }

        if (isMediaDisplayType) {
            return (
                <div
                    className={`w-[90px] h-[90px] min-w-[90px] min-h-[90px] rounded-full border-4 border-solid border-white flex items-center justify-center overflow-hidden bg-${categoryCircleColor}`}
                >
                    <div className="w-[70%] h-[70%] rounded-full border-4 border-solid border-white flex items-center justify-center">
                        {CategoryIcon && <CategoryIcon className="w-[32px] h-[32px] text-white" />}
                    </div>
                </div>
            );
        }

        return (
            <div className="w-[90px] h-[90px] min-w-[90px] min-h-[90px] flex items-center justify-center">
                <div
                    className={`flex flex-col items-center justify-center shrink-0 ${badgeScaleClass}`}
                >
                    <CredentialBadgeNew
                        credential={undefined as never}
                        achievementType={achievementType}
                        fallbackCircleText={title}
                        boostType={categoryType as unknown as BoostCategoryOptionsEnum}
                        badgeThumbnail={badgeThumbnail || ''}
                        showBackgroundImage={false}
                        backgroundImage=""
                        backgroundColor=""
                        badgeCircleCustomClass="w-[90px]! h-[90px]"
                        badgeContainerCustomClass="notification-cred-badge mt-[0px] mb-[0px]"
                        badgeRibbonContainerCustomClass="notification-cred-badge-ribbon my-[0px]"
                        displayType={displayType}
                    />
                </div>
            </div>
        );
    };

    return isCurrentUserSubject ? (
        <div
            className={`flex w-full flex-col items-start gap-4 ${
                clrChild ? '' : 'rounded-[20px] bg-white py-4 pr-4 shadow-bottom-2-4'
            }`}
        >
            {(!clrChild || showRequestHelper) && (
                <div className="flex items-center w-full">
                    {!clrChild && (
                        <div className="ml-2 mr-3 shrink-0">{renderCredentialBadge()}</div>
                    )}
                    <div className="flex items-start">
                        <p className="text-sm text-grayscale-900 text-left">
                            <TransP
                                m={
                                    clrChild
                                        ? m['endorsement.request.header.childText']
                                        : m['endorsement.request.header.text']
                                }
                                values={{ categoryType, title }}
                                components={[<span key="title" className="font-semibold" />]}
                            />
                        </p>
                    </div>
                </div>
            )}

            <div className={`flex w-full items-center ${clrChild ? '' : 'pl-4'}`}>
                <EndorsementButton
                    credential={credential}
                    shareCredentialUri={shareCredentialUri}
                    categoryType={categoryType}
                    clrChild={clrChild}
                />
            </div>
        </div>
    ) : null;
};

export default EndorsementCard;
