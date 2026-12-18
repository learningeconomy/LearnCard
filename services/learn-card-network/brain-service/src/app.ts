import { environment } from '@environment';
import { t } from '@routes';
import { readableDeliveryRouter, type ReadableDeliveryRouter } from '@routes/readable-delivery';
import { boostsRouter, BoostsRouter } from '@routes/boosts';
import { claimHooksRouter, ClaimHooksRouter } from '@routes/claim-hooks';
import { profilesRouter, ProfilesRouter } from '@routes/profiles';
import { profileManagersRouter, ProfileManagersRouter } from '@routes/profile-manager';
import { credentialsRouter, CredentialsRouter } from '@routes/credentials';
import { credentialRefreshesRouter, CredentialRefreshesRouter } from '@routes/credential-refreshes';
import { presentationsRouter, PresentationsRouter } from '@routes/presentations';
import { storageRouter, StorageRouter } from '@routes/storage';
import { utilitiesRouter, UtilitiesRouter } from '@routes/utilities';
import { contractsRouter, ContractsRouter } from '@routes/contracts';
import { referralPromotionRouter, type ReferralPromotionRouter } from '@routes/referral-promotion';
import { didMetadataRouter, DidMetadataRouter } from '@routes/did-metadata';
import { authGrantsRouter, AuthGrantsRouter } from '@routes/auth-grants';
import { delegateGrantsRouter, DelegateGrantsRouter } from '@routes/delegate-grants';
import { recognitionRouter, type RecognitionRouter } from '@routes/recognition';
import { recognitionOAuthRouter, type RecognitionOAuthRouter } from '@routes/recognition-oauth';
import {
    recognitionPersonalSendRouter,
    type RecognitionPersonalSendRouter,
} from '@routes/recognition-personal-send';
import { workflowsRouter, WorkflowsRouter } from '@routes/workflows';
import { contactMethodsRouter, ContactMethodsRouter } from '@routes/contact-methods';
import { inboxRouter, InboxRouter } from '@routes/inbox';
import { skillFrameworksRouter, SkillFrameworksRouter } from '@routes/skill-frameworks';
import { skillsRouter, SkillsRouter } from '@routes/skills';
import { integrationsRouter, IntegrationsRouter } from '@routes/integrations';
import { appStoreRouter, AppStoreRouter } from '@routes/app-store';
import { campaignsRouter, CampaignsRouter } from '@routes/campaigns';
import { activityRouter, ActivityRouter } from '@routes/activity';
import { federationRouter, FederationRouter } from '@routes/federation';
import { shareLinksRouter, ShareLinksRouter } from '@routes/share-links';
import { publicShareLinksRouter, PublicShareLinksRouter } from '@routes/public-share-links';
import {
    clrChildEndorsementsRouter,
    type ClrChildEndorsementsRouter,
} from '@routes/clr-child-endorsements';
import {
    credentialSharePreviewsRouter,
    CredentialSharePreviewsRouter,
} from '@routes/credential-share-previews';
import { hcpRouter, HcpRouter } from './hcp';

/** For end-to-end testing, only available in test environment */
import { testRouter, TestRouter } from '@routes/test';

/** Perf bench routes — only mounted when ENABLE_BENCH_ROUTES is set */
import { benchRouter, BenchRouter } from '@routes/bench';

export { createContext } from '@routes';

export const appRouter = t.router<{
    readableDelivery: ReadableDeliveryRouter;
    boost: BoostsRouter;
    claimHook: ClaimHooksRouter;
    profile: ProfilesRouter;
    profileManager: ProfileManagersRouter;
    credential: CredentialsRouter;
    credentialRefresh: CredentialRefreshesRouter;
    presentation: PresentationsRouter;
    storage: StorageRouter;
    utilities: UtilitiesRouter;
    contracts: ContractsRouter;
    referralPromotion: ReferralPromotionRouter;
    didMetadata: DidMetadataRouter;
    authGrants: AuthGrantsRouter;
    delegateGrants: DelegateGrantsRouter;
    recognition: RecognitionRouter;
    recognitionOAuth: RecognitionOAuthRouter;
    recognitionPersonalSend: RecognitionPersonalSendRouter;
    workflows: WorkflowsRouter;
    contactMethods: ContactMethodsRouter;
    inbox: InboxRouter;
    skillFrameworks: SkillFrameworksRouter;
    skills: SkillsRouter;
    integrations: IntegrationsRouter;
    appStore: AppStoreRouter;
    campaigns: CampaignsRouter;
    activity: ActivityRouter;
    federation: FederationRouter;
    shareLinks: ShareLinksRouter;
    publicShareLinks: PublicShareLinksRouter;
    clrChildEndorsements: ClrChildEndorsementsRouter;
    credentialSharePreviews: CredentialSharePreviewsRouter;
    hcp: HcpRouter;
    test?: TestRouter;
    bench?: BenchRouter;
}>({
    readableDelivery: readableDeliveryRouter,
    boost: boostsRouter,
    claimHook: claimHooksRouter,
    profile: profilesRouter,
    profileManager: profileManagersRouter,
    credential: credentialsRouter,
    credentialRefresh: credentialRefreshesRouter,
    presentation: presentationsRouter,
    storage: storageRouter,
    utilities: utilitiesRouter,
    contracts: contractsRouter,
    referralPromotion: referralPromotionRouter,
    didMetadata: didMetadataRouter,
    authGrants: authGrantsRouter,
    delegateGrants: delegateGrantsRouter,
    recognition: recognitionRouter,
    recognitionOAuth: recognitionOAuthRouter,
    recognitionPersonalSend: recognitionPersonalSendRouter,
    workflows: workflowsRouter,
    contactMethods: contactMethodsRouter,
    inbox: inboxRouter,
    skillFrameworks: skillFrameworksRouter,
    skills: skillsRouter,
    integrations: integrationsRouter,
    appStore: appStoreRouter,
    campaigns: campaignsRouter,
    activity: activityRouter,
    federation: federationRouter,
    shareLinks: shareLinksRouter,
    publicShareLinks: publicShareLinksRouter,
    clrChildEndorsements: clrChildEndorsementsRouter,
    credentialSharePreviews: credentialSharePreviewsRouter,
    hcp: hcpRouter,
    test: environment.IS_E2E_TEST ? testRouter : undefined,
    bench: environment.ENABLE_BENCH_ROUTES ? benchRouter : undefined,
});

export type AppRouter = typeof appRouter;
