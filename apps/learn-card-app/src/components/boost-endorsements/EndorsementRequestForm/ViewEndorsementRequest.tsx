import React, { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { getLogger } from 'learn-card-base';
const log = getLogger('view-endorsement-request');

import { useAppAlert } from 'learn-card-base/ui/overlays/useAppAlert';
import EndorsementFormHeader from '../EndorsementForm/EndorsementFormHeader';
import EndorsementReviewFooter from '../EndorsementsList/EndorsementReviewFooter';
import EndorsementFullView from '../EndorsementsList/EndorsementFullView';
import EndorsementFormBoostPreviewCard from '../EndorsementForm/EndorsementFormBoostPreviewCard';

import { VC, VerificationItem, VP } from '@learncard/types';
import {
    getDefaultCategoryForCredential,
    unwrapBoostCredential,
} from 'learn-card-base/helpers/credentialHelpers';
import { useGetCredentialWithEdits } from 'learn-card-base';
import { getBespokeLearnCard } from 'learn-card-base/helpers/walletHelpers';
import { EndorsementModeEnum } from '../boost-endorsement.helpers';
import { LCNNotification } from '@learncard/types';
import * as m from '../../../paraglide/messages.js';
import { verifyClrChildInvitation } from './clrChildInvitation';
import { ClrChildReviewEvidence } from '../EndorsementForm/ClrChildReviewEvidence';
import {
    isClrChildEndorsementTargetId,
    type ClrChildEndorsementTarget,
} from '../../clr-renderer/clrChildEndorsementTarget';
const hasChildTargetSubject = (subject: unknown): boolean => {
    if (Array.isArray(subject)) return subject.some(hasChildTargetSubject);
    return (
        typeof subject === 'object' &&
        subject !== null &&
        'id' in subject &&
        isClrChildEndorsementTargetId(subject.id)
    );
};

const ViewEndorsementRequest: React.FC<{
    sharedLink: { seed: string; pin: string; uri: string; credentialId?: string };
    notification?: LCNNotification;
    endorsementVC?: VC;
    handleSaveEndorsement?: (visibility?: boolean) => void;
    isClaimed?: boolean;
    isLoading?: boolean;
    onVerifiedChildTarget?: (target: ClrChildEndorsementTarget | null) => void;
    onDismissEndorsement?: () => void;
}> = ({
    sharedLink,
    notification,
    endorsementVC,
    handleSaveEndorsement,
    isClaimed,
    isLoading,
    onVerifiedChildTarget,
    onDismissEndorsement,
}) => {
    const location = useLocation();
    const [vc, setVC] = useState<VP>();
    const [verificationItems, setVerificationItems] = useState<VerificationItem[]>([]);
    const [tryRefetch, setTryRefetch] = useState(false);
    const [loading, setLoading] = useState<boolean>(true);
    const [visibility, setVisibility] = useState<boolean>(true);
    const [childVerified, setChildVerified] = useState(false);
    const [markedChild, setMarkedChild] = useState(false);
    const [childParentTitle, setChildParentTitle] = useState<string>();
    const expectedTarget = sharedLink?.credentialId ?? notification?.data?.metadata?.credentialId;
    const subjectMarkedChild = hasChildTargetSubject(endorsementVC?.credentialSubject);
    const isChildRequest =
        markedChild || subjectMarkedChild || isClrChildEndorsementTargetId(expectedTarget);
    const requestGeneration = useRef(0);

    const uri = sharedLink?.uri;
    const seed = sharedLink?.seed;
    const pin = sharedLink?.pin;

    const [presentAlert] = useAppAlert();

    const [boost, setBoost] = useState<VC>();
    const [category, setCategory] = useState<string>('');

    const { credentialWithEdits } = useGetCredentialWithEdits(boost);
    const displayCredential = markedChild ? boost : (credentialWithEdits ?? boost);

    // Get credential from ceramic
    const fetchCredential = async (uri: string, generation: number) => {
        setLoading(true);
        const _seed = `${seed}${pin}`;

        try {
            const wallet = await getBespokeLearnCard(_seed);

            const resolvedVc = await wallet.read.get(uri);
            if (generation !== requestGeneration.current) return;
            const markedChild =
                subjectMarkedChild ||
                isClrChildEndorsementTargetId(expectedTarget) ||
                Boolean((resolvedVc as VP & { lcClrChildTarget?: unknown }).lcClrChildTarget);
            setMarkedChild(markedChild);
            if (markedChild) {
                const notificationTarget = notification?.data?.metadata?.credentialId;
                if (notificationTarget !== undefined && notificationTarget !== expectedTarget) {
                    throw new Error('Endorsement target does not match its notification');
                }
                const target = await verifyClrChildInvitation(wallet, resolvedVc, expectedTarget);
                const subject = endorsementVC?.credentialSubject;
                const endorsementCheck = endorsementVC?.proof
                    ? await wallet.invoke.verifyCredential(endorsementVC, {})
                    : undefined;
                if (
                    !target ||
                    !subject ||
                    Array.isArray(subject) ||
                    subject.id !== target.id ||
                    !endorsementCheck ||
                    endorsementCheck.errors?.length ||
                    !endorsementCheck.checks?.includes('proof')
                ) {
                    throw new Error('Invalid child endorsement');
                }
                if (generation !== requestGeneration.current) return;
                setVC(resolvedVc);
                setBoost(target.credential);
                setCategory(getDefaultCategoryForCredential(target.credential));
                setChildParentTitle(target.parentTitle);
                setChildVerified(true);
                onVerifiedChildTarget?.(target);
                setLoading(false);
                return;
            }

            const verifications = await wallet?.invoke?.verifyCredential(
                Array.isArray(resolvedVc?.verifiableCredential)
                    ? resolvedVc?.verifiableCredential[0]
                    : resolvedVc?.verifiableCredential,
                {},
                true
            );
            if (generation !== requestGeneration.current) return;

            setVerificationItems(verifications);

            setVC(resolvedVc);
            if (resolvedVc?.verifiableCredential) {
                // From array of credentials, sort them by type
                const credential = Array.isArray(resolvedVc?.verifiableCredential)
                    ? resolvedVc?.verifiableCredential[0]
                    : resolvedVc?.verifiableCredential;

                const unwrappedVc = unwrapBoostCredential(credential);
                const category = getDefaultCategoryForCredential(unwrappedVc);

                setBoost(unwrappedVc);
                setCategory(category);
            }
            setLoading(false);
            return vc;
        } catch (error) {
            if (generation !== requestGeneration.current) return;
            onVerifiedChildTarget?.(null);
            setLoading(false);
            log.warn('Unable to open endorsement credential', error);

            presentAlert({
                backdropDismiss: false,
                cssClass: 'boost-confirmation-alert',
                header: m['endorsement.viewRequest.errorOpening'](),
                buttons: [
                    {
                        text: m['endorsement.viewRequest.ok'](),
                        role: 'confirm',
                        handler: async () => {
                            setTryRefetch(!tryRefetch);
                        },
                    },
                    {
                        text: m['common.cancel'](),
                        role: 'cancel',
                        handler: () => {
                            log.info('Cancel clicked');
                        },
                    },
                ],
            });

            return undefined;
        }
    };

    useEffect(() => {
        setBoost(undefined);
        setVC(undefined);
        setChildVerified(false);
        setMarkedChild(subjectMarkedChild || isClrChildEndorsementTargetId(expectedTarget));
        setChildParentTitle(undefined);
        onVerifiedChildTarget?.(null);
        if (pin && seed && uri) {
            void fetchCredential(
                (uri as string).replace('localhost:', 'localhost%3A'),
                ++requestGeneration.current
            );
        }
        return () => {
            requestGeneration.current++;
        };
    }, [pin, seed, uri, tryRefetch, expectedTarget, endorsementVC]);

    return (
        <section className="relative h-full w-full flex flex-col items-start justify-start overflow-y-scroll bg-grayscale-50 gap-4 pb-[200px]">
            {!isClaimed && (
                <EndorsementFormHeader
                    credential={displayCredential}
                    mode="review"
                    endorsementVC={endorsementVC}
                />
            )}

            <div className={`px-4 w-full ${isClaimed ? 'mt-2' : ''}`}>
                {displayCredential && (
                    <>
                        <EndorsementFormBoostPreviewCard
                            credential={displayCredential}
                            categoryType={category}
                            clrChild={childVerified ? { parentTitle: childParentTitle } : undefined}
                        />
                        {childVerified && <ClrChildReviewEvidence credential={displayCredential} />}
                    </>
                )}
                <div className="w-full h-[1px] bg-grayscale-300 mt-4 mb-4" />
                <EndorsementFullView
                    credential={displayCredential}
                    endorsement={endorsementVC}
                    mode={EndorsementModeEnum.Review}
                    visibility={visibility}
                    setVisibility={setVisibility}
                    isClaimed={isClaimed}
                    metadata={notification?.data?.metadata}
                />
            </div>
            <EndorsementReviewFooter
                showDeleteButton={!isChildRequest}
                handleSaveEndorsement={() => handleSaveEndorsement?.(visibility)}
                isDisabled={isClaimed}
                isApprovalUnavailable={isChildRequest && !childVerified}
                isLoading={isLoading}
            />
            {onDismissEndorsement && (
                <button
                    type="button"
                    disabled={isLoading || isClaimed}
                    onClick={onDismissEndorsement}
                    className="mx-4 text-sm text-grayscale-700 disabled:opacity-40"
                >
                    {m['endorsement.viewRequest.dismiss']()}
                </button>
            )}
        </section>
    );
};

export default ViewEndorsementRequest;
