/**
 * @learncard/email-templates
 *
 * Git-managed, tenant-branded email and SMS templates for LearnCard services.
 *
 * Usage:
 *   import { renderEmail, renderSms, resolveBranding } from '@learncard/email-templates';
 *
 *   const { html, text, subject } = await renderEmail('inbox-claim', branding, {
 *       claimUrl: 'https://...',
 *       credential: { name: 'Badge' },
 *       issuer: { name: 'Acme' },
 *   });
 */

// Branding
export { resolveBranding, DEFAULT_BRANDING } from './branding';
export type { TenantBranding } from './branding';

// i18n (LC-1902)
export { resolveCatalogLocale } from './i18n';
export type { NotificationLocale } from './i18n';

// Email rendering. React, @react-email and every template (prismjs and prettier
// come with them) load on the first render, not when a service imports this barrel
// for branding or tenant helpers: that eager load cost every Lambda cold start ~140 ms.
import type * as RenderModule from './render';

export const renderEmail: typeof RenderModule.renderEmail = async (
    templateId,
    branding,
    data,
    locale
) => (await import('./render')).renderEmail(templateId, branding, data, locale);
export type { RenderedEmail, TemplateId, TemplateDataMap } from './render';
export type {
    VerificationCodeData,
    EmailVerificationData,
    InboxClaimData,
    GuardianApprovalData,
    AccountApprovedData,
    RecoveryKeyData,
    EndorsementRequestData,
    CredentialAwaitingGuardianData,
    GuardianApprovedClaimData,
    GuardianCredentialApprovalData,
    GuardianEmailOtpData,
    GuardianRejectedCredentialData,
    CredentialUpdatedData,
    AccountSignInChangedData,
    EscrowHoldStartedData,
    EscrowHoldReminderData,
    EscrowHoldReleasedData,
    EscrowHoldCancelledData,
    EscrowPinLockedData,
    EscrowPinSignInData,
    AccountSecuredData,
    EscrowResetStartedData,
    SignInEmailChangedData,
    ContractRequestInviteData,
} from './render';
export type { EscrowHoldCancelledReason } from './templates/escrow-hold-cancelled';

// SMS rendering
export { renderSms } from './sms';
export type {
    SmsTemplateId,
    SmsTemplateDataMap,
    SmsInboxClaimData,
    SmsVerificationData,
} from './sms';

// Server-side tenant resolution
export {
    resolveTenantFromRequest,
    registerOriginMapping,
    registerTenantBranding,
} from './tenant-registry';
export type { ResolvedTenant, RequestHeaders } from './tenant-registry';

// Template components are intentionally NOT re-exported from the barrel.
// They contain JSX (.tsx) and would force every transitive consumer to
// configure `jsx` in their tsconfig. Use renderEmail() / renderSms() instead.
// For direct component access (testing / preview), import from
// '@learncard/email-templates/src/templates' explicitly.

export type { AnnouncementData } from './render';
