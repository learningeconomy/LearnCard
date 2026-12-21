import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useFlags } from 'launchdarkly-react-client-sdk';
import {
    AllowConnectionRequestsEnum,
    ProfileVisibilityEnum,
    type ShareLink,
} from '@learncard/types';
import {
    ModalTypes,
    ToastTypeEnum,
    getAiFeatureAgeGateState,
    switchedProfileStore,
    useAiFeatureGate,
    useAllContractRequestsForProfile,
    useConsentedContracts,
    useGetCurrentLCNUser,
    useGetPreferencesForDid,
    useModal,
    usePrivacyConsent,
    useToast,
    useUpdatePreferences,
    useWallet,
} from 'learn-card-base';
import * as m from '../../paraglide/messages.js';
import { useHcpEnabled } from '../hcp/useHcpEnabled';
import { useContractRequestsEnabled } from '../../hooks/useContractRequestsEnabled';
import { ContractRequest } from '../../components/contract-requests/ContractRequest';
import { useReferralModal } from '../../components/contract-requests/ReferralModal';
import { useBrandingConfig } from 'learn-card-base/config/TenantConfigProvider';
import { useHcpActivity, useHcpEntries, useHcpGrants } from 'learn-card-base/hcp/useHcp';

import { useAiConsentToggle } from '../../hooks/useAiConsentToggle';
import { useVerifierHistoryEligibility } from '../../helpers/verifier-history/useEligibility';
import { buildYourInfo } from '../hcp/your-info/areas';
import { AnnouncementPreferences } from '../privacy-settings/AnnouncementPreferences';
import AppDiagnosticsCard from '../privacy-settings/components/AppDiagnosticsCard';
import ProfileVisibilityCard from '../privacy-settings/components/ProfileVisibilityCard';
import VerifierHistorySection from '../privacy-settings/components/VerifierHistorySection';
import SharedLinksSection from '../privacy-settings/components/SharedLinksSection';
import { useSharedLinks } from '../privacy-settings/useSharedLinks';
import type {
    ConnectionRequestsValue,
    ProfileVisibilityValue,
    SavedCredentialCollection,
} from '../privacy-settings/DataSharingCenter.types';
import ShareLinkCreate from '../../components/share-links/ShareLinkCreate';
import ShareLinkOwnerPreview from '../../components/share-links/ShareLinkOwnerPreview';
import SavedCollectionPreview from '../../components/share-links/SavedCollectionPreview';
import {
    buildActivityItems,
    buildConnectedApps,
    buildPendingRequests,
    countUnreadActivity,
    getLastSeenActivityId,
    setLastSeenActivityId,
    type ActivityItem,
    type ActivityTabKey,
    type ConnectedApp,
    type ConsentedContractRecord,
    type ContractRequestSummary,
    type PendingRequest,
} from './dataSharingModel';
import { HomeView, type PrivacySubviewKey } from './HomeView';
import { PortableMemoryView, type RemovedMemorySnapshot } from './PortableMemoryView';
import { AppsAccordion } from './AppsAccordion';
import { AppDetailView } from './AppDetailView';
import { AppPermissionsEditor } from './AppPermissionsEditor';
import { ActivityView } from './ActivityView';
import { ActivityDetailDialog } from './ActivityDetailDialog';

type DrawerProfileFields = {
    profileVisibility?: ProfileVisibilityValue;
    isPrivate?: boolean;
    showEmail?: boolean;
    allowConnectionRequests?: ConnectionRequestsValue;
};

export type DataSharingDrawerRoute =
    | { screen: 'home' }
    | { screen: 'memory' }
    | { screen: 'activity'; initialTab: ActivityTabKey; initialSource?: string }
    | { screen: 'app-detail'; appId: string }
    | { screen: 'app-edit'; appId: string }
    | { screen: 'privacy'; subview: PrivacySubviewKey }
    | { screen: 'invalid' };

export type DataSharingDrawerProps = {
    initialRoute?: DataSharingDrawerRoute;
    onClose?: () => void;
    /** Clean extension slots for Units 4–5. */
    renderAppsAccordion?: (ctx: {
        apps: readonly ConnectedApp[];
        onOpenAppDetail: (appId: string) => void;
    }) => React.ReactNode;
    renderAppDetail?: (ctx: {
        app: ConnectedApp;
        activity: readonly ActivityItem[];
        onEdit: () => void;
        onSeeAllActivity: () => void;
        onRevoked: () => void;
    }) => React.ReactNode;
    renderAppEditor?: (ctx: {
        app: ConnectedApp;
        onDone: () => void;
        onCancel: () => void;
    }) => React.ReactNode;
    renderActivityView?: (ctx: {
        items: readonly ActivityItem[];
        apps: readonly ConnectedApp[];
        initialTab: ActivityTabKey;
        initialSource?: string;
        removedMemories: ReadonlyMap<string, RemovedMemorySnapshot>;
        onOpenAppDetail: (appId: string) => void;
    }) => React.ReactNode;
    onReviewPendingRequest?: (request: PendingRequest) => void;
};

export const resolveDrawerPrivacyGates = (params: {
    profileType?: string | null;
    dob?: string | null;
    country?: string | null;
    isServiceProfile?: boolean | null;
    userType?: string | null;
    shareMultipleEnabled?: boolean;
}) => {
    const ageGate = getAiFeatureAgeGateState({
        profileType: params.profileType ?? undefined,
        dob: params.dob ?? undefined,
        country: params.country ?? undefined,
    });
    const isMinor = ageGate.isChildProfile || ageGate.isMinorByAge;
    const shareFeatureEnabled = params.shareMultipleEnabled === true;
    const showViewStats =
        !isMinor ||
        (params.isServiceProfile === true &&
            params.userType !== 'child' &&
            !ageGate.isChildProfile);
    return {
        ageGate,
        isMinor,
        shareFeatureEnabled,
        showOwnerLinks: shareFeatureEnabled,
        showViewStats,
    };
};

export const DataSharingDrawer: React.FC<DataSharingDrawerProps> = ({
    initialRoute = { screen: 'home' },
    onClose,
    renderAppsAccordion,
    renderAppDetail,
    renderAppEditor,
    renderActivityView,
    onReviewPendingRequest,
}) => {
    const flags = useFlags();
    const hcpEnabled = useHcpEnabled();
    const contractRequestsEnabled = useContractRequestsEnabled();
    const openReferralModal = useReferralModal();
    const { newModal, closeModal } = useModal();
    const { presentToast } = useToast();
    const { initWallet } = useWallet();
    const { name: brandName } = useBrandingConfig();
    const { currentLCNUser, refetch: refetchUser } = useGetCurrentLCNUser();
    const switchedDid = switchedProfileStore.use.switchedDid();
    const profileType = switchedProfileStore.use.profileType();
    const { isMinor, shareFeatureEnabled, showViewStats } = resolveDrawerPrivacyGates({
        profileType,
        // dob/country are on the profile record but missing from its declared type
        // (same reason usePrivacyGate reads them via Reflect.get).
        dob: Reflect.get(currentLCNUser ?? {}, 'dob') as string | undefined,
        country: Reflect.get(currentLCNUser ?? {}, 'country') as string | undefined,
        isServiceProfile: currentLCNUser?.isServiceProfile,
        userType: currentLCNUser?.type,
        shareMultipleEnabled: flags?.shareMultipleEnabled === true,
    });
    const profileDid = switchedDid || currentLCNUser?.profileId || null;

    // Real backend queries (HCP queries gated by enableHcp; contract requests gated by feature/tenant flag)
    const entriesQuery = useHcpEntries(hcpEnabled);
    const activeGrantsQuery = useHcpGrants('active', hcpEnabled);
    const expiredGrantsQuery = useHcpGrants('expired', hcpEnabled);
    const activityQuery = useHcpActivity(hcpEnabled);
    const contractsQuery = useConsentedContracts();
    const contractRequestsQuery = useAllContractRequestsForProfile(
        contractRequestsEnabled ? (currentLCNUser?.profileId ?? '') : ''
    );
    const { data: preferences } = useGetPreferencesForDid();
    const { mutate: updatePreferences, isPending: preferencesSaving } = useUpdatePreferences();
    const { analyticsEnabled, isResolved: privacyResolved } = usePrivacyConsent();
    const { isAiEnabled, reason: aiReason } = useAiFeatureGate();
    const { handleAiToggle } = useAiConsentToggle();
    const historyEligible = useVerifierHistoryEligibility();

    // Shared links VM (reuses existing SharedLinksSection)
    const refreshSharedRef = useRef<(() => Promise<void>) | null>(null);
    const handleUpdateShare = useCallback(
        (share: ShareLink) => {
            newModal(
                <ShareLinkCreate
                    editShare={share}
                    onDismiss={() => closeModal()}
                    onComplete={() => refreshSharedRef.current?.()}
                />,
                {},
                { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
            );
        },
        [closeModal, newModal]
    );
    const handleCreateShare = useCallback(() => {
        newModal(
            <ShareLinkCreate
                onDismiss={() => closeModal()}
                onComplete={() => refreshSharedRef.current?.()}
            />,
            {},
            { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
        );
    }, [closeModal, newModal]);
    const handlePreviewShare = useCallback(
        (share: ShareLink) => {
            newModal(
                <ShareLinkOwnerPreview share={share} onDismiss={() => closeModal()} />,
                {},
                { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
            );
        },
        [closeModal, newModal]
    );
    const handlePreviewSavedCollection = useCallback(
        (collection: SavedCredentialCollection) => {
            newModal(
                <SavedCollectionPreview collection={collection} onDismiss={() => closeModal()} />,
                {},
                { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
            );
        },
        [closeModal, newModal]
    );
    const sharedVm = useSharedLinks(
        shareFeatureEnabled,
        showViewStats,
        handlePreviewShare,
        handlePreviewSavedCollection,
        handleUpdateShare,
        handleCreateShare
    );
    refreshSharedRef.current = sharedVm.onRefresh;

    // Drawer internal navigation state
    const [route, setRoute] = useState<DataSharingDrawerRoute>(initialRoute);
    const [appsExpanded, setAppsExpanded] = useState(false);
    const [savingField, setSavingField] = useState<string | null>(null);
    const [removedMemories, setRemovedMemories] = useState<Map<string, RemovedMemorySnapshot>>(
        () => new Map()
    );
    const [lastSeenId, setLastSeenId] = useState<string | null>(() =>
        getLastSeenActivityId(profileDid)
    );
    const [newlyViewedIds, setNewlyViewedIds] = useState<Set<string>>(() => new Set());
    const [reviewingItem, setReviewingItem] = useState<ActivityItem | null>(null);
    const scrollContainerRef = useRef<HTMLDivElement | null>(null);

    // Clear unread cursor cleanly on account switch
    useEffect(() => {
        setLastSeenId(getLastSeenActivityId(profileDid));
        setRemovedMemories(new Map());
    }, [profileDid]);

    // Scroll to top when changing internal screen
    useEffect(() => {
        scrollContainerRef.current?.scrollTo({ top: 0 });
    }, [route.screen]);

    const entries = entriesQuery.data?.entries ?? [];
    const allGrants = useMemo(
        () => [...(activeGrantsQuery.data ?? []), ...(expiredGrantsQuery.data ?? [])],
        [activeGrantsQuery.data, expiredGrantsQuery.data]
    );
    const auditEvents = useMemo(
        () => activityQuery.data?.pages.flatMap(p => p.events) ?? [],
        [activityQuery.data]
    );
    const contracts: ConsentedContractRecord[] = useMemo(
        () =>
            (contractsQuery.data ?? []).filter(
                c => c?.status !== 'withdrawn' && c?.status !== 'consumed'
            ) as ConsentedContractRecord[],
        [contractsQuery.data]
    );
    const contractRequests: ContractRequestSummary[] = useMemo(
        () => (contractRequestsQuery.data ?? []) as ContractRequestSummary[],
        [contractRequestsQuery.data]
    );

    const yourInfo = useMemo(() => buildYourInfo(entries), [entries]);

    // First pass apps without pending counts, then compute pending requests & attach counts
    const baseApps = useMemo(
        () => buildConnectedApps({ contracts, grants: allGrants }),
        [contracts, allGrants]
    );

    const pendingRequests = useMemo(
        () =>
            buildPendingRequests({
                contractRequests,
                suggestedEntries: entries,
                contracts,
                auditEvents,
                apps: baseApps,
            }),
        [contractRequests, entries, contracts, auditEvents, baseApps]
    );

    const apps = useMemo(() => {
        const pendingCountByAppId: Record<string, number> = {};
        for (const req of pendingRequests) {
            pendingCountByAppId[req.appId] = (pendingCountByAppId[req.appId] ?? 0) + 1;
        }
        return buildConnectedApps({ contracts, grants: allGrants, pendingCountByAppId });
    }, [contracts, allGrants, pendingRequests]);

    const activityItems = useMemo(
        () =>
            buildActivityItems({
                auditEvents,
                contractRequests,
                pendingRequests,
                apps,
            }),
        [auditEvents, contractRequests, pendingRequests, apps]
    );

    const unreadActivityCount = useMemo(
        () => countUnreadActivity(activityItems, lastSeenId),
        [activityItems, lastSeenId]
    );

    const openActivity = useCallback(
        (initialTab: ActivityTabKey = 'all', initialSource?: string) => {
            const unseen = new Set<string>();
            for (const it of activityItems) {
                if (lastSeenId && it.id === lastSeenId) break;
                unseen.add(it.id);
            }
            setNewlyViewedIds(unseen);
            const newestId = activityItems[0]?.id;
            if (newestId) {
                setLastSeenActivityId(profileDid, newestId);
                setLastSeenId(newestId);
            }
            setRoute({ screen: 'activity', initialTab, initialSource });
        },
        [activityItems, lastSeenId, profileDid]
    );

    const handleProfileUpdate = useCallback(
        async (field: string, patch: Record<string, string | boolean>) => {
            setSavingField(field);
            try {
                const wallet = await initWallet();
                await wallet.invoke.updateProfile(patch);
                await refetchUser();
            } catch {
                presentToast('Could not update profile setting. Please try again.', {
                    type: ToastTypeEnum.Error,
                });
            } finally {
                setSavingField(null);
            }
        },
        [initWallet, presentToast, refetchUser]
    );

    const profileData = currentLCNUser as DrawerProfileFields | null;
    const visibility: ProfileVisibilityValue = profileData?.profileVisibility
        ? profileData.profileVisibility
        : profileData?.isPrivate
          ? ProfileVisibilityEnum.enum.private
          : ProfileVisibilityEnum.enum.public;
    const isPublicProfile = visibility === ProfileVisibilityEnum.enum.public;

    // Contextual Close pill behavior per Amy's FLOWS.md & IMPLEMENTATION.md
    const handleFooterClose = useCallback(() => {
        if (route.screen === 'app-edit') {
            setRoute({ screen: 'app-detail', appId: route.appId });
            return;
        }
        if (route.screen === 'app-detail' || route.screen === 'invalid') {
            setAppsExpanded(true);
            setRoute({ screen: 'home' });
            return;
        }
        if (route.screen !== 'home') {
            setRoute({ screen: 'home' });
            return;
        }
        if (onClose) onClose();
        else closeModal();
    }, [route, onClose, closeModal]);

    const selectedApp =
        route.screen === 'app-detail' || route.screen === 'app-edit'
            ? apps.find(a => a.id === route.appId)
            : undefined;

    const isLoadingInitial = entriesQuery.isLoading && contractsQuery.isLoading;

    return (
        <div
            className="relative flex flex-col h-full w-full font-poppins text-slate-900"
            style={{
                background: 'linear-gradient(180deg, #effbf8 0%, #f3f7ff 45%, #f5f7fb 100%)',
            }}
        >
            {/* Scrollable content region, capped at 402px with 14px gutters */}
            <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-[14px] pt-4 pb-24">
                <div className="mx-auto w-full max-w-[402px]">
                    {route.screen !== 'home' && (
                        <header className="mb-3">
                            <button
                                type="button"
                                onClick={handleFooterClose}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900"
                            >
                                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                                <span>
                                    {route.screen === 'app-edit'
                                        ? selectedApp?.name || 'Back'
                                        : 'Data Sharing'}
                                </span>
                            </button>
                        </header>
                    )}

                    {isLoadingInitial ? (
                        <div className="rounded-2xl bg-white p-6 text-center text-sm text-slate-500 shadow-sm">
                            Loading Data Sharing…
                        </div>
                    ) : route.screen === 'home' ? (
                        <HomeView
                            apps={apps}
                            pendingRequests={pendingRequests}
                            memoryCount={yourInfo.savedCount}
                            areasWithMemoriesCount={yourInfo.areasWithEntries.length}
                            unreadActivityCount={unreadActivityCount}
                            appsExpanded={appsExpanded}
                            onToggleAppsExpanded={() => setAppsExpanded(v => !v)}
                            onOpenMemory={() => setRoute({ screen: 'memory' })}
                            onOpenActivity={tab => openActivity(tab ?? 'all')}
                            onOpenSingleRequest={req => {
                                if (onReviewPendingRequest) {
                                    onReviewPendingRequest(req);
                                    return;
                                }
                                if (req.kind === 'invitation') {
                                    openReferralModal(
                                        <ContractRequest
                                            contractUri={req.contractUri}
                                            requestId={req.requestId}
                                            details
                                        />
                                    );
                                    return;
                                }
                                const match = activityItems.find(
                                    i => i.pendingRequest?.id === req.id
                                );
                                if (match) setReviewingItem(match);
                                else openActivity('requests');
                            }}
                            onOpenAppDetail={appId => setRoute({ screen: 'app-detail', appId })}
                            onOpenPrivacySubview={subview =>
                                setRoute({ screen: 'privacy', subview })
                            }
                            publicProfile={{
                                checked: isPublicProfile,
                                disabled: savingField === 'profileVisibility',
                                onToggle: next =>
                                    void handleProfileUpdate('profileVisibility', {
                                        profileVisibility: next
                                            ? ProfileVisibilityEnum.enum.public
                                            : ProfileVisibilityEnum.enum.private,
                                    }),
                            }}
                            aiFeatures={{
                                checked: !isMinor && isAiEnabled,
                                disabled:
                                    isMinor || (!isAiEnabled && aiReason !== 'disabled_by_user'),
                                lockedNote: isMinor
                                    ? 'AI features are managed by a parent or guardian.'
                                    : undefined,
                                onToggle: next => void handleAiToggle(next),
                            }}
                            isMinor={isMinor}
                            hcpEnabled={hcpEnabled}
                            contractRequestsEnabled={contractRequestsEnabled}
                            renderAppsAccordion={() =>
                                renderAppsAccordion ? (
                                    renderAppsAccordion({
                                        apps,
                                        onOpenAppDetail: appId =>
                                            setRoute({ screen: 'app-detail', appId }),
                                    })
                                ) : (
                                    <AppsAccordion
                                        apps={apps}
                                        onOpenAppDetail={appId =>
                                            setRoute({ screen: 'app-detail', appId })
                                        }
                                    />
                                )
                            }
                        />
                    ) : route.screen === 'memory' && hcpEnabled ? (
                        <PortableMemoryView
                            entries={entries}
                            apps={apps}
                            onOpenActivity={() => openActivity('all')}
                            onMemoryRemoved={snapshot =>
                                setRemovedMemories(prev => {
                                    const next = new Map(prev);
                                    next.set(snapshot.entryId, snapshot);
                                    return next;
                                })
                            }
                            onMemoryRestored={entryId =>
                                setRemovedMemories(prev => {
                                    const next = new Map(prev);
                                    next.delete(entryId);
                                    return next;
                                })
                            }
                        />
                    ) : route.screen === 'app-detail' ? (
                        selectedApp ? (
                            renderAppDetail ? (
                                renderAppDetail({
                                    app: selectedApp,
                                    activity: activityItems.filter(i => i.appId === selectedApp.id),
                                    onEdit: () =>
                                        setRoute({ screen: 'app-edit', appId: selectedApp.id }),
                                    onSeeAllActivity: () => openActivity('all', selectedApp.id),
                                    onRevoked: () => {
                                        setAppsExpanded(true);
                                        setRoute({ screen: 'home' });
                                    },
                                })
                            ) : (
                                <AppDetailView
                                    app={selectedApp}
                                    activity={activityItems.filter(i => i.appId === selectedApp.id)}
                                    onEdit={() =>
                                        setRoute({ screen: 'app-edit', appId: selectedApp.id })
                                    }
                                    onSeeAllActivity={() => openActivity('all', selectedApp.id)}
                                    onRevoked={() => {
                                        setAppsExpanded(true);
                                        setRoute({ screen: 'home' });
                                    }}
                                />
                            )
                        ) : (
                            <div className="rounded-2xl bg-white p-5 shadow-sm space-y-2">
                                <h2 className="text-base font-semibold text-slate-900">
                                    Connection not found
                                </h2>
                                <p className="text-xs text-slate-600">
                                    This link is invalid or the connection is no longer active.
                                </p>
                            </div>
                        )
                    ) : route.screen === 'app-edit' ? (
                        selectedApp ? (
                            renderAppEditor ? (
                                renderAppEditor({
                                    app: selectedApp,
                                    onDone: () =>
                                        setRoute({ screen: 'app-detail', appId: selectedApp.id }),
                                    onCancel: () =>
                                        setRoute({ screen: 'app-detail', appId: selectedApp.id }),
                                })
                            ) : (
                                <AppPermissionsEditor
                                    app={selectedApp}
                                    onDone={() =>
                                        setRoute({ screen: 'app-detail', appId: selectedApp.id })
                                    }
                                    onCancel={() =>
                                        setRoute({ screen: 'app-detail', appId: selectedApp.id })
                                    }
                                />
                            )
                        ) : null
                    ) : route.screen === 'activity' ? (
                        renderActivityView ? (
                            renderActivityView({
                                items: activityItems,
                                apps,
                                initialTab: route.initialTab,
                                initialSource: route.initialSource,
                                removedMemories,
                                onOpenAppDetail: appId => setRoute({ screen: 'app-detail', appId }),
                            })
                        ) : (
                            <ActivityView
                                items={activityItems}
                                apps={apps}
                                initialTab={route.initialTab}
                                initialSource={route.initialSource}
                                newlyViewedIds={newlyViewedIds}
                                removedMemories={removedMemories}
                                onMemoryRestored={entryId =>
                                    setRemovedMemories(prev => {
                                        const next = new Map(prev);
                                        next.delete(entryId);
                                        return next;
                                    })
                                }
                                hasMoreActivity={Boolean(activityQuery.hasNextPage)}
                                isLoadingMoreActivity={activityQuery.isFetchingNextPage}
                                onLoadMoreActivity={() => void activityQuery.fetchNextPage()}
                                onOpenAppDetail={appId => setRoute({ screen: 'app-detail', appId })}
                            />
                        )
                    ) : route.screen === 'privacy' ? (
                        <div className="space-y-4">
                            {route.subview === 'profile-details' && (
                                <ProfileVisibilityCard
                                    brandName={brandName}
                                    visibility={visibility}
                                    showEmail={Boolean(profileData?.showEmail)}
                                    allowConnectionRequests={
                                        profileData?.allowConnectionRequests ??
                                        AllowConnectionRequestsEnum.enum.anyone
                                    }
                                    savingField={savingField}
                                    onChangeVisibility={value => {
                                        if (!value) return;
                                        void handleProfileUpdate('profileVisibility', {
                                            profileVisibility: value,
                                        });
                                    }}
                                    onToggleShowEmail={enabled =>
                                        void handleProfileUpdate('showEmail', {
                                            showEmail: enabled,
                                        })
                                    }
                                    onChangeConnectionRequests={value => {
                                        if (!value) return;
                                        void handleProfileUpdate('allowConnectionRequests', {
                                            allowConnectionRequests: value,
                                        });
                                    }}
                                />
                            )}
                            {route.subview === 'shared-links' && (
                                <SharedLinksSection
                                    vm={sharedVm}
                                    showOwnerLinks={shareFeatureEnabled}
                                />
                            )}
                            {route.subview === 'verifiers' && (
                                <VerifierHistorySection
                                    eligible={historyEligible()}
                                    isEligible={historyEligible}
                                />
                            )}
                            {route.subview === 'announcements' && currentLCNUser?.profileId && (
                                <AnnouncementPreferences
                                    key={currentLCNUser.profileId}
                                    profileId={currentLCNUser.profileId}
                                />
                            )}
                            {route.subview === 'diagnostics' && (
                                <AppDiagnosticsCard
                                    brandName={brandName}
                                    analyticsEnabled={analyticsEnabled}
                                    bugReportsEnabled={preferences?.bugReportsEnabled ?? !isMinor}
                                    disabled={isMinor || !privacyResolved || preferencesSaving}
                                    lockedNote={
                                        isMinor ? m['dataShareCenter.diagLockedNote']() : undefined
                                    }
                                    onToggleAnalytics={enabled => {
                                        if (isMinor || !privacyResolved) return;
                                        updatePreferences({ analyticsEnabled: enabled });
                                    }}
                                    onToggleBugReports={enabled => {
                                        if (isMinor || !privacyResolved) return;
                                        updatePreferences({ bugReportsEnabled: enabled });
                                    }}
                                />
                            )}
                        </div>
                    ) : (
                        <div className="rounded-2xl bg-white p-5 shadow-sm space-y-2">
                            <h2 className="text-base font-semibold text-slate-900">
                                Link not found
                            </h2>
                            <p className="text-xs text-slate-600">
                                We couldn’t find that Data Sharing page.
                            </p>
                        </div>
                    )}
                </div>
            </div>

            {reviewingItem && (
                <ActivityDetailDialog
                    item={reviewingItem}
                    apps={apps}
                    removedMemories={removedMemories}
                    onMemoryRestored={entryId =>
                        setRemovedMemories(prev => {
                            const next = new Map(prev);
                            next.delete(entryId);
                            return next;
                        })
                    }
                    onClose={() => setReviewingItem(null)}
                    onOpenAppDetail={appId => {
                        setReviewingItem(null);
                        setRoute({ screen: 'app-detail', appId });
                    }}
                />
            )}

            {/* Pinned full-sidebar-width bottom footer with white pill-shaped Close button */}
            <footer
                className="shrink-0 w-full border-t border-slate-200/80 bg-white/90 backdrop-blur-md px-[14px] pt-3"
                style={{
                    paddingBottom: 'max(12px, var(--ion-safe-area-bottom, 0px))',
                }}
                data-testid="data-sharing-close-footer"
            >
                <div className="mx-auto w-full max-w-[402px]">
                    <button
                        type="button"
                        onClick={handleFooterClose}
                        className="w-full rounded-full bg-white border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                        Close
                    </button>
                </div>
            </footer>
        </div>
    );
};

export default DataSharingDrawer;
