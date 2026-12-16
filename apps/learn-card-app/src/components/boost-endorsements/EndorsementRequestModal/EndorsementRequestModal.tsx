import React, { useEffect, useState } from 'react';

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
    useGetCurrentLCNUser,
    getLogger,
} from 'learn-card-base';
import { getDefaultCategoryForCredential } from 'learn-card-base/helpers/credentialHelpers';
import { walletStore } from 'learn-card-base/stores/walletStore';
import { endorsementsRequestStore } from '../../../stores/endorsementsRequestStore';
import { EndorsementState } from '../EndorsementForm/endorsement-state.helpers';
import type { SentCredentialInfo, VC } from '@learncard/types';
import { getEndorsementRequestDigest } from '@learncard/helpers';
import * as m from '../../../paraglide/messages.js';
import { TransP } from '../../../i18n/TransP';
import {
    findEndorsementForRequest,
    getEndorsementRequestId,
} from '../EndorsementRequestForm/endorsement-request.helpers';
import { ClrChildReviewEvidence } from '../EndorsementForm/ClrChildReviewEvidence';

const log = getLogger('endorsement-request-modal');

type LookupResult = {
    key: string;
    result: { credential: VC; delivery: SentCredentialInfo } | 'not-sent' | 'error';
};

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
    const { currentLCNUser, currentLCNUserLoading } = useGetCurrentLCNUser();
    const activeWallet = walletStore.use.wallet();
    const isLoggedIn = useIsLoggedIn();
    const { isDesktop } = useDeviceTypeByWidth();
    const categoryType = getDefaultCategoryForCredential(credential);
    const isClrChild = Boolean(childLearnerDid);
    const { newModal, closeModal, closeAllModals } = useModal();
    const endorsementRequestStore = endorsementsRequestStore;

    const [showSuccess, setShowSuccess] = useState<boolean>(false);
    const [lookup, setLookup] = useState<LookupResult>();
    const [lookupAttempt, setLookupAttempt] = useState(0);

    const {
        issueeProfile,
        issueeName,
        subjectProfileImageElement,
        title,
        loading: recipientLoading,
    } = useGetVCInfo(credential, categoryType, childLearnerDid);

    const recipientId = issueeProfile?.profileId;
    const senderId = currentLCNUser?.profileId;
    const lookupKey =
        isLoggedIn && activeWallet && senderId && recipientId && shareLinkInfo
            ? JSON.stringify([senderId, recipientId, shareLinkInfo, lookupAttempt])
            : undefined;
    const result = lookupKey && lookup?.key === lookupKey ? lookup.result : undefined;
    const checkingSent =
        isLoggedIn &&
        Boolean(shareLinkInfo) &&
        (!activeWallet ||
            currentLCNUserLoading ||
            recipientLoading ||
            Boolean(lookupKey && !result));

    useEffect(() => {
        if (!lookupKey || !activeWallet || !recipientId || !shareLinkInfo) return;
        let cancelled = false;

        const loadEndorsement = async () => {
            try {
                const requestId = getEndorsementRequestDigest(shareLinkInfo);
                if (!requestId) throw new Error('Incomplete endorsement request');
                const delivery = findEndorsementForRequest(
                    await activeWallet.invoke.getSentCredentials(recipientId, requestId),
                    requestId
                );
                if (cancelled) return;
                if (!delivery) {
                    setLookup({ key: lookupKey, result: 'not-sent' });
                    return;
                }
                const sentCredential = await activeWallet.read.get(delivery.uri);
                if (cancelled) return;
                if (!sentCredential) throw new Error('Sent endorsement could not be read');
                setLookup({
                    key: lookupKey,
                    result: { credential: sentCredential, delivery },
                });
            } catch (error) {
                if (cancelled) return;
                log.warn('Unable to load an existing endorsement', error);
                setLookup({ key: lookupKey, result: 'error' });
            }
        };

        void loadEndorsement();
        return () => {
            cancelled = true;
        };
    }, [activeWallet, lookupKey, recipientId, shareLinkInfo]);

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

    if (result && typeof result !== 'string') {
        return (
            <EndorsementDraftRequestSuccess
                credential={credential}
                targetCredential={targetCredential}
                childLearnerDid={childLearnerDid}
                childParentTitle={childParentTitle}
                categoryType={categoryType}
                closeModal={closeModal}
                autoSend={false}
                sentEndorsement={result}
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
                    {result === 'error' ? (
                        <div className="flex flex-col items-center gap-3 rounded-[20px] bg-white p-4">
                            <p role="alert">{m['endorsement.viewRequest.errorOpening']()}</p>
                            <button
                                type="button"
                                className="rounded-full bg-grayscale-900 px-4 py-2 text-white"
                                onClick={() => setLookupAttempt(attempt => attempt + 1)}
                            >
                                {m['endorsement.request.draft.tryAgain']()}
                            </button>
                        </div>
                    ) : !checkingSent && credential && targetCredential ? (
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
                <EndorsementRequestModalFooter
                    isDisabled={checkingSent || result === 'error'}
                    handleOnClick={handleOpenEndorsementRequestForm}
                />
            )}
        </div>
    );
};

export default EndorsementRequestModal;
