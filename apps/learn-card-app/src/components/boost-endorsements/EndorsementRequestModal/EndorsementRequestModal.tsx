import React, { useEffect, useRef, useState } from 'react';

import EndorsementForm from '../EndorsementForm/EndorsementForm';
import EndorsementBadge from '../../../assets/images/endorsement-badge.png';
import EndorsementRequestModalFooter from './EndorsementRequestModalFooter';
import { useTenantBrandingAssets } from '../../../config/brandingAssets';
import { EndorsmentThumbWithCircle } from 'learn-card-base/svgs/EndorsementThumb';
import EndorsementSuccessfullRequestModal from './EndorsementSuccessfullRequestModal';
import EndorsementRequestModalSkeletonLoader from './EndorsementRequestModalSkeletonLoader';
import EndorsementFormBoostPreviewCard from '../EndorsementForm/EndorsementFormBoostPreviewCard';
import EndorsementDraftRequestSuccess from '../EndorsementRequestForm/EndorsementDraftRequestSuccess';

import {
    useGetVCInfo,
    useModal,
    ModalTypes,
    useIsLoggedIn,
    useDeviceTypeByWidth,
    UserProfilePicture,
    useWallet,
    useGetCurrentLCNUser,
    getLogger,
} from 'learn-card-base';
import { getDefaultCategoryForCredential } from 'learn-card-base/helpers/credentialHelpers';
import { endorsementsRequestStore } from '../../../stores/endorsementsRequestStore';
import { EndorsementState } from '../EndorsementForm/endorsement-state.helpers';
import { BoostEndorsement, BoostEndorsementStatusEnum } from '../boost-endorsement.helpers';
import { VC } from '@learncard/types';
import * as m from '../../../paraglide/messages.js';
import { TransP } from '../../../i18n/TransP';
import {
    findEndorsementForRequest,
    getEndorsementRequestId,
} from '../EndorsementRequestForm/endorsement-request.helpers';
import { ClrChildReviewEvidence } from '../EndorsementForm/ClrChildReviewEvidence';

const log = getLogger('endorsement-request-modal');

export const EndorsementRequestModal: React.FC<{
    credential: VC;
    shareLinkInfo?: string;
    targetCredential?: VC;
    existingEndorsements?: VC[];
    childLearnerDid?: string;
    childParentTitle?: string;
}> = ({
    credential,
    targetCredential,
    shareLinkInfo,
    existingEndorsements,
    childLearnerDid,
    childParentTitle,
}) => {
    const { desktopLoginBgAlt } = useTenantBrandingAssets();
    const { currentLCNUser } = useGetCurrentLCNUser();
    const { initWallet } = useWallet();
    const isLoggedIn = useIsLoggedIn();
    const { isDesktop } = useDeviceTypeByWidth();
    const categoryType = getDefaultCategoryForCredential(credential);
    const isClrChild = Boolean(childLearnerDid);
    const { newModal, closeModal, closeAllModals } = useModal();
    const endorsementRequestStore = endorsementsRequestStore;

    const [showSuccess, setShowSuccess] = useState<boolean>(false);
    const [pendingEndorsement, setPendingEndorsement] = useState<BoostEndorsement | null>(null);
    const initWalletRef = useRef(initWallet);
    const currentLCNUserRef = useRef(currentLCNUser);

    useEffect(() => {
        initWalletRef.current = initWallet;
        currentLCNUserRef.current = currentLCNUser;
    });

    const { issueeProfile, issueeName, subjectProfileImageElement, title } = useGetVCInfo(
        credential,
        categoryType
    );

    useEffect(() => {
        let cancelled = false;
        const profileId = issueeProfile?.profileId;

        setPendingEndorsement(null);

        if (!profileId || !shareLinkInfo) {
            return () => {
                cancelled = true;
            };
        }

        const getPendingEndorsement = async () => {
            try {
                const wallet = await initWalletRef.current();
                const sentCredentials = await wallet.invoke.getSentCredentials(profileId);
                const matchingEndorsement = findEndorsementForRequest(
                    sentCredentials,
                    shareLinkInfo
                );

                if (!matchingEndorsement || cancelled) return;

                const pendingEndorsementRequest = await wallet.read.get(matchingEndorsement.uri);

                if (cancelled) return;

                setPendingEndorsement({
                    user: {
                        name: currentLCNUserRef.current?.displayName || matchingEndorsement.from,
                        image: currentLCNUserRef.current?.image,
                    },
                    description: pendingEndorsementRequest?.description,
                    qualification: pendingEndorsementRequest?.credentialSubject?.endorsementComment,
                    mediaAttachments: pendingEndorsementRequest?.credentialSubject?.evidence,
                    relationship: matchingEndorsement.metadata?.relationship,
                    status: matchingEndorsement.received
                        ? BoostEndorsementStatusEnum.Approved
                        : BoostEndorsementStatusEnum.Pending,
                    date: matchingEndorsement.sent,
                    deleted: false,
                });
            } catch (error) {
                if (!cancelled) log.warn('Unable to load an existing endorsement', error);
            }
        };

        void getPendingEndorsement();

        return () => {
            cancelled = true;
        };
    }, [credential?.id, targetCredential?.id, issueeProfile?.profileId, shareLinkInfo]);

    const handleOnSuccess = (endorsementRequest: EndorsementState) => {
        endorsementRequestStore.set.draftChildRequestId(
            childLearnerDid ? getEndorsementRequestId(shareLinkInfo) : undefined
        );
        endorsementRequestStore.set.setEndorsementRequest(endorsementRequest);

        if (!isLoggedIn) {
            if (isDesktop) {
                closeAllModals();
            } else {
                closeModal();
                setShowSuccess(true);
            }
        }
    };

    const handleOpenEndorsementRequestForm = () => {
        newModal(
            <EndorsementForm
                credential={credential}
                categoryType={categoryType}
                targetCredential={targetCredential}
                childLearnerDid={childLearnerDid}
                childParentTitle={childParentTitle}
                isRequest
                onSuccess={handleOnSuccess}
                shareLinkInfo={shareLinkInfo}
            />,
            {},
            {
                desktop: ModalTypes.Right,
                mobile: ModalTypes.Right,
            }
        );
    };

    const loggedOutBGStyles = isLoggedIn
        ? {}
        : {
              background: `url(${desktopLoginBgAlt})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
          };

    // Only show success view if there's a valid pending endorsement with actual content
    const hasValidPendingEndorsement =
        pendingEndorsement?.description || pendingEndorsement?.relationship?.type;

    if (pendingEndorsement && hasValidPendingEndorsement) {
        return (
            <EndorsementDraftRequestSuccess
                credential={credential}
                targetCredential={targetCredential}
                closeModal={closeModal}
                autoSend={false}
                endorsementState={pendingEndorsement}
            />
        );
    }

    if (showSuccess) {
        return <EndorsementSuccessfullRequestModal />;
    }

    return (
        <div
            className="relative flex h-full min-h-0 w-full flex-col overflow-hidden"
            style={loggedOutBGStyles}
        >
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4">
                <div className="mx-auto my-auto flex w-full max-w-[375px] shrink-0 flex-col items-center gap-2 pt-12">
                    {credential && targetCredential ? (
                        <div className="relative flex w-full flex-col items-center rounded-[20px] bg-white pt-4">
                            {/* endorsement badge */}
                            <img
                                src={EndorsementBadge}
                                alt="Endorsement Badge"
                                className="absolute top-[-50px] left-[50%] -translate-x-1/2"
                            />

                            {/* request info */}
                            <div className="w-full flex flex-col items-center justify-center gap-2 pt-[50px]">
                                <div className="rounded-full w-[60px] h-[60px] overflow-hidden">
                                    {issueeProfile?.image ? (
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
                                    )}
                                </div>
                                <div className="w-full flex flex-col items-center justify-center border-b-2 border-grayscale-100 pb-4 px-[16px]">
                                    <p className="text-center w-full text-grayscale-900 text-base">
                                        <TransP
                                            m={
                                                isClrChild
                                                    ? m['endorsement.child.requested']
                                                    : m['endorsement.modal.requestedEndorsement']
                                            }
                                            values={{
                                                name: issueeProfile?.displayName || issueeName,
                                                title,
                                            }}
                                            components={[
                                                <span key="name" className="font-semibold" />,
                                                <span key="title" className="font-semibold" />,
                                            ]}
                                        />
                                    </p>
                                </div>
                            </div>
                            {/* boost preview */}
                            <div className="w-full">
                                <EndorsementFormBoostPreviewCard
                                    existingEndorsements={existingEndorsements}
                                    credential={credential}
                                    categoryType={categoryType}
                                    className="mt-0! shadow-none"
                                    dateFormat="DD MMM, YY"
                                    clrChild={
                                        isClrChild ? { parentTitle: childParentTitle } : undefined
                                    }
                                    showDetails
                                />
                            </div>
                            {isClrChild && <ClrChildReviewEvidence credential={credential} />}
                        </div>
                    ) : (
                        <EndorsementRequestModalSkeletonLoader />
                    )}

                    {!isLoggedIn && credential && targetCredential && (
                        <button
                            onClick={handleOpenEndorsementRequestForm}
                            className={`py-[9px] pl-[20px] pr-[15px] items-center justify-center rounded-[30px] font-poppins text-[17px] leading-[24px] tracking-[0.25px] text-grayscale-900 w-full shadow-button-bottom flex gap-[5px] max-w-[375px] mt-2 bg-white font-semibold z-9999`}
                        >
                            <EndorsmentThumbWithCircle
                                className={`w-8 h-8 text-grayscale-700`}
                                fill="#E2E3E9"
                            />
                            {m['endorsement.modal.footer.endorse']()}{' '}
                        </button>
                    )}
                </div>
            </div>

            {isLoggedIn && credential && targetCredential && (
                <EndorsementRequestModalFooter handleOnClick={handleOpenEndorsementRequestForm} />
            )}
        </div>
    );
};

export default EndorsementRequestModal;
