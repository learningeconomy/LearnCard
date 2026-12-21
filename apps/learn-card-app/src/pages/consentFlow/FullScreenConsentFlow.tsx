import React, { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import queryString from 'query-string';
import { useQueryClient } from '@tanstack/react-query';
import { allowHcpFromTerms } from 'learn-card-base/hcp/allowFromTerms';
import type { GrantDuration } from 'learn-card-base/hcp/grantDuration';

import {
    isAlreadyConsentedError,
    isConsentConflict,
    useModal,
    useToast,
    useWallet,
    useSyncConsentFlow,
    useConsentToContract,
    switchedProfileStore,
    LaunchPadAppListItem,
    ToastTypeEnum,
    ModalTypes,
    useGetProfile,
    useSwitchProfile,
} from 'learn-card-base';

import useLCNGatedAction from '../../components/network-prompts/hooks/useLCNGatedAction';
import { useGuardianGate } from '../../hooks/useGuardianGate';
import ConsentFlowConnecting from './ConsentFlowConnecting';
import ConsentFlowConfirmation from './ConsentFlowConfirmation';
import ConsentFlowGetAnAdultPrompt from './ConsentFlowGetAnAdult';
import { hasHcpSection } from './hcpTerms';
import type { OAuthClientInfo } from './OAuthClientNotice';
import { namedHcpApp } from './hcpNamedApp';
import AiPassportAppProfileConnectedView from '../../components/ai-passport-apps/AiPassportAppProfileConnectedView/AiPassportAppProfileConnectedView';

import {
    CONTRACT_APPROVAL_REQUIRED,
    type ConsentFlowContractDetails,
    type ConsentFlowTerms,
    type LCNProfile,
} from '@learncard/types';
import * as m from '../../paraglide/messages.js';
import {
    AiPassportReauthenticationRequired,
    getConsentFlowContractRedirect,
    getConsentFlowDidAuthRedirect,
} from './issueConsentFlowDidAuth';

enum ConsentFlowStep {
    getAnAdult = 'landing',
    confirmation = 'confirmation',
    connecting = 'connecting',
}

type FullScreenConsentFlowProps = {
    contractDetails?: ConsentFlowContractDetails;
    isPreview?: boolean;
    app?: LaunchPadAppListItem;
    isPostConsent?: boolean;
    hideProfileButton?: boolean;
    insightsProfile?: LCNProfile | string;
    childInsightsProfile?: LCNProfile | string;
    successCallback?: () => void;
    isInlineInsightsRequest?: boolean;
    aiInsightsRequestOptions?: {
        className?: string;
        isInline?: boolean;
        useDarkText?: boolean;
        hideCloseButton?: boolean;
    };
    disableRedirect?: boolean;
    /** Close only this consent screen on success, e.g. inside the new-session chatbot. */
    keepParentModalsOpen?: boolean;
    beforeSubmit?: () => Promise<void>;
    /** Revalidate an accepted invitation when finishing its saved publication. */
    beforePublicationRetry?: () => Promise<void>;
    expectedRequestId?: string;
    /** LC-2421: grant HCP access to only this agent DID, when a link picked one. */
    hcpClient?: string | null;
    /**
     * LC-2421 review: opened from `/hcp/connect?contract=`. In the existing-terms view,
     * offer Connect to the named app when it has no active grant.
     */
    hcpConnect?: boolean;
    /**
     * LC-2461: an MCP sign-in for a contract the person already accepted. Continue issues
     * the grant from their saved terms (to `hcpClient`), then calls successCallback.
     */
    continueAfterConsent?: boolean;
    /** LC-2461: the MCP host signing in; its checked and unchecked details show before Accept. */
    oauthClient?: OAuthClientInfo;
    onCloseCallback?: () => void;
    onBackCallback?: () => void;
};

const FullScreenConsentFlow: React.FC<FullScreenConsentFlowProps> = ({
    contractDetails: initialContractDetails,
    app,
    isPostConsent,
    isPreview,
    hideProfileButton,
    insightsProfile,
    successCallback,
    isInlineInsightsRequest,
    aiInsightsRequestOptions,
    childInsightsProfile,
    disableRedirect = false,
    keepParentModalsOpen = false,
    beforeSubmit,
    beforePublicationRetry,
    expectedRequestId,
    hcpClient,
    hcpConnect = false,
    continueAfterConsent = false,
    oauthClient,
    onCloseCallback,
    onBackCallback,
}) => {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const location = useLocation();
    const { initWallet } = useWallet();
    const [refreshedContract, setRefreshedContract] = useState<ConsentFlowContractDetails>();
    const contractDetails =
        refreshedContract && refreshedContract.uri === initialContractDetails?.uri
            ? refreshedContract
            : initialContractDetails;
    const { presentToast } = useToast();
    const { newModal, closeModal, closeAllModals } = useModal();
    const { handleSwitchAccount, handleSwitchBackToParentAccount } = useSwitchProfile();

    const { gate } = useLCNGatedAction();

    const { data: _insightsProfile } = useGetProfile(
        typeof insightsProfile === 'string' ? insightsProfile : undefined,
        !!insightsProfile
    );

    const { data: _childInsightsProfile } = useGetProfile(
        typeof childInsightsProfile === 'string' ? childInsightsProfile : undefined,
        !!childInsightsProfile
    );

    const {
        challenge,
        domain,
        returnTo: urlReturnTo,
        recipientToken,
    } = queryString.parse(location.search);
    const returnTo = urlReturnTo || contractDetails?.redirectUrl?.trim(); // prefer url param
    const shouldDisableRedirect =
        disableRedirect || Boolean(insightsProfile) || Boolean(childInsightsProfile);
    const shouldCloseAllModals =
        !successCallback || (shouldDisableRedirect && !keepParentModalsOpen);

    const isSwitchedProfile = switchedProfileStore.use.isSwitchedProfile();
    const profileType = switchedProfileStore.use.profileType();
    const shouldGetAnAdult =
        isSwitchedProfile && profileType === 'child' && !isPreview && !insightsProfile;

    const [step, setStep] = useState<ConsentFlowStep>(
        shouldGetAnAdult ? ConsentFlowStep.getAnAdult : ConsentFlowStep.confirmation
    );
    const [isPostConsentLocal, setIsPostConsentLocal] = useState(false);

    // Guardian gate for child profiles - replaces fragmented usePin logic
    const { guardedAction } = useGuardianGate({
        skip: isPreview || !!insightsProfile,
        onVerified: () => {
            // After guardian verification, proceed to confirmation
            if (step === ConsentFlowStep.getAnAdult) {
                setStep(ConsentFlowStep.confirmation);
            }
        },
    });

    const {
        mutateAsync: consentToContract,
        isPending: consentingToContract,
        publicationRetryAvailable,
        retrySmartResumePublication,
    } = useConsentToContract(
        contractDetails?.uri ?? '',
        contractDetails?.owner?.did ?? '',
        recipientToken as string // For SmartResume only
    );
    const { refetch: fetchNewContractCredentials } = useSyncConsentFlow();

    /**
     * LC-2421: the person's terms are the source of truth for HCP access, so the grants
     * are issued from them after consent. Also run when the terms already exist, so a
     * retry after a failed grant finishes the job. LC-2462: for the length picked on the
     * confirmation (Accept or Continue), kept in a ref because the already-consented retry
     * in handleSubmit issues the grant too.
     */
    const hcpDuration = useRef<GrantDuration | undefined>(undefined);
    const allowHcp = async () => {
        if (!contractDetails || !hasHcpSection(contractDetails.contract)) return;
        await allowHcpFromTerms(await initWallet(), {
            contractUri: contractDetails.uri,
            client: hcpClient,
            duration: hcpDuration.current,
        });
        void queryClient.invalidateQueries({ queryKey: ['hcp'] });
    };

    const handleSubmit = async (
        submit: (beforeSubmit: () => Promise<void>) => ReturnType<typeof consentToContract>,
        validateRequest = beforeSubmit
    ) => {
        const { prompted } = await gate();
        if (prompted) return;

        if (childInsightsProfile) {
            // Switch to child profile to consent on their behalf
            await handleSwitchAccount(_childInsightsProfile as LCNProfile);
        }

        try {
            await guardedAction(async () => {
                setStep(ConsentFlowStep.connecting);

                if (!shouldDisableRedirect) {
                    getConsentFlowContractRedirect({
                        challenge,
                        domain,
                        registeredRedirectUrl: contractDetails?.redirectUrl,
                        returnTo,
                        contractUri: contractDetails?.uri,
                    });
                }

                const { redirectUrl } = await submit(async () => {
                    await guardedAction(() => {});
                    await validateRequest?.();
                });

                let externalDestination: string | undefined;
                if (!shouldDisableRedirect) {
                    externalDestination = getConsentFlowContractRedirect({
                        challenge,
                        contractRedirectUrl: redirectUrl,
                        contractUri: contractDetails?.uri,
                        domain,
                        registeredRedirectUrl: contractDetails?.redirectUrl,
                        returnTo,
                    });
                    if (
                        !externalDestination &&
                        typeof returnTo === 'string' &&
                        (returnTo.startsWith('http://') || returnTo.startsWith('https://'))
                    ) {
                        const wallet = await initWallet();
                        const ownerDid = contractDetails?.owner?.did;
                        if (!ownerDid || !contractDetails?.uri)
                            throw new Error('Invalid consent request');
                        externalDestination = await getConsentFlowDidAuthRedirect({
                            challenge,
                            contractUri: contractDetails.uri,
                            domain,
                            ownerDid,
                            registeredRedirectUrl: contractDetails.redirectUrl,
                            returnTo,
                            wallet,
                        });
                    }
                }

                // Signal completion only once returned destinations and proofs are validated.
                fetchNewContractCredentials();
                successCallback?.();
                if (isInlineInsightsRequest) {
                    setIsPostConsentLocal(true);
                    setStep(ConsentFlowStep.confirmation);
                } else if (shouldCloseAllModals) {
                    closeAllModals();
                }
                if (!shouldDisableRedirect) {
                    if (externalDestination) {
                        window.location.href = externalDestination;
                        return;
                    }
                    if (typeof returnTo === 'string' && returnTo) navigate(returnTo);
                }

                if (childInsightsProfile && isSwitchedProfile) {
                    // Switch back to parent profile after consenting on childs behalf
                    await handleSwitchBackToParentAccount();
                }

                presentToast(`Successfully connected to ${app?.name ?? contractDetails?.name}`, {
                    type: ToastTypeEnum.Success,
                });

                if (app) {
                    setTimeout(() => {
                        newModal(
                            <AiPassportAppProfileConnectedView app={app} />,
                            {},
                            { desktop: ModalTypes.Right, mobile: ModalTypes.Right }
                        );
                    }, 301);
                }
            });
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            const data = e && typeof e === 'object' && 'data' in e ? e.data : undefined;
            const isAlreadyConsented = isAlreadyConsentedError(e);

            if (isAlreadyConsented) {
                try {
                    await allowHcp();
                } catch {
                    presentToast(m['error.generic'](), {
                        type: ToastTypeEnum.Error,
                        hasDismissButton: true,
                    });
                    setStep(ConsentFlowStep.confirmation);
                    return;
                }
                successCallback?.();

                if (isInlineInsightsRequest) {
                    setIsPostConsentLocal(true);
                    setStep(ConsentFlowStep.confirmation);
                } else if (shouldCloseAllModals) {
                    closeAllModals();
                }

                if (childInsightsProfile && isSwitchedProfile) {
                    await handleSwitchBackToParentAccount();
                }

                return;
            }

            if (isConsentConflict(e)) {
                try {
                    const wallet = await initWallet();
                    const updated = await wallet.invoke.getContract(contractDetails!.uri);
                    setRefreshedContract(updated);
                } catch {
                    /* Keep the review open if refreshing fails. */
                }
                presentToast(m['consentFlow.reviewChanged'](), {
                    type: ToastTypeEnum.Error,
                    hasDismissButton: true,
                });
                setStep(ConsentFlowStep.confirmation);
                return;
            }
            const isApprovalUpdateRequired =
                data &&
                typeof data === 'object' &&
                'code' in data &&
                data.code === 'FORBIDDEN' &&
                'reason' in data &&
                data.reason === CONTRACT_APPROVAL_REQUIRED;
            if (isApprovalUpdateRequired && contractDetails?.uri) {
                closeAllModals();
                navigate(`/consent-flow/review?uri=${encodeURIComponent(contractDetails.uri)}`);
                return;
            }
            const isGuardianApprovalRequired =
                data &&
                typeof data === 'object' &&
                'code' in data &&
                data.code === 'FORBIDDEN' &&
                /guardian|manager/i.test(message);
            presentToast(
                e instanceof AiPassportReauthenticationRequired
                    ? m['consentFlow.aiPassportReauthenticationRequired']()
                    : isGuardianApprovalRequired
                      ? m['consentFlow.guardianApprovalRequired']()
                      : m['error.generic'](),
                {
                    type: ToastTypeEnum.Error,
                    hasDismissButton: true,
                }
            );
            setStep(ConsentFlowStep.confirmation);
        }
    };

    const handleAccept = (
        terms: ConsentFlowTerms,
        shareDuration: { oneTimeShare: boolean; customDuration: string },
        pickedHcpDuration?: GrantDuration
    ) => {
        hcpDuration.current = pickedHcpDuration;
        return handleSubmit(async beforeSubmit => {
            const result = await consentToContract({
                terms,
                expiresAt: shareDuration.customDuration,
                oneTime: shareDuration.oneTimeShare,
                expectedRequestId,
                beforeSubmit,
            });
            await allowHcp();
            return result;
        });
    };

    /**
     * LC-2461: reconnecting issues a grant, so it runs the same parental-consent and
     * guardian gates as `handleSubmit`. The server refuses it without them too.
     */
    const handleContinue = async (pickedHcpDuration: GrantDuration) => {
        hcpDuration.current = pickedHcpDuration;
        const { prompted } = await gate();
        if (prompted) return;

        let granted = false;
        try {
            await guardedAction(async () => {
                setStep(ConsentFlowStep.connecting);
                try {
                    await allowHcp();
                } catch {
                    presentToast(m['hcp.error.allow'](), {
                        type: ToastTypeEnum.Error,
                        hasDismissButton: true,
                    });
                    setStep(ConsentFlowStep.confirmation);
                    return;
                }
                granted = true;
            });
        } catch {
            presentToast(m['error.generic'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
            setStep(ConsentFlowStep.confirmation);
            return;
        }
        if (!granted) return;
        successCallback?.();
        if (shouldCloseAllModals) closeAllModals();
    };

    const handleNextStep = async () => {
        if (step === ConsentFlowStep.getAnAdult) {
            try {
                await guardedAction(async () => {
                    // The onVerified callback advances only after a signed approval.
                });
            } catch {
                presentToast(m['error.generic'](), {
                    type: ToastTypeEnum.Error,
                    hasDismissButton: true,
                });
            }
        }
    };

    const stepToComponent = {
        [ConsentFlowStep.getAnAdult]: (
            <ConsentFlowGetAnAdultPrompt
                contractDetails={contractDetails}
                handleNextStep={handleNextStep}
                isPreview={isPreview}
                app={app}
            />
        ),
        [ConsentFlowStep.confirmation]: (
            <ConsentFlowConfirmation
                key={`${contractDetails?.uri}:${contractDetails?.audienceVersion}`}
                contractDetails={contractDetails}
                app={app}
                handleAccept={handleAccept}
                onContinue={
                    continueAfterConsent ? picked => void handleContinue(picked) : undefined
                }
                oauthClient={oauthClient}
                isPreview={isPreview}
                isPostConsent={isPostConsent || isPostConsentLocal}
                hcpConnectClient={
                    hcpConnect
                        ? namedHcpApp(hcpClient, contractDetails?.contract.hcp?.agents)
                        : undefined
                }
                hideProfileButton={hideProfileButton}
                insightsProfile={
                    typeof insightsProfile === 'string' ? _insightsProfile : insightsProfile
                }
                childInsightsProfile={
                    typeof childInsightsProfile === 'string'
                        ? _childInsightsProfile
                        : childInsightsProfile
                }
                isInlineInsightsRequest={isInlineInsightsRequest}
                aiInsightsRequestOptions={aiInsightsRequestOptions}
                onCloseCallback={onCloseCallback}
                onBackCallback={onBackCallback}
            />
        ),
        [ConsentFlowStep.connecting]: (
            <ConsentFlowConnecting
                contractDetails={contractDetails}
                app={app}
                tempHandleBack={() => {
                    setStep(ConsentFlowStep.confirmation);
                }}
            />
        ),
    };

    if (publicationRetryAvailable && step === ConsentFlowStep.confirmation) {
        return (
            <div
                role="alert"
                className="font-poppins p-6 bg-white rounded-[20px] space-y-v3-4 text-grayscale-900"
            >
                <p className="text-sm text-grayscale-600 leading-relaxed">
                    {m['consentFlow.retryPublication']()}
                </p>
                <button
                    className="py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm disabled:opacity-40"
                    disabled={consentingToContract}
                    onClick={() =>
                        void handleSubmit(
                            retrySmartResumePublication,
                            beforePublicationRetry ?? beforeSubmit
                        )
                    }
                >
                    {m['common.tryAgain']()}
                </button>
                <button
                    className="py-3 px-4 rounded-[20px] border border-grayscale-300 text-grayscale-700 font-medium text-sm"
                    onClick={closeModal}
                >
                    {m['common.cancel']()}
                </button>
            </div>
        );
    }

    // If this is an inline insights request, render the confirmation page
    // in a minimal view
    if (isInlineInsightsRequest) {
        return stepToComponent[step];
    }

    return (
        <div className="h-full w-full flex items-center justify-center overflow-y-auto">
            <div className="px-[30px] pt-[60px] pb-[120px] max-w-[420px] w-full">
                {stepToComponent[step]}
            </div>
        </div>
    );
};

export default FullScreenConsentFlow;
