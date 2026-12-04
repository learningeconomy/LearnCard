import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { IonContent, IonPage } from '@ionic/react';
import { useHistory, useLocation } from 'react-router-dom';

import { ModalTypes, useConsentedContracts, useContract, useModal } from 'learn-card-base';
import { useHcpChange, useHcpOAuthApprove, useHcpOAuthDeny } from 'learn-card-base/hcp/useHcp';
import * as m from '../../paraglide/messages.js';
import ConsentScreen from './ConsentScreen';
import {
    grantRequestFor,
    parseConsentLink,
    requestFromOAuth,
    type OAuthSignIn,
} from './consentLink';
import { lazyModalContent } from '../../components/generic/lazyModalContent';

// The confirmation (with its modals and gates) loads when a contract link opens it.
const FullScreenConsentFlow = lazyModalContent(
    () => import('../consentFlow/FullScreenConsentFlow')
);
import { HcpHeader } from './HcpPage';
import HcpProfileGate from './HcpProfileGate';
import { HcpLoading } from './HcpStates';

const BadLink: React.FC = () => (
    <div role="alert" className="p-4 bg-red-50 border border-red-100 rounded-2xl">
        <p className="text-sm font-medium text-red-700">{m['hcp.connect.badTitle']()}</p>
        <p className="text-sm text-red-700">{m['hcp.connect.badBody']()}</p>
    </div>
);

/**
 * LC-2421: a `?contract=` link opens the contract's ConsentFlow confirmation. What the
 * person allows is saved in their ConsentFlow terms (`terms.hcp`), and the HCP grant is
 * issued from those terms once they consent.
 */
const ContractConsent: React.FC<{ contractUri: string; client: string | null }> = ({
    contractUri,
    client,
}) => {
    const history = useHistory();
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
            history.push(`/consent-flow/review?uri=${encodeURIComponent(details.uri)}`);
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
                successCallback={() => history.replace('/hcp?tab=apps')}
                onCloseCallback={() => history.replace('/hcp')}
            />,
            {},
            { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
        );
    }, [details, needsReview, record, client, history, newModal]);

    const hcp = details?.contract.hcp;
    const ready = !!hcp && (!client || hcp.agents.includes(client)) && !consentLoading;
    useEffect(() => {
        if (!ready || opened.current) return;
        opened.current = true;
        open();
    }, [ready, open]);

    if (isPending || consentLoading) return <HcpLoading />;
    // A link may pick one of the contract's agents; a stranger is a bad link.
    if (!details || !hcp || (client && !hcp.agents.includes(client))) return <BadLink />;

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

/**
 * An MCP host (e.g. Claude Code) signing in through the HCP OAuth AS. Allow issues a
 * grant to the host's DID for the scopes shown; either answer hands the browser back
 * to the AS (at the URL the brain returns), which tells the host, so it never hangs.
 * Only if the brain cannot answer Don't allow (e.g. a bad ticket) does it go to /hcp.
 */
const OAuthConsent: React.FC<{ signIn: OAuthSignIn }> = ({ signIn }) => {
    const history = useHistory();
    const approve = useHcpOAuthApprove();
    const deny = useHcpOAuthDeny();
    const request = requestFromOAuth(
        signIn,
        m['hcp.connect.oauthPurpose']({ app: signIn.clientName })
    );

    return (
        <ConsentScreen
            request={request}
            oauth={{ scopes: signIn.scopes }}
            pending={approve.isPending || approve.isSuccess || deny.isPending || deny.isSuccess}
            failed={approve.isError}
            onAllow={() =>
                approve.mutate(
                    { ticket: signIn.ticket },
                    { onSuccess: ({ completeUrl }) => window.location.assign(completeUrl) }
                )
            }
            onDeny={() =>
                deny.mutate(
                    { ticket: signIn.ticket },
                    {
                        onSuccess: ({ completeUrl }) => window.location.assign(completeUrl),
                        onError: () => history.replace('/hcp'),
                    }
                )
            }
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
        <IonPage>
            <IonContent fullscreen>
                <div className="font-poppins mx-auto w-full max-w-[480px] px-5 pt-[max(24px,calc(var(--ion-safe-area-top,0px)+12px))] pb-14">
                    <HcpHeader title={m['hcp.connect.heading']()} />
                    <HcpProfileGate>
                        {parsed.kind === 'bad' ? (
                            <BadLink />
                        ) : parsed.kind === 'oauth' ? (
                            <OAuthConsent signIn={parsed.signIn} />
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
            </IonContent>
        </IonPage>
    );
};

export default HcpConnectPage;
