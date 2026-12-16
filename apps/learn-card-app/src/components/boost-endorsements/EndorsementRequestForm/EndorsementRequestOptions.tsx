import React, { useEffect, useState } from 'react';
import { Clipboard } from '@capacitor/clipboard';
import { isVC2Format } from '@learncard/helpers';
import zod from 'zod';

import ShareBoostLink from '../../boost/boost-options-menu/ShareBoostLink';
import EndorsementRequestSuccess from './EndorsementRequestSuccess';
import QRCodeScanner from 'learn-card-base/svgs/QRCodeScanner';
import CopyStack from 'learn-card-base/svgs/CopyStack';
import { AppInput } from 'learn-card-base/ui/controls/AppInput';
import { AppTextarea } from 'learn-card-base/ui/controls/AppTextarea';
import { QRCodeSVG } from 'qrcode.react';
import { getBespokeLearnCard } from 'learn-card-base/helpers/walletHelpers';
import { getClrChildEndorsementTarget } from '../../clr-renderer/clrChildEndorsementTarget';
import { CLR_CHILD_INVITATION_CONTEXT } from './clrChildInvitation';
import { getClrLearnerProfile, ownsClrSubject } from '../../clr-renderer/clrLearnerIdentity';
import Mail from 'learn-card-base/svgs/Mail';

import {
    CredentialCategoryEnum,
    useToast,
    ToastTypeEnum,
    useShareBoostMutation,
    useGetVCInfo,
    useModal,
    ModalTypes,
    useWallet,
    useGetCurrentLCNUser,
    useTenantBaseUrl,
    getLogger,
} from 'learn-card-base';
import { useAnalytics, AnalyticsEvents } from '@analytics';
import {
    EndorsementRequestState,
    getEndorsementRequestBaseUrl,
} from './endorsement-request.helpers';
import { VC, UnsignedVP } from '@learncard/types';
import * as m from '../../../paraglide/messages.js';
import { getEndorsementTargetId } from 'learn-card-base/helpers/credentialHelpers';

const log = getLogger('endorsement-request-options');

type LinkGenerationFailureStage =
    'identity-resolution' | 'incomplete-share-link' | 'invalid-share-link' | 'share-mutation';

const schema = zod.object({
    email: zod.string().email(),
});

export const EndorsementRequestOptions: React.FC<{
    credential: VC;
    shareCredentialUri?: string;
    categoryType: CredentialCategoryEnum;
    endorsementRequest: EndorsementRequestState;
    setEndorsementRequest: React.Dispatch<React.SetStateAction<EndorsementRequestState>>;
    clrChild?: { targetId: string; parentTitle: string };
}> = ({
    credential,
    shareCredentialUri,
    categoryType,
    endorsementRequest,
    setEndorsementRequest,
    clrChild,
}) => {
    const [credentialIdentity, setCredentialIdentity] = useState<
        { source: VC; target: VC } | undefined
    >();
    const targetCredential =
        credentialIdentity?.source === credential ? credentialIdentity.target : undefined;
    const credentialId = targetCredential?.id;
    const credentialUri = shareCredentialUri ?? credentialId;
    const { currentLCNUser } = useGetCurrentLCNUser();

    const { initWallet } = useWallet();
    const { newModal, closeModal, closeAllModals } = useModal({
        mobile: ModalTypes.FullScreen,
        desktop: ModalTypes.FullScreen,
    });
    const { achievementType, title } = useGetVCInfo(credential, categoryType);
    const endorsementRequestBaseUrl = getEndorsementRequestBaseUrl(useTenantBaseUrl());
    const { track } = useAnalytics();

    const { presentToast } = useToast();
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [shareLink, setShareLink] = useState<string | undefined>('');
    const [isGeneratingShareLink, setIsGeneratingShareLink] = useState<boolean>(false);
    const [linkGenerationFailed, setLinkGenerationFailed] = useState(false);
    const [identityAttempt, setIdentityAttempt] = useState(0);
    const [isSendingEmail, setIsSendingEmail] = useState<boolean>(false);

    const { mutate: shareEarnedBoost, isPending: isLinkLoading } = useShareBoostMutation();

    const handleLinkGenerationError = (stage: LinkGenerationFailureStage, error?: unknown) => {
        const diagnostics = {
            stage,
            hasCredentialId: Boolean(credentialId),
            hasCredentialUri: Boolean(credentialUri),
            hasShareCredentialUri: Boolean(shareCredentialUri),
            isCertifiedBoostCredential: Boolean(
                credential.type?.includes('CertifiedBoostCredential')
            ),
        };

        if (error) {
            log.warn('endorsement.request.link.failed', error, diagnostics);
        } else {
            log.warn('endorsement.request.link.failed', diagnostics);
        }

        setShareLink(undefined);
        setLinkGenerationFailed(true);
        setIsGeneratingShareLink(false);
        presentToast(m['endorsement.request.options.linkGenerationFailed'](), {
            type: ToastTypeEnum.Error,
            hasDismissButton: true,
        });
    };

    const generateShareLink = () => {
        if (!credentialId || !credentialUri) return;
        setLinkGenerationFailed(false);
        if (clrChild) {
            void (async () => {
                setShareLink(undefined);
                setIsGeneratingShareLink(true);
                try {
                    const owner = await initWallet();
                    const profileDid = await getClrLearnerProfile(owner);
                    const target = await getClrChildEndorsementTarget(credential);
                    if (
                        !profileDid ||
                        !target ||
                        target.id !== clrChild.targetId ||
                        !(await ownsClrSubject(owner, profileDid, target.learnerDid))
                    ) {
                        throw new Error('Invalid child endorsement target');
                    }
                    if (!credential.proof) throw new Error('Unsigned child credential');
                    const verification = await owner.invoke.verifyCredential(credential, {});
                    if (verification.errors?.length || !verification.checks?.includes('proof')) {
                        throw new Error('Unable to verify child credential');
                    }
                    // The reader derives one 32-byte did:key from the concatenated link parts.
                    const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte =>
                        byte.toString(16).padStart(2, '0')
                    ).join('');
                    const seed = secret.slice(0, 60);
                    const pin = secret.slice(60);
                    const parentTitle = clrChild.parentTitle.trim();
                    const reader = await getBespokeLearnCard(secret);
                    // A key-addressed child needs proof from that exact key. Bind the delivery
                    // profile inside the signed presentation, never in the request URL.
                    const keySubject = target.learnerDid !== profileDid;
                    const verificationMethod = keySubject
                        ? await owner.invoke.didToVerificationMethod(target.learnerDid)
                        : owner.id.did() === profileDid
                          ? undefined
                          : `${profileDid}#owner`;
                    const presentation = await owner.invoke.issuePresentation(
                        {
                            '@context': [
                                isVC2Format(credential)
                                    ? 'https://www.w3.org/ns/credentials/v2'
                                    : 'https://www.w3.org/2018/credentials/v1',
                                CLR_CHILD_INVITATION_CONTEXT,
                            ],
                            type: ['VerifiablePresentation'],
                            holder: target.learnerDid,
                            ...(keySubject && { lcClrLearnerProfile: profileDid }),
                            verifiableCredential: [credential],
                            lcClrChildTarget: target.id,
                            ...(parentTitle && { lcClrParentTitle: parentTitle }),
                        } satisfies UnsignedVP & {
                            lcClrChildTarget: string;
                            lcClrLearnerProfile?: string;
                            lcClrParentTitle?: string;
                        },
                        {
                            proofPurpose: 'authentication',
                            ...(verificationMethod && { verificationMethod }),
                        }
                    );
                    const uri = await owner.store.LearnCloud.uploadEncrypted?.(presentation, {
                        recipients: [reader.id.did()],
                    });
                    if (!uri) throw new Error('Unable to publish child invitation');
                    const url = new URL('/', endorsementRequestBaseUrl);
                    url.search = new URLSearchParams({
                        uri,
                        seed,
                        pin,
                        credentialId: target.id,
                        endorsementRequest: 'true',
                    }).toString();
                    setShareLink(url.toString());
                } catch (error) {
                    handleLinkGenerationError('share-mutation', error);
                } finally {
                    setIsGeneratingShareLink(false);
                }
            })();
            return;
        }

        setShareLink(undefined);
        setIsGeneratingShareLink(true);
        shareEarnedBoost(
            { credential, credentialUri, credentialId },
            {
                onSuccess(data) {
                    try {
                        const url = new URL(data.link);
                        const uri = url.searchParams.get('uri');
                        const seed = url.searchParams.get('seed');
                        const pin = url.searchParams.get('pin');

                        if (!uri || !seed || !pin) {
                            handleLinkGenerationError('incomplete-share-link');
                            return;
                        }

                        const endorsementUrl = new URL('/', endorsementRequestBaseUrl);
                        endorsementUrl.search = new URLSearchParams({
                            uri,
                            seed,
                            pin,
                            credentialId,
                            endorsementRequest: 'true',
                        }).toString();
                        setShareLink(endorsementUrl.toString());
                        track(AnalyticsEvents.GENERATE_SHARE_LINK, {
                            category: categoryType,
                            boostType: achievementType,
                            method: 'Share Boost',
                        });
                    } catch (error) {
                        handleLinkGenerationError('invalid-share-link', error);
                    }
                },
                onError(error) {
                    handleLinkGenerationError('share-mutation', error);
                },
                onSettled() {
                    setIsGeneratingShareLink(false);
                },
            }
        );
    };

    const copyItem = async () => {
        await Clipboard.write({ string: shareLink });

        presentToast(m['toasts.boost.endorsementLinkCopied'](), {
            hasDismissButton: true,
        });
    };

    useEffect(() => {
        let cancelled = false;

        setShareLink(undefined);
        setLinkGenerationFailed(false);
        setIsGeneratingShareLink(true);

        void (clrChild ? Promise.resolve(clrChild.targetId) : getEndorsementTargetId(credential))
            .then(id => {
                if (!cancelled) {
                    setCredentialIdentity({ source: credential, target: { id } as VC });
                }
            })
            .catch(error => {
                if (!cancelled) handleLinkGenerationError('identity-resolution', error);
            });

        return () => {
            cancelled = true;
        };
    }, [credential, clrChild?.targetId, identityAttempt]);

    useEffect(() => {
        generateShareLink();
    }, [credentialId, credentialUri]);

    const presentShareBoostLink = () => {
        if (clrChild && shareLink) {
            newModal(
                <div className="bg-white rounded-[20px] p-8 flex flex-col items-center gap-4">
                    <QRCodeSVG value={shareLink} />
                    <button type="button" onClick={closeModal}>
                        {m['common.cancel']()}
                    </button>
                </div>
            );
            return;
        }
        const shareBoostLinkModalProps = {
            handleClose: () => closeModal(),
            boost: credential,
            boostUri: credentialUri,
            credentialId,
            categoryType,
            hideLinkedIn: true,
            isEndorsementRequest: true,
        };

        newModal(<ShareBoostLink {...shareBoostLinkModalProps} />);
    };

    const showSuccessModal = () => {
        newModal(<EndorsementRequestSuccess closeModal={closeAllModals} />);
    };

    const handleStateChange = (key: string, value: string) => {
        setEndorsementRequest(prevState => ({
            ...prevState,
            [key]: value,
        }));
    };

    const handleSendEmailShareLink = async () => {
        if (!shareLink) return;

        const result = schema.safeParse({
            email: endorsementRequest?.email,
        });

        if (!result.success) {
            setErrors(result.error.flatten().fieldErrors);
            return;
        }

        setIsSendingEmail(true);

        try {
            const wallet = await initWallet();
            await wallet.invoke.sendEndorsementShareLink(
                result.data.email,
                shareLink,
                {
                    name: currentLCNUser?.displayName ?? '',
                },
                {
                    name: title,
                },
                endorsementRequest?.text ?? ''
            );
            setEndorsementRequest(prevState => ({
                ...prevState,
                email: '',
                text: '',
            }));
            showSuccessModal();
            setIsSendingEmail(false);
        } catch (error) {
            setIsSendingEmail(false);
            presentToast(m['toasts.boost.endorsementRequestFailed'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
        }
    };

    return (
        <>
            {clrChild && (
                <p className="text-sm text-grayscale-600">
                    {m['endorsement.request.options.childDisclosure']()}
                </p>
            )}
            <div className="w-full flex flex-col items-start justify-start py-4 px-4 cursor-pointer bg-white rounded-[20px] mt-2 shadow-bottom-2-4 gap-4">
                <p className="text-[17px] text-grayscale-900 text-left mb-2">
                    {m['endorsement.request.options.howToSend']()}
                </p>
                {linkGenerationFailed && (
                    <button
                        type="button"
                        onClick={() =>
                            credentialId
                                ? generateShareLink()
                                : setIdentityAttempt(attempt => attempt + 1)
                        }
                        className="rounded-[20px] border border-grayscale-300 px-4 py-3 text-sm font-medium text-grayscale-700 hover:bg-grayscale-10"
                    >
                        {m['endorsement.request.draft.tryAgain']()}
                    </button>
                )}

                <button
                    disabled={isGeneratingShareLink || isLinkLoading || !shareLink}
                    onClick={copyItem}
                    className="text-[17px] text-center flex items-center justify-center rounded-full px-[16px] py-[12px] bg-grayscale-900 text-white w-full cursor-pointer"
                >
                    {isGeneratingShareLink
                        ? m['endorsement.request.options.generating']()
                        : m['endorsement.request.options.copyLink']()}{' '}
                    <CopyStack className="ml-2 h-[24px] w-[24px]" />
                </button>
                <button
                    disabled={isGeneratingShareLink || isLinkLoading || !shareLink}
                    onClick={presentShareBoostLink}
                    className="text-[17px] text-center flex items-center justify-center rounded-full px-[16px] py-[12px] bg-grayscale-900 text-white w-full cursor-pointer"
                >
                    {m['endorsement.request.options.getCode']()}{' '}
                    <QRCodeScanner className="ml-2 h-[24px] w-[24px]" />
                </button>
            </div>
            <div className="w-full flex flex-col items-start justify-start py-4 px-4 cursor-pointer bg-white rounded-[20px] mt-4 shadow-bottom-2-4">
                <p className="text-[17px] text-grayscale-900 text-left mb-2">
                    {m['endorsement.request.options.whatToSay']()}
                </p>
                <AppTextarea
                    autocapitalize="on"
                    value={endorsementRequest?.text}
                    onValueInput={value => handleStateChange('text', value)}
                    placeholder={m['endorsement.request.options.messagePlaceholder']()}
                    className={`bg-grayscale-100 font-poppins text-grayscale-800 rounded-[15px] px-[16px] py-[8px] text-[17px] mb-1`}
                />
                <div className="w-full flex items-center justify-center px-4 py-4">
                    <div className="h-[1px] w-full bg-grayscale-200" />
                </div>
                <div className="w-full flex flex-col items-start justify-center">
                    <AppInput
                        value={endorsementRequest?.email}
                        onValueInput={value => {
                            setErrors({});
                            handleStateChange('email', value);
                        }}
                        placeholder={m['endorsement.request.options.emailPlaceholder']()}
                        type="text"
                        className={`bg-grayscale-100 text-grayscale-800 rounded-[15px] ion-padding font-medium tracking-widest text-base ${
                            errors?.email ? 'border-rose-500 border border-solid' : ''
                        }`}
                    />
                    {errors?.email && (
                        <p className="text-rose-500 text-sm mt-2 ml-1">{errors?.email}</p>
                    )}
                </div>

                <button
                    disabled={isSendingEmail || !shareLink}
                    onClick={handleSendEmailShareLink}
                    className="text-[17px] text-center flex items-center justify-center rounded-full px-[16px] py-[12px] bg-grayscale-900 text-white w-full cursor-pointer mt-4"
                >
                    {isSendingEmail
                        ? m['endorsement.request.options.sending']()
                        : m['endorsement.request.options.sendEmail']()}{' '}
                    <Mail className="ml-2 h-[24px] w-[24px]" />
                </button>
            </div>
        </>
    );
};

export default EndorsementRequestOptions;
