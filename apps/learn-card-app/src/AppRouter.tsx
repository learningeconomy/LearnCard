import { enterSharePrivacy, isShareViewerPath } from './components/share-links/sharePrivacy';
import React, { useEffect, useRef, useState } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { useLocation, useNavigate } from 'react-router';
import queryString from 'query-string';

import { AppSplitPane } from 'learn-card-base/ui/app-shell/AppSplitPane';
import SideMenu from './components/sidemenu/SideMenu';
import NewMyData from './components/new-my-data/NewMyData';
import ViewSharedBoost from './components/creds-bundle/ViewSharedBoost';
import MobileNavBar from './components/mobile-nav-bar/MobileNavBar';
import { preloadRoutes } from './components/mobile-nav-bar/RoutesOutlet';
import { afterFirstScreen } from 'learn-card-base/helpers/firstScreen';
import { ClassLinkRouteGate } from './pages/auth/ClassLinkHandoff';
import { ClassLinkAwareModals } from './pages/auth/ClassLinkAwareModals';
import LoginLoadingPage from './pages/login/LoginPageLoader/LoginLoader';
import GenericErrorBoundary from './components/generic/GenericErrorBoundary';
import { ShareInsightsWithUserWrapper } from './pages/ai-insights/share-insights/ShareInsightsWithUser';
import AiSessionAssessmentPreviewContainer from './components/ai-assessment/AiSessionAssessmentPreviewContainer';
import { RequestInsightsFromUserModalWrapper } from './pages/ai-insights/request-insights/RequestInsightsFromUserModal';
import useAutoConsentLearnCardAi from './hooks/useAutoConsentLearnCardAi';
import { usePendingHcpForgetRetry } from 'learn-card-base/hcp/usePendingHcpForget';
import { useSyncHcpHeldCredentialsGate } from './pages/hcp/useHcpHeldCredentialsEnabled';

import {
    useIsLoggedIn,
    QRCodeScannerStore,
    usePrefetchCredentialPage,
    useIsCollapsed,
    usePrefetchBoosts,
    useModal,
    ModalTypes,
    LOGIN_REDIRECTS,
    useSyncConsentFlow,
    useCurrentUser,
    useIsCurrentUserLCNUser,
    useContract,
    usePendingContractSync,
    switchedProfileStore,
    walletStore,
    networkStore,
    usePrivacyGate,
    useAiFeatureGate,
    useNetworkConsentMutation,
    BrandingEnum,
    useLaunchDarklyIdentify,
    useIsChapiInteraction,
    redirectStore,
} from 'learn-card-base';
import { useAppAuth } from './providers/AuthCoordinatorProvider';
import { useRecoverySetupAutoOpen } from './components/recovery/useRecoverySetupAutoOpen';
import { useAuthStatus } from 'learn-card-base';
import { OfflineBootGate } from './components/network-listener/OfflineBootGate';
import { connectivityStore } from 'learn-card-base';
import { useQueryClient } from '@tanstack/react-query';

import endorsementsRequestStore from './stores/endorsementsRequestStore';
import {
    createEndorsementShareLinkInfo,
    getEndorsementRequestId,
} from './components/boost-endorsements/EndorsementRequestForm/endorsement-request.helpers';
import { useFirebase } from './hooks/useFirebase';
import { useKeycloakRedirect } from './auth/useKeycloakRedirect';
import { assertCurrentKeycloakReauth } from './auth/keycloakReauth';
import MyLearnCardModal, {
    prefetchMyLearnCardWhenIdle,
} from './components/learncard/MyLearnCardModal';
import { useSentryIdentify } from './constants/useSentryIdentify';

import { getLogger } from 'learn-card-base';
import { SharedI18nProvider } from './i18n/SharedI18nProvider';
import { LocaleProfileSync } from './i18n/useSyncLocaleToProfile';
import { useSetAnalyticsUserId, useAnalytics, useScreenView } from '@analytics';
import { useAccountCreatedAndReturningSession } from '@analytics';
import { useRecordFeedbackSession } from './feedback/useRecordFeedbackSession';
import { useDeviceTypeByWidth } from 'learn-card-base';
import { AI_ROUTES } from './constants/aiRoutes';
import { NATIVE_CREDENTIAL_PATH } from './native-digital-credentials/types';
import { useAutoVerifyContactMethodWithProofOfLogin } from './hooks/useAutoVerifyContactMethodWithProofOfLogin';
import { useFinalizeInboxCredentials } from './hooks/useFinalizeInboxCredentials';
import { useTranscriptPrompt } from './hooks/useTranscriptPrompt';
import useConsentFlow from './pages/consentFlow/useConsentFlow';
import { runCredentialIndexBackfills } from 'learn-card-base/helpers/credentialVisibilityBackfill';
import { observeDashboardLongTasks, useDashboardPathMark } from './helpers/dashboardPathMarks';
import { useDashboardAsHome } from './pages/dashboard/hooks/useDashboardAsHome';
import { isDashboardBootLanding } from './pages/dashboard/hooks/isDashboardBootLanding';
import {
    DASHBOARD_BOOT_PRELOAD_TIMEOUT_MS,
    primeDashboardPageBounded,
} from './pages/dashboard/hooks/primeDashboardPage';

const log = getLogger('app-router');

const AppRouter: React.FC = () => {
    const location = useLocation();
    const isShareViewer = isShareViewerPath(location.pathname);
    const {
        state: coordinatorState,
        walletReady,
        classLinkPage,
        classLinkSignInHandoff: signInHandoff,
        classLinkDestinationProgress,
        onClassLinkSignInComplete,
        capabilities,
        recoveryMethodCount,
        openRecoverySetup: openRecoverySetupFromApp,
    } = useAppAuth();
    const showDestinationProgress = classLinkDestinationProgress && !isShareViewer;
    // App-wide, not only on the dashboard: onboarding can end on a pending claim or a
    // consent flow, and those accounts still need the one-time recovery setup.
    const readyForRecoveryPrompt =
        walletReady && !isShareViewer && coordinatorState.status === 'ready';
    useRecoverySetupAutoOpen({
        did: readyForRecoveryPrompt ? coordinatorState.did : undefined,
        recoverySupported: capabilities.recovery,
        recoveryMethodCount,
        escrowEnrollment: readyForRecoveryPrompt ? coordinatorState.escrowEnrollment : undefined,
        contactShared:
            readyForRecoveryPrompt && coordinatorState.authUser?.recoveryContactShared === true,
        openRecoverySetup: openRecoverySetupFromApp,
    });

    // Initial-load gate: when true, render the loader instead of <Routes>.
    //
    // We MUST keep the loader up during every transitional auth state. Otherwise,
    // there is a race window between `coordinator.state.status === 'ready'`
    // (private key derived) and the separate `useEffect` in AuthCoordinatorProvider
    // that constructs the BespokeLearnCard wallet. During that ~100-300ms gap,
    // unmounting the loader causes <Routes> to mount, see `useIsLoggedIn() === false`
    // (currentUserStore not yet populated), and redirect to /login — flashing the
    // LoginPage on cold start before the wallet finishes initializing.
    //
    // Stable states where it's safe to render <Routes>:
    //   - walletReady                              → fully booted (show app)
    //   - state.status === 'idle'                  → genuinely logged out (show /login)
    //   - state.status === 'needs_setup'           → login page can open onboarding
    //   - state.status === 'needs_recovery'        → coordinator overlays recovery modal
    //   - state.status === 'error'                 → coordinator overlays error UI
    // Everything else (`authenticating`, `authenticated`, `checking_key_status`,
    // `needs_migration`, `deriving_key`, and the brief
    // `ready`-without-wallet window) is a transition we bridge with the loader.

    const authStatus = useAuthStatus();
    const isOffline = connectivityStore.use.status() === 'offline';

    // If offline and auth is not settled into a usable state (no wallet and unauthenticated/resolving)
    const showOfflineBootGate =
        isOffline &&
        !walletReady &&
        (authStatus.tag === 'unauthenticated' || authStatus.tag === 'resolving');

    // Captured once: boot landing destination doesn't follow in-app navigations.
    const initialPathRef = useRef(window.location.pathname);

    // Authenticated `/` (dashboard-as-home) and a direct `/dashboard` visit both
    // mount DashboardPageRoute without ROUTE_PRELOAD. Keep fetch-only boot warm,
    // then import while LoginLoadingPage is still up so the first mount can
    // page_direct (LC-2415) without a speculative boot import().
    const dashboardAsHome = useDashboardAsHome();
    const landsOnDashboard = isDashboardBootLanding(initialPathRef.current, dashboardAsHome);
    const [dashboardImportReady, setDashboardImportReady] = useState(() => !landsOnDashboard);

    useEffect(() => {
        if (!landsOnDashboard) {
            setDashboardImportReady(true);
            return;
        }
        if (!walletReady) return;
        let cancelled = false;
        // Same wait-then-import as ROUTE_PRELOAD['/dashboard'], but started under
        // the boot loader so `/` redirects and direct `/dashboard` still page_direct.
        // Bound the whole wait+import (not just waitForPrefetch) so a hung import()
        // cannot leave LoginLoadingPage up forever — see DASHBOARD_BOOT_PRELOAD_TIMEOUT_MS.
        void primeDashboardPageBounded(DASHBOARD_BOOT_PRELOAD_TIMEOUT_MS).finally(() => {
            if (!cancelled) setDashboardImportReady(true);
        });
        return () => {
            cancelled = true;
        };
    }, [walletReady, landsOnDashboard]);

    const authBlockingLoader =
        !isShareViewer &&
        !(
            walletReady ||
            coordinatorState.status === 'idle' ||
            coordinatorState.status === 'needs_setup' ||
            coordinatorState.status === 'needs_recovery' ||
            coordinatorState.status === 'error'
        );
    const dashboardBlockingLoader =
        Boolean(walletReady) && landsOnDashboard && !dashboardImportReady;
    const initLoading = authBlockingLoader || dashboardBlockingLoader;
    useDashboardPathMark(
        'shell_commit',
        !showOfflineBootGate && !initLoading && !showDestinationProgress
    );

    // Native splash bridge. The Capacitor splash is configured with
    // launchAutoHide=false so it stays visible during the entire JS bootstrap
    // (chunk loading, LaunchDarkly init, AuthCoordinator init, wallet derive).
    // We hide it manually once we know what to render so the user sees a single
    // smooth fade from native splash → final screen, not a stack of JS loaders.
    useEffect(() => {
        if (!Capacitor.isNativePlatform()) return;
        const ready =
            walletReady ||
            coordinatorState.status === 'idle' ||
            coordinatorState.status === 'needs_setup' ||
            coordinatorState.status === 'needs_recovery' ||
            coordinatorState.status === 'error';
        if (ready) {
            SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => undefined);
        }
    }, [walletReady, coordinatorState.status]);

    // Safety net: never let the native splash stay up longer than 8s even if
    // auth initialization hangs. After this, the user sees whatever the app
    // is currently rendering (likely the in-app loader or login).
    useEffect(() => {
        if (!Capacitor.isNativePlatform()) return;
        const t = setTimeout(() => {
            SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => undefined);
        }, 8000);
        return () => clearTimeout(t);
    }, []);
    const { verifySignInLinkAndLogin, verifyAppleLogin } = useFirebase();
    const navigate = useNavigate();

    const isLoggedIn = useIsLoggedIn();
    const isOnboardingOpen = redirectStore.use.isOnboardingOpen();
    const collapsed = useIsCollapsed();
    const { isMobile } = useDeviceTypeByWidth();
    const isChapiInteraction = useIsChapiInteraction();
    const networkConsentMutation = useNetworkConsentMutation();
    const analytics = useAnalytics();
    const { isAiEnabled } = useAiFeatureGate();
    const { autoConsentLearnCardAi } = useAutoConsentLearnCardAi();
    usePrivacyGate();

    const currentUser = useCurrentUser();
    const queryClient = useQueryClient();
    const { data: currentLCNUser, isLoading: currentLCNUserLoading } = useIsCurrentUserLCNUser();
    const activeWallet = walletStore.use.wallet();
    const cloudUrl = networkStore.use.cloudUrl();

    useEffect(() => {
        // The signed-in wallet, not walletReady: the demo login sets the wallet store without
        // the auth coordinator, so walletReady stays false for that whole session.
        if (!isLoggedIn || isShareViewer || !activeWallet) return;
        void runCredentialIndexBackfills(activeWallet, queryClient, cloudUrl);
    }, [isLoggedIn, isShareViewer, activeWallet, queryClient, cloudUrl]);

    useEffect(() => {
        if (
            !isLoggedIn ||
            !currentUser ||
            !isAiEnabled ||
            isOnboardingOpen ||
            currentLCNUserLoading ||
            !currentLCNUser
        )
            return;

        void autoConsentLearnCardAi({
            enabled: true,
            userOverrides: {
                name: currentUser.name ?? '',
                profileImage: currentUser.profileImage ?? '',
            },
        });
    }, [
        autoConsentLearnCardAi,
        currentUser?.name,
        currentUser?.profileImage,
        isAiEnabled,
        isOnboardingOpen,
        isLoggedIn,
        currentLCNUser,
        currentLCNUserLoading,
    ]);

    const params = queryString.parse(location.search);

    const boostUri = params.uri;
    const seed = params.seed;
    const pin = params.pin;
    const endorsementRequest = params.endorsementRequest;
    const endorsementCredentialId = params.credentialId;
    const openedEndorsementLink = useRef<string>(undefined);

    // Insights Consent
    const insightsConsent = params.insightsConsent;
    const shareInsightsRequest = params.shareInsights;
    const contractUri = typeof params.contractUri === 'string' ? params.contractUri : undefined;
    const teacherProfileId = params.teacherProfileId;
    const learnerProfileId = params.learnerProfileId;

    const profileType = switchedProfileStore.use.profileType();
    const isChild = profileType === 'child';

    const isInsightsConsent = insightsConsent && contractUri && teacherProfileId;
    const isShareInsightsRequest = shareInsightsRequest && learnerProfileId;

    const { data: contract } = useContract(contractUri, !!contractUri);
    const { openConsentFlowModal } = useConsentFlow(contract, undefined, contractUri);

    const hideSideMenu =
        isShareViewer ||
        location.pathname === NATIVE_CREDENTIAL_PATH ||
        [
            '/consent-flow',
            '/consent-flow-login',
            '/claim/from-dashboard/',
            '/chats',
            '/cli',
            '/wallet-worker',
            '/store',
            '/exchange',
            '/get',
        ].includes(location.pathname) ||
        (collapsed &&
            AI_ROUTES.includes(location.pathname as (typeof AI_ROUTES)[number]) &&
            !isMobile) ||
        location.pathname.includes('/app-store');

    const { newModal } = useModal();
    const { refreshAuthSession, openRecoverySetup, openSecureAccount, authProvider } = useAppAuth();
    const isKeycloak = useKeycloakRedirect(async intent => {
        assertCurrentKeycloakReauth(intent, (await authProvider?.getCurrentUser())?.id);
        if (!(await refreshAuthSession())) throw new Error('Session could not be restored');
        assertCurrentKeycloakReauth(intent, (await authProvider?.getCurrentUser())?.id);
        navigate(intent.returnTo, { replace: true });
        if (intent.action === 'account-recovery') {
            newModal(<MyLearnCardModal branding={BrandingEnum.learncard} resumeRecovery />);
        } else if (intent.action === 'secure-account') {
            openSecureAccount();
        } else {
            openRecoverySetup({ initialMethod: intent.initialMethod });
        }
    }, walletReady);

    useEffect(() => {
        if (isInsightsConsent && contract) {
            if (isChild) {
                newModal(
                    <ShareInsightsWithUserWrapper targetProfileId={teacherProfileId as string} />,
                    { className: 'bg-transparent!' },
                    { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
                );
            } else {
                openConsentFlowModal(true, undefined, teacherProfileId as string);
            }
        }
    }, [contract, isInsightsConsent]);

    useEffect(() => {
        if (isShareInsightsRequest) {
            newModal(
                <RequestInsightsFromUserModalWrapper
                    profileId={learnerProfileId as string}
                    redirectToLink={`/passport?shareInsights=${isShareInsightsRequest}&learnerProfileId=${learnerProfileId}`}
                />,
                { className: 'bg-transparent!' },
                { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
            );
        }
    }, [isShareInsightsRequest]);

    useEffect(() => {
        if (params.myNewDataOpen) {
            const { myNewDataOpen: _unused, ...allOtherSearchParams } = params;
            navigate({ search: queryString.stringify(allOtherSearchParams) }, { replace: true });
            newModal(
                <NewMyData />,
                { sectionClassName: 'max-w-[350px]!' },
                { desktop: ModalTypes.Cancel }
            );
        }
    }, [params.myNewDataOpen]);

    useEffect(() => {
        if (params.summaryUri && isMobile) {
            const { summaryUri, ...allOtherSearchParams } = params;
            navigate({ search: queryString.stringify(allOtherSearchParams) }, { replace: true });
            newModal(
                <AiSessionAssessmentPreviewContainer summaryUri={summaryUri as string} />,
                {},
                { desktop: ModalTypes.Right, mobile: ModalTypes.Right }
            );
        }
    }, [params.summaryUri, isMobile]);

    useEffect(() => {
        if (params?.verifyCode) {
            const email = params.email as string;
            redirectStore.set.email(email);

            navigate(`/login?verifyCode=true`, { replace: true });
        }
    }, []);

    useEffect(() => {
        if (!boostUri || !endorsementRequest) {
            openedEndorsementLink.current = undefined;
            return;
        }
        const linkKey = JSON.stringify([boostUri, seed, pin, endorsementCredentialId]);
        // A matching draft may still need to resume after sign-in during this visit.
        const existingInfo = endorsementsRequestStore.get.credentialInfo();
        const draftId = endorsementsRequestStore.get.draftChildRequestId();
        const currentId =
            typeof boostUri === 'string' &&
            typeof seed === 'string' &&
            typeof pin === 'string' &&
            typeof endorsementCredentialId === 'string'
                ? getEndorsementRequestId(
                      createEndorsementShareLinkInfo({
                          uri: boostUri,
                          seed,
                          pin,
                          credentialId: endorsementCredentialId,
                      })
                  )
                : undefined;
        if (draftId && draftId === currentId && existingInfo) {
            if (isLoggedIn && openedEndorsementLink.current !== `draft:${linkKey}`) {
                openedEndorsementLink.current = `draft:${linkKey}`;
                newModal(
                    <ViewSharedBoost showDraftSuccess showEndorsementRequest={false} />,
                    {},
                    { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
                );
            }
            return;
        }
        if (
            openedEndorsementLink.current === linkKey ||
            openedEndorsementLink.current === `draft:${linkKey}`
        )
            return;
        openedEndorsementLink.current = linkKey;
        endorsementsRequestStore.set.endorsementRequest({
            description: '',
            qualification: '',
            mediaAttachments: [],
            relationship: null,
        });
        endorsementsRequestStore.set.credentialInfo(undefined);
        endorsementsRequestStore.set.draftChildRequestId(undefined);

        // Set credentialInfo so ViewSharedBoost can access the params
        // (needed for both logged-in and logged-out users, especially on native deep links)
        endorsementsRequestStore.set.credentialInfo({
            uri: boostUri as string,
            seed: seed as string,
            pin: pin as string,
            credentialId:
                typeof endorsementCredentialId === 'string' ? endorsementCredentialId : undefined,
        });
        newModal(
            <ViewSharedBoost
                key={`${String(boostUri)}:${String(seed)}:${String(pin)}`}
                showEndorsementRequest
            />,
            {},
            { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
        );
    }, [boostUri, seed, pin, endorsementRequest, endorsementCredentialId, newModal, isLoggedIn]);

    useEffect(() => {
        // Skip entirely if this is a fresh endorsement link click - the first useEffect handles it
        if (endorsementRequest) {
            return;
        }

        // Only show draft success if:
        // 1. User just logged in (after filling out the form while logged out)
        // 2. Has a pending draft with credential info
        const currentDraft = endorsementsRequestStore.get.endorsementRequest();
        const currentCredentialInfo = endorsementsRequestStore.get.credentialInfo();

        const hasActiveDraft =
            currentDraft?.relationship?.type && currentDraft?.description && currentCredentialInfo;

        if (isLoggedIn && hasActiveDraft) {
            newModal(
                <ViewSharedBoost showDraftSuccess showEndorsementRequest={false} />,
                {},
                { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
            );
        }
    }, [isLoggedIn]);

    const enablePrefetch = isLoggedIn && !isChapiInteraction;

    usePrefetchCredentialPage('Social Badge', enablePrefetch);
    usePrefetchCredentialPage('Achievement', enablePrefetch);
    usePrefetchCredentialPage('Learning History', enablePrefetch);
    usePrefetchCredentialPage('Work History', enablePrefetch);
    usePrefetchCredentialPage('Skill', enablePrefetch);
    usePrefetchCredentialPage('ID', enablePrefetch);
    usePrefetchCredentialPage('Membership', enablePrefetch);
    usePrefetchCredentialPage('AI Topic', enablePrefetch);
    usePrefetchCredentialPage(undefined, enablePrefetch);
    usePrefetchBoosts(enablePrefetch);
    useSyncConsentFlow(enablePrefetch);
    usePendingContractSync(enablePrefetch);
    useSyncHcpHeldCredentialsGate();
    usePendingHcpForgetRetry(enablePrefetch);

    // Idle-prefetch route chunks once logged in so navigation from any page
    // (side menu, mobile nav, wallet squares, deep link) lands on a warm cache
    // and never hits the Suspense fallback. AI routes are skipped when the
    // user doesn't have AI access — no point downloading what they can't use.
    // Waits for the first dashboard paint so ~100 chunks don't share a slow link with the wallet's
    // WASM and the dashboard chunk (see helpers/firstScreen).
    useEffect(() => {
        if (!enablePrefetch) return;
        let cancelled = false;
        afterFirstScreen()
            .then(() => {
                if (cancelled) return;
                // Lazy-import to avoid a circular import on the Routes module graph.
                return import('./AppRoutes').then(m =>
                    m.prefetchRoutes({ aiEnabled: isAiEnabled })
                );
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [enablePrefetch, isAiEnabled]);

    // The My LearnCard modal (avatar, header profile button, side-menu Settings) is its own chunk.
    // Fetch it once the first screen has painted and the browser is idle, so the first open doesn't
    // wait on the network. Its triggers also prefetch on hover, focus and press.
    useEffect(() => {
        if (!enablePrefetch) return;
        return prefetchMyLearnCardWhenIdle();
    }, [enablePrefetch]);

    // Warm the landing chunks immediately — while the boot loader or login
    // form is still up, before auth resolves. fetch()-only (warmRoute) so a 503
    // can't poison the module map. Dashboard import() is not done here: `/` and
    // `/dashboard` bypass ROUTE_PRELOAD, so AppRouter primes the import above once
    // auth + destination are confirmed, still under LoginLoadingPage (LC-2415).
    // The full idle prefetch above stays gated on login; this is just the entry
    // routes: the default landing pages plus wherever the URL already points.
    useEffect(() => {
        observeDashboardLongTasks();
        // Lets the shell mount Routes without suspending once the wallet is ready.
        preloadRoutes().catch(() => undefined);
        import('./AppRoutes')
            .then(m => {
                // Speculative warm is fetch-only (LC-2437). Dashboard import() waits
                // until auth + destination are confirmed (see dashboard boot prime effect).
                m.warmRoute('/dashboard');
                m.warmRoute('/wallet');
                m.warmRoute(initialPathRef.current);
            })
            .catch(() => undefined);
    }, []);

    const showScanner = QRCodeScannerStore.useTracked.showScanner();
    useLaunchDarklyIdentify({ debug: false });
    useSentryIdentify({ debug: false });

    useSetAnalyticsUserId({ debug: false });
    useAccountCreatedAndReturningSession(currentUser);
    useRecordFeedbackSession();
    useScreenView();
    useAutoVerifyContactMethodWithProofOfLogin();
    useFinalizeInboxCredentials();
    useTranscriptPrompt(signInHandoff);

    const saved_email = window.localStorage.getItem('emailForSignIn');

    useEffect(() => {
        App.addListener('appUrlOpen', data => {
            // get the url when the event "appUrlOpen" is triggered
            const authLink = data?.url;

            // Create a URL object
            const parsedUrl = new URL(data?.url);

            if (isShareViewerPath(parsedUrl.pathname)) {
                enterSharePrivacy();
                return;
            }

            // Get the query parameters
            const params = new URLSearchParams(parsedUrl.search);

            const isNative = Capacitor?.isNativePlatform();

            // Check if this is an endorsement link - let AppUrlListener handle navigation
            const isEndorsementLink =
                params.get('endorsementRequest') === 'true' || params.get('uri');

            if (params.get('verifyCode') === 'true' && isNative) {
                redirectStore.set.email(params.get('email') as string);
                navigate('/login?verifyCode=true', { replace: true });
            } else if (!isEndorsementLink) {
                // Only run auth verification for non-endorsement links
                if (authLink) {
                    // refetch the saved email on event "appUrlOpen" trigger
                    const saved_email_native = window.localStorage.getItem('emailForSignIn') ?? '';

                    // verify the passwordless auth link
                    verifySignInLinkAndLogin(saved_email_native, authLink);
                }
            }
        });

        // verify passwordless, email login link on web
        if (
            !Capacitor.isNativePlatform() &&
            saved_email &&
            !isShareViewerPath(window.location.pathname)
        ) {
            verifySignInLinkAndLogin(saved_email, window.location.href);
        }
    }, [saved_email]);

    useEffect(() => {
        if (!saved_email && !isKeycloak) {
            verifyAppleLogin();
        }
    }, []);

    // Backfill consent logic for existing users — skipped for minors (AI disabled)
    useEffect(() => {
        const handleBackfillConsent = async () => {
            if (
                !isOnboardingOpen &&
                !currentLCNUserLoading &&
                currentLCNUser &&
                currentUser &&
                isAiEnabled
            ) {
                try {
                    // Use the reusable network consent mutation with backfill check
                    await networkConsentMutation.mutateAsync({
                        checkExistingConsent: true,
                        queryClient,
                    });
                } catch (error) {
                    log.error('Backfill consent error (non-blocking)', error);
                }
            }
        };

        handleBackfillConsent();
    }, [currentLCNUser, currentLCNUserLoading, currentUser, isAiEnabled, isOnboardingOpen]);

    // NOTE: <Modals /> must stay mounted across the `initLoading` splash AND
    // outside the root <GenericErrorBoundary>. During new-user key setup the
    // coordinator transitions needs_setup → deriving_key → ready, flipping
    // `initLoading` true for a moment. If <Modals /> were torn down (e.g.
    // behind an early `return <LoginLoadingPage />`), any open modal — like the
    // onboarding flow — would have its component instance destroyed and
    // recreated, resetting its internal step state (bouncing the user back to
    // the age gate). Keeping it as a persistent sibling of the loader/app
    // content preserves the live modal instance across the transition. It
    // An explicit ClassLink account handoff is the exception: it discards prompt
    // instances from the account being replaced. The ordinary modal host
    // must also survive error fallbacks: the LC-2086 feedback flow lets an
    // error boundary open a feedback composer through the modal host, so the
    // host cannot unmount when the guarded surface swaps to its fallback.
    return (
        <SharedI18nProvider>
            {/* Best-effort mirror of the active locale to the LCN profile
                so the backend can localize server-sent notifications/emails.
                Render-less; mounted here (inside the root LocaleProvider + the
                authenticated subtree) so useLocale()/useGetProfile() work. */}
            <LocaleProfileSync />
            <GenericErrorBoundary>
                <div id="app-router" style={{ display: `${showScanner ? 'none' : 'block'}` }}>
                    {showOfflineBootGate ? (
                        <OfflineBootGate />
                    ) : (
                        <ClassLinkRouteGate
                            handlerKey={location.key}
                            page={classLinkPage}
                            showDestinationProgress={showDestinationProgress}
                            initializing={initLoading}
                            onSignInComplete={onClassLinkSignInComplete}
                        >
                            {initLoading ? (
                                <LoginLoadingPage />
                            ) : (
                                <>
                                    <a
                                        href="#main"
                                        onClick={event => {
                                            event.preventDefault();
                                            document.getElementById('main')?.focus();
                                        }}
                                        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:left-4 focus-visible:top-4 focus-visible:z-[10000] focus-visible:rounded-[20px] focus-visible:bg-white focus-visible:px-4 focus-visible:py-3 focus-visible:text-sm focus-visible:font-medium focus-visible:text-grayscale-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                                    >
                                        Skip to main content
                                    </a>
                                    <AppSplitPane
                                        contentId="main"
                                        className={
                                            collapsed
                                                ? 'side-menu-split-pane-container-collapsed'
                                                : 'side-menu-split-pane-container-visible'
                                        }
                                    >
                                        <GenericErrorBoundary>
                                            {isLoggedIn && !hideSideMenu && (
                                                <SideMenu branding={BrandingEnum.learncard} />
                                            )}
                                            <div id="main" tabIndex={-1} className="w-full">
                                                <MobileNavBar />
                                            </div>
                                        </GenericErrorBoundary>
                                    </AppSplitPane>
                                </>
                            )}
                        </ClassLinkRouteGate>
                    )}
                </div>
            </GenericErrorBoundary>
            <ClassLinkAwareModals suspended={signInHandoff} />
        </SharedI18nProvider>
    );
};

export default AppRouter;
