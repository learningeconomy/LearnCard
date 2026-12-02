import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

import useTheme from '../../theme/hooks/useTheme';
import useAlignments from '../../hooks/useAlignments';
import { useLoadingLine } from '../../stores/loadingStore';

import Plus from 'learn-card-base/svgs/Plus';
import MainHeader from '../../components/main-header/MainHeader';
import SkillsMyHub from './SkillsMyHub';
import PuzzlePiece from 'learn-card-base/svgs/PuzzlePiece';
import SkillsAdminPanel from './SkillsAdminPanel';
import GenericErrorBoundary from '../../components/generic/GenericErrorBoundary';
import SelfAssignSkillsModal from './SelfAssignSkillsModal';
import SkillsHubPlusOptionsModal from './SkillsHubPlusOptionsModal';

import {
    ModalTypes,
    CredentialCategoryEnum,
    conditionalPluralize,
    useModal,
    useGetProfile,
    useListMySkillFrameworks,
    useGetCredentialsForSkills,
} from 'learn-card-base';

import { SubheaderTypeEnum } from '../../components/main-subheader/MainSubHeader.types';
import AiFeatureLinks from '../../components/ai-feature-links/AiFeatureLinks';

import { useIsProfileRestoring } from 'learn-card-base/auth-status/useIsProfileRestoring';
import { SkeletonBlock } from 'learn-card-base/components/skeleton/SkeletonBlock';
import { LearnCardRolesEnum } from '../../components/onboarding/onboarding.helpers';
import { m } from '../../paraglide/messages.js';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';

enum TabEnum {
    MY_HUB = 'my-hub',
    ADMIN_PANEL = 'admin-panel',
}

const SkillsPage: React.FC = () => {
    const location = useLocation();
    const { newModal } = useModal();
    const { getThemedCategoryColors } = useTheme();
    const { data: lcNetworkProfile } = useGetProfile();
    const { data: frameworks = [] } = useListMySkillFrameworks();

    const { alignments } = useAlignments();

    const managedFrameworksExist = frameworks?.length > 0;
    const profileRestoring = useIsProfileRestoring();

    const [selectedTab, setSelectedTab] = useState<TabEnum>(TabEnum.MY_HUB);

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const tab = params.get('tab');

        if (tab === TabEnum.ADMIN_PANEL) setSelectedTab(TabEnum.ADMIN_PANEL);
        if (tab === TabEnum.MY_HUB) setSelectedTab(TabEnum.MY_HUB);
    }, [location.search]);

    const colors = getThemedCategoryColors(CredentialCategoryEnum.skill);
    const { backgroundSecondaryColor } = colors;

    const showAdminPanel =
        lcNetworkProfile?.role === LearnCardRolesEnum.admin ||
        lcNetworkProfile?.role === LearnCardRolesEnum.teacher ||
        lcNetworkProfile?.role === LearnCardRolesEnum.developer ||
        managedFrameworksExist;

    // The admin tab and the plus button's menu depend on the role. While the profile restores the
    // role is unknown, so hold a placeholder for the tab row instead of letting it pop in.
    const roleGatePending = profileRestoring && !showAdminPanel;

    const handlePlusButton = () => {
        if (roleGatePending) return;

        if (showAdminPanel) {
            newModal(<SkillsHubPlusOptionsModal />, undefined, {
                desktop: ModalTypes.Cancel,
                mobile: ModalTypes.Cancel,
            });
        } else {
            newModal(<SelfAssignSkillsModal />, undefined, {
                desktop: ModalTypes.Right,
                mobile: ModalTypes.Right,
            });
        }
    };

    const {
        data: allResolvedCreds,
        isFetching: credentialsFetching,
        isLoading: allResolvedBoostsLoading,
    } = useGetCredentialsForSkills();

    const credentialsBackgroundFetching = credentialsFetching && !allResolvedBoostsLoading;

    useLoadingLine(credentialsBackgroundFetching);

    const isBoostsEmpty =
        (!allResolvedBoostsLoading && allResolvedCreds?.length === 0) || allResolvedBoostsLoading;

    const total = alignments.length;

    const isHub = selectedTab === TabEnum.MY_HUB;

    return (
        <AppPage className={`bg-${backgroundSecondaryColor}`}>
            <GenericErrorBoundary category={CredentialCategoryEnum.skill}>
                <MainHeader
                    category={CredentialCategoryEnum.skill}
                    showBackButton
                    subheaderType={SubheaderTypeEnum.Skill}
                    isBoostsEmpty={isBoostsEmpty}
                    plusButtonOverride={
                        <button
                            type="button"
                            aria-label="plus-button"
                            aria-busy={roleGatePending || undefined}
                            onClick={handlePlusButton}
                            className={`flex items-center justify-center h-fit w-fit p-[8px] rounded-full transition-opacity ${
                                roleGatePending ? 'opacity-40 cursor-default' : ''
                            }`}
                        >
                            <Plus className="h-[20px] w-[20px]" />
                        </button>
                    }
                />
                <AppContent fullscreen className="skills-page" color={backgroundSecondaryColor}>
                    <div className="flex relative justify-center items-center w-full pb-[30px]">
                        <div className="w-full max-w-[600px] flex items-center justify-center flex-wrap text-center ion-padding mt-[30px] px-[20px]">
                            {roleGatePending && (
                                <div
                                    aria-busy="true"
                                    data-testid="skills-tabs-skeleton"
                                    className="flex items-center justify-start gap-[10px] w-full mb-[10px]"
                                >
                                    <SkeletonBlock className="h-[34px] w-[100px] rounded-[5px]" />
                                    <SkeletonBlock className="h-[34px] w-[110px] rounded-[5px]" />
                                </div>
                            )}
                            {showAdminPanel && (
                                <div
                                    className={`flex items-center justify-start w-full ${
                                        isHub ? 'mb-[10px]' : 'mb-[15px]'
                                    }`}
                                >
                                    {Object.values(TabEnum).map(tab => (
                                        <button
                                            key={tab}
                                            onClick={() => setSelectedTab(tab)}
                                            className={`px-[14px] py-[7px] rounded-[5px] font-[600] font-poppins text-[14px] ${
                                                tab === selectedTab
                                                    ? 'bg-grayscale-200 text-grayscale-900'
                                                    : 'text-grayscale-600'
                                            }`}
                                        >
                                            {tab === TabEnum.MY_HUB ? (
                                                <div className="flex items-center gap-[5px]">
                                                    <PuzzlePiece
                                                        className="w-[15px] h-[15px]"
                                                        version="filled"
                                                    />
                                                    {conditionalPluralize(total, 'Skill')}
                                                </div>
                                            ) : (
                                                m['membership.adminPanel']()
                                            )}
                                        </button>
                                    ))}
                                </div>
                            )}

                            {isBoostsEmpty && (
                                <AiFeatureLinks
                                    features={['ai-sessions', 'pathways', 'ai-insights']}
                                    className="mb-4"
                                />
                            )}

                            {selectedTab === TabEnum.MY_HUB && <SkillsMyHub />}
                            {selectedTab === TabEnum.ADMIN_PANEL && <SkillsAdminPanel />}

                            {!isBoostsEmpty && (
                                <AiFeatureLinks
                                    features={['ai-sessions', 'pathways', 'ai-insights']}
                                    className="mt-4"
                                />
                            )}
                        </div>
                    </div>
                </AppContent>
            </GenericErrorBoundary>
        </AppPage>
    );
};

export default SkillsPage;
