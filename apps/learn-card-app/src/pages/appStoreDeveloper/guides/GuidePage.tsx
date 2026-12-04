import React from 'react';
import { useParams, useHistory, Redirect } from 'react-router-dom';
import { IonPage, IonContent } from '@ionic/react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import type { LCNIntegration } from '@learncard/types';

import * as m from '../../../paraglide/messages.js';
import { mDynamic } from '../../../i18n/mDynamic';

import { AppStoreHeader } from '../components/AppStoreHeader';
import { HeaderIntegrationSelector } from '../components/HeaderIntegrationSelector';
import { useDeveloperPortalContext } from '../DeveloperPortalContext';
import { USE_CASES, UseCaseId } from './types';
import { GuideProjectPicker } from '../build/GuideProjectPicker';
import { useDeveloperPortal } from '../useDeveloperPortal';
import { getListingMode } from '../submit/listingLifecycle';
import { STATUS_LABELS, getAppStatusPath } from '../apps/myApps';

import IssueCredentialsGuide from './useCases/IssueCredentialsGuide';
import EmbedClaimGuide from './useCases/EmbedClaimGuide';
import EmbedAppGuide from './embedApp/EmbedAppQuickGuide';
import ConsentFlowGuide from './useCases/ConsentFlowGuide';
import VerifyCredentialsGuide from './useCases/VerifyCredentialsGuide';
import ServerWebhooksGuide from './useCases/ServerWebhooksGuide';
import CourseCatalogGuide from './useCases/CourseCatalogGuide';

// Guide components that accept integration prop
export interface GuideProps {
    selectedIntegration: LCNIntegration | null;
    setSelectedIntegration: (integration: LCNIntegration | null) => void;
}

type ProjectGuideId = Exclude<UseCaseId, 'referrals'>;

const GUIDE_COMPONENTS: Record<ProjectGuideId, React.FC<GuideProps>> = {
    'issue-credentials': IssueCredentialsGuide,
    'embed-claim': EmbedClaimGuide,
    'embed-app': EmbedAppGuide,
    'consent-flow': ConsentFlowGuide,
    'verify-credentials': VerifyCredentialsGuide,
    'server-webhooks': ServerWebhooksGuide,
    'course-catalog': CourseCatalogGuide,
};

const GuidePage: React.FC = () => {
    const history = useHistory();
    const { useCase } = useParams<{ useCase: string }>();

    // Use context for all state management
    const {
        currentIntegrationId,
        currentIntegration,
        integrations,
        isLoadingIntegrations,
        selectIntegration,
        goToIntegrationHub,
    } = useDeveloperPortalContext();

    // If no integration ID in URL, show a "select project" prompt instead of auto-selecting
    // (removed auto-redirect to first integration)

    const { useListingsForIntegration } = useDeveloperPortal();
    const { data: projectListings } = useListingsForIntegration(currentIntegrationId);
    const submittedApp = projectListings?.find(listing => getListingMode(listing) !== 'draft');

    // If integration is active, redirect to dashboard (shouldn't be on guides page)
    // Cast to string since server can return 'active' but type may not include it
    if (currentIntegration && (currentIntegration.status as string) === 'active') {
        return <Redirect to={`/app-store/developer/integrations/${currentIntegration.id}`} />;
    }

    // Show loader while waiting for integration to load (need to check if active)
    if (currentIntegrationId && isLoadingIntegrations) {
        return (
            <IonPage>
                <AppStoreHeader title={m['developerPortal.guides.page.title']()} />

                <IonContent className="ion-padding">
                    <div className="flex items-center justify-center min-h-[400px]">
                        <div className="text-center">
                            <Loader2 className="w-10 h-10 text-cyan-500 mx-auto animate-spin" />
                            <p className="text-sm text-gray-500 mt-3">{m['common.loading']()}</p>
                        </div>
                    </div>
                </IonContent>
            </IonPage>
        );
    }

    // Dummy setter for GuideProps - integration changes happen via navigation
    const handleSetSelectedIntegration = (_integration: LCNIntegration | null) => {
        // Integration changes happen via the selector, which triggers navigation
    };

    const useCaseId = useCase as ProjectGuideId;
    const useCaseConfig = USE_CASES[useCaseId];
    const GuideComponent = GUIDE_COMPONENTS[useCaseId];

    if (!useCaseConfig || !GuideComponent) {
        return (
            <IonPage>
                <AppStoreHeader title={m['developerPortal.guides.page.title']()} />

                <IonContent className="ion-padding">
                    <div className="max-w-2xl mx-auto py-12 text-center">
                        <h1 className="text-2xl font-semibold text-gray-800 mb-2">
                            {m['developerPortal.guides.page.notFound.title']()}
                        </h1>

                        <p className="text-gray-500 mb-6">
                            {m['developerPortal.guides.page.notFound.description']()}
                        </p>

                        <button
                            onClick={goToIntegrationHub}
                            className="px-4 py-2 bg-cyan-500 text-white rounded-xl font-medium hover:bg-cyan-600 transition-colors"
                        >
                            {m['developerPortal.guides.page.backToGuides']()}
                        </button>
                    </div>
                </IonContent>
            </IonPage>
        );
    }

    if (!currentIntegrationId) {
        if (isLoadingIntegrations) {
            return (
                <IonPage>
                    <AppStoreHeader title={mDynamic(useCaseConfig.titleKey)} />
                    <IonContent className="ion-padding">
                        <div className="flex items-center justify-center min-h-[400px]">
                            <Loader2 className="w-8 h-8 text-grayscale-400 animate-spin" />
                        </div>
                    </IonContent>
                </IonPage>
            );
        }

        return (
            <IonPage>
                <AppStoreHeader title={mDynamic(useCaseConfig.titleKey)} />
                <IonContent className="ion-padding">
                    <GuideProjectPicker guideType={useCaseId} integrations={integrations} />
                </IonContent>
            </IonPage>
        );
    }

    const isActive = (currentIntegration?.status as string) === 'active';

    const headerContent = (
        <div className="flex items-center gap-3">
            {!isActive && currentIntegrationId && (
                <button
                    onClick={() => history.push('/app-store/developer/build')}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-gray-600 hover:text-gray-800 hover:bg-gray-100 rounded-lg transition-colors"
                >
                    <ArrowLeft className="w-4 h-4" />
                    <span className="hidden sm:inline">
                        {m['developerPortal.guides.page.allGuides']()}
                    </span>
                </button>
            )}

            <HeaderIntegrationSelector
                integrations={integrations}
                selectedId={currentIntegrationId}
                onSelect={selectIntegration}
                isLoading={isLoadingIntegrations}
            />
        </div>
    );

    return (
        <IonPage>
            <AppStoreHeader title={mDynamic(useCaseConfig.titleKey)} rightContent={headerContent} />

            <IonContent className="ion-padding">
                {submittedApp && (
                    <div className="max-w-3xl mx-auto mb-6 p-4 bg-emerald-50 border border-emerald-100 rounded-2xl flex flex-col sm:flex-row sm:items-center gap-3 font-poppins">
                        <p className="flex-1 text-sm text-emerald-800">
                            <span className="font-medium">{submittedApp.display_name}</span> is
                            already {STATUS_LABELS[getListingMode(submittedApp)].toLowerCase()}.
                            This guide is here if you want to add more to it.
                        </p>
                        <button
                            type="button"
                            onClick={() => history.push(getAppStatusPath(submittedApp.listing_id))}
                            className="py-2 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity shrink-0"
                        >
                            See App Status
                        </button>
                    </div>
                )}
                <GuideComponent
                    selectedIntegration={currentIntegration}
                    setSelectedIntegration={handleSetSelectedIntegration}
                />
            </IonContent>
        </IonPage>
    );
};

export default GuidePage;
