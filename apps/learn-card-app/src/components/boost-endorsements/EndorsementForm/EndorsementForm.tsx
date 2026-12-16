import React, { useState } from 'react';
import zod from 'zod';

import EndorsementTextForm from './EndorsementTextForm';
import EndorsementFormHeader from './EndorsementFormHeader';
import EndorsementFormFooter from './EndorsementFormFooter';
import EndorsementRelationshipForm from './EndorsementRelationshipForm';
import EndorsementFormBoostPreviewCard from './EndorsementFormBoostPreviewCard';
import EndorsementQualificationsTextForm from './EndorsementQualificationsTextForm';
import EndorsementMediaForm from '../EndorsementMediaAttachments/EndorsementMediaForm';
import EndorsementDraftRequestSuccess from '../EndorsementRequestForm/EndorsementDraftRequestSuccess';
import { ClrChildReviewEvidence } from './ClrChildReviewEvidence';

import { VC } from '@learncard/types';
import {
    initialEndorsementState,
    EndorsementState,
    EndorsementFormModeEnum,
    convertAttachmentsToEvidence,
    getEndorsementTarget,
} from './endorsement-state.helpers';
import {
    useGetVCInfo,
    useWallet,
    useIsLoggedIn,
    CredentialCategoryEnum,
    useModal,
    ModalTypes,
    useToast,
    ToastTypeEnum,
    getLogger,
} from 'learn-card-base';
import * as m from '../../../paraglide/messages.js';

const log = getLogger('endorsement-form');

const endorsementSchema = zod.object({
    relationship: zod.object({
        label: zod.string().min(1, 'Relationship label is required'),
        type: zod.string().min(1, 'Relationship type is required'),
    }),
    description: zod.string().min(1, 'Endorsement is required'),
});

export const EndorsementForm: React.FC<{
    credential: VC;
    targetCredential?: VC;
    childLearnerDid?: string;
    childParentTitle?: string;
    categoryType: CredentialCategoryEnum;
    isRequest?: boolean;
    onSuccess?: (endorsement: EndorsementState) => void;
    mode?: EndorsementFormModeEnum;
    shareLinkInfo?: string;
}> = ({
    credential,
    targetCredential = credential,
    childLearnerDid,
    childParentTitle,
    categoryType,
    isRequest,
    onSuccess,
    mode = EndorsementFormModeEnum.create,
    shareLinkInfo,
}) => {
    const { initWallet } = useWallet();
    const isLoggedIn = useIsLoggedIn();
    const { closeModal, closeAllModals, newModal } = useModal({
        desktop: ModalTypes.FullScreen,
        mobile: ModalTypes.FullScreen,
    });
    const { issueeProfile, loading: isCredentialInfoLoading } = useGetVCInfo(
        credential,
        categoryType,
        childLearnerDid
    );
    const { presentToast } = useToast();

    const [sendingEndorsement, setSendingEndorsement] = useState<boolean>(false);
    const [endorsement, setEdorsement] = useState<EndorsementState>(initialEndorsementState);

    const [errors, setErrors] = useState<Record<string, string[]>>({});

    const validateEndorsement = () => {
        const result = endorsementSchema.safeParse(endorsement);
        if (!result.success) {
            setErrors(result.error.flatten().fieldErrors);
            return false;
        }
        return true;
    };

    const handleEndorsementSubmit = async () => {
        if (!validateEndorsement()) return;

        if (isLoggedIn) {
            setSendingEndorsement(true);

            try {
                const recipientProfileId = issueeProfile?.profileId;
                if (!recipientProfileId) {
                    throw new Error('Unable to resolve the endorsement recipient profile');
                }
                if (
                    childLearnerDid &&
                    (!issueeProfile ||
                        !('did' in issueeProfile) ||
                        issueeProfile.did !== childLearnerDid)
                ) {
                    throw new Error('Endorsement recipient does not match the verified learner');
                }

                const wallet = await initWallet();
                const evidence = convertAttachmentsToEvidence(endorsement.mediaAttachments);
                const target = await getEndorsementTarget(credential, targetCredential);
                const endorsementVC = await wallet.invoke.endorseCredential(
                    { id: target.id } as VC,
                    {
                        endorsementComment: endorsement.qualification,
                        name: `Endorsement of ${target.name}`,
                        description: endorsement.description,
                        evidence,
                    }
                );

                await wallet.invoke.sendCredential(recipientProfileId, endorsementVC, {
                    type: 'endorsement',
                    sharedUri: shareLinkInfo,
                    credentialId: target.id,
                    relationship: endorsement.relationship,
                });
            } catch (error) {
                log.error('endorsement.send.failed', error);
                presentToast(m['toasts.boost.endorsementRequestFailed'](), {
                    type: ToastTypeEnum.Error,
                    hasDismissButton: true,
                });
                return;
            } finally {
                setSendingEndorsement(false);
            }

            closeAllModals();
            setTimeout(() => {
                newModal(
                    <EndorsementDraftRequestSuccess
                        closeModal={closeModal}
                        credential={credential}
                        targetCredential={targetCredential}
                        childLearnerDid={childLearnerDid}
                        childParentTitle={childParentTitle}
                        categoryType={categoryType}
                        autoSend={false}
                        endorsementState={endorsement}
                    />,
                    {},
                    {
                        desktop: ModalTypes.FullScreen,
                        mobile: ModalTypes.FullScreen,
                    }
                );
            }, 1000);
            return;
        }

        // if logged out -> show login modal
        onSuccess?.(endorsement);
    };

    const relationship = endorsement.relationship;
    const description = endorsement.description;

    return (
        <section className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-white">
            <section className="mx-auto min-h-0 w-full max-w-[800px] flex-1 overflow-y-auto rounded-[20px] pt-4">
                <EndorsementFormHeader
                    credential={credential}
                    categoryType={categoryType}
                    isRequest={isRequest}
                    childLearnerDid={childLearnerDid}
                />
                <div className="flex w-full flex-col items-center bg-grayscale-100 px-4 py-4">
                    <EndorsementFormBoostPreviewCard
                        credential={credential}
                        categoryType={categoryType}
                        clrChild={childLearnerDid ? { parentTitle: childParentTitle } : undefined}
                    />
                    {childLearnerDid && <ClrChildReviewEvidence credential={credential} />}
                    <div className="w-full h-[1px] bg-grayscale-300 mt-4 mb-2" />
                    <EndorsementRelationshipForm
                        credential={credential}
                        childLearnerDid={childLearnerDid}
                        categoryType={categoryType}
                        endorsement={endorsement}
                        setEndorsement={setEdorsement}
                    />
                    <EndorsementTextForm
                        credential={credential}
                        categoryType={categoryType}
                        endorsement={endorsement}
                        setEndorsement={setEdorsement}
                        errors={errors}
                        setErrors={setErrors}
                    />
                    <EndorsementQualificationsTextForm
                        endorsement={endorsement}
                        setEndorsement={setEdorsement}
                        errors={errors}
                    />
                    <EndorsementMediaForm
                        endorsement={endorsement}
                        setEndorsement={setEdorsement}
                        errors={errors}
                    />
                </div>
            </section>
            <EndorsementFormFooter
                isLoading={sendingEndorsement}
                handleEndorsementSubmit={handleEndorsementSubmit}
                isDisabled={
                    relationship?.label.length === 0 ||
                    relationship?.type.length === 0 ||
                    description.length === 0 ||
                    isCredentialInfoLoading ||
                    sendingEndorsement
                }
            />
        </section>
    );
};

export default EndorsementForm;
