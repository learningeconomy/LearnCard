import React, { useState, useMemo } from 'react';

import VerificationRow from './VerificationRow';
import InfoBox from './InfoBox';
import InfoIcon from 'learn-card-base/svgs/InfoIcon';

import { VC, VerificationItem, VerificationStatusEnum } from '@learncard/types';
import { prettifyVerificationItems } from 'learn-card-base/helpers/verificationPrettifier';

import useTheme from '../../../../theme/hooks/useTheme';
import * as m from '../../../../paraglide/messages.js';

type VerificationsBoxProps = {
    verificationItems: VerificationItem[];
    /** Original payload used for verification, including any signed network association. */
    verificationCredential?: VC;
};

const MISSING_BOOST_ID_WARNING =
    'Boost Authenticity could not be verified: Boost ID metadata is missing.';

const VerificationsBox: React.FC<VerificationsBoxProps> = ({
    verificationItems,
    verificationCredential,
}) => {
    const [showInfo, setShowInfo] = useState(false);

    const { colors } = useTheme();
    const primaryColor = colors?.defaults?.primaryColor;

    const prettifiedItems = useMemo(
        () => prettifyVerificationItems(verificationItems),
        [verificationItems]
    );
    const isStandaloneBoostCredential =
        verificationCredential &&
        Array.isArray(verificationCredential.type) &&
        verificationCredential.type.includes('BoostCredential') &&
        !verificationCredential.type.includes('CertifiedBoostCredential') &&
        !('boostId' in verificationCredential) &&
        !('boostCredential' in verificationCredential);

    return (
        <div className="verifications-box bg-white flex flex-col items-start gap-[10px] rounded-[20px] shadow-bottom-2-4 px-[15px] py-[20px] w-full relative">
            <h3 className="text-[17px] font-notoSans text-grayscale-900">
                {m['sdk.verification.title']()}
            </h3>
            <button
                className="absolute top-[0px] right-[0px] p-2"
                aria-label="About verification"
                onClick={e => {
                    e.stopPropagation();
                    setShowInfo(!showInfo);
                }}
            >
                <InfoIcon className={`h-full w-full text-${primaryColor}`} />
            </button>
            {showInfo && (
                <InfoBox
                    text={m['sdk.verification.infoText']()}
                    handleClose={() => setShowInfo(false)}
                />
            )}

            {prettifiedItems.map((verification, index) => (
                <VerificationRow
                    key={index}
                    verification={verification}
                    missingBoostAssociation={
                        isStandaloneBoostCredential &&
                        verification.status === VerificationStatusEnum.Error &&
                        verification.check === 'Boost Authenticity' &&
                        verification.message === MISSING_BOOST_ID_WARNING
                    }
                />
            ))}
        </div>
    );
};

export default VerificationsBox;
