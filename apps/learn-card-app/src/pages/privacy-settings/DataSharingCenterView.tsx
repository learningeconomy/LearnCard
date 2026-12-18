import { Link } from 'react-router';
import { useHcpEnabled } from '../hcp/useHcpEnabled';
import YourInfoCard from '../hcp/your-info/YourInfoCard';
import React from 'react';
import { PendingContractRequests } from '../../components/contract-requests/ContractRequest';
import * as m from '../../paraglide/messages.js';

import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';

import TrustSummaryCard from './components/TrustSummaryCard';
import ConnectedAppsSection from './components/ConnectedAppsSection';
import AiPersonalizationCard from './components/AiPersonalizationCard';
import ProfileVisibilityCard from './components/ProfileVisibilityCard';
import AppDiagnosticsCard from './components/AppDiagnosticsCard';
import MinorProtectionCard from './components/MinorProtectionCard';
import SharedLinksSection from './components/SharedLinksSection';
import type { DataSharingCenterViewModel } from './DataSharingCenter.types';
import './dataSharingCenter.scss';

type DataSharingCenterViewProps = {
    vm: DataSharingCenterViewModel;
    verifierHistory?: React.ReactNode;
    announcements?: React.ReactNode;
    openSaved?: boolean;
    onSavedOpened?: () => void;
    showOwnerLinks?: boolean;
};

const DataSharingCenterView: React.FC<DataSharingCenterViewProps> = ({
    vm,
    verifierHistory,
    announcements,
    openSaved = false,
    onSavedOpened,
    showOwnerLinks = true,
}) => {
    const hcpEnabled = useHcpEnabled();
    const { isLoading, isMinor, contracts, onContractsUpdate, ai, profile, diagnostics, shared } =
        vm;
    const hasSharedSection = Boolean(
        shared &&
        (showOwnerLinks ||
            shared.savedCollections.records.length > 0 ||
            shared.savedCollections.error)
    );

    return (
        <div className="ds-content-bg relative min-h-full w-full">
            <h1 className="sr-only">{m['settings.privacyTitle']()}</h1>
            <div aria-hidden className="ds-aurora">
                <span className="ds-aurora__blob ds-aurora__blob--emerald" />
                <span className="ds-aurora__blob ds-aurora__blob--sky" />
                <span className="ds-aurora__blob ds-aurora__blob--violet" />
            </div>

            {isLoading ? (
                <div
                    role="status"
                    aria-live="polite"
                    className="relative z-10 flex flex-col items-center justify-center min-h-[60vh] gap-3"
                >
                    <AppSpinner aria-hidden="true" name="crescent" className="w-8 h-8" />
                    <p className="text-grayscale-600 text-sm">{m['dataSharing.loadingCenter']()}</p>
                </div>
            ) : (
                <div className="relative z-10 mx-auto w-full max-w-[820px] px-5 desktop:px-6 pt-[max(24px,calc(env(safe-area-inset-top)+12px))] pb-14">
                    {isMinor && (
                        <div className="mb-6">
                            <MinorProtectionCard brandName={profile.brandName} />
                        </div>
                    )}

                    <div className="flex flex-col gap-6">
                        <PendingContractRequests />
                        <TrustSummaryCard contracts={contracts} />
                        {/* LC-2462: Your info replaces the /hcp card. The /hcp card stays
                            as the way to HCP apps and activity until those pages land. */}
                        {hcpEnabled && <YourInfoCard />}
                        {hcpEnabled && (
                            <Link
                                to="/hcp"
                                className="block p-5 bg-white rounded-[20px] border border-grayscale-200"
                            >
                                <h2 className="text-[15px] font-semibold text-grayscale-900">
                                    {m['hcp.title']()}
                                </h2>
                                <p className="text-sm text-grayscale-600 mt-1">
                                    {m['hcp.subtitle']()}
                                </p>
                            </Link>
                        )}

                        {shared && (
                            <SharedLinksSection
                                vm={shared}
                                delay={60}
                                openReceived={openSaved}
                                onReceivedOpened={onSavedOpened}
                                showOwnerLinks={showOwnerLinks}
                            />
                        )}
                        {verifierHistory}
                        {announcements}

                        <ConnectedAppsSection
                            contracts={contracts}
                            onUpdate={onContractsUpdate}
                            delay={hasSharedSection ? 120 : 60}
                        />

                        {ai && (
                            <AiPersonalizationCard {...ai} delay={hasSharedSection ? 180 : 120} />
                        )}

                        <ProfileVisibilityCard {...profile} delay={hasSharedSection ? 240 : 180} />

                        <AppDiagnosticsCard {...diagnostics} delay={hasSharedSection ? 300 : 240} />

                        <p className="text-xs text-grayscale-600 text-center px-6 mt-1">
                            {m['dataSharing.centerFooter']()}
                        </p>
                    </div>
                </div>
            )}
        </div>
    );
};

export default DataSharingCenterView;
