import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';

import {
    ModalTypes,
    ToastTypeEnum,
    useConsentedContracts,
    useContract,
    useModal,
    useToast,
    walletStore,
} from 'learn-card-base';
import {
    useHcpOAuthApproveFromTerms,
    useHcpOAuthContract,
    useHcpOAuthDeny,
} from 'learn-card-base/hcp/useHcp';
import * as m from '../../paraglide/messages.js';
import { lazyModalContent } from '../../components/generic/lazyModalContent';
import type { OAuthSignIn } from './consentLink';
import { HcpBadLink, HcpLoading, Spinner } from './HcpStates';

const FullScreenConsentFlow = lazyModalContent(
    () => import('../consentFlow/FullScreenConsentFlow')
);

/**
 * LC-2461: an MCP host (e.g. Claude Code) signing in through the HCP OAuth AS goes
 * through ConsentFlow. The brain checks the AS's ticket and names the client's own
 * contract; the person accepts it like any other ConsentFlow contract (category toggles,
 * purpose, duration), and the grant is issued from their terms. The brain then signs the
 * sign-in for that grant and the browser goes back to the AS, which tells the host.
 * Someone who already accepted gets Continue, which re-issues the grant from their saved
 * terms. Don't allow hands back too, so the host never hangs; only if the brain cannot
 * answer it (e.g. a bad ticket) does it go to `fallbackPath`.
 */
const OAuthConsent: React.FC<{ signIn: OAuthSignIn; fallbackPath: string }> = ({
    signIn,
    fallbackPath,
}) => {
    const navigate = useNavigate();
    const { presentToast } = useToast();
    const prepare = useHcpOAuthContract();
    const approve = useHcpOAuthApproveFromTerms();
    const deny = useHcpOAuthDeny();
    const { newModal } = useModal({
        desktop: ModalTypes.FullScreen,
        mobile: ModalTypes.FullScreen,
    });
    const { ticket } = signIn;

    const prepared = useRef<string | null>(null);
    const { mutate: prepareContract } = prepare;
    useEffect(() => {
        if (prepared.current === ticket) return;
        prepared.current = ticket;
        prepareContract({ ticket });
    }, [ticket, prepareContract]);

    const contractUri = prepare.data?.contractUri;
    const clientDid = prepare.data?.clientDid;
    const { data: details, isPending: contractPending } = useContract(contractUri, !!contractUri);
    const {
        data: consented,
        isLoading: consentLoading,
        refetch: refetchConsented,
    } = useConsentedContracts();
    // LC-2462: the modal opens once, so ask the brain before it does. The list restored from
    // the cache can predate an Accept moments ago (a host signing in again), and until the
    // wallet loads the query cannot refresh it, so someone who already said yes would get
    // Accept instead of Continue.
    const wallet = walletStore.use.wallet();
    const walletReady = !!wallet;
    // useConsentedContracts is keyed by the wallet's DID. On a reload the store can briefly hold
    // the bare did:key wallet before the did:web one replaces it, so a check made against the
    // first wallet says nothing about the list the second one reads (a stale persisted copy).
    // Check again whenever the wallet's DID changes, and only open for the DID checked last.
    const walletKey = wallet ? (wallet.id?.did?.() ?? '') : null;
    const [checkedKey, setCheckedKey] = useState<string | null>(null);
    const consentChecked = walletKey !== null && checkedKey === walletKey;
    useEffect(() => {
        if (walletKey === null || checkedKey === walletKey) return;
        let cancelled = false;
        void refetchConsented().finally(() => {
            if (!cancelled) setCheckedKey(walletKey);
        });
        return () => {
            cancelled = true;
        };
    }, [walletKey, checkedKey, refetchConsented]);
    const accepted = !!consented?.some(
        record => record?.contract?.uri === contractUri && record?.status === 'live'
    );

    const { mutate: approveFromTerms } = approve;
    const finish = useCallback(
        () =>
            approveFromTerms(
                { ticket },
                {
                    onSuccess: ({ completeUrl }) => window.location.assign(completeUrl),
                    onError: () =>
                        presentToast(m['hcp.error.allow'](), {
                            type: ToastTypeEnum.Error,
                            hasDismissButton: true,
                        }),
                }
            ),
        [approveFromTerms, ticket, presentToast]
    );

    const open = useCallback(() => {
        if (!details || !clientDid) return;
        newModal(
            <FullScreenConsentFlow
                contractDetails={details}
                isPostConsent={accepted}
                continueAfterConsent
                hideProfileButton
                disableRedirect
                hcpClient={clientDid}
                oauthClient={{
                    name: signIn.clientName,
                    clientIdHost: signIn.clientIdHost,
                    redirectHost: signIn.redirectHost,
                    localhostOnly: signIn.localhostOnly,
                }}
                successCallback={finish}
            />,
            {},
            { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
        );
    }, [details, clientDid, accepted, finish, newModal, signIn]);

    const ready = !!details?.contract.hcp && !!clientDid && consentChecked;
    const opened = useRef(false);
    useEffect(() => {
        if (!ready || opened.current) return;
        opened.current = true;
        open();
    }, [ready, open]);

    if (prepare.isError) return <HcpBadLink />;
    if (!contractUri || contractPending || consentLoading || !consentChecked) return <HcpLoading />;
    if (!details?.contract.hcp) return <HcpBadLink />;

    const busy = approve.isPending || approve.isSuccess || deny.isPending || deny.isSuccess;
    return (
        <div className="flex flex-col gap-3 items-start">
            <button
                type="button"
                onClick={open}
                disabled={busy}
                className="px-5 py-3 rounded-full bg-grayscale-900 text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-60"
            >
                {busy && <Spinner />}
                {m['hcp.access.review']()}
            </button>
            <button
                type="button"
                disabled={busy}
                onClick={() =>
                    deny.mutate(
                        { ticket },
                        {
                            onSuccess: ({ completeUrl }) => window.location.assign(completeUrl),
                            onError: () => navigate(fallbackPath, { replace: true }),
                        }
                    )
                }
                className="px-5 py-3 rounded-full border border-grayscale-300 text-grayscale-900 text-sm font-medium disabled:opacity-60"
            >
                {m['hcp.connect.deny']()}
            </button>
        </div>
    );
};

export default OAuthConsent;
