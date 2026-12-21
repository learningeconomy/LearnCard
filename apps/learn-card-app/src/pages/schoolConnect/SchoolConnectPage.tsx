import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { Capacitor } from '@capacitor/core';

import {
    useFeatureConfig,
    useLinksConfig,
    useGetPreferencesForDid,
    useSchoolConnection,
    useClassLinkAuthorizeUrl,
} from 'learn-card-base';

import { useAppAuth } from '../../providers/AuthCoordinatorProvider';
import { runClassLinkLogin } from '../../auth/classlink/startClassLinkLogin';
import { TranscriptOptInCard } from '../../components/classlink/TranscriptOptInCard';
import { KeepAccountStep } from '../../components/classlink/KeepAccountStep';
import { useKeepAccountOffer } from '../../components/classlink/useKeepAccountOffer';
import { useOpenBirthDateSettings } from '../../components/classlink/useOpenBirthDateSettings';
import MainHeader from '../../components/main-header/MainHeader';
import { useLocale } from '../../i18n';
import * as m from '../../paraglide/messages.js';
import { SchoolConnectView } from './SchoolConnectView';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';

/** Holds every lca-api query, so it only mounts once the School Connect flags are on. */
const SchoolConnectPageContent: React.FC = () => {
    const navigate = useNavigate();
    const links = useLinksConfig();
    const { state: coordinatorState } = useAppAuth();
    const isReady = coordinatorState.status === 'ready';

    const { data: preferences } = useGetPreferencesForDid();
    const isLocked = preferences?.isMinor === true;

    const { data: connection, isLoading, isError, refetch } = useSchoolConnection(isReady);

    const { mutateAsync: getClassLinkAuthorizeUrl } = useClassLinkAuthorizeUrl();
    // Shown while the server allows adding an email or there is one to manage (also once
    // done, so it can be removed here), never as a standing refusal, except a missing date
    // of birth verification, which the school must supply. Once shown it stays, so a refusal
    // mid-flow is explained rather than the section vanishing.
    const { continuity } = useKeepAccountOffer(
        connection?.connected === true,
        connection?.connected === true
    );
    const openBirthDateSettings = useOpenBirthDateSettings();
    const keepAccountOffered =
        !!continuity &&
        (continuity.personalEmail.allowed ||
            continuity.personalEmail.reason === 'age_unknown' ||
            continuity.emailVerified ||
            continuity.nextStep !== 'email');
    const [keepAccountShown, setKeepAccountShown] = useState(false);
    useEffect(() => {
        if (keepAccountOffered) setKeepAccountShown(true);
    }, [keepAccountOffered]);

    const [connecting, setConnecting] = useState(false);
    const [connectError, setConnectError] = useState('');
    const locale = useLocale();

    const formatDate = (iso: string): string => {
        const date = new Date(iso);
        return Number.isNaN(date.getTime())
            ? ''
            : new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date);
    };

    const handleConnect = async () => {
        if (connecting) return;
        setConnecting(true);
        setConnectError('');
        const outcome = await runClassLinkLogin(
            getClassLinkAuthorizeUrl,
            path => navigate(path),
            '/school-connect',
            'connect'
        );
        // 'handled' (sheet closed / timed out): the callback route already shows the message.
        if (outcome === 'failed') setConnectError(m['schoolConnect.connectFailed']());
        // Web 'started' is leaving the page; keep the button disabled until it unloads.
        if (outcome !== 'started' || Capacitor.isNativePlatform()) setConnecting(false);
    };

    return (
        <AppPage className="bg-grayscale-100 font-poppins">
            <MainHeader showBackButton customClassName="bg-grayscale-100" />
            <AppContent fullscreen className="bg-grayscale-100" color="grayscale-100">
                <div className="animate-fade-in-up pb-10">
                    <SchoolConnectView
                        connection={connection}
                        isLoading={isLoading || !isReady}
                        isError={isError}
                        isLocked={isLocked}
                        supportEmail={links.supportEmail}
                        connecting={connecting}
                        connectError={connectError}
                        onConnect={() => void handleConnect()}
                        onRetry={() => void refetch()}
                        formatDate={formatDate}
                        transcriptSlot={<TranscriptOptInCard source="school_connect" />}
                        keepAccountSlot={
                            continuity &&
                            (keepAccountOffered || keepAccountShown) && (
                                <KeepAccountStep
                                    variant="inline"
                                    source="school_connect"
                                    onAddBirthDate={openBirthDateSettings}
                                />
                            )
                        }
                    />
                </div>
            </AppContent>
        </AppPage>
    );
};

/**
 * School Connect page. Checks the tenant flags before mounting any query hook, so tenants
 * without School Connect make no ClassLink calls (same pattern as TranscriptOptInCard).
 */
const SchoolConnectPage: React.FC = () => {
    const features = useFeatureConfig();
    if (!features.schoolConnect || !features.classlinkSso)
        return <Navigate replace to="/launchpad" />;
    return <SchoolConnectPageContent />;
};

export default SchoolConnectPage;
