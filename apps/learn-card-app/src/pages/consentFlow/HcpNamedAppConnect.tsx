import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { allowHcpFromTerms } from 'learn-card-base/hcp/allowFromTerms';
import { useHcpGrants } from 'learn-card-base/hcp/useHcp';
import { DEFAULT_GRANT_DURATION, type GrantDuration } from 'learn-card-base/hcp/grantDuration';
import GrantDurationPicker from '../hcp/GrantDurationPicker';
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
 *
 * LC-2462 review: Connect issues a new grant, so the person picks how long it lasts, starting
 * on 1 hour and capped by the contract's duration. Without a pick, an expired one-hour grant
 * under an ongoing contract would come back as a persistent one.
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
    const [duration, setDuration] = useState<GrantDuration>(DEFAULT_GRANT_DURATION);

    const contractUri = contractDetails.uri;
    // Terms that chose no HCP categories grant nothing, so there is nothing to connect.
    if (chosenHcpCategories(terms, contractDetails.contract).length === 0) return null;
    // Unknown until the grants load: don't flash a Connect the person doesn't need.
    if (grants.isPending || connected) return null;
    if (!grants.isError && hasContractGrant(grants.data, contractUri, client)) return null;

    const connect = async () => {
        setPending(true);
        try {
            await allowHcpFromTerms(await initWallet(), { contractUri, client, duration });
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
        <div className="flex flex-col gap-3 w-full">
            <GrantDurationPicker
                value={duration}
                onChange={setDuration}
                max={contractDetails.contract.hcp?.duration}
                disabled={pending}
            />
            <button
                type="button"
                onClick={() => void connect()}
                disabled={pending}
                className="w-full py-[10px] px-[15px] text-[17px] bg-grayscale-900 rounded-[35px] font-notoSans text-white shadow-button-bottom disabled:opacity-60 leading-[24px] tracking-[0.25px] font-[600]"
            >
                {m['common.connect']()}
            </button>
        </div>
    );
};

export default HcpNamedAppConnect;
