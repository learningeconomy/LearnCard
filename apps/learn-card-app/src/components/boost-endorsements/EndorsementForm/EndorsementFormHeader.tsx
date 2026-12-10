import React from 'react';

import { useGetVCInfo, CredentialCategoryEnum, UserProfilePicture } from 'learn-card-base';

import { VC } from '@learncard/types';
import { EndorsementFormModeEnum } from '../EndorsementForm/endorsement-state.helpers';
import { EndorsmentThumbWithCircle } from 'learn-card-base/svgs/EndorsementThumb';
import * as m from '../../../paraglide/messages.js';
import { TransP } from '../../../i18n/TransP';

export const EndorsementFormHeader: React.FC<{
    credential: VC;
    endorsementVC?: VC;
    categoryType: CredentialCategoryEnum;
    isRequest?: boolean;
    isClrChild?: boolean;
    mode?: EndorsementFormModeEnum;
}> = ({ credential, endorsementVC, categoryType, isRequest, isClrChild, mode }) => {
    const {
        issueeProfile,
        issueeName,
        title: credentialTitle,
        subjectProfileImageElement,
    } = useGetVCInfo(credential);
    const { issuerName: endorserName } = useGetVCInfo(endorsementVC);

    const boldSpan = <span className="font-semibold" />;
    const subjectName = issueeProfile?.displayName || issueeName;

    let headerImage = issueeProfile?.image ? (
        <UserProfilePicture
            user={{
                profileId: issueeProfile?.profileId,
                name: issueeProfile?.displayName,
                image: issueeProfile?.image,
            }}
            customImageClass="w-full h-full object-cover"
            customContainerClass="flex items-center justify-center h-full w-full text-white font-medium text-4xl"
        />
    ) : (
        subjectProfileImageElement
    );

    if (endorsementVC) {
        headerImage = (
            <EndorsmentThumbWithCircle
                fill="#E2E3E9"
                className="w-[60px] h-[60px] text-grayscale-900"
            />
        );
    }

    let title = m['endorsement.form.header.requestTitle']();
    let text = (
        <p className="text-sm text-grayscale-600 font-poppins text-left">
            {isRequest ? (
                <TransP
                    m={
                        isClrChild
                            ? m['endorsement.child.requested']
                            : m['endorsement.form.header.requestText']
                    }
                    values={{ name: subjectName, title: credentialTitle }}
                    components={[boldSpan, boldSpan]}
                />
            ) : (
                <TransP
                    m={m['endorsement.form.header.endorsingText']}
                    values={{ name: subjectName, title: credentialTitle }}
                    components={[boldSpan, boldSpan]}
                />
            )}
        </p>
    );

    if (mode === EndorsementFormModeEnum.review) {
        title = m['endorsement.form.header.reviewTitle']();
        text = (
            <p className="text-sm text-grayscale-600 font-poppins text-left">
                <TransP
                    m={m['endorsement.form.header.reviewText']}
                    values={{ name: endorserName, title: credentialTitle }}
                    components={[boldSpan, boldSpan]}
                />
            </p>
        );
    }

    return (
        <div className="ion-padding bg-white mt-[var(--ion-safe-area-top,0px)] rounded-b-[30px] overflow-hidden shadow-md min-h-[110px] w-full">
            <div className="flex items-center justify-normal p-2">
                <div className="flex items-start gap-4">
                    <div className="w-[60px] h-[60px] min-w-[60px] min-h-[60px] flex items-center justify-center">
                        {headerImage}
                    </div>
                    <div className="flex flex-col items-start justify-center">
                        <h5 className="text-[20px] font-semibold text-grayscale-800 font-poppins mb-1">
                            {title}
                        </h5>
                        {text}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default EndorsementFormHeader;
