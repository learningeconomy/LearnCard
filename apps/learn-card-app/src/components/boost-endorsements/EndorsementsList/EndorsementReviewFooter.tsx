import React from 'react';

import X from 'learn-card-base/svgs/X';

import { useModal } from 'learn-card-base';
import * as m from '../../../paraglide/messages.js';
import { AppFooter } from 'learn-card-base/ui/chrome';

const EndorsementReviewFooter: React.FC<{
    isDisabled?: boolean;
    isApprovalUnavailable?: boolean;
    isLoading?: boolean;
    className?: string;
    showDeleteButton?: boolean;
    handleSaveEndorsement?: () => void;
}> = ({
    isDisabled,
    isApprovalUnavailable,
    isLoading,
    className,
    showDeleteButton = true,
    handleSaveEndorsement,
}) => {
    const { closeModal } = useModal();

    let iconStyles = '';
    if (isDisabled) iconStyles = 'text-grayscale-300';
    else iconStyles = 'text-teal-400';

    return (
        <AppFooter
            mode="ios"
            className={`lc-content-owns-bottom w-full flex justify-center items-center ion-no-border  backdrop-blur-[10px] py-4 absolute bottom-0 left-0 bg-white/60 ${className}`}
            style={{
                bottom: 0,
                paddingBottom: 'var(--lc-overlay-inset-bottom, var(--ion-safe-area-bottom, 0px))',
                maxHeight:
                    'calc(100px + var(--lc-overlay-inset-bottom, var(--ion-safe-area-bottom, 0px)))',
            }}
        >
            <div className="w-full flex items-center justify-center">
                <div className="w-full flex items-center justify-between max-w-[600px] ion-padding">
                    {!isDisabled ? (
                        <button
                            onClick={closeModal}
                            className="min-w-[46px] min-h-[46px] bg-white rounded-full flex items-center justify-center mr-2 shadow-soft-bottom"
                        >
                            <X className="w-[20px] h-auto text-grayscale-900" />
                        </button>
                    ) : (
                        <button
                            onClick={closeModal}
                            className="py-[9px] pl-[20px] pr-[15px] bg-white rounded-[30px] font-poppins text-[17px] leading-[24px] tracking-[0.25px] text-grayscale-900 w-full shadow-button-bottom flex gap-[5px] justify-center mr-2"
                        >
                            {m['common.back']()}
                        </button>
                    )}
                    {showDeleteButton && !isDisabled && (
                        <button className="py-[9px] pl-[20px] pr-[15px] bg-white rounded-[30px] font-poppins text-[17px] leading-[24px] tracking-[0.25px] text-grayscale-900 w-full shadow-button-bottom flex gap-[5px] justify-center mr-2">
                            {m['common.delete']()}
                        </button>
                    )}
                    <button
                        onClick={handleSaveEndorsement}
                        disabled={isDisabled || isLoading || isApprovalUnavailable}
                        className={`py-[9px] pl-[20px] pr-[15px] rounded-[30px] font-poppins text-[17px] leading-[24px] tracking-[0.25px] text-white w-full shadow-button-bottom flex gap-[5px] justify-center mr-2 ${
                            isDisabled || isLoading || isApprovalUnavailable
                                ? 'bg-grayscale-300'
                                : 'bg-emerald-700'
                        }`}
                    >
                        {isDisabled
                            ? m['endorsement.reviewFooter.approved']()
                            : isLoading
                              ? m['endorsement.reviewFooter.approving']()
                              : m['endorsement.reviewFooter.approve']()}
                    </button>
                </div>
            </div>
        </AppFooter>
    );
};

export default EndorsementReviewFooter;
