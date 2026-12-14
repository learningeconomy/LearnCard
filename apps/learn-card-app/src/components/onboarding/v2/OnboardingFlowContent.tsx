import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { authUserStore, useSignInAdapter } from 'learn-card-base';
import { Check, Loader2, Edit2, ShieldCheck, User } from 'lucide-react';

import * as m from '../../../paraglide/messages.js';
import { useLocale } from '../../../i18n';
import { TransP } from '../../../i18n/TransP';

import {
    useModal,
    useWallet,
    useGetProfile,
    useGetCurrentLCNUser,
    useIsCurrentUserLCNUser,
    getNotificationsEndpoint,
    useUpdatePreferences,
    useSQLiteStorage,
    currentUserStore,
    ModalTypes,
    useDeviceTypeByWidth,
    UploadRes,
    useImageUpload,
    getLogger,
    Toggle,
    getSSSConfig,
    authStore,
    SocialLoginTypes,
    useFeatureConfig,
} from 'learn-card-base';
import useCurrentUser from 'learn-card-base/hooks/useGetCurrentUser';
import { getAuthToken } from 'learn-card-base/helpers/authHelpers';
import redirectStore from 'learn-card-base/stores/redirectStore';
import { calculateAge, isFutureDate } from 'learn-card-base/helpers/dateHelpers';
import { IMAGE_MIME_TYPES } from 'learn-card-base/filestack/constants/filestack';
import { useBrandingConfig } from 'learn-card-base/config/TenantConfigProvider';

import { useAppAuth } from '../../../providers/AuthCoordinatorProvider';
import { generateEd25519PrivateKey } from '@learncard/sss-key-manager';
import { getSigningLearnCard } from 'learn-card-base/helpers/walletHelpers';

import { LearnCardRolesEnum, LearnCardRoles } from '../onboarding.helpers';
import { getRoleTitle } from '../onboardingRoles/onboardingRolesI18n';
import { isEUCountry, requiresEUParentalConsent } from '../onboardingNetworkForm/helpers/gdpr';
import { getDefaultPrivacyPreferences, OnboardingPrivacyPreferences } from '../privacyPreferences';
import {
    ProfileIDStateValidator,
    isValidGuardianEmail,
} from '../onboardingNetworkForm/helpers/validators';
import { generateHandle, generateRandomSuffix } from './handleGenerator';
import { inferCountryCode } from './countryInference';
import { resolvePostOnboardingRedirect } from './postOnboardingRedirect';

import { RecoveryPinStep } from './RecoveryPinStep';
import { waitForEscrowEnrollment } from './waitForEscrowEnrollment';
import { decideOnboardingPinStep, shouldOfferProtectStep } from './requiredPinStep';
import { ProtectAccountStep } from './ProtectAccountStep';
import { markProtectStepOffered } from '../../recovery/protectStepFlag';
import {
    readRecoveryPinPromptFlag,
    writeRecoveryPinPromptFlag,
} from '../../recovery/recoveryPinPromptFlag';
import BirthdayPicker from './BirthdayPicker';
import CountrySelectorModal from '../onboardingNetworkForm/components/CountrySelectorModal';
import LocationIcon from '../../svgs/LocationIcon';
import UnderageModalContent from '../onboardingNetworkForm/components/UnderageModalContent';
import GuardianLinkedModal from '../GuardianLinkedModal';
import { Confetti } from '../../../pages/issue/components/Confetti';

import useLogout from '../../../hooks/useLogout';
import useAutoConsentLearnCardAi from '../../../hooks/useAutoConsentLearnCardAi';
import {
    useAnalytics,
    AnalyticsEvents,
    NEW_SIGNUP_FLAG_KEY,
    ONBOARDING_STARTED_AT_KEY,
    newFlowId,
    createFlowLifecycle,
    LAST_LOGIN_METHOD_KEY,
    getOrCreateSignupFlow,
    clearSignupFlow,
} from '@analytics';

import countries from '../../../constants/countries.json';
import {
    getClassLinkDisplayName,
    clearClassLinkDisplayName,
} from '../../../auth/classlink/classlinkDisplayName';
import {
    getClassLinkProfileDefaults,
    isClassLinkStudentSession,
} from '../../../auth/classlink/classlinkProfileDefaults';
import {
    TranscriptOnboardingStep,
    getOnboardingTranscriptEligibility,
} from './TranscriptOnboardingStep';
import { KeepAccountStep } from '../../classlink/KeepAccountStep';
import { markKeepAccountAskedThisSession } from '../../classlink/keepAccountSession';
import { useKeepAccountOffer } from '../../classlink/useKeepAccountOffer';
import { markTranscriptPromptOffered } from '../../../hooks/useTranscriptPrompt';
const COUNTRIES: Record<string, string> = countries as Record<string, string>;

const log = getLogger('onboarding-flow-v2');

/** Longest the step after the transcript waits for the "keep your account" answer. */
export const KEEP_ACCOUNT_DECISION_WAIT_MS = 2000;

type Step =
    | 'age-country'
    | 'profile'
    | 'pin'
    | 'protect'
    | 'transcript'
    | 'keepAccount'
    | 'checkingPin'
    | 'celebrate';

type OnboardingFlowProps = {
    onSuccess?: () => void;
};

const OnboardingFlow: React.FC<OnboardingFlowProps> = ({ onSuccess }) => {
    const adapter = useSignInAdapter();
    const authUser = authUserStore.use.currentUser();
    const { newModal, closeModal } = useModal();
    const {
        state: coordinatorState,
        setupNewKey,
        setEscrowPin,
        authProvider,
        capabilities,
        recoveryMethodCount,
        openRecoverySetup,
    } = useAppAuth();
    // Read when the PIN step is decided (after async waits), so through a ref.
    const recoveryInfoRef = useRef({
        recoverySupported: capabilities.recovery,
        recoveryMethodCount,
    });
    recoveryInfoRef.current = { recoverySupported: capabilities.recovery, recoveryMethodCount };
    // Async handlers must read the live coordinator state, not their render-time snapshot.
    const coordinatorStateRef = useRef(coordinatorState);
    coordinatorStateRef.current = coordinatorState;

    /**
     * The PIN is required at sign-up but fail-open: when escrow is not confirmed
     * available in time the step is skipped and the user is asked later (see
     * requiredPinStep.ts). Reads live coordinator state through the ref.
     */
    const decidePinStep = useCallback(
        (): Promise<boolean> =>
            decideOnboardingPinStep({
                waitForPinAvailable: () =>
                    waitForEscrowEnrollment(
                        () => {
                            const state = coordinatorStateRef.current;
                            return {
                                status: state.status,
                                escrowEnrollment:
                                    state.status === 'ready' ? state.escrowEnrollment : undefined,
                            };
                        },
                        { escrowEnabled: getSSSConfig().escrowEnclaveMode !== 'off' }
                    ),
                getSnapshot: () => {
                    const state = coordinatorStateRef.current;
                    return state.status === 'ready'
                        ? {
                              status: state.status,
                              did: state.did,
                              escrowPinEnabled: state.escrowPin?.enabled,
                          }
                        : { status: state.status };
                },
                readPromptFlag: readRecoveryPinPromptFlag,
            }),
        []
    );
    const { initWallet } = useWallet();
    const { track } = useAnalytics();
    const { mutateAsync: updatePreferences } = useUpdatePreferences();
    const { refetch } = useGetCurrentLCNUser();
    const { refetch: refetchIsCurrentUserLCNUser } = useIsCurrentUserLCNUser();
    const queryClient = useQueryClient();
    const { isDesktop } = useDeviceTypeByWidth();
    const locale = useLocale();
    const countryNames = new Intl.DisplayNames([locale], { type: 'region' });
    const { handleLogout } = useLogout();
    const { autoConsentLearnCardAi } = useAutoConsentLearnCardAi();
    const features = useFeatureConfig();
    const { updateCurrentUser } = useSQLiteStorage();

    const brandingConfig = useBrandingConfig();
    const brandName = brandingConfig?.name || 'LearnCard';
    const navigate = useNavigate();

    const currentUser = useCurrentUser();
    const authToken = getAuthToken();
    const loginType = authStore.use.typeOfLogin();
    const isAppleLogin = loginType === SocialLoginTypes.apple;
    // All ClassLink sign-ins use anonymous public identifiers, not only students.
    const isClassLinkLogin = loginType === SocialLoginTypes.classlink;

    const flowStartedAt = useRef(
        Number(localStorage.getItem(ONBOARDING_STARTED_AT_KEY) ?? Date.now())
    );
    const onboardingFlowIdRef = useRef(newFlowId());
    const onboardingStartedTrackedRef = useRef(false);
    const onboardingAbandonedTrackedRef = useRef(false);
    const onboardingCompletedRef = useRef(false);
    const currentStepRef = useRef<Step>('age-country');
    const stepStartedAtRef = useRef(Date.now());
    const completedStepIdsRef = useRef<
        Record<'age-country' | 'profile' | 'pin' | 'protect', boolean>
    >({
        'age-country': false,
        profile: false,
        pin: false,
        protect: false,
    });
    const getStepMetadata = useCallback((currentStep: Step) => {
        switch (currentStep) {
            case 'age-country':
                return { step_id: 'age-country', step_index: 1 } as const;
            case 'profile':
                return { step_id: 'profile', step_index: 2 } as const;
            case 'pin':
                return { step_id: 'pin', step_index: 3 } as const;
            case 'protect':
                return { step_id: 'protect', step_index: 3 } as const;
            case 'transcript':
                return { step_id: 'transcript', step_index: 3 } as const;
            case 'checkingPin':
            case 'keepAccount':
                return { step_id: 'keepAccount', step_index: 3 } as const;
            case 'celebrate':
                return { step_id: 'celebrate', step_index: 4 } as const;
        }
    }, []);

    const getStepDuration = useCallback(() => Date.now() - stepStartedAtRef.current, []);

    const trackOnboardingStepCompleted = useCallback(
        (stepId: 'age-country' | 'profile' | 'pin' | 'protect', stepIndex: number) => {
            if (completedStepIdsRef.current[stepId]) {
                return;
            }

            track(AnalyticsEvents.ONBOARDING_STEP_COMPLETED, {
                flow_id: onboardingFlowIdRef.current,
                step_id: stepId,
                step_index: stepIndex,
                duration_ms: getStepDuration(),
            });

            completedStepIdsRef.current[stepId] = true;
        },
        [getStepDuration, track]
    );

    const trackOnboardingAbandoned = useCallback(() => {
        if (onboardingCompletedRef.current || onboardingAbandonedTrackedRef.current) {
            return;
        }

        const { step_id, step_index } = getStepMetadata(currentStepRef.current);

        track(AnalyticsEvents.ONBOARDING_ABANDONED, {
            flow_id: onboardingFlowIdRef.current,
            step_id,
            step_index,
            duration_ms: getStepDuration(),
        });

        onboardingAbandonedTrackedRef.current = true;
    }, [getStepDuration, getStepMetadata, track]);

    const trackOnboardingAbandonedRef = useRef(trackOnboardingAbandoned);
    trackOnboardingAbandonedRef.current = trackOnboardingAbandoned;

    useEffect(() => {
        if (!onboardingStartedTrackedRef.current) {
            track(AnalyticsEvents.ONBOARDING_STARTED, {
                flow_id: onboardingFlowIdRef.current,
            });
            onboardingStartedTrackedRef.current = true;
        }

        if (!localStorage.getItem(ONBOARDING_STARTED_AT_KEY)) {
            localStorage.setItem(ONBOARDING_STARTED_AT_KEY, String(flowStartedAt.current));
        }
    }, [track]);

    useEffect(() => {
        redirectStore.set.isOnboardingOpen(true);
        return () => {
            trackOnboardingAbandonedRef.current();
            redirectStore.set.isOnboardingOpen(false);
        };
    }, []);

    const [step, setStep] = useState<Step>('age-country');
    // Order: transcript -> keep your account (the sign-in email) -> PIN -> celebrate. The
    // email comes first so the PIN's backup is sealed to it (and a placeholder account can
    // have one at all). The server decides whether to offer the keep-account step; ask
    // from the profile step on, so the answer is in by the time the transcript is done.
    const keepAccount = useKeepAccountOffer(
        step === 'profile' || step === 'transcript' || step === 'keepAccount' || step === 'pin'
    );
    const keepAccountRef = useRef(keepAccount);
    keepAccountRef.current = keepAccount;
    // Whether the transcript step was shown, and whether the transcript arrived in it.
    const transcriptOutcomeRef = useRef({ shown: false, arrived: false });
    // The keep-account step set the sign-in email (celebrate says so).
    const [keptAccountEmail, setKeptAccountEmail] = useState(false);

    /**
     * The PIN step when escrow allows it (see `decidePinStep`); otherwise "Protect your
     * account" for an account with no way back in (see `shouldOfferProtectStep`); then
     * celebrate.
     */
    const goToPinStep = useCallback(async (): Promise<void> => {
        if (await decidePinStep()) return setStep('pin');
        const state = coordinatorStateRef.current;
        const offerProtect = shouldOfferProtectStep({
            ...recoveryInfoRef.current,
            escrowEnrolled: state.status === 'ready' && state.escrowEnrollment === 'enrolled',
        });
        if (offerProtect && state.status === 'ready') markProtectStepOffered(state.did);
        setStep(offerProtect ? 'protect' : 'celebrate');
    }, [decidePinStep]);

    /**
     * After the transcript (or the profile): offer to keep the account when the server
     * asks for the personal email, then the PIN. A student whose transcript did not arrive
     * here (skipped, or still on its way) is asked later from the dashboard instead. Moves
     * on to the PIN if the answer is still loading after a short wait.
     */
    const goToKeepAccountOrPin = useCallback(async (): Promise<void> => {
        const transcript = transcriptOutcomeRef.current;
        if (!transcript.shown || transcript.arrived) {
            const deadline = Date.now() + KEEP_ACCOUNT_DECISION_WAIT_MS;
            while (keepAccountRef.current.pending && Date.now() < deadline) {
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            const { offer, step: keepAccountStep } = keepAccountRef.current;
            if (offer && keepAccountStep === 'email') {
                setStep('keepAccount');
                return;
            }
        }
        await goToPinStep();
    }, [goToPinStep]);

    // The user was just asked; the dashboard waits for a later session to ask again.
    useEffect(() => {
        if (step === 'celebrate') markKeepAccountAskedThisSession();
    }, [step]);
    const [isPreparingKey, setIsPreparingKey] = useState(false);
    const didPrepareNewKeyRef = useRef(false);
    const prepareNewKeyPromiseRef = useRef<Promise<boolean> | null>(null);
    const handleLockedRef = useRef(false);

    // Form State
    const [dob, setDob] = useState<string>('');
    const [country, setCountry] = useState<string>('');
    const [usMinorConsent, setUsMinorConsent] = useState(false);

    useEffect(() => {
        currentStepRef.current = step;
        stepStartedAtRef.current = Date.now();
    }, [step]);

    useEffect(() => {
        setCountry(prev => prev || inferCountryCode() || '');
    }, []);

    const [euParentalConsentRequested, setEuParentalConsentRequested] = useState(false);
    const [guardianEmail, setGuardianEmail] = useState('');
    const [guardianEmailTouched, setGuardianEmailTouched] = useState(false);
    const [guardianEmailFailed, setGuardianEmailFailed] = useState(false);

    const [name, setName] = useState(() =>
        isClassLinkLogin
            ? getClassLinkDisplayName()
            : adapter.getCurrentUser()?.displayName?.trim() || currentUser?.name || ''
    );
    const nameEditedRef = useRef(false);
    const [anonymousHandle] = useState(() => `learner-${generateRandomSuffix()}`);
    const [photo, setPhoto] = useState(currentUser?.profileImage ?? '');
    const [profileId, setProfileId] = useState('');
    const [isHandleManuallyEdited, setIsHandleManuallyEdited] = useState(false);
    const displayName = name.trim() || (isAppleLogin ? profileId : '');

    const [privacyPreferences, setPrivacyPreferences] =
        useState<OnboardingPrivacyPreferences | null>(null);
    // ClassLink students cannot turn these on; lca-api enforces the same rule.
    const [isSchoolLocked, setIsSchoolLocked] = useState(false);
    useEffect(() => {
        let cancelled = false;
        void isClassLinkStudentSession().then(locked => {
            if (!cancelled) setIsSchoolLocked(locked);
        });
        return () => {
            cancelled = true;
        };
    }, [authUser]);
    const [transcriptRequested, setTranscriptRequested] = useState(false);
    const [transcriptStateDisplayName, setTranscriptStateDisplayName] = useState('');
    const [role, setRole] = useState<LearnCardRolesEnum>(LearnCardRolesEnum.learner);

    const [error, setError] = useState<string | null>(null);
    const [isCreating, setIsCreating] = useState(false);
    const [guardianEmailFocused, setGuardianEmailFocused] = useState(false);

    // Handle Validation
    const [isLengthValid, setIsLengthValid] = useState(false);
    const [isFormatValid, setIsFormatValid] = useState(false);
    const [isUniqueValid, setIsUniqueValid] = useState(false);
    const [profileIdError, setProfileIdError] = useState<string>('');

    const { data: uniqueProfile, isFetching: uniqueProfileFetching } = useGetProfile(
        profileId || ''
    );

    useEffect(() => {
        if (handleLockedRef.current) return;
        if (uniqueProfileFetching) {
            setIsUniqueValid(false);
        } else if (profileId) {
            setIsUniqueValid(uniqueProfile === null);
        }
    }, [uniqueProfile, uniqueProfileFetching, profileId]);

    const validateProfileIdValue = (value: string) => {
        const lengthOk = value.length >= 3 && value.length <= 25;
        setIsLengthValid(lengthOk);
        const formatOk = /^[a-zA-Z0-9-]+$/.test(value);
        setIsFormatValid(formatOk);
    };

    useEffect(() => {
        if (profileId) {
            validateProfileIdValue(profileId);
        }
    }, [profileId]);

    useEffect(() => {
        if (handleLockedRef.current || isHandleManuallyEdited) return;
        if (isClassLinkLogin) {
            setProfileId(prev => (/^learner-[a-z0-9]{4}$/.test(prev) ? prev : anonymousHandle));
            return;
        }

        const trimmed = name.trim();
        if (!trimmed) {
            setProfileId(isAppleLogin ? anonymousHandle : '');
            return;
        }

        const timeout = window.setTimeout(() => {
            setProfileId(prev => {
                const next = generateHandle(trimmed);
                return next === prev ? prev : next;
            });
        }, 400);

        return () => window.clearTimeout(timeout);
    }, [name, isHandleManuallyEdited, isAppleLogin, isClassLinkLogin, anonymousHandle]);

    // Handle collision resolution
    useEffect(() => {
        if (
            !handleLockedRef.current &&
            !isHandleManuallyEdited &&
            profileId &&
            !uniqueProfileFetching &&
            uniqueProfile != null
        ) {
            setProfileId(prev => {
                const base = isClassLinkLogin ? 'learner' : prev.replace(/-[a-z0-9]{4}$/, '');
                return `${base.substring(0, 20)}-${generateRandomSuffix()}`;
            });
        }
    }, [uniqueProfile, uniqueProfileFetching, isHandleManuallyEdited, profileId, isClassLinkLogin]);

    // Auth enrichment can finish after this form mounts. Preserve intentional edits.
    useEffect(() => {
        const fbUser = adapter.getCurrentUser();
        if (!nameEditedRef.current) {
            setName(
                isClassLinkLogin
                    ? getClassLinkDisplayName()
                    : fbUser?.displayName?.trim() || currentUser?.name || ''
            );
        }
        if (fbUser?.photoUrl && !photo) setPhoto(fbUser.photoUrl);
    }, [authUser?.displayName, currentUser?.name, loginType, photo, adapter, isClassLinkLogin]);

    // Photo Upload
    const onUpload = (data: UploadRes) => {
        setPhoto(data?.url);
    };

    const { handleFileSelect: handleImageSelect, isLoading: imageUploadLoading } = useImageUpload({
        fileType: IMAGE_MIME_TYPES,
        onUpload: (_url, _file, data) => onUpload(data),
    });

    // Key Preparation
    const deriveDidFromPrivateKey = useCallback(async (privateKey: string): Promise<string> => {
        const lc = await getSigningLearnCard(privateKey);
        return lc?.id.did() || '';
    }, []);

    const prepareNewUserKey = useCallback(async (): Promise<boolean> => {
        if (didPrepareNewKeyRef.current || coordinatorState.status === 'ready') {
            return true;
        }

        if (coordinatorState.status !== 'needs_setup') {
            if (currentUser?.privateKey) return true;
            setError(m['onboarding.v2.signInAgain']());
            return false;
        }

        if (prepareNewKeyPromiseRef.current) {
            return prepareNewKeyPromiseRef.current;
        }

        const preparePromise = (async (): Promise<boolean> => {
            setIsPreparingKey(true);
            try {
                const privateKey = await generateEd25519PrivateKey();
                const did = await deriveDidFromPrivateKey(privateKey);
                if (!did) throw new Error('Failed to derive account identity');
                await setupNewKey(privateKey, did);
                didPrepareNewKeyRef.current = true;
                return true;
            } catch (e) {
                setError(m['onboarding.v2.tryAgain']());
                return false;
            } finally {
                setIsPreparingKey(false);
                prepareNewKeyPromiseRef.current = null;
            }
        })();

        prepareNewKeyPromiseRef.current = preparePromise;
        return preparePromise;
    }, [coordinatorState.status, currentUser?.privateKey, deriveDidFromPrivateKey, setupNewKey]);

    // Screen 1 Logic
    const age = useMemo(() => {
        if (!dob) return null;
        const parsedAge = calculateAge(dob);
        return Number.isNaN(parsedAge) ? null : parsedAge;
    }, [dob]);

    const isUnder13 = age !== null && age < 13;
    const isTeen = age !== null && age >= 13 && age <= 17;
    const inEU = country ? isEUCountry(country) : false;
    const needsEUConsent = isTeen && inEU && requiresEUParentalConsent(country, age);
    const needsUSConsent = isTeen && !inEU;

    const canContinueScreen1 = useMemo(() => {
        if (!dob || !country) return false;
        if (age === null) return false;
        if (age < 13) return true;
        if (needsEUConsent && !isValidGuardianEmail(guardianEmail)) return false;
        if (needsUSConsent && !usMinorConsent) return false;
        return true;
    }, [dob, country, age, needsEUConsent, guardianEmail, needsUSConsent, usMinorConsent]);

    const showGuardianEmailError =
        needsEUConsent &&
        guardianEmailTouched &&
        !guardianEmailFocused &&
        guardianEmail.trim() !== '' &&
        !isValidGuardianEmail(guardianEmail);

    const handleScreen1Continue = async () => {
        setError(null);
        if (isFutureDate(dob)) {
            setError(m['onboarding.v2.dobFuture']());
            return;
        }
        if (age !== null && age < 13) {
            const familyInviteUrl = `${
                window.location.origin
            }/login?redirectTo=${encodeURIComponent('/families?createFamily=true')}`;
            newModal(
                <UnderageModalContent
                    onBack={closeModal}
                    onAdult={() => {
                        closeModal();
                        handleLogout({
                            overrideRedirectUrl:
                                '/login?redirectTo=%2Ffamilies%3FcreateFamily%3Dtrue',
                        });
                    }}
                    isLoggingOut={false}
                    schoolCodes={[]}
                    onBypass={async () => {
                        closeModal();
                        if (await prepareNewUserKey()) {
                            setPrivacyPreferences(getDefaultPrivacyPreferences(dob, country));
                            trackOnboardingStepCompleted('age-country', 1);
                            setStep('profile');
                        }
                    }}
                    familyInviteUrl={familyInviteUrl}
                />,
                {
                    sectionClassName:
                        'bg-transparent! border-none! shadow-none! rounded-none! p-[20px] mx-auto!',
                },
                { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
            );
            return;
        }

        if (needsEUConsent) {
            setEuParentalConsentRequested(true);
        }

        if (await prepareNewUserKey()) {
            setPrivacyPreferences(getDefaultPrivacyPreferences(dob, country));
            trackOnboardingStepCompleted('age-country', 1);
            setStep('profile');
        }
    };

    // Screen 2 Logic
    const handleCreateProfile = async () => {
        if (!isAppleLogin && !name.trim()) return;

        const parsedData = ProfileIDStateValidator.safeParse({ profileId });
        if (!parsedData.success) {
            setProfileIdError(
                parsedData.error.flatten().fieldErrors.profileId?.[0] ||
                    m['onboarding.v2.invalidUserId']()
            );
            return;
        }

        if (!isLengthValid || !isFormatValid || !isUniqueValid || uniqueProfileFetching) {
            return;
        }

        setError(null);
        setIsCreating(true);

        const {
            flowId: signupFlowId,
            startedAtMs: signupStartedAtMs,
            isNew,
        } = getOrCreateSignupFlow();
        const signupMethod = localStorage.getItem(LAST_LOGIN_METHOD_KEY) ?? undefined;
        const signupLifecycle = createFlowLifecycle(signupFlowId);

        if (isNew) {
            track(AnalyticsEvents.SIGNUP_STARTED, {
                flow_id: signupFlowId,
                method: signupMethod,
                entry_point: 'onboarding_retry',
            });
        }

        try {
            const wallet = await initWallet();

            let fbAuthToken: string | undefined;
            try {
                fbAuthToken = await authProvider?.getIdToken(false);
            } catch (e) {
                log.warn('Could not get Firebase ID token (non-fatal):', e);
            }

            const didWeb = await wallet.invoke.createProfile({
                profileId,
                displayName,
                shortBio: '',
                bio: '',
                image: photo,
                notificationsWebhook: getNotificationsEndpoint(),
                ...(await getClassLinkProfileDefaults()),
                role,
                dob,
                country,
                ...(euParentalConsentRequested ? { approved: false } : {}),
                authToken: fbAuthToken,
            });

            if (didWeb) {
                localStorage.setItem(NEW_SIGNUP_FLAG_KEY, '1');

                if (signupLifecycle.terminate()) {
                    track(AnalyticsEvents.SIGNUP_COMPLETED, {
                        flow_id: signupFlowId,
                        method: signupMethod,
                        duration_ms: Date.now() - signupStartedAtMs,
                    });
                    clearSignupFlow();
                }

                onboardingCompletedRef.current = true;
                clearClassLinkDisplayName();

                if (euParentalConsentRequested && guardianEmail) {
                    try {
                        await wallet.invoke.sendGuardianApprovalEmail({
                            guardianEmail: guardianEmail.trim(),
                        });
                        setGuardianEmailFailed(false);
                    } catch (err) {
                        log.error('Failed to send guardian approval email:', err);
                        setGuardianEmailFailed(true);
                    }
                }

                const chosenPrivacyPreferences =
                    privacyPreferences ?? getDefaultPrivacyPreferences(dob, country);
                const selectedPrivacyPreferences = isSchoolLocked
                    ? {
                          ...chosenPrivacyPreferences,
                          aiEnabled: false,
                          analyticsEnabled: false,
                          bugReportsEnabled: false,
                          isMinor: true,
                      }
                    : chosenPrivacyPreferences;
                const aiEnabled = selectedPrivacyPreferences.isMinor
                    ? false
                    : selectedPrivacyPreferences.aiEnabled;
                let preferencesInitialized = false;

                const preferencesToSave = {
                    ...selectedPrivacyPreferences,
                    aiEnabled,
                    aiAutoDisabled: selectedPrivacyPreferences.isMinor,
                    analyticsAutoDisabled: false,
                };
                await updatePreferences(preferencesToSave)
                    .catch(async (error: unknown) => {
                        const code = (error as { data?: { code?: string } } | null)?.data?.code;
                        if (code !== 'SERVICE_UNAVAILABLE') throw error;
                        // Unknown age authority rejects the entire analytics opt-in write.
                        // Preserve explicit AI/bug-report choices without granting analytics.
                        const { analyticsEnabled: _analyticsEnabled, ...ordinaryPreferences } =
                            preferencesToSave;
                        return updatePreferences(ordinaryPreferences);
                    })
                    .then(() => {
                        preferencesInitialized = true;
                    })
                    .catch(err => log.error('Failed to persist privacy preferences:', err));

                track(AnalyticsEvents.ONBOARDING_COMPLETED, {
                    role,
                    country,
                    msSinceMethodStarted: Date.now() - flowStartedAt.current,
                });

                localStorage.removeItem(ONBOARDING_STARTED_AT_KEY);

                let claimedChildren: Awaited<
                    ReturnType<NonNullable<typeof wallet.invoke.claimPendingGuardianLinks>>
                > = [];
                try {
                    claimedChildren = (await wallet.invoke.claimPendingGuardianLinks?.()) ?? [];
                } catch (err) {
                    log.error('claimPendingGuardianLinks failed:', err);
                }

                if (authToken !== 'dummy') {
                    try {
                        const fbUser = adapter.getCurrentUser();
                        if (fbUser) {
                            await adapter.updateProfile?.({
                                ...(!isClassLinkLogin ? { displayName } : {}),
                                photoUrl: photo,
                            });
                        }
                    } catch (e) {
                        log.error('Firebase updateProfile error:', e);
                    }
                }

                if (currentUser?.privateKey) {
                    // Local cache only: the profile already exists, so a failed write
                    // must not fail sign-up (a retry would hit "Account already exists").
                    try {
                        await updateCurrentUser(currentUser.uid, {
                            name: displayName,
                            profileImage: photo,
                        });
                    } catch (e) {
                        log.error('Local user cache update failed:', e);
                    }
                    currentUserStore.set.currentUser({
                        ...currentUser,
                        name: displayName,
                        profileImage: photo,
                    });
                }

                handleLockedRef.current = true;
                await refetchIsCurrentUserLCNUser();
                await wallet.invoke.resetLCAClient();
                await queryClient.resetQueries();
                await refetch();

                window.setTimeout(async () => {
                    try {
                        await autoConsentLearnCardAi({
                            enabled: aiEnabled && preferencesInitialized,
                            userOverrides: { name: displayName, profileImage: photo },
                        });
                    } catch (err) {
                        log.error('Failed to auto-consent LearnCard AI:', err);
                    }
                }, 0);

                if (claimedChildren.length > 0) {
                    newModal(
                        <GuardianLinkedModal onDismiss={closeModal}>
                            {claimedChildren}
                        </GuardianLinkedModal>,
                        { sectionClassName: 'max-w-[400px]!' },
                        { desktop: ModalTypes.Center, mobile: ModalTypes.Center }
                    );
                }

                trackOnboardingStepCompleted('profile', 2);

                // ClassLink students on tenants with the transcript feature are offered
                // their transcript first; the PIN decision then happens after that step.
                const transcriptEligibility = await getOnboardingTranscriptEligibility(
                    wallet,
                    Boolean(features.classlinkTranscriptOptIn)
                );
                if (transcriptEligibility.eligible) {
                    setTranscriptStateDisplayName(transcriptEligibility.stateDisplayName);
                    track(AnalyticsEvents.TRANSCRIPT_ONBOARDING_SHOWN, {});
                    transcriptOutcomeRef.current = { shown: true, arrived: false };
                    setStep('transcript');
                } else {
                    await goToKeepAccountOrPin();
                }
            }
        } catch (err: unknown) {
            const errorDetails =
                typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
            if (signupLifecycle.terminate()) {
                const errorCode = errorDetails.code || errorDetails.name;
                track(AnalyticsEvents.SIGNUP_FAILED, {
                    flow_id: signupFlowId,
                    method: signupMethod,
                    step_id: 'profile_creation',
                    error_code: typeof errorCode === 'string' ? errorCode : undefined,
                    duration_ms: Date.now() - signupStartedAtMs,
                });
                clearSignupFlow();
            }

            log.error('createProfile::error', err);
            setError(
                typeof errorDetails.message === 'string'
                    ? errorDetails.message
                    : m['onboarding.profile.error.createFailed']()
            );
        } finally {
            setIsCreating(false);
        }
    };

    // Screen 3 Logic
    const handleExplore = async () => {
        closeModal();

        if (onSuccess) {
            await onSuccess();
            return;
        }

        // Resume a preserved claim/destination only after the profile was
        // successfully created (this runs from the celebrate step). Clearing
        // it here — never earlier — keeps it safe across signup and retries.
        const pendingRedirect = resolvePostOnboardingRedirect(redirectStore.get.lcnRedirect());
        if (pendingRedirect) {
            redirectStore.set.lcnRedirect(null);
            navigate(pendingRedirect);
            return;
        }

        navigate('/dashboard');
    };

    const handleRoleSelect = async (selectedRole: LearnCardRolesEnum) => {
        setRole(selectedRole);
        try {
            const wallet = await initWallet();
            const updated = await wallet?.invoke?.updateProfile({ role: selectedRole });
            if (updated) {
                await queryClient.invalidateQueries({ queryKey: ['getProfile'] });
            }
        } catch (e) {
            log.error('Failed to update role:', e);
        }
    };

    const renderProgress = (currentStep: number) => (
        <div className="flex items-center justify-center gap-2 mb-8">
            <div
                className={`h-1.5 rounded-full transition-all duration-300 ${
                    currentStep === 1 ? 'w-6 bg-grayscale-900' : 'w-1.5 bg-grayscale-300'
                }`}
            />
            <div
                className={`h-1.5 rounded-full transition-all duration-300 ${
                    currentStep === 2 ? 'w-6 bg-grayscale-900' : 'w-1.5 bg-grayscale-300'
                }`}
            />
        </div>
    );

    return (
        <div className="w-full h-full bg-white flex flex-col overflow-y-auto relative font-poppins">
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
                <div
                    className="absolute inset-0 opacity-[0.14] transition-colors duration-700 ease-in-out"
                    style={{
                        background: `radial-gradient(120% 60% at 50% 0%, ${
                            step === 'celebrate' ? '#3B82F6' : '#10B981'
                        } 0%, transparent 60%)`,
                    }}
                />
            </div>

            {step === 'age-country' && (
                <div className="relative z-10 w-full h-full flex flex-col">
                    <div className="flex-1 flex flex-col justify-start desktop:justify-center items-center px-4 pt-[calc(var(--ion-safe-area-top,0px)+1rem)] pb-8">
                        <div className="w-full max-w-[420px] animate-fade-in-up">
                            {renderProgress(1)}

                            <div className="text-center mb-8">
                                <div className="w-16 h-16 mx-auto mb-4 bg-emerald-50 rounded-full flex items-center justify-center shadow-xs border border-emerald-100/50">
                                    <ShieldCheck
                                        className="w-8 h-8 text-emerald-600"
                                        strokeWidth={1.5}
                                    />
                                </div>
                                <h1 className="text-2xl font-semibold text-grayscale-900 mb-2">
                                    {m['onboarding.v2.welcomeTitle']()}
                                </h1>
                                <p className="text-sm text-grayscale-600 leading-relaxed">
                                    {m['onboarding.v2.welcomeSubtitle']({ brand: brandName })}
                                </p>
                            </div>

                            {error && (
                                <div
                                    role="alert"
                                    className="mb-6 p-3 bg-red-50/80 backdrop-blur-xs border border-red-100 rounded-2xl shadow-xs"
                                >
                                    <span className="text-sm text-red-700 leading-relaxed">
                                        {error}
                                    </span>
                                </div>
                            )}

                            <div className="space-y-v3-4">
                                <div>
                                    <p className="block text-xs font-medium text-grayscale-700 mb-1.5">
                                        {m['onboarding.profile.dateOfBirth']()}
                                    </p>
                                    <BirthdayPicker
                                        value={dob}
                                        onChange={setDob}
                                        className="w-full"
                                    />
                                </div>

                                <div>
                                    <span
                                        id="onboarding-country-label"
                                        className="block text-xs font-medium text-grayscale-700 mb-1.5"
                                    >
                                        {m['onboarding.v2.country']()}
                                    </span>
                                    <button
                                        aria-labelledby="onboarding-country-label onboarding-country-value"
                                        className="w-full flex items-center justify-between bg-white/80 backdrop-blur-xs text-grayscale-900 rounded-2xl font-medium px-4 py-4 text-sm border border-grayscale-200/60 shadow-xs motion-safe:hover:-translate-y-0.5 active:scale-[0.98] transition-all"
                                        onClick={() => {
                                            newModal(
                                                <CountrySelectorModal
                                                    selected={country}
                                                    onSelect={code => {
                                                        setCountry(code);
                                                        closeModal();
                                                    }}
                                                />,
                                                {
                                                    sectionClassName:
                                                        'bg-transparent! border-none! shadow-none! rounded-none!',
                                                },
                                                {
                                                    desktop: ModalTypes.Cancel,
                                                    mobile: ModalTypes.Cancel,
                                                }
                                            );
                                        }}
                                        type="button"
                                    >
                                        <span id="onboarding-country-value">
                                            {country
                                                ? (countryNames.of(country) ??
                                                  COUNTRIES[country] ??
                                                  country)
                                                : m['onboarding.v2.selectCountry']()}
                                        </span>
                                        <LocationIcon
                                            aria-hidden="true"
                                            className="w-6 h-6 text-grayscale-500"
                                        />
                                    </button>
                                </div>

                                {isUnder13 && (
                                    <div className="mt-4 p-4 bg-white/80 backdrop-blur-xs border border-grayscale-200/60 rounded-2xl space-y-v3-2 animate-fade-in-up shadow-xs">
                                        <h2 className="text-sm font-semibold text-grayscale-900">
                                            {m['onboarding.v2.under13Title']()}
                                        </h2>
                                        <p className="text-xs text-grayscale-600 leading-relaxed">
                                            {m['onboarding.v2.under13Desc']()}
                                        </p>
                                    </div>
                                )}

                                {needsUSConsent && (
                                    <div className="mt-4 p-4 bg-white/80 backdrop-blur-xs border border-grayscale-200/60 rounded-2xl space-y-v3-3 animate-fade-in-up shadow-xs">
                                        <h2 className="text-sm font-semibold text-grayscale-900">
                                            {m['onboarding.v2.usNoticeTitle']()}
                                        </h2>
                                        <p className="text-xs text-grayscale-600 leading-relaxed">
                                            {m['onboarding.v2.usNoticeDesc']()}
                                        </p>
                                        <label className="flex items-start gap-3 cursor-pointer mt-2 group">
                                            <input
                                                type="checkbox"
                                                checked={usMinorConsent}
                                                onChange={e => setUsMinorConsent(e.target.checked)}
                                                className="mt-0.5 w-4 h-4 rounded-sm border-grayscale-300 text-emerald-600 focus-visible:ring-emerald-500 transition-colors"
                                            />
                                            <span className="text-xs font-medium text-grayscale-700 group-hover:text-grayscale-900 transition-colors">
                                                {m['onboarding.v2.usConsentCheck']()}
                                            </span>
                                        </label>
                                    </div>
                                )}

                                {needsEUConsent && (
                                    <div className="mt-4 p-4 bg-white/80 backdrop-blur-xs border border-grayscale-200/60 rounded-2xl space-y-v3-3 animate-fade-in-up shadow-xs">
                                        <h2 className="text-sm font-semibold text-grayscale-900">
                                            {m['onboarding.consent.eu.heading']()}
                                        </h2>
                                        <p className="text-xs text-grayscale-600 leading-relaxed">
                                            {m['onboarding.v2.euConsentDesc']()}
                                        </p>
                                        <div>
                                            <label
                                                htmlFor="onboarding-guardian-email"
                                                className="block text-xs font-medium text-grayscale-700 mb-1.5"
                                            >
                                                {m['onboarding.v2.guardianEmail']()}
                                            </label>
                                            <input
                                                id="onboarding-guardian-email"
                                                type="email"
                                                autoComplete="email"
                                                value={guardianEmail}
                                                onChange={e => {
                                                    const next = e.target.value;
                                                    setGuardianEmail(next);
                                                    if (!next.trim() || isValidGuardianEmail(next))
                                                        setGuardianEmailTouched(false);
                                                }}
                                                onFocus={() => setGuardianEmailFocused(true)}
                                                onBlur={() => {
                                                    setGuardianEmailFocused(false);
                                                    setGuardianEmailTouched(true);
                                                }}
                                                aria-invalid={showGuardianEmailError}
                                                aria-describedby={
                                                    showGuardianEmailError
                                                        ? 'onboarding-guardian-email-error'
                                                        : undefined
                                                }
                                                placeholder={m['onboarding.v2.guardianEmailHint']()}
                                                className={`w-full py-3 px-4 border rounded-xl text-sm text-grayscale-900 placeholder:text-grayscale-400 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:border-transparent bg-white/50 transition-all ${
                                                    showGuardianEmailError
                                                        ? 'border-red-300'
                                                        : 'border-grayscale-200/60'
                                                }`}
                                            />
                                            {showGuardianEmailError && (
                                                <p
                                                    id="onboarding-guardian-email-error"
                                                    role="alert"
                                                    className="mt-1.5 text-xs text-red-600"
                                                >
                                                    {m[
                                                        'onboarding.consent.eu.error.invalidEmail'
                                                    ]()}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="w-full bg-white/70 backdrop-blur-xl border-t border-grayscale-200/60 px-4 pt-4 pb-[calc(var(--ion-safe-area-bottom,0px)+1.5rem)]">
                        <div className="max-w-[420px] mx-auto">
                            <button
                                type="button"
                                aria-busy={isPreparingKey}
                                aria-label={m['onboarding.v2.continue']()}
                                onClick={handleScreen1Continue}
                                disabled={isPreparingKey || !canContinueScreen1}
                                className="w-full py-3.5 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-base hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-md active:scale-[0.98]"
                            >
                                {isPreparingKey ? (
                                    <Loader2 className="w-5 h-5 animate-spin" />
                                ) : (
                                    m['onboarding.v2.continue']()
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {step === 'profile' && (
                <div className="relative z-10 w-full h-full flex flex-col">
                    <div className="flex-1 flex flex-col items-center desktop:justify-center px-4 pt-[calc(var(--ion-safe-area-top,0px)+2rem)] pb-8 overflow-y-auto">
                        <div className="w-full max-w-[420px] desktop:max-w-[900px] animate-fade-in-up">
                            {renderProgress(2)}

                            <div className="text-center mb-8">
                                <h1 className="text-2xl font-semibold text-grayscale-900 mb-2">
                                    {m['onboarding.v2.makeItYours']()}
                                </h1>
                                <p className="text-sm text-grayscale-600">
                                    {m['onboarding.v2.makeItYoursDesc']()}
                                </p>
                            </div>

                            {error && (
                                <div
                                    role="alert"
                                    className="mb-6 p-3 bg-red-50/80 backdrop-blur-xs border border-red-100 rounded-2xl shadow-xs"
                                >
                                    <span className="text-sm text-red-700 leading-relaxed">
                                        {error}
                                    </span>
                                </div>
                            )}

                            <div className="flex flex-col desktop:grid desktop:grid-cols-2 desktop:gap-10 desktop:items-center items-center space-y-v3-5 desktop:space-y-v3-0">
                                {/* LEFT COLUMN: Hero Card Preview */}
                                <div className="w-full flex justify-center">
                                    <div className="w-full max-w-[320px] bg-white/90 backdrop-blur-md rounded-3xl shadow-xl border border-white/60 p-6 pt-8 flex flex-col items-center gap-3 relative overflow-hidden group transition-all duration-300 hover:shadow-2xl">
                                        <div className="absolute inset-0 bg-linear-to-br/srgb from-emerald-400/15 via-emerald-50/5 to-transparent pointer-events-none" />
                                        <div className="relative">
                                            <div className="relative flex justify-center items-center h-24 w-24 rounded-full overflow-hidden border-4 border-white shadow-md bg-grayscale-100 transition-transform duration-300 group-hover:scale-105">
                                                {photo ? (
                                                    <img
                                                        src={photo}
                                                        alt=""
                                                        className="w-full h-full object-cover rounded-full"
                                                        referrerPolicy="no-referrer"
                                                    />
                                                ) : (
                                                    <div className="w-full h-full flex items-center justify-center bg-linear-to-br/srgb from-emerald-400 to-emerald-600 text-white font-semibold text-3xl">
                                                        {(
                                                            name?.trim()?.[0] ||
                                                            profileId?.trim()?.[0] ||
                                                            ''
                                                        ).toUpperCase() || (
                                                            <User
                                                                className="w-1/2 h-1/2 opacity-90"
                                                                strokeWidth={1.75}
                                                            />
                                                        )}
                                                    </div>
                                                )}
                                                {imageUploadLoading && (
                                                    <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                                                        <Loader2 className="w-6 h-6 text-white animate-spin" />
                                                    </div>
                                                )}
                                            </div>
                                            <button
                                                type="button"
                                                aria-label={m['boost.cms.media.changePhoto']()}
                                                onClick={handleImageSelect}
                                                className="absolute bottom-0 right-0 w-8 h-8 bg-white rounded-full shadow-md flex items-center justify-center border border-grayscale-200 text-grayscale-700 hover:bg-grayscale-50 transition-colors active:scale-95"
                                            >
                                                <Edit2 className="w-4 h-4" />
                                            </button>
                                        </div>
                                        <div className="text-center relative z-10 w-full">
                                            <h2 className="text-xl font-semibold text-grayscale-900 truncate px-2">
                                                {displayName || m['onboarding.v2.yourName']()}
                                            </h2>
                                            <p className="text-sm text-grayscale-600 font-medium truncate px-2">
                                                @{profileId || m['onboarding.v2.username']()}
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                {/* RIGHT COLUMN: Profile Card + Privacy Card */}
                                <div className="w-full flex flex-col space-y-v3-5">
                                    <div className="w-full bg-white/80 backdrop-blur-xs border border-grayscale-200/60 rounded-3xl shadow-xs p-5 space-y-v3-4">
                                        <div>
                                            <label
                                                htmlFor="onboarding-full-name"
                                                className="block text-xs font-medium text-grayscale-700 mb-1.5"
                                            >
                                                {isAppleLogin
                                                    ? m['onboarding.profile.fullNameOptional']()
                                                    : m['onboarding.profile.fullName']()}
                                            </label>
                                            <input
                                                id="onboarding-full-name"
                                                type="text"
                                                value={name}
                                                onChange={e => {
                                                    nameEditedRef.current = true;
                                                    setName(e.target.value);
                                                }}
                                                required={!isAppleLogin}
                                                autoComplete="name"
                                                placeholder={m['onboarding.v2.yourName']()}
                                                className="w-full py-3 px-4 border border-grayscale-200/60 rounded-xl text-sm text-grayscale-900 placeholder:text-grayscale-400 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:border-transparent bg-white/50 transition-all"
                                            />
                                            {isClassLinkLogin && (
                                                <p className="mt-1.5 text-xs text-grayscale-600">
                                                    {m['onboarding.profile.classlinkNameHint']()}
                                                </p>
                                            )}
                                        </div>

                                        <div>
                                            <label
                                                htmlFor="onboarding-profile-id"
                                                className="block text-xs font-medium text-grayscale-700 mb-1.5"
                                            >
                                                {m['onboarding.v2.publicHandle']()}
                                            </label>
                                            <div
                                                className={`flex items-center w-full border rounded-xl bg-white/50 focus-within:ring-2 focus-within:ring-emerald-500 focus-within:border-transparent transition-all ${
                                                    profileIdError
                                                        ? 'border-red-300'
                                                        : 'border-grayscale-200/60'
                                                }`}
                                            >
                                                <span className="pl-4 text-grayscale-600 font-medium">
                                                    @
                                                </span>
                                                <input
                                                    id="onboarding-profile-id"
                                                    aria-invalid={Boolean(
                                                        profileIdError ||
                                                        (profileId &&
                                                            (!isLengthValid ||
                                                                !isFormatValid ||
                                                                (!uniqueProfileFetching &&
                                                                    !isUniqueValid)))
                                                    )}
                                                    aria-describedby={
                                                        profileIdError
                                                            ? 'onboarding-profile-id-error'
                                                            : 'onboarding-profile-id-hint'
                                                    }
                                                    type="text"
                                                    value={profileId}
                                                    readOnly={isClassLinkLogin}
                                                    onChange={e => {
                                                        if (isClassLinkLogin) return;
                                                        setIsHandleManuallyEdited(true);
                                                        setProfileId(e.target.value);
                                                        setProfileIdError('');
                                                    }}
                                                    placeholder={m['onboarding.v2.username']()}
                                                    className="block w-full min-w-0 box-border py-3 px-2 text-sm text-grayscale-900 placeholder:text-grayscale-400 focus:outline-hidden bg-transparent"
                                                />
                                                <div className="pr-4 flex items-center">
                                                    {uniqueProfileFetching && (
                                                        <Loader2 className="w-4 h-4 text-grayscale-400 animate-spin" />
                                                    )}
                                                    {!uniqueProfileFetching &&
                                                        isUniqueValid &&
                                                        isLengthValid &&
                                                        isFormatValid && (
                                                            <Check className="w-4 h-4 text-emerald-500" />
                                                        )}
                                                </div>
                                            </div>
                                            {profileIdError && (
                                                <p
                                                    id="onboarding-profile-id-error"
                                                    role="alert"
                                                    className="mt-1.5 text-xs text-red-600"
                                                >
                                                    {profileIdError}
                                                </p>
                                            )}
                                            {profileId &&
                                            !isCreating &&
                                            !(
                                                isLengthValid &&
                                                isFormatValid &&
                                                isUniqueValid &&
                                                !uniqueProfileFetching
                                            ) ? (
                                                <div
                                                    id="onboarding-profile-id-hint"
                                                    className="mt-2 space-y-v3-1"
                                                >
                                                    <div
                                                        className={`flex items-center gap-1.5 text-xs transition-colors ${
                                                            isLengthValid
                                                                ? 'text-emerald-600'
                                                                : 'text-grayscale-600'
                                                        }`}
                                                    >
                                                        {isLengthValid ? (
                                                            <Check className="w-3.5 h-3.5 shrink-0" />
                                                        ) : (
                                                            <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
                                                                <span className="w-1.5 h-1.5 rounded-full bg-grayscale-300" />
                                                            </span>
                                                        )}
                                                        {m['onboarding.v2.charCount']()}
                                                    </div>
                                                    <div
                                                        className={`flex items-center gap-1.5 text-xs transition-colors ${
                                                            isFormatValid
                                                                ? 'text-emerald-600'
                                                                : 'text-grayscale-600'
                                                        }`}
                                                    >
                                                        {isFormatValid ? (
                                                            <Check className="w-3.5 h-3.5 shrink-0" />
                                                        ) : (
                                                            <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
                                                                <span className="w-1.5 h-1.5 rounded-full bg-grayscale-300" />
                                                            </span>
                                                        )}
                                                        {m['onboarding.v2.dashesOnly']()}
                                                    </div>
                                                    <div
                                                        className={`flex items-center gap-1.5 text-xs transition-colors ${
                                                            !uniqueProfileFetching && isUniqueValid
                                                                ? 'text-emerald-600'
                                                                : 'text-grayscale-600'
                                                        }`}
                                                    >
                                                        {uniqueProfileFetching ? (
                                                            <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                                                        ) : isUniqueValid ? (
                                                            <Check className="w-3.5 h-3.5 shrink-0" />
                                                        ) : (
                                                            <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
                                                                <span className="w-1.5 h-1.5 rounded-full bg-grayscale-300" />
                                                            </span>
                                                        )}
                                                        {uniqueProfileFetching
                                                            ? m['onboarding.v2.checkingAvail']()
                                                            : isUniqueValid
                                                              ? m['onboarding.v2.available']()
                                                              : m['onboarding.v2.alreadyTaken']()}
                                                    </div>
                                                </div>
                                            ) : (
                                                <p
                                                    id="onboarding-profile-id-hint"
                                                    className="mt-1.5 text-xs text-grayscale-600"
                                                >
                                                    {m['onboarding.v2.findYouHint']()}
                                                </p>
                                            )}
                                        </div>
                                    </div>

                                    <div className="w-full p-5 bg-white/80 backdrop-blur-xs border border-grayscale-200/60 rounded-3xl shadow-xs space-y-v3-5">
                                        <div>
                                            <h3 className="text-sm font-semibold text-grayscale-900">
                                                {m['onboarding.v2.privacyTitle']()}
                                            </h3>
                                            <p className="text-xs text-grayscale-600 mt-0.5">
                                                {m['onboarding.v2.privacyDesc']()}
                                            </p>
                                        </div>

                                        <div className="space-y-v3-4">
                                            <div className="flex items-center justify-between">
                                                <span className="text-sm font-medium text-grayscale-700">
                                                    {m['onboarding.v2.brandAi']({
                                                        brand: brandName,
                                                    })}
                                                </span>
                                                <Toggle
                                                    aria-label={m['onboarding.v2.brandAi']({
                                                        brand: brandName,
                                                    })}
                                                    checked={Boolean(
                                                        privacyPreferences?.aiEnabled &&
                                                        !privacyPreferences?.isMinor &&
                                                        !isSchoolLocked
                                                    )}
                                                    disabled={
                                                        isSchoolLocked ||
                                                        privacyPreferences?.isMinor
                                                    }
                                                    onChange={() =>
                                                        setPrivacyPreferences(prev =>
                                                            prev
                                                                ? {
                                                                      ...prev,
                                                                      aiEnabled: !prev.aiEnabled,
                                                                  }
                                                                : prev
                                                        )
                                                    }
                                                />
                                            </div>
                                            {(isSchoolLocked || privacyPreferences?.isMinor) && (
                                                <p className="text-xs text-amber-700 bg-amber-50/80 backdrop-blur-xs p-2.5 rounded-xl border border-amber-100/50">
                                                    {isSchoolLocked
                                                        ? m['onboarding.v2.schoolLockedNote']()
                                                        : m['onboarding.v2.aiMinorNote']()}
                                                </p>
                                            )}
                                            <div className="flex items-center justify-between">
                                                <span className="text-sm font-medium text-grayscale-700">
                                                    {m['onboarding.v2.analytics']()}
                                                </span>
                                                <Toggle
                                                    aria-label={m['onboarding.v2.analytics']()}
                                                    checked={Boolean(
                                                        privacyPreferences?.analyticsEnabled &&
                                                        !isSchoolLocked
                                                    )}
                                                    disabled={isSchoolLocked}
                                                    onChange={() =>
                                                        setPrivacyPreferences(prev =>
                                                            prev
                                                                ? {
                                                                      ...prev,
                                                                      analyticsEnabled:
                                                                          !prev.analyticsEnabled,
                                                                  }
                                                                : prev
                                                        )
                                                    }
                                                />
                                            </div>
                                            <div className="flex items-center justify-between">
                                                <span className="text-sm font-medium text-grayscale-700">
                                                    {m['onboarding.v2.bugReports']()}
                                                </span>
                                                <Toggle
                                                    aria-label={m['onboarding.v2.bugReports']()}
                                                    checked={Boolean(
                                                        privacyPreferences?.bugReportsEnabled &&
                                                        !isSchoolLocked
                                                    )}
                                                    disabled={isSchoolLocked}
                                                    onChange={() =>
                                                        setPrivacyPreferences(prev =>
                                                            prev
                                                                ? {
                                                                      ...prev,
                                                                      bugReportsEnabled:
                                                                          !prev.bugReportsEnabled,
                                                                  }
                                                                : prev
                                                        )
                                                    }
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="w-full bg-white/70 backdrop-blur-xl border-t border-grayscale-200/60 px-4 pt-4 pb-[calc(var(--ion-safe-area-bottom,0px)+1.5rem)]">
                        <div className="max-w-[420px] mx-auto">
                            <button
                                type="button"
                                aria-busy={isCreating}
                                aria-label={m['onboarding.v2.createMy']({ brand: brandName })}
                                onClick={handleCreateProfile}
                                disabled={
                                    isCreating ||
                                    (!isAppleLogin && !name.trim()) ||
                                    !profileId ||
                                    !isUniqueValid ||
                                    !isLengthValid ||
                                    !isFormatValid ||
                                    uniqueProfileFetching
                                }
                                className="w-full py-3.5 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-base hover:opacity-90 transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 shadow-md active:scale-[0.98]"
                            >
                                {isCreating ? (
                                    <Loader2 className="w-5 h-5 animate-spin" />
                                ) : (
                                    m['onboarding.v2.createMy']({ brand: brandName })
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {step === 'pin' && (
                <RecoveryPinStep
                    onComplete={() => {
                        if (coordinatorState.status === 'ready') {
                            writeRecoveryPinPromptFlag(coordinatorState.did, 'set');
                        }
                        trackOnboardingStepCompleted('pin', 3);
                        setStep('celebrate');
                    }}
                    // Offered only after repeated save failures (the PIN is required but
                    // fails open). No prompt flag is written, so the existing first-time
                    // PIN prompt asks again on a later start (see requiredPinStep.ts).
                    onSkip={() => setStep('celebrate')}
                    setPin={setEscrowPin}
                />
            )}

            {step === 'protect' && (
                <ProtectAccountStep
                    onStart={method => {
                        // Recovery setup is a provider overlay below this modal: finish
                        // onboarding first, then open it over the destination page.
                        markKeepAccountAskedThisSession();
                        const openSetup = (): void =>
                            openRecoverySetup({
                                initialMethod: method,
                                onCompleted: () => trackOnboardingStepCompleted('protect', 3),
                            });
                        // Open setup even if the post-onboarding navigation fails.
                        void handleExplore().then(openSetup, openSetup);
                    }}
                    // The dashboard recovery reminder asks again (see markProtectStepOffered).
                    onSkip={() => setStep('celebrate')}
                />
            )}

            {step === 'transcript' && (
                <TranscriptOnboardingStep
                    stateDisplayName={transcriptStateDisplayName}
                    onComplete={async ({ requested, arrived }) => {
                        setTranscriptRequested(requested);
                        transcriptOutcomeRef.current = { shown: true, arrived };
                        // Skipped here: the dashboard prompt waits its usual 14 days.
                        const current = coordinatorStateRef.current;
                        if (!requested && current.status === 'ready' && current.did) {
                            markTranscriptPromptOffered(current.did);
                        }
                        await goToKeepAccountOrPin();
                    }}
                />
            )}

            {step === 'keepAccount' && (
                <div
                    className="relative z-10 w-full h-full flex flex-col"
                    data-testid="onboarding-keep-account-step"
                >
                    {/* The step lays out its own card and sticky bottom button. */}
                    <KeepAccountStep
                        variant="onboarding"
                        source={
                            transcriptOutcomeRef.current.shown
                                ? 'transcript_onboarding'
                                : 'onboarding'
                        }
                        // The transcript just arrived: say what the email protects.
                        title={
                            transcriptOutcomeRef.current.shown
                                ? m['classlinkKeepAccount.titleTranscript']()
                                : m['classlinkKeepAccount.titleLogin']()
                        }
                        // Only the email is asked here; the step signs this device back in
                        // with the new sign-in email (and refreshes escrow) before handing
                        // back, so the PIN that follows is sealed to it. A placeholder
                        // account gains escrow here and goes straight to Create PIN.
                        // Anything else the account needs (a passkey or phrase without
                        // escrow) is asked by the dashboard banner from the next session.
                        emailOnly
                        onComplete={() => {
                            setKeptAccountEmail(true);
                            void goToPinStep();
                        }}
                        // "Not now" (or nothing to show: a failed check, the switch turned
                        // off): the PIN step decides from the escrow state. A school-email
                        // account is enrolled and creates its PIN; a placeholder account
                        // without the email is never enrolled, so it goes to celebrate.
                        onDismiss={() => {
                            setStep('checkingPin');
                            void goToPinStep();
                        }}
                    />
                </div>
            )}

            {step === 'checkingPin' && (
                <div
                    role="status"
                    className="relative z-10 flex h-full items-center justify-center gap-2 text-sm text-grayscale-700"
                >
                    <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />
                    {m['common.loading']()}
                </div>
            )}

            {step === 'celebrate' && (
                <div className="relative z-10 max-w-[600px] mx-auto pt-[calc(var(--ion-safe-area-top,0px)+2.5rem)] px-4 w-full h-full flex flex-col justify-center items-center animate-pop-in pb-[calc(var(--ion-safe-area-bottom,0px)+1.5rem)]">
                    <Confetti />

                    <div className="text-center mb-8">
                        <h1 className="text-3xl font-semibold text-grayscale-900 mb-2">
                            {euParentalConsentRequested
                                ? m['onboarding.v2.almostThere']()
                                : m['onboarding.v2.youreIn']()}
                        </h1>
                        {!euParentalConsentRequested ? (
                            <p className="text-base text-grayscale-600">
                                {keptAccountEmail
                                    ? m['classlinkKeepAccount.celebrateBody']()
                                    : transcriptRequested
                                      ? m['onboarding.transcript.onItsWay']()
                                      : m['onboarding.v2.ready']({ brand: brandName })}
                            </p>
                        ) : (
                            <p role="status" className="text-base text-grayscale-600">
                                {guardianEmailFailed ? (
                                    <TransP
                                        m={m['onboarding.v2.guardianEmailFailed']}
                                        values={{ email: guardianEmail.trim() }}
                                        components={[
                                            <span className="font-semibold" key="email" />,
                                        ]}
                                    />
                                ) : (
                                    m['onboarding.v2.guardianEmailed']()
                                )}
                            </p>
                        )}
                    </div>

                    <div className="w-full max-w-[320px] bg-white/90 backdrop-blur-md rounded-3xl shadow-2xl border border-white/50 p-8 flex flex-col items-center gap-5 relative overflow-hidden mb-10">
                        <div className="absolute inset-0 bg-linear-to-br/srgb from-blue-50/50 to-transparent opacity-50" />
                        <div className="relative flex justify-center items-center h-28 w-28 rounded-full overflow-hidden border-4 border-white shadow-md bg-grayscale-100 z-10">
                            {photo ? (
                                <img
                                    src={photo}
                                    alt=""
                                    className="w-full h-full object-cover rounded-full"
                                    referrerPolicy="no-referrer"
                                />
                            ) : (
                                <div className="w-full h-full flex items-center justify-center bg-linear-to-br/srgb from-emerald-400 to-emerald-600 text-white font-semibold text-4xl">
                                    {(
                                        name?.trim()?.[0] ||
                                        profileId?.trim()?.[0] ||
                                        ''
                                    ).toUpperCase() || (
                                        <User
                                            className="w-1/2 h-1/2 opacity-90"
                                            strokeWidth={1.75}
                                        />
                                    )}
                                </div>
                            )}
                        </div>
                        <div className="text-center relative z-10 w-full">
                            <h2 className="text-2xl font-semibold text-grayscale-900 truncate px-2">
                                {displayName}
                            </h2>
                            <p className="text-base text-grayscale-600 font-medium truncate px-2">
                                @{profileId}
                            </p>
                        </div>
                    </div>

                    <div className="w-full max-w-sm space-y-v3-4 mb-8">
                        <p className="text-sm font-medium text-grayscale-700 text-center">
                            {m['onboarding.v2.whoAreYou']()}
                        </p>
                        <div className="flex flex-wrap justify-center gap-2">
                            {LearnCardRoles.map(r => (
                                <button
                                    key={r.type}
                                    type="button"
                                    aria-pressed={role === r.type}
                                    onClick={() => handleRoleSelect(r.type)}
                                    className={`px-4 py-2 rounded-full text-sm font-medium transition-all motion-safe:hover:-translate-y-0.5 active:scale-[0.97] shadow-xs ${
                                        role === r.type
                                            ? 'bg-grayscale-900 text-white shadow-md'
                                            : 'bg-grayscale-100 border border-grayscale-200 text-grayscale-700 hover:bg-grayscale-200'
                                    }`}
                                >
                                    {getRoleTitle(r.type, locale)}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="w-full max-w-sm mt-2">
                        <button
                            type="button"
                            onClick={handleExplore}
                            className="w-full py-3.5 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-base hover:opacity-90 transition-all shadow-md active:scale-[0.98]"
                        >
                            {m['onboarding.v2.explore']({ brand: brandName })}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default OnboardingFlow;
