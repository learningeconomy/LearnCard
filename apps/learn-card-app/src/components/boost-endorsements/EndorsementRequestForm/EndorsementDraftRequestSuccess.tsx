import React, { useEffect, useState, useRef } from 'react';
import type { SentCredentialInfo, VC } from '@learncard/types';
import { AppIcon } from 'learn-card-base/ui/icon';
import { alertCircleOutline } from 'learn-card-base/icons/ionicons';
import { getLogger } from 'learn-card-base';
const log = getLogger('endorsement-draft-request-success');

import EndorsementRequestFormFooter from './EndorsementRequestFormFooter';
import EndorsementFullView from '../EndorsementsList/EndorsementFullView';
import { EndorsmentThumbWithCircle } from 'learn-card-base/svgs/EndorsementThumb';
import EndorsementFormBoostPreviewCard from '../EndorsementForm/EndorsementFormBoostPreviewCard';
import { ClrChildReviewEvidence } from '../EndorsementForm/ClrChildReviewEvidence';

import useJoinLCNetworkModal from '../../network-prompts/hooks/useJoinLCNetworkModal';

import { endorsementsRequestStore } from '../../../stores/endorsementsRequestStore';
import {
    useGetVCInfo,
    CredentialCategoryEnum,
    useModal,
    ModalTypes,
    useGetCurrentLCNUser,
    useIsLoggedIn,
    useWallet,
    useToast,
    ToastTypeEnum,
} from 'learn-card-base';
import {
    BoostEndorsement,
    BoostEndorsementStatusEnum,
    EndorsementModeEnum,
} from '../boost-endorsement.helpers';
import {
    convertAttachmentsToEvidence,
    getEndorsementTarget,
} from '../EndorsementForm/endorsement-state.helpers';
import * as m from '../../../paraglide/messages.js';
import {
    createEndorsementShareLinkInfo,
    getEndorsementRequestId,
} from './endorsement-request.helpers';

export const EndorsementDraftRequestSuccess: React.FC<{
    credential: VC;
    targetCredential?: VC;
    childLearnerDid?: string;
    childParentTitle?: string;
    closeModal: () => void;
    categoryType?: CredentialCategoryEnum;
    autoSend?: boolean;
    endorsementState?: BoostEndorsement;
    sentEndorsement?: { credential: VC; delivery: SentCredentialInfo };
}> = ({
    closeModal,
    credential,
    targetCredential = credential,
    childLearnerDid,
    childParentTitle,
    categoryType,
    autoSend = false,
    endorsementState,
    sentEndorsement,
}) => {
    const isLoggedIn = useIsLoggedIn();
    const { initWallet } = useWallet();
    const { handlePresentJoinNetworkModal } = useJoinLCNetworkModal();
    const { currentLCNUser } = useGetCurrentLCNUser();
    const { presentToast } = useToast();

    const { newModal, closeModal: close } = useModal({
        mobile: ModalTypes.Right,
        desktop: ModalTypes.Right,
    });
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [sendFailed, setSendFailed] = useState<boolean>(false);
    const {
        issueeName,
        issueeProfile,
        loading: isCredentialInfoLoading,
    } = useGetVCInfo(credential, categoryType, childLearnerDid);
    const recipientDid = issueeProfile && 'did' in issueeProfile ? issueeProfile.did : undefined;
    const draftEndorsementRequest = endorsementsRequestStore.useTracked.endorsementRequest();
    const shareLinkInfo = endorsementsRequestStore.useTracked.credentialInfo();

    const [endorsement, setEndorsement] = useState<BoostEndorsement | null>(null);
    const hasAutoSentRef = useRef(false);
    const canRetry = Boolean(shareLinkInfo);

    const endorsementStatus = sentEndorsement?.delivery.received
        ? BoostEndorsementStatusEnum.Approved
        : endorsement?.status;
    const isSending = isLoading || (autoSend && !hasAutoSentRef.current && !sendFailed);

    const _issueeName = issueeProfile?.displayName || issueeName;

    const handleEndorsementPreview = () => {
        const review = sentEndorsement?.credential ?? endorsement;
        if (!review) return;
        newModal(
            <div className="w-full h-full flex flex-col items-start justify-start bg-grayscale-500/10  px-4 overflow-y-scroll pt-8 pb-[100px]">
                <EndorsementFormBoostPreviewCard
                    credential={credential}
                    categoryType={categoryType}
                    clrChild={childLearnerDid ? { parentTitle: childParentTitle } : undefined}
                />
                {childLearnerDid && <ClrChildReviewEvidence credential={credential} />}
                <div className="w-full h-[1px] bg-grayscale-300 mt-4 mb-4" />
                <EndorsementFullView
                    credential={credential}
                    categoryType={categoryType}
                    endorsement={review}
                    metadata={sentEndorsement?.delivery.metadata}
                    mode={EndorsementModeEnum.Review}
                    showDeleteButton={false}
                />
                <EndorsementRequestFormFooter />
            </div>,
            {},
            {
                desktop: ModalTypes.Right,
                mobile: ModalTypes.Right,
            }
        );
    };

    const clearDraftEndorsementRequest = () => {
        endorsementsRequestStore.set.endorsementRequest({
            description: '',
            qualification: '',
            mediaAttachments: [],
            relationship: null,
        });
        endorsementsRequestStore.set.credentialInfo(undefined);
        endorsementsRequestStore.set.draftChildRequestId(undefined);
    };

    const handleEndorsementSubmit = async () => {
        /**
         * Opens the Join Network onboarding modal if the user is not in the LC Network.
         * If onboarding completes successfully, the provided callback will be invoked.
         *
         * @example
         * if (!currentLCNUser) {
         *     promptJoinNetwork(() => {
         *         handleEndorsementSubmit();
         *     });
         *     return;
         * }
         */
        if (!currentLCNUser) {
            await handlePresentJoinNetworkModal(handleEndorsementSubmit);
            return;
        }

        try {
            if (isLoggedIn) {
                hasAutoSentRef.current = true;
                setSendFailed(false);
                setIsLoading(true);

                if (!shareLinkInfo) throw new Error('Missing endorsement request identity');
                if (!issueeProfile?.profileId)
                    throw new Error('Unable to resolve the endorsement recipient profile');
                const wallet = await initWallet();
                const evidence = convertAttachmentsToEvidence(
                    draftEndorsementRequest.mediaAttachments
                );
                const target = await getEndorsementTarget(credential, targetCredential);
                if (
                    childLearnerDid &&
                    (recipientDid !== childLearnerDid ||
                        shareLinkInfo.credentialId !== target.id ||
                        endorsementsRequestStore.get.draftChildRequestId() !==
                            getEndorsementRequestId(createEndorsementShareLinkInfo(shareLinkInfo)))
                ) {
                    throw new Error(
                        'Endorsement draft does not match the verified learner and target'
                    );
                }

                const endorsementVC = await wallet.invoke.endorseCredential(
                    { id: target.id } as VC,
                    {
                        endorsementComment: draftEndorsementRequest.qualification,
                        name: `Endorsement of ${target.name}`,
                        description: draftEndorsementRequest.description,
                        evidence,
                    }
                );

                await wallet.invoke.sendCredential(issueeProfile.profileId, endorsementVC, {
                    type: 'endorsement',
                    sharedUri: createEndorsementShareLinkInfo(shareLinkInfo),
                    credentialId: target.id,
                    relationship: draftEndorsementRequest.relationship,
                });

                clearDraftEndorsementRequest();
                setSendFailed(false);
                setIsLoading(false);
            }
        } catch (error) {
            hasAutoSentRef.current = false;
            setSendFailed(true);
            log.error(error);
            presentToast(m['toasts.boost.endorsementRequestFailed'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
            setIsLoading(false);
        }
    };

    useEffect(() => {
        if (!autoSend && endorsementState) {
            setEndorsement(endorsementState);
        }
    }, [endorsementState]);

    useEffect(() => {
        // Only auto-send if there's actual draft content to send
        // Prevents auto-submitting blank endorsements from stale/empty state
        // Use ref to prevent duplicate sends (ref doesn't cause re-renders)
        if (hasAutoSentRef.current) {
            return;
        }

        const hasValidDraft =
            draftEndorsementRequest?.relationship?.type && draftEndorsementRequest?.description;

        if (
            targetCredential?.id &&
            autoSend &&
            hasValidDraft &&
            currentLCNUser &&
            !sendFailed &&
            !isCredentialInfoLoading
        ) {
            setEndorsement({
                ...draftEndorsementRequest,
                user: {
                    name: currentLCNUser?.displayName,
                    image: currentLCNUser?.image,
                },
            });
            void handleEndorsementSubmit();
        }
    }, [
        targetCredential?.id,
        currentLCNUser,
        autoSend,
        sendFailed,
        childLearnerDid,
        isCredentialInfoLoading,
        recipientDid,
    ]);

    let endorsementStatusEl = (
        <>
            {isSending ? (
                <h1 className="text-center text-[22px] font-semibold text-grayscale-900">
                    {m['endorsement.request.draft.sendingPre']()}
                    <br /> {m['endorsement.request.draft.sendingPost']()}
                </h1>
            ) : (
                <h1 className="text-center text-[22px] font-semibold text-grayscale-900">
                    {m['endorsement.request.draft.sentPre']()} <br />{' '}
                    {m['endorsement.request.draft.sentPost']()}
                </h1>
            )}

            {!isSending && (
                <div className="w-full flex items-center justify-center px-4">
                    <div
                        className={`flex items-center justify-between px-2 py-1 rounded-[5px] bg-grayscale-100`}
                    >
                        <p className="text-xs flex items-center font-semibold text-grayscale-700 uppercase">
                            {m['endorsement.request.draft.waitingReview']({ name: _issueeName })}
                        </p>
                    </div>
                </div>
            )}
        </>
    );

    if (sendFailed) {
        endorsementStatusEl = (
            <>
                <h1 className="text-center text-xl font-semibold text-grayscale-900">
                    {m['endorsement.request.draft.sendFailedTitle']()}
                </h1>
                <p className="text-center text-sm text-grayscale-600 leading-relaxed">
                    {canRetry
                        ? m['endorsement.request.draft.sendFailedDescription']()
                        : m['endorsement.request.draft.missingRequestDescription']()}
                </p>
                {canRetry && (
                    <button
                        type="button"
                        onClick={() => void handleEndorsementSubmit()}
                        className="py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm hover:opacity-90 transition-opacity"
                    >
                        {m['endorsement.request.draft.tryAgain']()}
                    </button>
                )}
            </>
        );
    }

    if (endorsementStatus === BoostEndorsementStatusEnum.Approved) {
        endorsementStatusEl = (
            <>
                <h1 className="text-center text-[22px] font-semibold text-grayscale-900">
                    {m['endorsement.request.draft.approvedPre']()} <br />{' '}
                    {m['endorsement.request.draft.approvedPost']()}
                </h1>
                <div className="w-full flex items-center justify-center px-4">
                    <div
                        className={`flex items-center justify-between px-2 py-1 rounded-[5px] bg-grayscale-100`}
                    >
                        <p className="text-xs flex items-center font-semibold text-grayscale-700 uppercase">
                            {m['endorsement.request.draft.approvedBy']({ name: _issueeName })}
                        </p>
                    </div>
                </div>
            </>
        );
    }

    return (
        <div className="w-full h-full flex flex-col items-center justify-center bg-white/10  px-4">
            <div className="w-full flex flex-col items-center justify-center  bg-white rounded-[20px] px-4 py-8 gap-2 max-w-[375px]">
                {sendFailed ? (
                    <AppIcon icon={alertCircleOutline} className="text-red-400 text-[50px]" />
                ) : (
                    <EndorsmentThumbWithCircle
                        className="w-[50px] h-[50px] text-white"
                        fill="#2DD4BF"
                    />
                )}
                {endorsementStatusEl}
            </div>

            <EndorsementRequestFormFooter
                handleEndorsementPreview={handleEndorsementPreview}
                showEndorsementPreview={
                    Boolean(sentEndorsement || endorsement) && !isSending && !sendFailed
                }
                handleCloseModal={() => {
                    close();

                    if (!sendFailed) clearDraftEndorsementRequest();
                }}
            />
        </div>
    );
};

export default EndorsementDraftRequestSuccess;
