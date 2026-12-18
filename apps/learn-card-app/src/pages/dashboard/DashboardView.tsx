import React from 'react';

import QRCodeScanner from 'learn-card-base/svgs/QRCodeScanner';

import * as m from '../../paraglide/messages.js';

import GenericErrorBoundary from '../../components/generic/GenericErrorBoundary';

import DashboardHeaderCard from './components/DashboardHeaderCard';
import CurrentGoalCard from './components/CurrentGoalCard';
import HeroCardSkeleton from './components/HeroCardSkeleton';
import QuickActionsRow from './components/QuickActionsRow';
import GetStartedChecklist from './components/GetStartedChecklist';
import ActivityCard from './components/ActivityCard';
import LearningProfileCard from './components/LearningProfileCard';
import AppsCard from './components/AppsCard';
import DataTrustCard from './components/DataTrustCard';
import RecoveryBanner from '../../components/recovery/RecoveryBanner';
import PendingApprovalBanner from '../../components/pending-approval-banner/PendingApprovalBanner';
import { ClassLinkKeepAccountBanner } from '../../components/classlink/ClassLinkKeepAccountBanner';
import type { DashboardViewModel } from './DashboardView.types';

type DashboardViewProps = {
    vm: DashboardViewModel;
};

const DashboardView: React.FC<DashboardViewProps> = ({ vm }) => {
    const {
        brandName,
        collection,
        header,
        heroSlot,
        heroLoading = false,
        checklistItems,
        onDismissGetStarted,
        goalSummary,
        pathwaysEnabled,
        reviewsDueToday,
        onContinueGoal,
        onReviewGoal,
        primaryButtonClass,
        slots,
        recoveryPrompt,
        pendingGuardianApproval = false,
        keepAccount,
        keepAccountPending = false,
        dataTrust,
        activity,
        learningProfile,
        apps,
    } = vm;

    return (
        <div className="flex justify-center w-full font-poppins">
            <div className="w-full max-w-[1200px] flex flex-col gap-5 px-4 pt-4 pb-[100px] desktop:px-[120px] desktop:pt-6">
                <GenericErrorBoundary>
                    <DashboardHeaderCard
                        brandName={brandName}
                        displayName={header.displayName}
                        profileImage={header.profileImage}
                        heroImage={header.heroImage}
                        profileRole={header.profileRole}
                        shortBio={header.shortBio}
                        professionalTitle={header.professionalTitle}
                        onAvatarClick={header.onAvatarClick}
                        onAvatarIntent={header.onAvatarIntent}
                        onNotificationsClick={header.onNotificationsClick}
                        unreadCount={header.unreadCount}
                        roleSwitcher={header.roleSwitcher}
                        profileLoading={header.profileLoading}
                        qrCodeAction={
                            <button
                                type="button"
                                onClick={header.onScanQrTopRight}
                                aria-label={m['dashboard.header.scanQrAria']()}
                                className="w-9 h-9 rounded-full bg-grayscale-100 hover:bg-grayscale-200 transition-colors flex items-center justify-center text-grayscale-800 active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                            >
                                <QRCodeScanner version="2" />
                            </button>
                        }
                    />
                </GenericErrorBoundary>

                {/* Keep the empty live region mounted so later failures can be announced. */}
                {collection && (
                    <section
                        aria-label={
                            collection.isError ? m['credentialCollection.totalsAria']() : undefined
                        }
                        className={
                            collection.isError
                                ? 'text-sm rounded-2xl border border-red-100 bg-red-50 p-3 text-red-700'
                                : 'sr-only'
                        }
                    >
                        <p role="status" aria-live="polite" aria-atomic="true">
                            {collection.isError ? m['credentialCollection.totalsError']() : ''}
                        </p>
                        {collection.isError && (
                            <button
                                type="button"
                                onClick={() => {
                                    if (!collection.isFetching) void collection.retry();
                                }}
                                aria-disabled={collection.isFetching}
                                className="mt-2 py-2 px-4 rounded-[20px] border border-grayscale-300 text-grayscale-700 focus-visible:ring-2 focus-visible:ring-emerald-500 aria-disabled:opacity-40"
                            >
                                {collection.isFetching
                                    ? m['credentialCollection.retrying']()
                                    : m['credentialCollection.retryTotals']()}
                            </button>
                        )}
                    </section>
                )}

                <GenericErrorBoundary>
                    <QuickActionsRow slots={slots} />
                </GenericErrorBoundary>

                <GenericErrorBoundary>
                    {pendingGuardianApproval ? (
                        <PendingApprovalBanner />
                    ) : keepAccount ? (
                        <ClassLinkKeepAccountBanner
                            step={keepAccount.step}
                            pinLocked={keepAccount.pinLocked}
                            phrase={keepAccount.phrase}
                            title={keepAccount.title}
                            onStart={keepAccount.onStart}
                            onSnooze={keepAccount.onSnooze}
                        />
                    ) : keepAccountPending ? null : (
                        <RecoveryBanner {...recoveryPrompt} />
                    )}
                </GenericErrorBoundary>

                <div className="grid grid-cols-1 desktop:grid-cols-12 gap-5">
                    <div className="flex flex-col gap-5 desktop:col-span-7 min-w-0">
                        {heroLoading ? (
                            <HeroCardSkeleton />
                        ) : heroSlot === 'getStarted' ? (
                            <GenericErrorBoundary>
                                <GetStartedChecklist
                                    brandName={brandName}
                                    items={checklistItems}
                                    onDismiss={onDismissGetStarted}
                                    variant="hero"
                                    primaryButtonClass={primaryButtonClass}
                                />
                            </GenericErrorBoundary>
                        ) : (
                            <GenericErrorBoundary>
                                <CurrentGoalCard
                                    goalSummary={goalSummary}
                                    pathwaysEnabled={pathwaysEnabled}
                                    reviewsDueToday={reviewsDueToday}
                                    onContinue={onContinueGoal}
                                    onReview={onReviewGoal}
                                    primaryButtonClass={primaryButtonClass}
                                    variant="hero"
                                />
                            </GenericErrorBoundary>
                        )}
                    </div>
                    <div className="flex flex-col gap-5 desktop:col-span-5 min-w-0">
                        <GenericErrorBoundary>
                            <ActivityCard
                                notifications={activity.notifications}
                                pendingContractRequests={activity.pendingContractRequests}
                                pendingConnections={activity.pendingConnections}
                                records={activity.records}
                                isLoading={activity.isLoading}
                                emptyTips={activity.emptyTips}
                            />
                        </GenericErrorBoundary>
                    </div>
                </div>

                <div className="w-full">
                    <GenericErrorBoundary>
                        <LearningProfileCard vm={learningProfile} />
                    </GenericErrorBoundary>
                </div>

                <GenericErrorBoundary>
                    <AppsCard
                        installedApps={apps.installedApps}
                        suggestedApps={apps.suggestedApps}
                        unreadByListing={apps.unreadByListing}
                        onInstallSuccess={apps.onInstallSuccess}
                        variant="featured"
                    />
                </GenericErrorBoundary>

                <GenericErrorBoundary>
                    <DataTrustCard vm={dataTrust} />
                </GenericErrorBoundary>
            </div>
        </div>
    );
};

export default DashboardView;
