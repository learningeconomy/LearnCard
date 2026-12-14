import React, { useCallback, useEffect, useMemo } from 'react';
import { wasProtectStepOffered } from '../../components/recovery/protectStepFlag';
import { useRecoverySetupAutoOpen } from '../../components/recovery/useRecoverySetupAutoOpen';
import { useNavigate } from 'react-router';

import * as m from '../../paraglide/messages.js';

import {
    CredentialCategoryEnum,
    useAllContractRequestsForProfile,
    useCurrentUser,
    useCredentialCollection,
    useVisibleCredentialCount,
    useGetConnections,
    useGetConnectionsRequests,
    useGetCurrentLCNUser,
    useIsProfileRestoring,
    useGetUnreadUserNotifications,
    useVerifiableData,
    useExistingAiInsightCredential,
    useAiFeatureGate,
    useGetCredentialsForSkills,
    useDeviceTypeByWidth,
} from 'learn-card-base';
import firstStartupStore from 'learn-card-base/stores/firstStartupStore';

import { useConsentedContracts } from 'learn-card-base/hooks/useConsentedContracts';

import MainHeader from '../../components/main-header/MainHeader';
import QrCodeUserCardModal from '../../components/qrcode-user-card/QRCodeUserCard';
import useOpenNotifications from '../../components/notifications/useOpenNotifications';
import { summarizeConsent } from '../../components/data-sharing/consentSummary';
import { BrandingEnum } from 'learn-card-base/components/headerBranding/headerBrandingHelpers';
import { useModal, ModalTypes, useBrandingConfig } from 'learn-card-base';
import useOpenMyLearnCard from '../../components/learncard/useOpenMyLearnCard';
import { prefetchMyLearnCard } from '../../components/learncard/MyLearnCardModal';
import { ErrorBoundaryFallback } from '../../components/boost/boostErrors/BoostErrorsDisplay';
import { ErrorBoundary } from 'react-error-boundary';

import pathwayStore from '../../stores/pathways/pathwayStore';
import { isHeroLoading } from './helpers/heroLoading';
import { usePathwaysEnabled } from '../pathways/hooks/usePathwaysEnabled';
import useTheme from '../../theme/hooks/useTheme';
import useHeaderScrollSync from '../../hooks/useHeaderScrollSync';
import { IconSetEnum } from '../../theme/icons';
import { ColorSetEnum } from '../../theme/colors';
import {
    SKILL_PROFILE_PROFILE_KEY,
    SKILL_PROFILE_GOALS_KEY,
    type SkillProfileProfileData,
    type SkillProfileGoalsData,
} from '../ai-pathways/ai-pathways-skill-profile/SkillProfileStep1';

import DashboardView from './DashboardView';
import DashboardRoleSwitcher from './components/DashboardRoleSwitcher';
import type {
    DashboardViewModel,
    DashboardEmptyTip,
    DashboardDataTrustViewModel,
    DashboardLearningProfileViewModel,
} from './DashboardView.types';
import { buildLearningSnapshots } from './helpers/learningSnapshots';
import { buildTopSkills } from './helpers/topSkills';
import {
    aggregateCategorizedEntries,
    getTopSkills,
    mapBoostsToSkills,
    type RawCategorizedEntry,
} from '../skills/skills.helpers';
import { countReviewsDueToday } from './helpers/dueReviews';
import AddToPassportMenu from '../../components/add-to-passport/AddToPassportMenu';
import useAddToLearnCardActions from './hooks/useAddToLearnCardActions';
import useSkillProfileModal from './hooks/useSkillProfileModal';
import { useKeepAccountBanner } from './hooks/useKeepAccountBanner';
import useAppStore from '../launchPad/useAppStore';
import { useSkillProfileCompletion } from '../ai-pathways/ai-pathways-skill-profile/SkillProfileProgressBar';
import { DEFAULT_REGISTRY } from './quickActions/registry';
import { resolveSlots } from './quickActions/resolveSlots';
import type { ActionHandlers, DashboardState, SlotIcons } from './quickActions/types';
import { useGlobalSkillFrameworks } from '../../helpers/globalSkillFrameworks.helpers';

import { AnalyticsEvents, useAnalytics } from '@analytics';

import ScanIcon from 'learn-card-base/svgs/ScanIcon';
import LinkOutlinedIcon from 'learn-card-base/svgs/LinkOutlinedIcon';
import AddCredentialIcon from 'learn-card-base/svgs/AddCredentialIcon';
import ProfileAlertsIsland from '../../components/main-header/ProfileAlertsIsland';
import { useAppAuth } from '../../providers/AuthCoordinatorProvider';
import { markDashboardPath, useDashboardPathMark } from '../../helpers/dashboardPathMarks';
import { markFirstScreenPainted } from 'learn-card-base/helpers/firstScreen';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';

/** The activity card lists at most three passive records. */
const RECENT_ACTIVITY_RECORDS = 3;

const DashboardPage: React.FC = () => {
    markDashboardPath('page_body_render', true);
    useDashboardPathMark('dashboard_commit');
    useEffect(() => markFirstScreenPainted(), []);
    const navigate = useNavigate();
    const { track } = useAnalytics();
    const {
        state,
        capabilities,
        recoveryMethodCount,
        recoveryActivationPending,
        openRecoverySetup,
    } = useAppAuth();
    useRecoverySetupAutoOpen({
        did: state.status === 'ready' ? state.did : undefined,
        recoverySupported: capabilities.recovery,
        recoveryMethodCount,
        escrowEnrollment: state.status === 'ready' ? state.escrowEnrollment : undefined,
        contactShared: state.status === 'ready' && state.authUser?.recoveryContactShared === true,
        openRecoverySetup,
    });
    const { getIconSet, getColorSet } = useTheme();
    const brandingConfig = useBrandingConfig();
    const sideMenuIcons = getIconSet(IconSetEnum.sideMenu);
    const sideMenuColors = getColorSet(ColorSetEnum.sideMenu);
    const primaryButtonClass = sideMenuColors?.primaryButtonColor;
    const globalSkillFrameworks = useGlobalSkillFrameworks();
    const globalSkillFrameworkIds = useMemo(
        () => globalSkillFrameworks.map(framework => framework.frameworkId),
        [globalSkillFrameworks]
    );
    const pathwaysEnabled = usePathwaysEnabled();
    const {
        openClaimLink,
        openIssueCredential,
        openScanQr: openScanQrCredential,
    } = useAddToLearnCardActions();
    const { openSkillProfile } = useSkillProfileModal();
    const keepAccount = useKeepAccountBanner();
    const { percentage: skillProfilePercentage } = useSkillProfileCompletion();
    const { newModal: openHeaderModal } = useModal({
        desktop: ModalTypes.FullScreen,
        mobile: ModalTypes.FullScreen,
    });
    const { newModal: openAddToPassportModal } = useModal({
        desktop: ModalTypes.Center,
        mobile: ModalTypes.BottomSheet,
    });

    const onHeaderScroll = useHeaderScrollSync();
    const { isMobile } = useDeviceTypeByWidth();

    const currentUser = useCurrentUser();
    const { currentLCNUser } = useGetCurrentLCNUser();
    const profileLoading = useIsProfileRestoring();

    // Totals come from index counts; only the newest records are listed (LC-2412, LC-2413).
    const collection = useVisibleCredentialCount();
    const skillsCollection = useVisibleCredentialCount(CredentialCategoryEnum.skill);
    const recentCollection = useCredentialCollection(undefined, {
        mode: 'recent',
        limit: RECENT_ACTIVITY_RECORDS,
    });
    const allCredentialRecords = recentCollection.records;
    const allCredentialsLoading =
        !recentCollection.isComplete &&
        !recentCollection.isError &&
        allCredentialRecords.length < RECENT_ACTIVITY_RECORDS;
    const totalCredentialCount = collection.count;
    const skillsCount = skillsCollection.count;

    const { data: skillProfileData } =
        useVerifiableData<SkillProfileProfileData>(SKILL_PROFILE_PROFILE_KEY);
    const { data: skillProfileGoalsData, isLoading: skillProfileGoalsLoading } =
        useVerifiableData<SkillProfileGoalsData>(SKILL_PROFILE_GOALS_KEY);

    const { data: unreadNotificationsData } = useGetUnreadUserNotifications();
    const unreadNotifications = unreadNotificationsData?.notifications ?? [];

    const unreadByListing = useMemo(() => {
        const map = new Map<string, number>();
        for (const n of unreadNotifications) {
            if (n.read || n.archived) continue;
            const notificationData = n.data as { metadata?: { listingId?: unknown } } | undefined;
            const listingId = notificationData?.metadata?.listingId;
            if (typeof listingId === 'string' && listingId.length > 0) {
                map.set(listingId, (map.get(listingId) ?? 0) + 1);
            }
        }
        return map;
    }, [unreadNotifications]);

    const { useInstalledApps, useFeaturedCarouselApps, useCuratedListApps } = useAppStore();
    const { data: installedAppsData, refetch: refetchInstalledApps } = useInstalledApps({
        limit: 10,
    });
    const installedApps = installedAppsData?.records ?? [];
    const { data: featuredCarouselApps } = useFeaturedCarouselApps();
    const { data: curatedListApps } = useCuratedListApps();
    const suggestedApps = useMemo(() => {
        if ((featuredCarouselApps?.length ?? 0) > 0) return featuredCarouselApps ?? [];
        return curatedListApps ?? [];
    }, [featuredCarouselApps, curatedListApps]);

    const { data: pendingContracts = [] } = useAllContractRequestsForProfile(
        currentLCNUser?.profileId ?? ''
    );
    const pendingContractRequests = useMemo(
        () => (pendingContracts ?? []).filter(r => r?.status === 'pending'),
        [pendingContracts]
    );

    const { data: receivedConnectionRequests = [] } = useGetConnectionsRequests();
    const { data: connections = [] } = useGetConnections();

    const { data: consentedContracts = [] } = useConsentedContracts();

    const { isAiEnabled } = useAiFeatureGate();
    const aiInsightsAllowed = isAiEnabled;
    const { data: existingAiInsightCredential } = useExistingAiInsightCredential({
        enabled: aiInsightsAllowed,
    });

    const { data: skillsCredentials } = useGetCredentialsForSkills(aiInsightsAllowed);
    const dashboardTopSkills = useMemo(() => {
        if (!aiInsightsAllowed) return [];

        const skillsMap = mapBoostsToSkills(skillsCredentials, globalSkillFrameworkIds);
        const categorizedSkills = Object.entries(skillsMap) as [
            string,
            RawCategorizedEntry[] & { totalSkills: number; totalSubskills: number },
        ][];
        const aggregatedSkills = aggregateCategorizedEntries(categorizedSkills);

        return buildTopSkills(getTopSkills(aggregatedSkills, 15), 3);
    }, [aiInsightsAllowed, globalSkillFrameworkIds, skillsCredentials]);

    // LC-1921: shared right-loading profile/settings modal, same entry point as
    // the side-menu Settings row and the header avatar.
    const openMyLearnCard = useOpenMyLearnCard();
    const openNotifications = useOpenNotifications();
    const openQrScanner = () => {
        openHeaderModal(
            <QrCodeUserCardModal
                branding={BrandingEnum.learncard}
                history={navigate}
                connections={connections ?? []}
                qrOnly
            />
        );
    };
    const openManageDataSharing = useCallback(() => {
        navigate('/privacy-and-data');
    }, [navigate]);

    const pathways = pathwayStore.use.pathways();
    const activePathwayId = pathwayStore.use.activePathwayId();
    const activePathway = pathwayStore.use.activePathway();

    const reviewSummary = useMemo(
        () => countReviewsDueToday(pathways, activePathwayId),
        [pathways, activePathwayId]
    );

    const getStartedDismissed = firstStartupStore.useTracked.dashboardGetStartedDismissed();

    const displayName = (currentLCNUser?.displayName?.trim() || currentUser?.name?.trim()) ?? '';
    const profileImage = currentLCNUser?.image?.trim() || currentUser?.profileImage?.trim() || '';

    const goalSummary = useMemo(() => {
        // Pathways disabled has no pathway structure, so synthesize a step-less
        // goal from the skills-profile goals instead of the pathway store.
        if (!pathwaysEnabled) {
            const goals = skillProfileGoalsData?.goals ?? [];
            if (goals.length === 0) return null;
            const [firstGoal, ...restGoals] = goals;
            return {
                title: firstGoal,
                goal: restGoals.join(' • '),
                total: 0,
                completed: 0,
                nextNode: null,
                pathwayId: '',
                goals,
            };
        }

        if (!activePathway) return null;
        const nodes = activePathway.nodes ?? [];
        const order = activePathway.chosenRoute?.length
            ? (activePathway.chosenRoute
                  .map(id => nodes.find(n => n.id === id))
                  .filter(Boolean) as typeof nodes)
            : nodes;
        const total = order.length;
        const completed = order.filter(n => n.progress?.status === 'completed').length;
        const nextNode = order.find(n => n.progress?.status !== 'completed') ?? null;
        return {
            title: activePathway.title,
            goal: activePathway.goal,
            total,
            completed,
            nextNode,
            pathwayId: activePathway.id,
        };
    }, [pathwaysEnabled, activePathway, skillProfileGoalsData]);

    const goToCollect = () => {
        openAddToPassportModal(
            <AddToPassportMenu />,
            { sectionClassName: 'max-w-[500px]!' },
            { desktop: ModalTypes.Center, mobile: ModalTypes.BottomSheet }
        );
    };
    const goToInsights = () => navigate('/ai/insights');
    const goToSkills = () => navigate('/skills');
    const goToSetGoal = () => {
        navigate(pathwaysEnabled ? '/pathways/onboard' : '/ai/pathways');
    };
    const goToBrowsePathways = () => {
        navigate(pathwaysEnabled ? '/pathways' : '/ai/pathways');
    };

    const goToPathway = () => {
        if (!pathwaysEnabled) {
            navigate('/ai/pathways');
            return;
        }
        if (goalSummary?.nextNode && goalSummary.pathwayId) {
            navigate(`/pathways/node/${goalSummary.pathwayId}/${goalSummary.nextNode.id}`);
        } else if (activePathway) {
            navigate('/pathways/today');
        } else {
            navigate('/pathways/onboard');
        }
    };

    const goToReviews = () => {
        if (pathwaysEnabled) navigate('/pathways/today');
    };

    const hasCredentials = (totalCredentialCount ?? 0) > 0 || allCredentialRecords.length > 0;
    const hasGoal = pathwaysEnabled ? !!activePathway : !!goalSummary;
    const hasSkillProfile = skillProfilePercentage >= 100;
    const hasDiscoveredApps = installedApps.length > 0;

    const goToWallet = () => navigate('/wallet');
    const goToDiscoverApps = () => navigate('/launchpad?tab=All');

    const secondChecklistStep = pathwaysEnabled
        ? {
              key: 'set-goal',
              label: m['dashboard.checklist.setGoal'](),
              done: hasGoal,
              onClick: goToSetGoal,
          }
        : {
              key: 'discover-apps',
              label: m['dashboard.checklist.discoverApps'](),
              done: hasDiscoveredApps,
              onClick: goToDiscoverApps,
          };

    const secondStepDone = pathwaysEnabled ? hasGoal : hasDiscoveredApps;

    const showGetStarted =
        totalCredentialCount !== null &&
        !getStartedDismissed &&
        (!hasCredentials || !secondStepDone);
    const heroSlot: 'getStarted' | 'goal' = showGetStarted ? 'getStarted' : 'goal';

    const heroLoading = isHeroLoading({
        profileLoading,
        credentialCountLoading: collection.loading,
        credentialCountFetching: collection.isFetching,
        pathwaysEnabled,
        savedGoalsLoading: skillProfileGoalsLoading,
    });

    const withChecklistTracking = (item: {
        key: string;
        label: string;
        done: boolean;
        onClick: () => void;
    }) => ({
        ...item,
        onClick: () => {
            track(AnalyticsEvents.DASHBOARD_GET_STARTED_INTERACTED, {
                action: 'item_clicked',
                item_key: item.key,
                hero_action_id: heroActionId ?? undefined,
            });
            item.onClick();
        },
    });

    const checklistItems = [
        {
            key: 'add-credential',
            label: m['dashboard.checklist.addCredential'](),
            done: hasCredentials,
            onClick: goToCollect,
        },
        secondChecklistStep,
        {
            key: 'skill-profile',
            label: m['dashboard.checklist.skillProfile'](),
            done: hasSkillProfile,
            onClick: openSkillProfile,
        },
    ];

    const dismissGetStarted = () => {
        track(AnalyticsEvents.DASHBOARD_GET_STARTED_INTERACTED, {
            action: 'dismissed',
            item_key: nextChecklistItem?.key,
            hero_action_id: heroActionId ?? undefined,
        });
        firstStartupStore.set.dashboardGetStartedDismissed(true);
    };

    const dashboardState: DashboardState = {
        brandName: brandingConfig.name,
        credentialsCount: totalCredentialCount,
        skillsCount,
        hasGoal,
        hasSkillProfile,
        nextNodeTitle: goalSummary?.nextNode?.title,
        pathwaysEnabled,
        aiInsightsEnabled: aiInsightsAllowed,
    };

    const actionHandlers: ActionHandlers = {
        goToAddCredential: goToCollect,
        openAddToPassport: goToCollect,
        openClaimLink,
        goToWallet,
        goToSkills,
        goToInsights,
        openSkillProfile,
        goToSetGoal,
        goToPathway,
        goToBrowsePathways,
        goToBrowseAppStore: () => navigate('/launchpad'),
    };

    const slotIcons: SlotIcons = {
        collect: sideMenuIcons.wallet,
        understand: sideMenuIcons[CredentialCategoryEnum.aiInsight],
        skills: sideMenuIcons[CredentialCategoryEnum.skill],
        navigate: sideMenuIcons.pathways,
    };

    const nextChecklistItem = checklistItems.find(item => !item.done) ?? null;
    const heroActionId: string | null = (() => {
        if (heroSlot === 'getStarted' && nextChecklistItem) {
            if (nextChecklistItem.key === 'add-credential') return 'connect-new';
            if (nextChecklistItem.key === 'set-goal') return 'navigate-new';
            return null;
        }
        if (heroSlot === 'goal') {
            return goalSummary ? 'navigate-active' : 'navigate-new';
        }
        return null;
    })();

    const resolvedSlots = resolveSlots(
        dashboardState,
        { handlers: actionHandlers, icons: slotIcons },
        heroActionId,
        DEFAULT_REGISTRY
    );

    const emptyTips: DashboardEmptyTip[] = [
        ...(openScanQrCredential
            ? [
                  {
                      key: 'scan-qr',
                      title: m['dashboard.tips.scanQrTitle'](),
                      subtitle: m['dashboard.tips.scanQrSubtitle'](),
                      Icon: ScanIcon,
                      onClick: openScanQrCredential,
                  },
              ]
            : []),
        {
            key: 'claim-link',
            title: m['dashboard.tips.claimLinkTitle'](),
            subtitle: m['dashboard.tips.claimLinkSubtitle'](),
            Icon: LinkOutlinedIcon,
            onClick: openClaimLink,
        },
        {
            key: 'issue-credential',
            title: m['dashboard.tips.issueTitle'](),
            subtitle: m['dashboard.tips.issueSubtitle'](),
            Icon: AddCredentialIcon,
            onClick: openIssueCredential,
        },
    ];

    const learningProfile = useMemo<DashboardLearningProfileViewModel>(() => {
        const skills = dashboardTopSkills.map(skill => ({
            name: skill.name,
            title: skill.title,
            category: skill.category,
            strengthTier: skill.strengthTier,
        }));

        let strength: DashboardLearningProfileViewModel['strength'] = null;

        if (aiInsightsAllowed) {
            const snapshots = buildLearningSnapshots(existingAiInsightCredential);
            const strengthSnapshot = snapshots.find(snap => snap.tone === 'strength');
            if (strengthSnapshot) {
                strength = {
                    title: strengthSnapshot.title,
                    summary: strengthSnapshot.description,
                };
            }
        }

        let state: DashboardLearningProfileViewModel['state'] = 'empty';
        if (strength && skills.length > 0) {
            state = 'rich';
        } else if (skills.length > 0 || strength) {
            state = 'early';
        }

        return {
            state,
            strength,
            verifiedRecords: totalCredentialCount,
            skills,
            updatedAt: existingAiInsightCredential?.issuanceDate,
            onViewInsights: goToInsights,
        };
    }, [aiInsightsAllowed, dashboardTopSkills, existingAiInsightCredential, totalCredentialCount]);

    const dataTrust = useMemo<DashboardDataTrustViewModel>(() => {
        const summary = summarizeConsent(consentedContracts);
        return { ...summary, onManage: openManageDataSharing };
    }, [consentedContracts, openManageDataSharing]);

    const viewModel: DashboardViewModel = {
        brandName: brandingConfig.name,
        collection: {
            isError: collection.isError,
            isFetching: collection.isFetching,
            retry: collection.retry,
        },
        header: {
            displayName,
            profileImage,
            heroImage: currentLCNUser?.heroImage,
            profileRole: currentLCNUser?.role,
            shortBio: currentLCNUser?.shortBio,
            professionalTitle: skillProfileData?.professionalTitle,
            onAvatarClick: openMyLearnCard,
            onAvatarIntent: prefetchMyLearnCard,
            onScanQrTopRight: openQrScanner,
            onNotificationsClick: openNotifications,
            unreadCount: unreadNotifications.length,
            roleSwitcher: <DashboardRoleSwitcher />,
            profileLoading,
        },
        heroSlot,
        heroLoading,
        checklistItems: checklistItems.map(withChecklistTracking),
        onDismissGetStarted: dismissGetStarted,
        goalSummary,
        pathwaysEnabled,
        reviewsDueToday: reviewSummary.total,
        onContinueGoal: goToPathway,
        onReviewGoal: goToReviews,
        primaryButtonClass,
        slots: resolvedSlots,
        recoveryPrompt: {
            recoverySupported: capabilities.recovery,
            recoveryMethodCount,
            activationPending: recoveryActivationPending,
            totalCredentialCount,
            protectStepOffered:
                state.status === 'ready' &&
                (wasProtectStepOffered(state.did) ||
                    state.authUser?.recoveryContactShared === true),
            escrowEnrolled:
                state.status === 'ready' ? state.escrowEnrollment === 'enrolled' : false,
            pinEnabled: state.status === 'ready' ? (state.escrowPin?.enabled ?? null) : null,
            onSetupPin: () => openRecoverySetup({}),
            onSetup: openRecoverySetup,
        },
        pendingGuardianApproval: currentLCNUser?.approved === false,
        keepAccount: keepAccount.banner,
        keepAccountPending: keepAccount.pending,
        dataTrust,
        activity: {
            notifications: unreadNotifications,
            pendingContractRequests: pendingContractRequests,
            pendingConnections: receivedConnectionRequests,
            records: allCredentialRecords,
            isLoading: allCredentialsLoading,
            emptyTips,
        },
        learningProfile,
        apps: {
            installedApps,
            suggestedApps,
            unreadByListing,
            onInstallSuccess: refetchInstalledApps,
        },
    };

    return (
        <AppPage className="bg-grayscale-100">
            <ErrorBoundary fallback={<ErrorBoundaryFallback />}>
                {isMobile && (
                    <MainHeader
                        customClassName=""
                        style={{
                            background:
                                'linear-gradient(to bottom, rgba(255,255,255,1), rgba(255,255,255,0.8))',
                            backdropFilter: 'blur(5px)',
                            WebkitBackdropFilter: 'blur(5px)',
                            borderBottom: '1px solid white',
                        }}
                    />
                )}
                {!isMobile && (
                    <div className="absolute right-[10px] top-[10px] z-20">
                        <ProfileAlertsIsland />
                    </div>
                )}
                <AppContent
                    fullscreen
                    color="grayscale-100"
                    scrollEvents
                    onIonScroll={onHeaderScroll}
                >
                    <DashboardView vm={viewModel} />
                </AppContent>
            </ErrorBoundary>
        </AppPage>
    );
};

export default DashboardPage;
