import { useHcpEnabled } from './pages/hcp/useHcpEnabled';
import UnsubscribePage from './pages/unsubscribe/UnsubscribePage';
import React, { Suspense } from 'react';
import { Redirect, Route, Switch, useLocation } from 'react-router-dom';
import type { RouteComponentProps, RouteProps } from 'react-router-dom';
import { useFlags } from 'launchdarkly-react-client-sdk';
import {
    DIDAuthModal,
    VCClaimModalController,
    useIsLoggedIn,
    lazyWithRetry,
    ChunkBoundary,
    InAppMessageDeepLinkRoute,
    getInAppMessageEntryPath,
} from 'learn-card-base';

import { usePathwaysEnabled } from './pages/pathways/hooks/usePathwaysEnabled';
import { useDashboardAsHome } from './pages/dashboard/hooks/useDashboardAsHome';
import { environment } from './config/environment';
import * as Sentry from '@sentry/react';

import GenericErrorBoundary from './components/generic/GenericErrorBoundary';
import { prefetchChunk, waitForPrefetch } from './helpers/prefetchChunk';
import { ROUTE_WARM_KEYS, type PrefetchChunkKey } from './buildPlugins/chunkPrefetchList';

const CampaignsPage = lazyWithRetry(() => import('./pages/campaigns/CampaignsPage'));
const WalletPage = lazyWithRetry(() => import('./pages/wallet/WalletPage'));
import {
    DashboardPageRoute,
    preloadDashboardPage,
    warmDashboardPage,
} from './pages/dashboard/DashboardPageRoute';
const LaunchPad = lazyWithRetry(() => import('./pages/launchPad/LaunchPad'));
const MyAppsLanding = lazyWithRetry(() => import('./pages/myApps/MyAppsLanding'));
const EmbedAppFullScreen = lazyWithRetry(() => import('./pages/launchPad/EmbedAppFullScreen'));
const AppListingPage = lazyWithRetry(() => import('./pages/launchPad/AppListingPage'));
const NotificationsPage = lazyWithRetry(
    () => import('./pages/notificationsPage/NotificationsPage')
);
const LoginPage = lazyWithRetry(() => import('./pages/login/LoginPage'));
const CancelRecoveryPage = lazyWithRetry(() => import('./pages/recovery/CancelRecoveryPage'));
const SecureAccountPage = lazyWithRetry(() => import('./pages/recovery/SecureAccountPage'));
const AchievementsPage = lazyWithRetry(() => import('./pages/achievements/AchievementsPage'));
const QualificationsPage = lazyWithRetry(() => import('./pages/qualifications/QualificationsPage'));

const IdsPage = lazyWithRetry(() => import('./pages/ids/IdsPage'));

const LearningHistoryPage = lazyWithRetry(
    () => import('./pages/learninghistory/LearningHistoryPage')
);
const WorkHistoryPage = lazyWithRetry(() => import('./pages/workhistory/WorkHistoryPage'));
import DelayedFallback from './components/generic/DelayedFallback';
import RouteTransitionLoader from './components/generic/RouteTransitionLoader';

const CurrenciesPage = lazyWithRetry(() => import('./pages/currencies/CurrenciesPage'));
const CredentialStorage = lazyWithRetry(
    () => import('./pages/credentialStorage/CredentialStorage')
);
const CredentialStorageGet = lazyWithRetry(
    () => import('./pages/credentialStorage/CredentialStorageGet')
);
const AddressBook = lazyWithRetry(() => import('./pages/addressBook/AddressBook'));
const BoostCMS = lazyWithRetry(() => import('./components/boost/boostCMS/BoostCMS'));
const UpdateBoostCMS = lazyWithRetry(() => import('./components/boost/boostCMS/UpdateBoostCMS'));
const IssueCredentialPage = lazyWithRetry(() => import('./pages/issue/IssueCredentialPage'));
const BoostAFriendPage = lazyWithRetry(() => import('./pages/boostAFriend/BoostAFriendPage'));
const SkillsPage = lazyWithRetry(() => import('./pages/skills/SkillsPage'));
const AiInsights = lazyWithRetry(() => import('./pages/ai-insights/AiInsights'));
const HcpPage = lazyWithRetry(() => import('./pages/hcp/HcpPage'));
const HcpConnectPage = lazyWithRetry(() => import('./pages/hcp/HcpConnectPage'));
const ConnectAppPage = lazyWithRetry(() => import('./pages/hcp/ConnectAppPage'));
const PrivacySettingsPage = lazyWithRetry(
    () => import('./pages/privacy-settings/PrivacySettingsPage')
);
const ResumeBuilderPage = lazyWithRetry(() => import('./pages/resume-builder/ResumeBuilderPage'));
const VerifySharedResume = lazyWithRetry(() => import('./pages/resume-builder/VerifySharedResume'));
const AiPathways = lazyWithRetry(() => import('./pages/ai-pathways/AiPathways'));
const MyAssistantPage = lazyWithRetry(() => import('./pages/my-assistant/MyAssistantPage'));
const PathwaysShell = lazyWithRetry(() => import('./pages/pathways/PathwaysShell'));
const ShareLinkViewer = lazyWithRetry(() => import('./components/share-links/ShareLinkViewer'));
const ViewCredsBundle = lazyWithRetry(() => import('./components/creds-bundle/ViewCredsBundle'));
const ViewSharedBoost = lazyWithRetry(() => import('./components/creds-bundle/ViewSharedBoost'));
const MembershipPage = lazyWithRetry(() => import('./pages/membership/MembershipPage'));
const ConnectPage = lazyWithRetry(() => import('./pages/connectPage/ConnectPage'));
const InvitePage = lazyWithRetry(() => import('./pages/invitePage/InvitePage'));
const CredentialExchange = lazyWithRetry(
    () => import('./pages/credentialStorage/CredentialExchange')
);
const VprQueryByExample = lazyWithRetry(
    () => import('./pages/credentialStorage/vpr/VprQueryByExample')
);
const ViewCredentialsSharedWithApp = lazyWithRetry(
    () => import('learn-card-base/components/sharecreds/ViewCredentialsSharedWithApp')
);
const ShareCredentialsWithApp = lazyWithRetry(
    () => import('learn-card-base/components/sharecreds/ShareCredentialsWithApp')
);
const ExternalConsentFlowDoor = lazyWithRetry(
    () => import('./pages/consentFlow/ExternalConsentFlowDoor')
);
const ContractUpdateReviewRoute = lazyWithRetry(
    () => import('./pages/consentFlow/ContractUpdateReviewRoute')
);
const WalletServiceWorker = lazyWithRetry(
    () => import('./pages/walletServiceWorker/WalletServiceWorker')
);
const ClaimBoost = lazyWithRetry(() => import('./pages/claimBoost/ClaimBoost'));
const ApproveAccount = lazyWithRetry(() => import('./pages/approveAccount/ApproveAccount'));

const SocialBadgesPage = lazyWithRetry(() => import('./pages/socialBadgesPage/SocialBadgesPage'));

import { LoadingPage2 } from './pages/loadingPage/LoadingPage';
import {
    FallbackMarker,
    markDashboardPath,
    useDashboardPathMark,
} from './helpers/dashboardPathMarks';
const markRoutesFallbackTimer = () => markDashboardPath('routes_fallback_timer', true);
const AccomplishmentsPage = lazyWithRetry(
    () => import('./pages/accomplishments/AccomplishmentsPage')
);
const AccommodationsPage = lazyWithRetry(() => import('./pages/accommodations/AccommodationsPage'));

const CustomWallet = lazyWithRetry(() => import('./pages/hidden/CustomWallet'));
const ClaimFromDashboard = lazyWithRetry(
    () => import('./pages/claim-from-dashboard/ClaimFromDashboard')
);
const ClaimFromRequest = lazyWithRetry(() => import('./pages/claim-from-request/ClaimFromRequest'));
const Oid4vciExchange = lazyWithRetry(() => import('./pages/oid4vci/Oid4vciExchange'));
const Oid4vpExchange = lazyWithRetry(() => import('./pages/oid4vp/Oid4vpExchange'));
const NativeDigitalCredentialFlow = lazyWithRetry(
    () => import('./native-digital-credentials/NativeDigitalCredentialFlow')
);
const InteractionsPage = lazyWithRetry(() => import('./pages/interactions/InteractionsPage'));
const GuardianCredentialApprovalPage = lazyWithRetry(
    () => import('./pages/interactions/GuardianCredentialApprovalPage')
);
const GuardianAccountApprovalPage = lazyWithRetry(
    () => import('./pages/interactions/GuardianAccountApprovalPage')
);
const DeveloperSignInPage = lazyWithRetry(() => import('./pages/developer/DeveloperSignInPage'));
const PublishSignInGate = lazyWithRetry(
    () => import('./pages/appStoreDeveloper/submit/PublishSignInGate')
);
const FamilyPage = lazyWithRetry(() => import('./pages/familyPage/FamilyPage'));
const SchoolConnectPage = lazyWithRetry(() => import('./pages/schoolConnect/SchoolConnectPage'));
const AuthHandoff = lazyWithRetry(() => import('./pages/auth/AuthHandoff'));
const ClassLinkCallback = lazyWithRetry(() => import('./pages/auth/ClassLinkCallback'));
const ClassLinkStart = lazyWithRetry(() => import('./pages/auth/ClassLinkStart'));

// App Store Developer Portal
const DeveloperPortalRoutes = lazyWithRetry(
    () => import('./pages/appStoreDeveloper/DeveloperPortalRoutes')
);
const AppStoreAdminDashboard = lazyWithRetry(() => import('./pages/appStoreAdmin/AdminDashboard'));
const DeveloperPortalProvider = lazyWithRetry(() =>
    import('./pages/appStoreDeveloper/DeveloperPortalContext').then(m => ({
        default: m.DeveloperPortalProvider,
    }))
);

// Wrapper to provide DeveloperPortalContext for admin dashboard
const AppStoreAdminWithProvider: React.FC = () => (
    <Suspense
        fallback={
            <DelayedFallback delayMs={200}>
                <RouteTransitionLoader />
            </DelayedFallback>
        }
    >
        <DeveloperPortalProvider>
            <AppStoreAdminDashboard />
        </DeveloperPortalProvider>
    </Suspense>
);
const DevCli = lazyWithRetry(() => import('./pages/devCli/DevCli'));
const ClrTranscriptRendererDemo = lazyWithRetry(
    () => import('./pages/dev/ClrTranscriptRendererDemo')
);
const AiPathwaysDiscovery = lazyWithRetry(
    () => import('./pages/ai-pathways/ai-pathways-discovery/AiPathwaysDiscovery')
);
const AiSessionTopicsContainer = lazyWithRetry(
    () => import('./components/ai-sessions/AiSessionTopicsContainer')
);
const AiSessionsContainer = lazyWithRetry(
    () => import('./components/ai-sessions/AiSessionsContainer')
);
const UserVerifyEmail = lazyWithRetry(
    () => import('./components/user-profile/UserContact/UserVerifyEmail')
);
const LearnCardAiChatBot = lazyWithRetry(
    () => import('./components/new-ai-session/LearnCardAiChatBot/LearnCardAiChatBot')
);

const TermsOfServicePage = lazyWithRetry(() => import('./pages/legal/TermsOfServicePage'));
const PrivacyPolicyPage = lazyWithRetry(() => import('./pages/legal/PrivacyPolicyPage'));

// Create Custom Sentry Route component
// https://docs.sentry.io/platforms/javascript/guides/react/configuration/integrations/react-router/#react-router-v4v5
const SentryRoute = Sentry.withSentryRouting(Route);

const PrivateRoute = ({
    component: Component,
    ...rest
}: Omit<RouteProps, 'component'> & { component: React.ComponentType<RouteComponentProps> }) => {
    const isLoggedIn = useIsLoggedIn();
    const location = useLocation();

    return isLoggedIn ? (
        <SentryRoute {...rest} render={props => <Component {...props} {...rest} />} />
    ) : (
        <Redirect
            to={
                rest.path === '/m/:messageId'
                    ? `/login?redirectTo=${encodeURIComponent(getInAppMessageEntryPath(location.pathname))}`
                    : rest.path === '/notifications'
                      ? '/login?redirectTo=%2Fnotifications'
                      : rest.path === '/account/secure'
                        ? '/login?redirectTo=%2Faccount%2Fsecure'
                        : rest.path === '/hcp' ||
                            rest.path === '/hcp/connect' ||
                            rest.path === '/connect-app'
                          ? `/login?redirectTo=${encodeURIComponent(location.pathname + location.search)}`
                          : '/login'
            }
        />
    );
};

// Publish links arrive from app builders, often before the developer has an account.
const PublishFromManifestRoute: React.FC = () => {
    const isLoggedIn = useIsLoggedIn();

    return isLoggedIn ? <DeveloperPortalRoutes /> : <PublishSignInGate />;
};

export const Routes: React.FC = () => {
    markDashboardPath('routes_render');
    useDashboardPathMark('routes_commit');
    const isLoggedIn = useIsLoggedIn();
    const location = useLocation<{ background: any }>();
    const flags = useFlags();
    const hcpEnabled = useHcpEnabled();
    const learnCardAssistantEnabled = environment.DEV || Boolean(flags.enableLearnCardAssistant);
    // Pathways v2 visibility — see `usePathwaysEnabled` for the
    // tenant + LaunchDarkly layering. Same hook is used by the side
    // menu so the route and the nav link can't drift.
    const pathwaysEnabled = usePathwaysEnabled();
    // Dashboard-as-home gate — see `useDashboardAsHome`. When off, the `/`
    // post-login redirect lands on `/wallet` (legacy home) exactly as before;
    // the `/dashboard` route stays mounted regardless so existing deep links
    // (e.g. consent-flow `?connected=true` returns) never 404.
    const dashboardAsHome = useDashboardAsHome();

    // The `backgroundLocation` state is the location that we were at when one of
    // it's what is displayed in the background when we open the modal route
    const background = location.state && location?.state?.background;

    return (
        <ChunkBoundary>
            <Suspense
                fallback={
                    <FallbackMarker boundary="routes">
                        <DelayedFallback delayMs={200} onShow={markRoutesFallbackTimer}>
                            <RouteTransitionLoader />
                        </DelayedFallback>
                    </FallbackMarker>
                }
            >
                <GenericErrorBoundary>
                    <Switch location={background || location}>
                        <SentryRoute exact path="/recovery/cancel" component={CancelRecoveryPage} />
                        <Route exact path="/s/:id" component={ShareLinkViewer} />
                        <SentryRoute exact path="/unsubscribe" component={UnsubscribePage} />
                        <SentryRoute exact path="/login" component={LoginPage} />
                        <SentryRoute
                            exact
                            path="/developer/sign-in"
                            component={DeveloperSignInPage}
                        />
                        <SentryRoute exact path="/__/auth/action" component={LoginPage} />
                        <SentryRoute exact path="/legal/terms" component={TermsOfServicePage} />
                        <SentryRoute exact path="/legal/privacy" component={PrivacyPolicyPage} />
                        <SentryRoute
                            exact
                            path="/share-creds/:uri/:seed"
                            component={ViewCredsBundle}
                        />
                        <SentryRoute exact path="/auth/handoff" component={AuthHandoff} />
                        <SentryRoute
                            exact
                            path="/auth/classlink/callback"
                            component={ClassLinkCallback}
                        />
                        <SentryRoute
                            exact
                            path="/auth/classlink/start"
                            component={ClassLinkStart}
                        />
                        <SentryRoute exact path="/share-boost" component={ViewSharedBoost} />
                        <SentryRoute exact path="/verify/resume" component={VerifySharedResume} />
                        <SentryRoute path="/waitingsofa" children={<LoadingPage2 />} />
                        <PrivateRoute
                            exact
                            path="/share-creds/:uri/:seed"
                            component={ViewCredsBundle}
                        />
                        <PrivateRoute exact path="/dashboard" component={DashboardPageRoute} />
                        <PrivateRoute exact path="/home" component={WalletPage} />
                        <PrivateRoute exact path="/wallet" component={WalletPage} />
                        <PrivateRoute exact path="/passport" component={WalletPage} />
                        <PrivateRoute exact path="/launchpad" component={MyAppsLanding} />
                        <PrivateRoute exact path="/launchpad/browse" component={LaunchPad} />
                        <PrivateRoute exact path="/apps/:appId" component={EmbedAppFullScreen} />
                        <PrivateRoute
                            exact
                            path="/m/:messageId"
                            component={InAppMessageDeepLinkRoute}
                        />
                        <SentryRoute exact path="/app/:listingId" component={AppListingPage} />

                        <SentryRoute
                            exact
                            path="/app-store/developer/submit"
                            component={PublishFromManifestRoute}
                        />

                        {/* App Store Developer Portal - all routes wrapped in context provider */}
                        <PrivateRoute
                            path="/app-store/developer"
                            component={DeveloperPortalRoutes}
                        />

                        <PrivateRoute
                            exact
                            path="/app-store/admin"
                            component={AppStoreAdminWithProvider}
                        />

                        <SentryRoute path="/admin/campaigns" component={CampaignsPage} />

                        <PrivateRoute exact path="/notifications" component={NotificationsPage} />
                        {/* Linked from the "New device signed in with your PIN" email. */}
                        <PrivateRoute exact path="/account/secure" component={SecureAccountPage} />
                        <PrivateRoute exact path="/contacts" component={AddressBook} />
                        <PrivateRoute exact path="/contacts/pending" component={AddressBook} />
                        <PrivateRoute exact path="/contacts/requests" component={AddressBook} />
                        <PrivateRoute exact path="/contacts/blocked" component={AddressBook} />
                        <PrivateRoute exact path="/contacts/search" component={AddressBook} />
                        <PrivateRoute exact path="/socialBadges" component={SocialBadgesPage} />
                        <PrivateRoute exact path="/achievements" component={AchievementsPage} />
                        <PrivateRoute exact path="/qualifications" component={QualificationsPage} />
                        <PrivateRoute
                            exact
                            path="/accomplishments"
                            component={AccomplishmentsPage}
                        />
                        <PrivateRoute exact path="/accommodations" component={AccommodationsPage} />
                        <PrivateRoute exact path="/currencies" component={CurrenciesPage} />
                        <PrivateRoute exact path="/ids" component={IdsPage} />
                        <PrivateRoute exact path="/memberships" component={MembershipPage} />
                        <PrivateRoute exact path="/workhistory" component={WorkHistoryPage} />
                        <PrivateRoute exact path="/families" component={FamilyPage} />
                        <PrivateRoute exact path="/school-connect" component={SchoolConnectPage} />
                        <PrivateRoute exact path="/skills" component={SkillsPage} />
                        <PrivateRoute exact path="/ai/insights" component={AiInsights} />
                        {learnCardAssistantEnabled && (
                            <PrivateRoute exact path="/ai/assistant" component={MyAssistantPage} />
                        )}
                        <PrivateRoute
                            exact
                            path="/privacy-and-data"
                            component={PrivacySettingsPage}
                        />
                        {hcpEnabled && <PrivateRoute exact path="/hcp" component={HcpPage} />}
                        {hcpEnabled && (
                            <PrivateRoute exact path="/hcp/connect" component={HcpConnectPage} />
                        )}
                        {/* LC-2464: production MCP sign-in consent; not behind enableHcp. */}
                        <PrivateRoute exact path="/connect-app" component={ConnectAppPage} />
                        <PrivateRoute exact path="/resume-builder" component={ResumeBuilderPage} />
                        <PrivateRoute exact path="/ai/pathways" component={AiPathways} />
                        <Route
                            exact
                            path="/ai/pathways/discovery"
                            component={AiPathwaysDiscovery}
                        />
                        {/*
                         * Pathways v2 — greenfield alongside the existing
                         * /ai/pathways feature. Gated by `usePathwaysEnabled`
                         * (tenant `features.pathways` AND LaunchDarkly
                         * `enableJourneys`, both default off). See
                         * pages/pathways/docs/architecture.md.
                         */}
                        {pathwaysEnabled && (
                            <PrivateRoute path="/pathways" component={PathwaysShell} />
                        )}
                        <PrivateRoute
                            exact
                            path="/learninghistory"
                            component={LearningHistoryPage}
                        />
                        <PrivateRoute exact path="/boost" component={BoostCMS} />
                        <PrivateRoute exact path="/boost/update" component={UpdateBoostCMS} />
                        <PrivateRoute exact path="/issue" component={IssueCredentialPage} />
                        <PrivateRoute exact path="/boost-a-friend" component={BoostAFriendPage} />
                        <PrivateRoute exact path="/test" component={VprQueryByExample} />
                        <SentryRoute exact path="/wallet-worker" component={WalletServiceWorker} />
                        <PrivateRoute exact path="/store" component={CredentialStorage} />
                        <PrivateRoute exact path="/exchange" component={CredentialExchange} />
                        <PrivateRoute exact path="/get" component={CredentialStorageGet} />

                        <PrivateRoute
                            exact
                            path="/ai/topics"
                            component={AiSessionTopicsContainer}
                        />
                        <PrivateRoute exact path="/ai/sessions" component={AiSessionsContainer} />

                        <SentryRoute
                            path="/claim-credential/:uri"
                            children={<VCClaimModalController />}
                        />
                        <SentryRoute path="/did-auth/:challenge" children={<DIDAuthModal />} />

                        <SentryRoute exact path="/connect" component={ConnectPage} />
                        <SentryRoute exact path="/connect/:profileId" component={ConnectPage} />
                        <SentryRoute exact path="/invite" component={InvitePage} />
                        <SentryRoute exact path="/claim/boost" component={ClaimBoost} />
                        <SentryRoute exact path="/approve-account" component={ApproveAccount} />
                        <SentryRoute
                            exact
                            path="/claim/from-dashboard"
                            component={ClaimFromDashboard}
                        />
                        <SentryRoute
                            exact
                            path="/interactions/guardian-credential-approval/:token"
                            component={GuardianCredentialApprovalPage}
                        />
                        <SentryRoute
                            exact
                            path="/interactions/guardian-approval/:token"
                            component={GuardianAccountApprovalPage}
                        />
                        <SentryRoute path="/interactions/*" component={InteractionsPage} />
                        <SentryRoute exact path="/request" component={ClaimFromRequest} />
                        <SentryRoute exact path="/oid4vci" component={Oid4vciExchange} />
                        <SentryRoute exact path="/oid4vp" component={Oid4vpExchange} />
                        <SentryRoute
                            exact
                            path="/native-digital-credentials"
                            component={NativeDigitalCredentialFlow}
                        />

                        <SentryRoute
                            exact
                            path="/consent-flow"
                            component={ExternalConsentFlowDoor}
                        />
                        <SentryRoute
                            exact
                            path="/consent-flow-login"
                            render={() => <ExternalConsentFlowDoor login />}
                        />
                        <SentryRoute exact path="/consent-flow-sync-data" component={LaunchPad} />
                        <PrivateRoute
                            exact
                            path="/consent-flow/review"
                            component={ContractUpdateReviewRoute}
                        />

                        <PrivateRoute
                            exact
                            path="/select-credentials/:profileId"
                            component={ShareCredentialsWithApp}
                        />
                        <PrivateRoute
                            exact
                            path="/view-shared-credentials/:profileId"
                            component={ViewCredentialsSharedWithApp}
                        />
                        <PrivateRoute path="/chats" component={LearnCardAiChatBot} />

                        <SentryRoute
                            exact
                            path="/"
                            render={() => {
                                markDashboardPath(
                                    isLoggedIn ? 'root_redirect' : 'root_redirect_login'
                                );
                                return isLoggedIn ? (
                                    <Redirect to={dashboardAsHome ? '/dashboard' : '/wallet'} />
                                ) : (
                                    <Redirect to="/login" />
                                );
                            }}
                        />

                        <SentryRoute exact path="/verify-email" component={UserVerifyEmail} />

                        <Route exact path="/hidden/custom-wallet" component={CustomWallet} />

                        <Redirect from="/hidden/seed" to="/developer/sign-in" />

                        <PrivateRoute exact path="/cli" component={DevCli} />
                        <SentryRoute
                            exact
                            path="/dev/clr-transcript"
                            component={ClrTranscriptRendererDemo}
                        />
                    </Switch>
                </GenericErrorBoundary>
            </Suspense>
        </ChunkBoundary>
    );
};

/** Paths gated behind the AI feature flag — only prefetch when enabled. */
const AI_GATED_PATHS = new Set([
    '/ai/assistant',
    '/ai/insights',
    '/ai/pathways',
    '/ai/topics',
    '/ai/sessions',
]);

/**
 * Path-keyed navigation helper for routes reachable from the wallet, side menu, and
 * mobile nav. Consumers (WalletPage's category handler, PreloadingLink, etc.)
 * await the matching entry before calling history.push: it waits for any in-flight
 * fetch() warm-up, then import()s so the current page stays mounted (no Suspense
 * fallback flash). Speculative warm-up uses warmRoute / prefetchRoutes instead.
 */
/**
 * Wait for any in-flight fetch() warm-up, then import the route module. Used right before
 * navigation so the Suspense fallback doesn't flash. Speculative warm-up never calls this —
 * see warmRoute / prefetchRoutes, which only fetch().
 */
const warmThenImport =
    (key: PrefetchChunkKey, preload: () => Promise<void>) => async (): Promise<void> => {
        await waitForPrefetch(key);
        await preload();
    };

export const ROUTE_PRELOAD: Record<string, () => Promise<void>> = {
    '/dashboard': warmThenImport('dashboard', preloadDashboardPage),
    // Wallet (Passport) — same chunk for all three aliases.
    '/passport': warmThenImport('wallet', () => WalletPage.preload()),
    '/wallet': warmThenImport('wallet', () => WalletPage.preload()),
    '/home': warmThenImport('wallet', () => WalletPage.preload()),
    // Wallet category routes (also rendered as squares on /wallet).
    '/skills': warmThenImport('skills', () => SkillsPage.preload()),
    '/socialBadges': warmThenImport('social-badges', () => SocialBadgesPage.preload()),
    '/achievements': warmThenImport('achievements', () => AchievementsPage.preload()),
    '/qualifications': warmThenImport('qualifications', () => QualificationsPage.preload()),
    '/learninghistory': warmThenImport('learning-history', () => LearningHistoryPage.preload()),
    '/accomplishments': warmThenImport('accomplishments', () => AccomplishmentsPage.preload()),
    '/accommodations': warmThenImport('accommodations', () => AccommodationsPage.preload()),
    '/workhistory': warmThenImport('work-history', () => WorkHistoryPage.preload()),
    '/families': warmThenImport('families', () => FamilyPage.preload()),
    '/school-connect': warmThenImport('school-connect', () => SchoolConnectPage.preload()),
    '/ids': warmThenImport('ids', () => IdsPage.preload()),
    '/memberships': warmThenImport('memberships', () => MembershipPage.preload()),
    '/currencies': warmThenImport('currencies', () => CurrenciesPage.preload()),
    // AI routes — gated by the AI feature flag in prefetchRoutes.
    '/ai/assistant': warmThenImport('ai-assistant', () => MyAssistantPage.preload()),
    '/ai/insights': warmThenImport('ai-insights', () => AiInsights.preload()),
    '/ai/pathways': warmThenImport('ai-pathways', () => AiPathways.preload()),
    '/ai/topics': warmThenImport('ai-topics', () => AiSessionTopicsContainer.preload()),
    '/ai/sessions': warmThenImport('ai-sessions', () => AiSessionsContainer.preload()),
    // Side menu root links.
    '/launchpad': warmThenImport('launchpad', () => MyAppsLanding.preload()),
    '/launchpad/browse': warmThenImport('launchpad-browse', () => LaunchPad.preload()),
    '/contacts': warmThenImport('contacts', () => AddressBook.preload()),
    '/notifications': warmThenImport('notifications', () => NotificationsPage.preload()),
    // Mobile navbar / wallet header.
    '/boost': warmThenImport('boost', () => BoostCMS.preload()),
    '/issue': warmThenImport('issue', () => IssueCredentialPage.preload()),
    '/boost-a-friend': warmThenImport('boost-a-friend', () => BoostAFriendPage.preload()),
    // Other commonly side-menu-linked routes.
    '/privacy-and-data': warmThenImport('privacy-and-data', () => PrivacySettingsPage.preload()),
    '/resume-builder': warmThenImport('resume-builder', () => ResumeBuilderPage.preload()),
};

interface PrefetchOptions {
    /** When false, AI routes are skipped — the user can't access them anyway. */
    aiEnabled?: boolean;
}

/**
 * Warm a route's files into the HTTP cache with fetch() — never a speculative import()
 * that could poison the module map. Safe for idle, accept-screen, and early boot.
 *
 * `/dashboard` uses warmDashboardPage, which is also fetch-only. Import (and LC-2415
 * page_direct) happens only when dashboard is selected for navigation via ROUTE_PRELOAD.
 */
export const warmRoute = (path: string): void => {
    if (path === '/dashboard') {
        void warmDashboardPage();
        return;
    }
    const key = ROUTE_WARM_KEYS[path];
    if (key) void prefetchChunk(key);
};

/**
 * Idle-warm routes in ROUTE_WARM_KEYS so first-time navigation from anywhere
 * (wallet squares, side menu, mobile nav, deep links) lands on a warm HTTP
 * cache and the Suspense fallback never fires. Uses fetch(), not import(), so a
 * failed warm-up can't poison the module map. AI routes are skipped when the
 * caller indicates the user doesn't have AI access.
 */
export const prefetchRoutes = ({ aiEnabled = true }: PrefetchOptions = {}): void => {
    const ric: typeof window.requestIdleCallback | undefined = (window as any).requestIdleCallback;
    const schedule = (cb: () => void) => (ric ? ric(cb, { timeout: 2000 }) : setTimeout(cb, 200));

    schedule(() => {
        const warmed = new Set<PrefetchChunkKey>();
        Object.entries(ROUTE_WARM_KEYS).forEach(([path, key]) => {
            if (!aiEnabled && AI_GATED_PATHS.has(path)) return;
            if (warmed.has(key)) return;
            warmed.add(key);
            void prefetchChunk(key);
        });
    });
};
