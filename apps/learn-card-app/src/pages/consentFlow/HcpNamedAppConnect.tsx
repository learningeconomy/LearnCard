import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { allowHcpFromTerms } from 'learn-card-base/hcp/allowFromTerms';
import { useHcpGrants } from 'learn-card-base/hcp/useHcp';
import { ToastTypeEnum, useToast, useWallet } from 'learn-card-base';
import type { ConsentFlowContractDetails, ConsentFlowTerms } from '@learncard/types';

import * as m from '../../paraglide/messages.js';
import { chosenHcpCategories } from './hcpTerms';
import { hasContractGrant } from './hcpNamedApp';

type HcpNamedAppConnectProps = {
    contractDetails: ConsentFlowContractDetails;
    /** The person's saved terms for the contract. */
    terms: ConsentFlowTerms | undefined;
    /** The one app the `/hcp/connect?contract=` link is for. */
    client: string;
};

/**
 * LC-2421 review: the existing-terms (post-consent) view of a `?contract=` link has no
 * Accept, so when the named app has no active grant the person is stuck there. Offer
 * Connect for that app only, issued from their saved terms. Also the retry after a grant
 * that failed once the terms were saved.
 */
const HcpNamedAppConnect: React.FC<HcpNamedAppConnectProps> = ({
    contractDetails,
    terms,
    client,
}) => {
    const grants = useHcpGrants('active');
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();
    const { presentToast } = useToast();
    const [pending, setPending] = useState(false);
    const [connected, setConnected] = useState(false);

    const contractUri = contractDetails.uri;
    // Terms that chose no HCP categories grant nothing, so there is nothing to connect.
    if (chosenHcpCategories(terms, contractDetails.contract).length === 0) return null;
    // Unknown until the grants load: don't flash a Connect the person doesn't need.
    if (grants.isPending || connected) return null;
    if (!grants.isError && hasContractGrant(grants.data, contractUri, client)) return null;

    const connect = async () => {
        setPending(true);
        try {
            await allowHcpFromTerms(await initWallet(), { contractUri, client });
            setConnected(true);
            void queryClient.invalidateQueries({ queryKey: ['hcp'] });
        } catch {
            presentToast(m['hcp.error.allow'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
        } finally {
            setPending(false);
        }
    };

    return (
        <button
            type="button"
            onClick={() => void connect()}
            disabled={pending}
            className="w-full py-[10px] px-[15px] text-[17px] bg-grayscale-900 rounded-[35px] font-notoSans text-white shadow-button-bottom disabled:opacity-60 leading-[24px] tracking-[0.25px] font-[600]"
        >
            {m['common.connect']()}
        </button>
    );
};

export default HcpNamedAppConnect;
