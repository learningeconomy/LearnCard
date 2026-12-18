import React, { useState, useEffect, useRef } from 'react';

import queryString from 'query-string';

import { useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import useCurrentUser from 'learn-card-base/hooks/useGetCurrentUser';
import authStore from 'learn-card-base/stores/authStore';

import { AppCol, AppRow } from 'learn-card-base/ui/layout';
import FullScreenGameFlow from './GameFlow/FullScreenGameFlow';
import ConsentFlowCredFrontDoor from './ConsentFlowCredFrontDoor';

import {
    useWallet,
    UserProfilePicture,
    pushUtilities,
    useSQLiteStorage,
    useContract,
    redirectStore,
    ModalTypes,
    ToastTypeEnum,
    useToast,
    useModal,
} from 'learn-card-base';
import { useSignInAdapter } from 'learn-card-base';
import { getLoginRedirectUrl } from '../../config/bootstrapTenantConfig';
import { openPP, openToS } from '../../helpers/externalLinkHelpers';
import { m } from '../../paraglide/messages.js';
import { useAuthCoordinator } from '../../providers/AuthCoordinatorProvider';
import { useAuthSettled } from '../../providers/useAuthSettled';
import { useConsentedContracts } from 'learn-card-base/hooks/useConsentedContracts';
import { useBrandingConfig } from 'learn-card-base/config/TenantConfigProvider';
import ConsentFlowError from './ConsentFlowError';
import { resumeBuilderStore } from '../../stores/resumeBuilderStore';
import { useConsentAccountIdentity } from './useConsentAccountIdentity';

import { getConsentFlowDidAuthRedirect } from './issueConsentFlowDidAuth';
import useTheme from '../../theme/hooks/useTheme';
import {
    useAnalytics,
    AnalyticsEvents,
    ProfileBuildMethod,
    useProfileSnapshotCapture,
    ACCOUNT_CREATED_AT_KEY,
    SESSION_START_KEY,
} from '@analytics';
import { AppPage } from 'learn-card-base/ui/chrome';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';
import { AppSkeletonText } from 'learn-card-base/ui/feedback/AppSkeletonText';

enum Step {
    landing,
    credFrontDoor,
}

/**
 * Entry point for partner apps that send people to `/consent-flow` or `/consent-flow-login`.
 * Both routes behave the same: someone who has already consented is sent straight back to
 * `returnTo` (with their DID), and everyone else goes through the consent flow.
 */
const ExternalConsentFlowDoor: React.FC = () => {
    const currentUser = useCurrentUser();
    // The page renders before sign-in settles (routing/authGate): the contract shows right away,
    // while the actions, which differ for signed-in and signed-out visitors, wait for this.
    const authSettled = useAuthSettled();
    const account = useConsentAccountIdentity();
    const brandingConfig = useBrandingConfig();

    const { colors } = useTheme();
    const primaryColor = colors?.defaults?.primaryColor;

    const navigate = useNavigate();
    const location = useLocation();
    const adapter = useSignInAdapter();
    const queryClient = useQueryClient();
    const { initWallet } = useWallet();
    const { presentToast } = useToast();
    const { logout: coordinatorLogout } = useAuthCoordinator();
    const { clearDB } = useSQLiteStorage();
    const { track } = useAnalytics();
    const acceptedRef = useRef(false);
    const cancelFiredRef = useRef(false);
    const { capture, snapshotRef } = useProfileSnapshotCapture();
    const { newModal } = useModal({
        desktop: ModalTypes.FullScreen,
        mobile: ModalTypes.FullScreen,
    });

    // Warm up the consented contracts cache
    useConsentedContracts();

    const { challenge, domain, uri, returnTo, recipientToken } = queryString.parse(location.search);

    const { data: consentedContracts, isLoading: consentedContractLoading } =
        useConsentedContracts();
    // Only consent still in effect counts. Withdrawn or used-up consent means consenting again,
    // and needs_reconsent/suspended terms go through /consent-flow/review first (below).
    const consentedContract = consentedContracts?.find(
        c => c?.contract?.uri === uri && c?.status === 'live'
    );
    // Terms the person must review before the partner can use them again.
    const contractToReview = consentedContracts?.find(
        c =>
            c?.contract?.uri === uri &&
            (c?.status === 'needs_reconsent' || c?.status === 'suspended')
    );

    const [step, setStep] = useState(Step.landing);
    const [userClickedContinue, setUserClickedContinue] = useState(false);

    const {
        data: contractDetails,
        isPending,
        error,
    } = useContract(Array.isArray(uri) ? (uri[0] ?? '') : (uri ?? ''));

    useEffect(() => {
        const errorType = error?.shape?.data?.httpStatus;
        const isClientError = errorType === 400 || errorType === 404 || uri === '';
        const isServerError = errorType === 500;

        if (isClientError) {
            navigate('/launchpad');
            newModal(<ConsentFlowError errorType={uri === '' ? 400 : errorType} />);
        } else if (isServerError) {
            navigate('/launchpad');
            newModal(<ConsentFlowError errorType={errorType} uri={uri} />);
        }
    }, [error]);

    useEffect(() => {
        if (contractDetails) {
            track(AnalyticsEvents.CONSENT_FLOW_STARTED, {
                contractName: contractDetails.name,
            });
        }
    }, [contractDetails?.name]);

    useEffect(() => {
        return () => {
            if (contractDetails && !acceptedRef.current && !cancelFiredRef.current) {
                cancelFiredRef.current = true;
                track(AnalyticsEvents.CONSENT_FLOW_CANCELLED, {
                    contractName: contractDetails.name,
                    step_id: 'landing',
                });
            }
        };
    }, [contractDetails?.name]);

    // Handle navigation after user clicks Continue AND consent query completes
    useEffect(() => {
        if (!userClickedContinue || consentedContractLoading) return;

        const handleNavigation = async () => {
            const hasCredentialFrontDoor = contractDetails?.frontDoorBoostUri;

            // Changed or suspended terms: review first. The review sends them back to returnTo
            // once their consent is live again.
            if (contractToReview && typeof uri === 'string') {
                navigate(
                    `/consent-flow/review?${queryString.stringify({
                        uri,
                        returnTo,
                        challenge,
                        domain,
                    })}`
                );
                return;
            }

            // User already consented - redirect to returnTo with credentials. Without this,
            // they land on the post-consent screen, which has no way back to the partner app.
            if (returnTo && typeof returnTo === 'string' && consentedContract) {
                if (returnTo.startsWith('http://') || returnTo.startsWith('https://')) {
                    const wallet = await initWallet();
                    const ownerDid = consentedContract?.contract?.owner?.did;

                    if (!ownerDid || typeof uri !== 'string') {
                        throw new Error('Invalid consent request');
                    }

                    window.location.href = await getConsentFlowDidAuthRedirect({
                        challenge,
                        contractUri: uri,
                        domain,
                        ownerDid,
                        registeredRedirectUrl: consentedContract?.contract?.redirectUrl,
                        returnTo,
                        wallet,
                    });
                    return;
                }
            }

            // User has NOT consented - proceed to sync-data flow
            if (hasCredentialFrontDoor) {
                setStep(Step.credFrontDoor);
            } else {
                navigate(
                    `/consent-flow-sync-data?${queryString.stringify({
                        challenge,
                        domain,
                        recipientToken,
                        returnTo,
                        uri,
                    })}`
                );
            }
        };

        handleNavigation().catch((error: unknown) => {
            track(AnalyticsEvents.CONSENT_FLOW_FAILED, {
                contractName: contractDetails?.name,
                error_code:
                    (error as { code?: string })?.code ??
                    (error instanceof Error && error.name !== 'Error' ? error.name : 'unknown'),
            });
            presentToast('Unable to complete sign in. Please try again.', {
                type: ToastTypeEnum.Error,
            });
        });
    }, [
        userClickedContinue,
        consentedContractLoading,
        consentedContract,
        contractToReview,
        returnTo,
        contractDetails,
        uri,
        recipientToken,
        challenge,
        domain,
        presentToast,
        track,
        navigate,
    ]);

    // TODO duplicated from QRCodeUserCard, should turn into helper
    const handleLogout = async () => {
        const redirectUrl = getLoginRedirectUrl();

        setTimeout(async () => {
            const deviceToken = authStore?.get?.deviceToken();
            if (deviceToken) {
                await pushUtilities.revokePushToken(initWallet, deviceToken);
            }

            await adapter.signOut();

            resumeBuilderStore.set.resetStore();
            await coordinatorLogout();
            await queryClient.resetQueries();

            await clearDB();
        }, 1000);
    };

    const redirectToLogin = () => {
        const redirectPath = location.pathname + location.search;
        redirectStore.set.authRedirect(redirectPath);
        navigate(`/login?redirectTo=${redirectPath}`);
    };

    if (isPending) {
        return (
            <AppPage className="bg-emerald-700 p-[30px] flex items-center justify-center">
                <div className="w-full flex flex-col items-center justify-center min-h-[300px]">
                    <AppSpinner
                        name="crescent"
                        color="grayscale-900"
                        className="scale-[2] mb-8 mt-6"
                    />
                    <p className="font-poppins text-grayscale-900">{m['common.loading']()}</p>
                </div>
            </AppPage>
        );
    }

    const hasCredentialFrontDoor = contractDetails?.frontDoorBoostUri;
    const accountName = account.displayName || account.profileId;
    const accountImage = account.image;
    const accountLoading = account.isLoading;

    if (hasCredentialFrontDoor && step === Step.credFrontDoor) {
        return <ConsentFlowCredFrontDoor contractDetails={contractDetails} />;
    }

    if (contractDetails?.needsGuardianConsent && authSettled) {
        return <FullScreenGameFlow contractDetails={contractDetails} />;
    }

    return (
        <AppPage className="bg-emerald-700 p-[30px]">
            <div className="flex flex-col gap-[15px] items-center px-[40px] pb-[30px] pt-[40px] bg-white shadow-bottom rounded-[24px] m-auto max-w-[400px]">
                {isPending && !error ? (
                    <AppSkeletonText animated className="h-[60px] w-[60px] rounded-[10px]" />
                ) : (
                    <img
                        className="w-[60px] h-[60px] object-cover rounded-[10px]"
                        src={contractDetails?.image}
                        alt={`${contractDetails?.name}`}
                    />
                )}

                <div className="flex flex-col items-center font-poppins w-full gap-[2px]">
                    {isPending && !error ? (
                        <>
                            <AppSkeletonText animated className="h-[20px]" />
                            <AppSkeletonText animated className="h-[17px]" />
                        </>
                    ) : (
                        <>
                            <h1 className="text-grayscale-900 text-[20px] font-semibold leading-[160%] text-center">
                                {contractDetails?.name}
                            </h1>
                            <div className="text-grayscale-800 text-[17px] text-center">
                                {contractDetails?.subtitle}
                            </div>
                        </>
                    )}
                </div>

                {!authSettled && !error && (
                    <div
                        role="status"
                        aria-busy="true"
                        className="flex flex-col gap-[15px] items-center w-full"
                    >
                        <span className="sr-only">{m['common.loading']()}</span>
                        <AppSkeletonText animated className="h-[48px] w-full rounded-[40px]" />
                        <AppSkeletonText animated className="h-[17px] w-[60%]" />
                    </div>
                )}

                {authSettled && currentUser && !error && (
                    <div className="flex flex-col gap-[20px] items-center w-full">
                        <UserProfilePicture
                            user={{
                                displayName: accountName,
                                image: accountImage,
                            }}
                            customContainerClass="flex justify-center items-center h-[80px] w-[80px] rounded-full overflow-hidden border-white border-solid border-2 text-white font-medium text-4xl"
                            customImageClass="h-full w-full object-cover"
                        />
                        <button
                            type="button"
                            disabled={consentedContractLoading || accountLoading}
                            onClick={() => {
                                acceptedRef.current = true;
                                track(AnalyticsEvents.CONSENT_FLOW_ACCEPTED, {
                                    contractName: contractDetails?.name,
                                    alreadyConsented: !!consentedContract,
                                });

                                // LC-1853 (review #2): only fire PROFILE_ITEM_ADDED when
                                // (a) this is a NEW consent (alreadyConsented → skip; the
                                // user is just re-entering), AND (b) the contract has a
                                // `frontDoorBoostUri` indicating a credential will be
                                // delivered immediately as part of this acceptance.
                                // Without (b), any credentials that arrive later through
                                // data-source sync will be caught by
                                // useFinalizeInboxCredentials and attributed to
                                // ReceivedBoost — firing here would be a phantom item.
                                const isNewConsent = !consentedContract;
                                const hasFrontDoorBoost = !!contractDetails?.frontDoorBoostUri;
                                if (isNewConsent && hasFrontDoorBoost) {
                                    // Freeze the pre-mutation snapshot. The credential
                                    // delivery actually happens in CredFrontDoor (next
                                    // step) which is wired through the standard claim
                                    // pipeline; this event records the consent-flow
                                    // attribution at the moment the user accepts.
                                    capture();
                                    const now = Date.now();
                                    const sessionStart = Number(
                                        localStorage.getItem(SESSION_START_KEY) ?? now
                                    );
                                    const accountCreatedAt = Number(
                                        localStorage.getItem(ACCOUNT_CREATED_AT_KEY) ?? now
                                    );
                                    track(AnalyticsEvents.PROFILE_ITEM_ADDED, {
                                        method: ProfileBuildMethod.ConsentFlow,
                                        itemType: 'credential',
                                        itemCount: 1,
                                        totalItemsAfter: snapshotRef.current.credentialCount + 1,
                                        msSinceAccountCreated: now - accountCreatedAt,
                                        msSinceSessionStart: now - sessionStart,
                                    });
                                }

                                setUserClickedContinue(true);
                            }}
                            className={`bg-emerald-700 text-grayscale-50 text-[16px] font-semibold font-poppins normal w-full py-[12px] px-[10px] rounded-[40px] shadow-bottom ${
                                consentedContractLoading || accountLoading
                                    ? 'opacity-50 cursor-not-allowed'
                                    : ''
                            }`}
                        >
                            {accountLoading
                                ? 'Loading profile...'
                                : accountName
                                  ? `Continue as ${accountName}`
                                  : 'Continue'}
                        </button>
                        <div className="text-grayscale-900 text-[14px]">
                            Not you?{' '}
                            <button
                                type="button"
                                onClick={handleLogout}
                                className={`text-${primaryColor} font-semibold`}
                            >
                                Logout
                            </button>
                        </div>
                    </div>
                )}

                {authSettled && !currentUser && !error && (
                    <div className="flex flex-col gap-[15px] items-center w-full">
                        <button
                            type="button"
                            onClick={redirectToLogin}
                            className="bg-emerald-700 text-grayscale-50 text-[16px] font-semibold font-poppins normal w-full py-[12px] px-[10px] rounded-[40px] shadow-bottom"
                        >
                            Sign up for {brandingConfig?.name}
                        </button>
                        <div className="text-grayscale-900 text-[14px]">
                            Have an account?{' '}
                            <button
                                type="button"
                                onClick={redirectToLogin}
                                className={`text-${primaryColor} font-semibold`}
                            >
                                Login
                            </button>
                        </div>
                    </div>
                )}

                <div className="pt-[20px] border-solid border-t border-grayscale-200 w-full flex flex-col items-center gap-[10px]">
                    <span className="text-grayscale-900 text-[14px] font-montserrat normal font-bold tracking-[7px] uppercase">
                        {brandingConfig?.name}
                    </span>
                    <span className="text-grayscale-700 text-[14px]">
                        Universal Learning & Work Portfolio
                    </span>
                    <AppRow className="flex items-center justify-center">
                        <AppCol className="flex items-center justify-center">
                            <button
                                onClick={openPP}
                                className={`text-${primaryColor} font-semibold text-[12px]`}
                            >
                                {m['legal.privacyPolicy']()}
                            </button>
                            <span className="text-grayscale-600 font-bold text-[12px]">
                                &nbsp;•&nbsp;
                            </span>
                            <button
                                onClick={openToS}
                                className={`text-${primaryColor} font-semibold text-[12px]`}
                            >
                                {m['legal.termsOfService']()}
                            </button>
                        </AppCol>
                    </AppRow>
                </div>
            </div>
        </AppPage>
    );
};

export default ExternalConsentFlowDoor;
