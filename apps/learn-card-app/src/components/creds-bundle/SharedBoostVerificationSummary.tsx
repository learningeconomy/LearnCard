import React from 'react';

import InfoIcon from 'learn-card-base/svgs/InfoIcon';
import { VerificationStatusEnum } from '@learncard/types';

import Checkmark from '../svgs/Checkmark';
import X from '../svgs/X';
import type { SharedBoostVerificationStatus } from '../../helpers/boostAssociationVerification';
import * as m from '../../paraglide/messages.js';

const SharedBoostVerificationSummary: React.FC<{
    status: SharedBoostVerificationStatus;
    className: string;
}> = ({ status, className }) => {
    const layout = `flex items-center gap-2 font-medium ${className}`;

    if (status === 'Not verified') {
        return (
            <span className={`${layout} text-grayscale-700`}>
                <span aria-hidden="true" className="shrink-0">
                    <InfoIcon className="h-5 w-5" version="thinner" />
                </span>
                {m['verification.boostAssociation.notVerified']()}
            </span>
        );
    }

    const verified = status === VerificationStatusEnum.Success;
    const Icon = verified ? Checkmark : X;

    return (
        <span className={`${layout} capitalize ${verified ? 'text-emerald-600' : 'text-red-600'}`}>
            <Icon className="h-5 w-5 shrink-0" />
            {verified ? 'verified' : status}
        </span>
    );
};

export default SharedBoostVerificationSummary;
