import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import { useLocation, useNavigate } from 'react-router';

import { ModalTypes, useConsentedContracts, useContract, useModal } from 'learn-card-base';
import { useHcpChange } from 'learn-card-base/hcp/useHcp';
import * as m from '../../paraglide/messages.js';
import ConsentScreen from './ConsentScreen';
import { grantRequestFor, parseConsentLink } from './consentLink';
import { lazyModalContent } from '../../components/generic/lazyModalContent';

// The confirmation (with its modals and gates) loads when a contract link opens it.
const FullScreenConsentFlow = lazyModalContent(
    () => import('../consentFlow/FullScreenConsentFlow')
);
import { HcpHeader } from './HcpPage';
import HcpProfileGate from './HcpProfileGate';
import { HcpBadLink, HcpLoading } from './HcpStates';
import OAuthConsent from './OAuthConsent';

/**
 * LC-2421: a `?contract=` link opens the contract's ConsentFlow confirmation. What the
 * person allows is saved in their ConsentFlow terms (`terms.hcp`), and the HCP grant is
 * issued from those terms once they consent.
 */
const ContractConsent: React.FC<{ contractUri: string; client: string | null }> = ({
    contractUri,
    client,
}) => {
    const navigate = useNavigate();
    const { data: details, isPending } = useContract(contractUri);
    const { data: consented, isLoading: consentLoading } = useConsentedContracts();
    const { newModal } = useModal({
        desktop: ModalTypes.FullScreen,
        mobile: ModalTypes.FullScreen,
    });
    const opened = useRef(false);

    const record = consented?.find(
        c =>
            c?.contract?.uri === details?.uri &&
            c?.status !== 'withdrawn' &&
            c?.status !== 'consumed'
    );
    const needsReview = record?.status === 'needs_reconsent' || record?.status === 'suspended';

    const open = useCallback(() => {
        if (!details) return;
        if (needsReview) {
            navigate(`/consent-flow/review?uri=${encodeURIComponent(details.uri)}`);
            return;
        }
        newModal(
            <FullScreenConsentFlow
                contractDetails={details}
                isPostConsent={!!record}
                hideProfileButton
                disableRedirect
                hcpClient={client}
                hcpConnect
                successCallback={() => navigate('/hcp?tab=apps', { replace: true })}
                onCloseCallback={() => navigate('/hcp', { replace: true })}
            />,
            {},
            { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
        );
    }, [details, needsReview, record, client, navigate, newModal]);

    const hcp = details?.contract.hcp;
    const ready = !!hcp && (!client || hcp.agents.includes(client)) && !consentLoading;
    useEffect(() => {
        if (!ready || opened.current) return;
        opened.current = true;
        open();
    }, [ready, open]);

    if (isPending || consentLoading) return <HcpLoading />;
    // A link may pick one of the contract's agents; a stranger is a bad link.
    if (!details || !hcp || (client && !hcp.agents.includes(client))) return <HcpBadLink />;

    return (
        <div className="flex flex-col gap-3 items-start">
            <button
                type="button"
                onClick={open}
                className="px-5 py-3 rounded-full bg-grayscale-900 text-white text-sm font-medium"
            >
                {m['hcp.access.review']()}
            </button>
        </div>
    );
};

/** `/hcp/connect?...`: an app asks to see some of the person's info. */
const HcpConnectPage: React.FC = () => {
    const location = useLocation();
    const navigate = useNavigate();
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
                                        {
                                            onSuccess: () =>
                                                navigate('/hcp?tab=apps', { replace: true }),
                                        }
                                    )
                                }
                                onDeny={() => navigate('/hcp', { replace: true })}
                            />
                        )}
                    </HcpProfileGate>
                </div>
            </AppContent>
        </AppPage>
    );
};

export default HcpConnectPage;
