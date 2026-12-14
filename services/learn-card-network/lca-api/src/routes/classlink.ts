/**
 * Today, ClassLink sign-in bypasses Keycloak entirely: lca-api verifies the
 * ClassLink `id_token` directly and hands the app a Firebase custom token. Once
 * Keycloak becomes the primary broker in front of lca-api, ClassLink sign-in
 * would instead terminate in a short-lived lca-api login ticket rather than
 * a Firebase custom token. The flow: the student completes ClassLink's OIDC
 * code exchange against lca-api as today (code → `id_token` verification →
 * state-ID resolution), but instead of minting a Firebase token lca-api issues
 * a one-time ticket scoped to that user's stable
 * `identityKey = classlink:<tenant_id>:v1:<digest>`. The browser/app is then
 * redirected into Keycloak's existing `lca-api` identity-provider broker
 * (the same broker already used for native email/social sign-in — no new
 * ClassLink-specific Keycloak identity provider or Terraform module is needed)
 * and redeems that ticket as the broker's federation credential. Keycloak
 * resolves it to a local Keycloak user via the federated-identity record whose
 * `userId` equals the person's `AuthSubject.subject` — and because
 * `provision:keycloak` already pre-seeds that federated link for
 * ClassLink-only users by resolving their `subject` through `ClassLinkIdentity`
 * when no `email:` AuthSubject exists, the broker exchange lands on the same
 * account the wallet already uses, with no double-subject and no new identity
 * provider to provision or maintain.
 */
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { environment } from '@environment';
import { accountRoute, openRoute, t } from '@routes';
import app from '../firebase';
import { getClassLinkDiscovery } from '@helpers/classlink.helpers';
import {
    classLinkExchangeInput,
    classLinkNonce,
    getSchoolEmailClaim,
    classLinkRedirectUri,
    hasRecognizedClassLinkRole,
    isClassLinkStudent,
    requireClassLinkConfig,
    verifyClassLinkExchange,
} from '@helpers/classlinkExchange.helpers';
import { ClassLinkProviderUnavailable, ClassLinkTokenInvalid } from '@helpers/classlink.errors';
import { resolveStateStudentId } from '@helpers/classlink.stateId';
import { classLinkFirebaseUid, sealStateStudentId } from '@helpers/classlinkPii.helpers';
import { maybeClearExpiredStateStudentIds } from '@helpers/classlinkCleanup.helpers';
import {
    findClassLinkIdentityForAccount,
    getAccountDids,
    isOrphanedClassLinkIdentity,
    recordClassLinkIdentityDid,
} from '@helpers/classlinkContext.helpers';
import { clearNotStudentCache } from '@accesslayer/preferences/privacyLock';
import { deleteClassLinkDataForAccount } from '@helpers/classlinkDeletion.helpers';
import {
    canRenewSchoolEmailWithPlaceholder,
    getFirebaseUserByEmailOrUndefined,
    findSoleSchoolEmailIdentity,
    isSealedSchoolContactShared,
    persistClassLinkSchoolIdentity,
} from '@helpers/classlinkPrimaryEmail.helpers';
import {
    ensureClassLinkFirebaseUser,
    firebaseErrorCode,
    releaseClassLinkFirebaseEmail,
} from '@helpers/classlinkFirebaseUser.helpers';
import { isRateLimited, recordFailure } from '@helpers/rate-limit.helpers';
import {
    findAuthSubjectByIdentityKey,
    getOrCreateAuthSubject,
    getOrCreateAuthSubjectLinkedTo,
} from '../models/AuthSubject';
import {
    clearClassLinkIdentityPrimaryDid,
    findClassLinkIdentityByFirebaseUid,
    findClassLinkIdentityByIdentityKey,
    getClassLinkIdentitiesCollection,
    type MongoClassLinkIdentityType,
} from '../models/ClassLinkIdentity';
import { findUserKeyByAuthProvider, findUserKeyByDid } from '../models/UserKey';
import { enforceMinorPreferences } from '../models/Preferences';
import { personalEmailProcedures } from './classlinkPersonalEmail';
import { connectProcedures } from './classlinkConnect';

/**
 * Failed exchanges allowed per client IP per 10-minute window. Only failures that suggest
 * abuse (invalid or forged tokens, bad codes, nonce/PKCE mismatch) count, and the ceiling
 * is high because a whole school can share one NAT address.
 */
export const CLASSLINK_EXCHANGE_FAILURE_LIMIT = 200;

/** Shown when the school account's email already belongs to a LearnCard account. */
export const CLASSLINK_EMAIL_ACCOUNT_CONFLICT_MESSAGE =
    'You already have a LearnCard account with this email. Sign in the way you usually do, then connect your school account from School Connect.';

/** Shown when the account is already connected to a different school account. */
export const CLASSLINK_OTHER_SCHOOL_CONFLICT_MESSAGE =
    'This LearnCard account is already connected to a different school account.';

/**
 * Shown when the identity's Firebase uid was unlinked from its account (a recovery rebind or
 * "Secure my account") and the account still signs in with Firebase. School Connect from that
 * login moves the identity to it, with proof of ownership.
 */
export const CLASSLINK_ACCOUNT_MOVED_MESSAGE =
    'Your school account is connected to a LearnCard account that now signs in another way. Sign in the way you usually do, then reconnect your school account from School Connect.';

/**
 * Shown when the identity's Firebase uid was unlinked and the account has no Firebase login
 * (e.g. Keycloak only). School Connect cannot restore ClassLink sign-in for it, so it is not
 * suggested.
 */
export const CLASSLINK_ACCOUNT_MOVED_NO_FIREBASE_MESSAGE =
    'Your school account is connected to a LearnCard account that now signs in another way. Sign in the way you usually do.';

type ConflictReason = 'email_account' | 'other_school';

const conflict = (tenantId: string, reason: ConflictReason): never => {
    console.warn('classlink.link.conflict', { tenantId, reason });
    throw new TRPCError({
        code: 'CONFLICT',
        message:
            reason === 'other_school'
                ? CLASSLINK_OTHER_SCHOOL_CONFLICT_MESSAGE
                : CLASSLINK_EMAIL_ACCOUNT_CONFLICT_MESSAGE,
    });
};

/** Error name and code only, so unexpected failures can be alerted on without PII. */
const safeErrorDetail = (error: unknown): Record<string, unknown> => {
    const detail: Record<string, unknown> = {};
    if (error instanceof Error) detail.name = error.name;
    const code = firebaseErrorCode(error);
    if (typeof code === 'string' || typeof code === 'number') detail.code = code;
    return detail;
};

/**
 * Refuse to give an existing account a second ClassLink identity. Same rule as School
 * Connect's `other_school`: one ClassLink identity per account, checked both by Firebase uid
 * and by everything else that identifies the account (Keycloak subject, recorded DID).
 */
const assertNoOtherClassLinkIdentity = async (
    firebaseUid: string,
    identityKey: string,
    tenantId: string
): Promise<void> => {
    const byUid = await findClassLinkIdentityByFirebaseUid(firebaseUid);
    if (byUid && byUid.identityKey !== identityKey) conflict(tenantId, 'other_school');
    const userKey = await findUserKeyByAuthProvider('firebase', firebaseUid);
    const byAccount = userKey ? await findClassLinkIdentityForAccount(userKey) : null;
    if (byAccount && byAccount.identityKey !== identityKey) conflict(tenantId, 'other_school');
};

/** Whether a ClassLink identity other than `identityKey` signs in with `subject`. */
const isSubjectOfOtherClassLinkIdentity = async (
    subject: string,
    identityKey: string
): Promise<boolean> =>
    Boolean(
        await getClassLinkIdentitiesCollection().findOne(
            { subject, identityKey: { $ne: identityKey } },
            { projection: { _id: 1 } }
        )
    );

/**
 * Fail closed when a known identity's Firebase uid was deliberately unlinked from its account.
 * A recovery rebind or "Secure my account" (`keys.revokeOtherDevices`) removes the
 * deterministic uid from the UserKey. If the account recorded in `primaryDid` still exists,
 * signing in to the orphaned uid would mint an empty wallet (or reach a fresh wallet someone
 * already made for that uid, which must not be treated as the identity's account), and
 * signing in to the account's current uid would silently undo the owner's revoke. Neither happens: no token is minted and
 * the identity is left as is. The owner re-links from School Connect while signed in.
 */
const assertIdentityAccountNotMoved = async (
    identity: Pick<MongoClassLinkIdentityType, 'firebaseUid' | 'primaryDid'>,
    tenantId: string
): Promise<void> => {
    if (!identity.primaryDid) return;
    const uidAccount = await findUserKeyByAuthProvider('firebase', identity.firebaseUid);
    if (uidAccount && getAccountDids(uidAccount).includes(identity.primaryDid)) return;
    // The uid has no account, or a different one (a fresh wallet made for the uid after the
    // owner's rebind/revoke): either way the uid no longer leads to the recorded account.
    const account = await findUserKeyByDid(identity.primaryDid);
    if (!account) return;
    const hasFirebase = account.authProviders?.some(provider => provider.type === 'firebase');
    console.warn('classlink.identity.account_moved', { tenantId });
    throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: hasFirebase
            ? CLASSLINK_ACCOUNT_MOVED_MESSAGE
            : CLASSLINK_ACCOUNT_MOVED_NO_FIREBASE_MESSAGE,
    });
};

export const classlinkRouter = t.router({
    ...personalEmailProcedures,
    ...connectProcedures,
    getAuthorizeUrl: openRoute
        .input(
            z
                .object({
                    redirectUri: classLinkRedirectUri,
                    codeChallenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
                    state: z.string().min(1).max(512),
                    nonce: classLinkNonce,
                })
                .strict()
        )
        .output(z.object({ url: z.string() }))
        .mutation(async ({ input }) => {
            const config = requireClassLinkConfig(input.redirectUri);
            const discovery = await getClassLinkDiscovery();
            const url = new URL(discovery.authorization_endpoint);
            url.search = new URLSearchParams({
                response_type: 'code',
                client_id: config.clientId,
                scope: 'openid profile email',
                redirect_uri: input.redirectUri,
                code_challenge: input.codeChallenge,
                code_challenge_method: 'S256',
                state: input.state,
                nonce: input.nonce,
            }).toString();
            return { url: url.toString() };
        }),
    exchangeCode: openRoute
        .input(classLinkExchangeInput)
        .output(z.object({ token: z.string(), displayName: z.string().max(200).optional() }))
        .mutation(async ({ input, ctx }) => {
            const rateKey = `classlink:rate:exchange:${ctx.clientIp ?? 'unknown'}`;
            if (await isRateLimited(rateKey, CLASSLINK_EXCHANGE_FAILURE_LIMIT)) {
                throw new TRPCError({
                    code: 'TOO_MANY_REQUESTS',
                    message: 'Too many sign-in attempts. Please try again later.',
                });
            }
            try {
                const { config, claims, tenantId, tenant, identityKey } =
                    await verifyClassLinkExchange(input);
                // A missing email no longer blocks sign-in: the account gets a synthetic one.
                const { email, emailTrusted, exactVerified } = getSchoolEmailClaim(claims, tenant);
                const existing = await findClassLinkIdentityByIdentityKey(identityKey);
                const auth = environment.IS_E2E_TEST ? undefined : app?.auth();
                if (!environment.IS_E2E_TEST && !auth)
                    throw new Error('Authentication unavailable');
                // Lookup before the verification guard so an unsafe existing-email join is CONFLICT.
                const emailUser =
                    auth && email
                        ? await getFirebaseUserByEmailOrUndefined(auth, email)
                        : undefined;
                // The identity's own deterministic Firebase user is never "someone else": it
                // can still hold the school email after School Connect moved the identity to the
                // account's post-rebind uid, or after the identity row was deleted.
                const ownUid = classLinkFirebaseUid(identityKey);
                const otherEmailUser = emailUser?.uid === ownUid ? undefined : emailUser;
                if (existing) await assertIdentityAccountNotMoved(existing, tenantId);
                const existingUid = existing?.firebaseUid;
                // A known identity always signs in to its own account. If another Firebase user
                // (e.g. an email-code or Google account) holds its trusted school email, only
                // the email upgrade and email-subject link are skipped.
                const emailHeldElsewhere = Boolean(
                    existingUid &&
                    emailTrusted &&
                    otherEmailUser &&
                    otherEmailUser.uid !== existingUid
                );
                if (emailHeldElsewhere) console.warn('classlink.email.collision', { tenantId });
                if (!existing && otherEmailUser) {
                    // Join an existing email account only for a trusted domain and verified email.
                    if (!emailTrusted || !otherEmailUser.emailVerified)
                        conflict(tenantId, 'email_account');
                    await assertNoOtherClassLinkIdentity(otherEmailUser.uid, identityKey, tenantId);
                }
                const displayName =
                    typeof claims.name === 'string'
                        ? claims.name.trim().slice(0, 200) || undefined
                        : undefined;
                const attrs = {
                    ...(emailTrusted ? { email } : {}),
                    emailVerified: emailTrusted,
                };
                const joined = !existing && otherEmailUser ? otherEmailUser.uid : undefined;
                const uid = existingUid ?? joined ?? ownUid;
                // The identity moved off its deterministic user, which may still hold a real
                // email (the school email, or a personal email promoted before the move):
                // release it so neither address resolves to a stale account. A no-op when that
                // user is gone or already synthetic.
                if (auth && existing && uid !== ownUid)
                    await releaseClassLinkFirebaseEmail(auth, existing);
                if (auth && uid !== joined)
                    await ensureClassLinkFirebaseUser(auth, uid, {
                        identityKey,
                        trustedEmail: emailTrusted && !emailHeldElsewhere ? email : undefined,
                        // The deterministic user can outlive its identity row (deleteMyData).
                        isNew: !existing && emailUser?.uid !== ownUid,
                        // Promoted, or demoted off this uid (LC-2409 review): the school email
                        // stays off T and signs in only through the checked alias.
                        personalEmailPrimary: Boolean(
                            existing?.primaryEmail || existing?.demotedPrimaryEmail?.uid === uid
                        ),
                    });
                let subject = existing?.subject;
                if (!subject) {
                    const found = emailTrusted
                        ? await findAuthSubjectByIdentityKey(`email:${email}`)
                        : null;
                    // LC-2409: a promoted student's school address no longer sits on their
                    // Firebase user, so the email-account guard above does not see it. A
                    // recycled school address must not hand this new identity the previous
                    // student's subject: reuse it only while no other ClassLink identity has it.
                    const emailSubject =
                        found &&
                        (await isSubjectOfOtherClassLinkIdentity(found.subject, identityKey))
                            ? null
                            : found;
                    if (found && !emailSubject)
                        console.warn('classlink.email_subject.mismatch', {
                            tenantId,
                            reason: 'other_identity',
                        });
                    subject = (
                        emailSubject
                            ? await getOrCreateAuthSubjectLinkedTo(
                                  identityKey,
                                  emailSubject.subject,
                                  attrs
                              )
                            : await getOrCreateAuthSubject(identityKey, attrs)
                    ).subject;
                }
                const linkSchoolEmail = Boolean(
                    emailTrusted &&
                    email &&
                    (!emailHeldElsewhere ||
                        (otherEmailUser &&
                            (await canRenewSchoolEmailWithPlaceholder(
                                existing,
                                email,
                                exactVerified,
                                otherEmailUser
                            ))))
                );
                // Time of this verified sign-in. ClassLink's auth_time is the start of the
                // ClassLink session and does not move on later sign-ins, so it cannot prove
                // freshness; iat is checked to be within five minutes of now.
                const lastAuthTime = new Date(claims.iat * 1000);
                const isStudent = existing?.isMinorHint === true || isClassLinkStudent(claims);
                const hintChanged = !existing || existing.isMinorHint !== isStudent;
                // A recorded DID that no live account holds: its owner was deleted and the
                // cascade did not finish. A uid or subject alone never claims it.
                const recordedOrphaned = existing?.primaryDid
                    ? await isOrphanedClassLinkIdentity(existing)
                    : false;
                const accountKey =
                    isStudent || hintChanged || !existing?.primaryDid || recordedOrphaned
                        ? await findUserKeyByAuthProvider('firebase', uid)
                        : null;
                await persistClassLinkSchoolIdentity(
                    {
                        identityKey,
                        tenantId,
                        sub: claims.sub,
                        role: claims.classLink_role ?? '',
                        // The real school email (trusted or not), never the synthetic address.
                        ...(email ? { email } : {}),
                        // Kept only for the transcript sign-in window, encrypted.
                        sealedStateStudentId: sealStateStudentId(
                            await resolveStateStudentId(claims, tenant),
                            identityKey,
                            lastAuthTime,
                            config.maxAuthAgeSeconds
                        ),
                        state: tenant.state,
                        firebaseUid: uid,
                        subject,
                        lastAuthTime,
                        // Preferences require a DID; apply this hint when the account first binds one.
                        isMinorHint: isStudent,
                        // Whether that hint rests on a recognized role (continuity fails closed otherwise).
                        studentStatusKnown: isStudent || hasRecognizedClassLinkRole(claims),
                    },
                    {
                        linkSchoolEmail,
                        exactVerified,
                        afterIdentitySaved: async () => {
                            // Reapply the durable lock on every student sign-in, including a
                            // refresh of an existing identity. Only a stored lock protects
                            // every DID regardless of cached non-student answers.
                            if (!accountKey || (!isStudent && !hintChanged)) return;
                            const accountDids = getAccountDids(accountKey);
                            if (isStudent)
                                await Promise.all(accountDids.map(d => enforceMinorPreferences(d)));
                            await Promise.all(accountDids.map(clearNotStudentCache));
                        },
                    }
                );
                if (recordedOrphaned && !accountKey) {
                    // The returning student has no wallet yet: forget the dead DID (only if it
                    // is unchanged), so the wallet they create next records itself like a new
                    // sign-in. If a wallet already holds this uid it may be a stale session's,
                    // so nothing is re-claimed here; School Connect from inside that wallet
                    // (wallet session plus a fresh ClassLink proof) adopts the identity.
                    await clearClassLinkIdentityPrimaryDid(
                        identityKey,
                        existing?.primaryDid as string
                    );
                } else if (accountKey && !existing?.primaryDid) {
                    // Record the account's DID now (fill-only), rather than on first use of a
                    // ClassLink feature: once recorded, a fresh wallet made for this uid after a
                    // later recovery rebind or revoke is not treated as the identity's owner.
                    await recordClassLinkIdentityDid({ identityKey }, accountKey);
                }
                await maybeClearExpiredStateStudentIds();
                // Always sent when usable: the app uses it only when the account has no sign-in
                // email, which the server cannot tell here (e.g. a phone login linked by School
                // Connect keeps its own Firebase user).
                // A school address shared by several ClassLink identities (recycled) never gets
                // security notices, so it must not become an escrow contact either: those
                // accounts are asked for a passkey or recovery phrase instead.
                // Optional: a failed lookup only omits the contact, never fails the sign-in
                // (the ClassLink code is already spent).
                const soleIdentity =
                    email && claims.email_verified !== false
                        ? await findSoleSchoolEmailIdentity(email).catch(() => {
                              console.warn('classlink.recovery_contact.lookup_failed', {
                                  tenantId,
                              });
                              return null;
                          })
                        : undefined;
                const recoveryContactEmail =
                    email && soleIdentity?.identityKey === identityKey ? email : undefined;
                // A backup sealed while this address was the student's alone, now that another
                // identity has it (null: the lookup failed, so no claim either way): the app
                // asks the account to add a passkey or recovery phrase.
                const recoveryContactShared =
                    email && soleIdentity === undefined && claims.email_verified !== false
                        ? await findUserKeyByAuthProvider('firebase', uid)
                              .then(key => (key ? isSealedSchoolContactShared(key) : false))
                              .catch(() => false)
                        : false;
                // No sign-in email and no escrow contact means no automatic recovery: count
                // these per district (no PII) so a gap shows up in the logs.
                if (!email || claims.email_verified === false)
                    console.warn('classlink.recovery_contact.missing', { tenantId });
                return {
                    ...(displayName ? { displayName } : {}),
                    token: auth
                        ? await auth.createCustomToken(uid, {
                              classlink: true,
                              continuityAuthTime: claims.iat,
                              // Lets onboarding show student privacy settings before the account exists.
                              ...(isStudent ? { classlinkStudent: true } : {}),
                              // Escrow-only recovery contact (LC-2485) for an account that does
                              // not carry the school email as its sign-in email: any district,
                              // no setup. Never a sign-in email or an account-join key.
                              ...(recoveryContactEmail ? { recoveryContactEmail } : {}),
                              ...(recoveryContactShared ? { recoveryContactShared: true } : {}),
                          })
                        : `classlink-e2e-${uid}`,
                };
            } catch (error) {
                // Only failures that suggest abuse count toward the per-IP limit.
                if (error instanceof ClassLinkTokenInvalid) {
                    await recordFailure(rateKey);
                    throw error;
                }
                if (error instanceof ClassLinkProviderUnavailable) throw error;
                if (
                    error instanceof TRPCError &&
                    ['CONFLICT', 'BAD_REQUEST', 'PRECONDITION_FAILED'].includes(error.code)
                )
                    throw error;
                // Provider and database errors may contain secrets or PII: log only the
                // error name/code and never retain the cause.
                console.error('classlink.exchange.failed', safeErrorDetail(error));
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'School sign-in could not be completed. Please try again.',
                });
            }
        }),
    /**
     * Delete the caller's ClassLink data (identities, their AuthSubjects, personal-email
     * subject when safe, transcript requests). Idempotent, and still works after the
     * account's Firebase user or UserKey is gone: it then matches by the caller's DID.
     */
    deleteMyData: accountRoute
        .input(z.object({}).strict().optional())
        .output(z.object({ deleted: z.number().int().nonnegative() }))
        .mutation(async ({ ctx }) => {
            const userKey = await findUserKeyByDid(ctx.user.accountDid);
            const result = await deleteClassLinkDataForAccount(
                userKey ?? { authProviders: [], primaryDid: ctx.user.accountDid, linkedDids: [] },
                // The lock is lifted only after the account's key is gone (account deletion).
                { clearPrivacyLock: !userKey, accountDeleted: !userKey }
            );
            if (result.deferredIdentities)
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'School data cleanup is incomplete. Please try again.',
                });
            return { deleted: result.identities + result.transcriptRequests };
        }),
});
