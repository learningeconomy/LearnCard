import React from 'react';
import {
    UserProfilePicture,
    switchedProfileStore,
    useCurrentUser,
    useGetCurrentLCNUser,
    walletStore,
} from 'learn-card-base';
import { useIsProfileRestoring } from 'learn-card-base/auth-status/useIsProfileRestoring';
import { SkeletonBlock } from 'learn-card-base/components/skeleton/SkeletonBlock';
import { useTenantBrandingAssets, DEFAULT_BRAND_MARK } from '../../config/brandingAssets';
import { useBrandingConfig } from 'learn-card-base/config/TenantConfigProvider';

import { getIdBackgroundStyles } from '../learncardID-CMS/learncard-cms.helpers';
import { LCNProfile } from '@learncard/types';

type LearnCardIdViewProps = {
    user?: LCNProfile;
};

const LearnCardIdView: React.FC<LearnCardIdViewProps> = ({ user }) => {
    const brandingConfig = useBrandingConfig();
    const currentUser = useCurrentUser();
    const { currentLCNUser } = useGetCurrentLCNUser();
    const { brandMark } = useTenantBrandingAssets();
    // Someone else's ID (`user`) never waits on our own profile.
    const restoring = useIsProfileRestoring() && !user;

    const { displayName, profileId } = currentLCNUser ?? {};

    let idName = displayName || currentUser?.name || currentUser?.email || currentUser?.phoneNumber;
    idName = idName?.length > 20 ? `${idName?.substring(0, 17)}...` : idName;

    if (user?.displayName) idName = user?.displayName;

    const hasParentSwitchedProfiles = switchedProfileStore.use.isSwitchedProfile();

    const backgroundStyles = getIdBackgroundStyles(user?.display ?? currentLCNUser?.display);

    const displayStyles = user?.display ?? currentLCNUser?.display;

    return (
        <div className="rounded-[15px] flex flex-col overflow-hidden relative shadow-bottom-4-4 min-w-[305px]">
            <div
                className="flex gap-[10px] px-[10px] py-[27.5px] bg-contain items-center bg-grayscale-900"
                style={{ ...backgroundStyles, color: displayStyles?.fontColor }}
            >
                {restoring ? (
                    <SkeletonBlock className="h-[80px] w-[80px] shrink-0 rounded-full" />
                ) : (
                    <UserProfilePicture
                        customContainerClass="h-[80px] w-[80px] shrink-0 text-[40px]"
                        customImageClass="h-[80px] w-[80px] shrink-0 text-[40px] object-cover"
                        customSize={120}
                        user={
                            user ?? {
                                displayName: idName,
                                image: currentLCNUser?.image || currentUser?.profileImage,
                            }
                        }
                    />
                )}

                <div className="flex flex-col items-start pr-[10px] overflow-hidden text-white">
                    {restoring ? (
                        <span aria-busy="true" className="flex flex-col gap-2">
                            <SkeletonBlock className="h-[17px] w-32 rounded-md" />
                            <SkeletonBlock className="h-[12px] w-20 rounded-md" />
                        </span>
                    ) : (
                        <>
                            <span className="font-notoSans font-[600] text-[17px] leading-[24px] tracking-[0.25px]">
                                {idName}
                            </span>
                            {!hasParentSwitchedProfiles && !user && (
                                <span className="font-notoSans font-[600] text-[12px]">
                                    @{profileId}
                                </span>
                            )}
                        </>
                    )}

                    {/* {issuedDateOverride || (
                        <span className="font-notoSans font-[600] text-[12px]">
                            Issued {issueDate || 'Unkown'}
                        </span>
                    )} */}
                </div>
            </div>

            <div
                dir="ltr"
                className="flex items-center justify-between gap-[10px] px-[10px] py-[4px] h-[45px] bg-white"
                // style={{ backgroundColor: credential?.boostID?.accentColor }}
            >
                <span
                    className="min-w-0 truncate font-notoSans text-[14px] font-[600] text-grayscale-900"
                    // style={{ color: credential?.boostID?.accentFontColor }}
                >
                    {/* <CredentialVerificationDisplay
                                credential={credential}
                                iconClassName="h-[17px]! w-[17px]!"
                            /> */}
                    {brandingConfig?.name}
                </span>

                <div
                    className="rounded-full h-[54px] w-[54px] shrink-0 translate-y-[-14px] flex items-center justify-center bg-white"
                    // style={{ backgroundColor: credential?.boostID?.accentColor }}
                >
                    <img
                        src={brandMark}
                        alt="Brand mark"
                        className="rounded-full h-[50px] w-[50px]"
                        onError={e => {
                            if (!e.currentTarget.dataset.fallbackApplied) {
                                e.currentTarget.dataset.fallbackApplied = 'true';
                                e.currentTarget.src = DEFAULT_BRAND_MARK;
                            }
                        }}
                    />
                </div>
            </div>
        </div>
    );
};

export default LearnCardIdView;
