import React, { useMemo } from 'react';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import { useHistory, useLocation } from 'react-router-dom';

import { useHcpChange, useHcpContractOffer } from 'learn-card-base/hcp/useHcp';
import * as m from '../../paraglide/messages.js';
import ConsentScreen from './ConsentScreen';
import {
    contractGrantRequest,
    grantRequestFor,
    parseConsentLink,
    requestFromOffer,
} from './consentLink';
import { HcpHeader } from './HcpPage';
import HcpProfileGate from './HcpProfileGate';
import { HcpBadLink, HcpLoading } from './HcpStates';
import OAuthConsent from './OAuthConsent';

/** LC-2421: the brain resolves the contract; Allow grants under the version shown. */
const ContractConsent: React.FC<{ contractUri: string; client: string | null }> = ({
    contractUri,
    client,
}) => {
    const history = useHistory();
    const change = useHcpChange();
    const offer = useHcpContractOffer(contractUri);

    if (offer.isPending) return <HcpLoading />;
    const request = offer.data ? requestFromOffer(offer.data, client) : null;
    if (!offer.data || !request) return <HcpBadLink />;
    const data = offer.data;

    return (
        <ConsentScreen
            request={request}
            pending={change.isPending}
            failed={change.isError}
            onAllow={() =>
                change.mutate(
                    { kind: 'allow', input: contractGrantRequest(data, request.client.id) },
                    {
                        onSuccess: () => history.replace('/hcp?tab=apps'),
                        // The contract may have changed since it loaded: show the current one.
                        onError: () => void offer.refetch(),
                    }
                )
            }
            onDeny={() => history.replace('/hcp')}
        />
    );
};

/** `/hcp/connect?...`: an app asks to see some of the person's info. */
const HcpConnectPage: React.FC = () => {
    const location = useLocation();
    const history = useHistory();
    const change = useHcpChange();
    const parsed = useMemo(() => parseConsentLink(location.search), [location.search]);

    return (
        <AppPage>
            <AppContent fullscreen>
                <div className="font-poppins mx-auto w-full max-w-[480px] px-5 pt-[max(24px,calc(var(--ion-safe-area-top,0px)+12px))] pb-14">
                    <HcpHeader title={m['hcp.connect.heading']()} />
                    <HcpProfileGate>
                        {parsed.kind === 'bad' ? (
                            <HcpBadLink />
                        ) : parsed.kind === 'oauth' ? (
                            <OAuthConsent signIn={parsed.signIn} fallbackPath="/hcp" />
                        ) : parsed.kind === 'contract' ? (
                            <ContractConsent
                                contractUri={parsed.contractUri}
                                client={parsed.client}
                            />
                        ) : (
                            <ConsentScreen
                                request={parsed.request}
                                pending={change.isPending}
                                failed={change.isError}
                                onAllow={() =>
                                    change.mutate(
                                        {
                                            kind: 'allow',
                                            input: grantRequestFor(parsed.request, new Date()),
                                        },
                                        { onSuccess: () => history.replace('/hcp?tab=apps') }
                                    )
                                }
                                onDeny={() => history.replace('/hcp')}
                            />
                        )}
                    </HcpProfileGate>
                </div>
            </AppContent>
        </AppPage>
    );
};

export default HcpConnectPage;
