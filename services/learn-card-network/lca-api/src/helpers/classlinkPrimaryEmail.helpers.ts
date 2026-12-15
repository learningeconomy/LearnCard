import { createHash, randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import type admin from 'firebase-admin';

import cache from '@cache';
import { getClassLinkConfig, getClassLinkTenant } from '@helpers/classlink.config';
import { getAccountDids } from '@helpers/classlinkContext.helpers';
import { firebaseErrorCode } from '@helpers/classlinkFirebaseUser.helpers';
import { isSyntheticEmail, syntheticEmailForUid } from '@helpers/syntheticEmail.helpers';
import { contactDigest } from '@helpers/escrowContactDigest';
import {
    getAdminAuth,
    type AdminAuth,
    type VerifiedFirebaseSignIn,
} from '@helpers/firebaseAdminAuth.helpers';
import { DEFAULT_SCHOOL_EMAIL_ALIAS_MAX_IDLE_DAYS } from 'types/classlink';
import {
    findAuthSubjectByIdentityKey,
    getAuthSubjectsCollection,
    claimVerifiedSchoolEmailSubject,
} from '../models/AuthSubject';
import {
    ensureClassLinkIdentityIndexes,
    getClassLinkIdentitiesCollection,
    upsertClassLinkIdentity,
    updateClassLinkIdentity,
    type ClassLinkIdentityInput,
    type ClassLinkPrimaryEmail,
    type MongoClassLinkIdentityType,
} from '../models/ClassLinkIdentity';
import {
    findUserKeyByAuthProvider,
    findUserKeyByContactMethod,
    findUserKeyByDid,
    setContactMethodIfUnchanged,
    type ContactMethod,
    type MongoUserKeyType,
} from '../models/UserKey';

/**
 * A verified personal email becomes the sign-in email of a ClassLink account (LC-2409).
 *
 * T is `identity.firebaseUid`, the Firebase user ClassLink sign-in mints tokens for. Promotion
 * makes the personal address T's Firebase email and the account's `contactMethod`, recording
 * the previous values on `identity.primaryEmail`. A demote restores the contact method exactly
 * and puts T on its synthetic address. The school email keeps signing in through
 * `resolveClassLinkAliasUid` while the alias rules hold, before and after a demote.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

const normalize = (email: string | null | undefined): string | undefined =>
    email?.trim().toLowerCase() || undefined;

const conflict = (): never => {
    throw new TRPCError({
        code: 'CONFLICT',
        message: 'This email is already used by another account.',
    });
};

const isUserNotFound = (error: unknown): boolean =>
    firebaseErrorCode(error) === 'auth/user-not-found';

/** T's user record, or undefined when it does not exist. */
export const getFirebaseUserOrUndefined = (
    auth: AdminAuth,
    uid: string
): Promise<admin.auth.UserRecord | undefined> =>
    auth.getUser(uid).catch((error: unknown) => {
        if (isUserNotFound(error)) return undefined;
        throw error;
    });

export const getFirebaseUserByEmailOrUndefined = (
    auth: AdminAuth,
    email: string
): Promise<admin.auth.UserRecord | undefined> =>
    auth.getUserByEmail(email).catch((error: unknown) => {
        if (isUserNotFound(error)) return undefined;
        throw error;
    });

const hasFirebaseProvider = (
    userKey: Pick<MongoUserKeyType, 'authProviders'> | null | undefined,
    uid: string
): boolean =>
    (userKey?.authProviders ?? []).some(
        provider => provider.type === 'firebase' && provider.id === uid
    );

// ---------------------------------------------------------------------------------------
// Per-account lock
// ---------------------------------------------------------------------------------------

/** Longest a sign-in email change may hold the per-account lock (safety expiry). */
export const EMAIL_CHANGE_LOCK_SECONDS = 120;
const RELEASE_LOCK = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0
`;

const getRedis = () => cache.redis ?? cache.node;

export interface EmailChangeLock {
    /**
     * Fencing: throws `PRECONDITION_FAILED` unless this call still holds the lock. Call before
     * each write step, so a change that outlived the lock stops and its retry converges.
     */
    assertHeld: () => Promise<void>;
}

/**
 * `PRECONDITION_FAILED`, reason `busy`: the lock is held elsewhere, or this call lost it (a
 * compare-and-set found a write it did not make). Nothing more is written; the client retries.
 */
export const lockBusy = (): never => {
    throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'Another change to your email is in progress. Please try again.',
        cause: { reason: 'busy' },
    });
};

/**
 * Run a sign-in email change while holding a per-account Redis lock, so verify, remove and
 * every demote (School Connect, rebind, revoke, reconcile) never interleave. `accountKey` is
 * the account's `primaryDid`. Fails closed: when the lock is held or Redis is down, nothing
 * is written and the caller is asked to retry (`PRECONDITION_FAILED`, reason `busy`).
 */
export const withEmailChangeLock = async <T>(
    accountKey: string,
    fn: (lock: EmailChangeLock) => Promise<T>
): Promise<T> => {
    const key = `classlink:lock:personal-email:${createHash('sha256')
        .update(accountKey)
        .digest('hex')}`;
    const token = randomUUID();
    let acquired: unknown;
    try {
        acquired = await getRedis().set(key, token, 'EX', EMAIL_CHANGE_LOCK_SECONDS, 'NX');
    } catch {
        lockBusy();
    }
    if (!acquired) lockBusy();
    const lock: EmailChangeLock = {
        assertHeld: async () => {
            let holder: unknown;
            try {
                holder = await getRedis().get(key);
            } catch {
                holder = undefined;
            }
            if (holder !== token) lockBusy();
        },
    };
    try {
        return await fn(lock);
    } finally {
        await getRedis()
            .eval(RELEASE_LOCK, 1, key, token)
            .catch(() => undefined);
    }
};

/** The lock key for the account a DID belongs to (its `primaryDid`, else the DID). */
export const getEmailChangeLockKey = async (did: string): Promise<string> =>
    (await findUserKeyByDid(did))?.primaryDid ?? did;

// ---------------------------------------------------------------------------------------
// School email trust and alias limits
// ---------------------------------------------------------------------------------------

type IdentitySchool = Pick<
    MongoClassLinkIdentityType,
    'tenantId' | 'email' | 'verifiedSchoolEmail'
>;

const getTenant = (tenantId: string) => {
    const config = getClassLinkConfig();
    return config ? getClassLinkTenant(config, tenantId) : undefined;
};

/** The sign-in trust rule (`classlink.ts`): the school email's domain is on the allowlist now. */
export const isTrustedSchoolEmail = (identity: IdentitySchool): boolean => {
    const email = normalize(identity.email);
    if (!email || isSyntheticEmail(email)) return false;
    const domain = email.split('@')[1];
    return Boolean(
        getTenant(identity.tenantId)?.allowedEmailDomains.some(
            allowed => allowed.toLowerCase() === domain
        )
    );
};

/**
 * Link a trusted school address to its existing subject. Refresh only its
 * association generation, not email-code sign-in freshness.
 */
const linkTrustedEmailSubject = async (
    email: string,
    subject: string,
    tenantId: string,
    exactVerified: boolean
): Promise<boolean> => {
    const linked = await claimVerifiedSchoolEmailSubject(email, subject, exactVerified);
    if (!linked) console.warn('classlink.email_subject.mismatch', { tenantId });
    return linked;
};

/**
 * Publish the identity first, then the email mapping's atomic generation.
 * Cleanup checks the current identity and compares the captured mapping
 * generation when deleting. This ordering lets a normal association finish
 * even if a previously captured mapping has already been retired.
 * Persist account privacy before the separate email association, and run the
 * privacy step on every applicable refresh. A later association failure must
 * not leave student preferences dependent on the next sign-in's hint change.
 * The verified school assertion is written only once linking succeeds.
 */
export const persistClassLinkSchoolIdentity = async (
    input: ClassLinkIdentityInput,
    {
        linkSchoolEmail,
        exactVerified,
        afterIdentitySaved,
    }: {
        linkSchoolEmail: boolean;
        exactVerified: boolean;
        afterIdentitySaved: () => Promise<void>;
    }
): Promise<MongoClassLinkIdentityType> => {
    const identity = await upsertClassLinkIdentity(input);
    await afterIdentitySaved();
    const email = input.email;
    if (!linkSchoolEmail || !email) return identity;
    if (!(await linkTrustedEmailSubject(email, input.subject, input.tenantId, exactVerified)))
        return identity;
    if (!exactVerified) return identity;
    const confirmed = await updateClassLinkIdentity(
        input.identityKey,
        { verifiedSchoolEmail: { address: email, at: input.lastAuthTime } },
        {
            subject: input.subject,
            firebaseUid: input.firebaseUid,
            email,
            updatedAt: identity.updatedAt,
        }
    );
    if (!confirmed) lockBusy();
    return confirmed!;
};

/** The district's `schoolEmailAliasMaxIdleDays` (default 365; 0 turns the alias off). */
export const getSchoolEmailAliasMaxIdleDays = (tenantId: string): number =>
    getTenant(tenantId)?.schoolEmailAliasMaxIdleDays ?? DEFAULT_SCHOOL_EMAIL_ALIAS_MAX_IDLE_DAYS;

/** Trusted domain, alias on for the district, and an exact verified school email assertion within the idle limit. */
export const isSchoolEmailAliasLive = (identity: IdentitySchool, now = new Date()): boolean => {
    if (!isTrustedSchoolEmail(identity)) return false;
    const days = getSchoolEmailAliasMaxIdleDays(identity.tenantId);
    const assertion = identity.verifiedSchoolEmail;
    if (!assertion || normalize(assertion.address) !== normalize(identity.email)) return false;
    const last = assertion.at instanceof Date ? assertion.at.getTime() : NaN;
    const age = now.getTime() - last;
    return days > 0 && Number.isFinite(last) && age >= 0 && age <= days * DAY_MS;
};

/**
 * The one ClassLink identity with this school email, or undefined when none or several have it
 * (school addresses can be recycled, so a shared address belongs to nobody). Shared by login
 * resolution (`resolveClassLinkAliasUid`), the `hasSchoolEmail` status flag and the school
 * notice recipients, so they always agree.
 */
export const findSoleSchoolEmailIdentity = async (
    email: string
): Promise<MongoClassLinkIdentityType | undefined> => {
    const matches = await getClassLinkIdentitiesCollection().find({ email }).limit(2).toArray();
    return matches.length === 1 ? matches[0] : undefined;
};

/**
 * `isSchoolEmailAliasLive`, plus a verified `email:<school>` sign-in subject linked to the
 * identity, and the identity is the only one with that address (`findSoleSchoolEmailIdentity`).
 */
export const hasLiveSchoolEmailAlias = async (
    identity: IdentitySchool & Pick<MongoClassLinkIdentityType, 'subject' | 'identityKey'>,
    now = new Date()
): Promise<boolean> => {
    const school = normalize(identity.email);
    if (!school || !isSchoolEmailAliasLive(identity, now)) return false;
    const subject = await findAuthSubjectByIdentityKey(`email:${school}`);
    if (!subject?.emailVerified || subject.subject !== identity.subject) return false;
    const sole = await findSoleSchoolEmailIdentity(school);
    return sole?.identityKey === identity.identityKey;
};

/** How recent a sign-in must be to change or remove the sign-in email (LC-2409). */
export const RECENT_SIGN_IN_MAX_AGE_MS = DAY_MS;

const isRecent = (value: unknown, now: Date): value is Date =>
    value instanceof Date &&
    Number.isFinite(value.getTime()) &&
    now.getTime() - value.getTime() <= RECENT_SIGN_IN_MAX_AGE_MS;

/**
 * Whether the account signed in recently enough to change its sign-in email, within
 * `RECENT_SIGN_IN_MAX_AGE_MS`: a ClassLink sign-in (`identity.lastAuthTime`, the id_token's
 * `iat`); a fresh sign-in to T itself (`identity.lastFirebaseSignIn` on `identity.firebaseUid`:
 * an email-code sign-in with T's own email, or a client-side email-link, Google, Apple or phone
 * sign-in reported by `recordFirebaseSignIn`), so an account that signs in with its own email,
 * or one whose promotion was removed, can still prove it; or an email-code sign-in with the
 * identity's **active** promoted address (its `email:` subject, linked to the identity, with
 * `lastLoginAt` within the window and after the promotion, so the verify that linked the
 * address does not count as a sign-in; the Keycloak login ticket records it there too).
 */
export const hasRecentSignIn = async (
    identity: Pick<
        MongoClassLinkIdentityType,
        'lastAuthTime' | 'lastFirebaseSignIn' | 'primaryEmail' | 'firebaseUid' | 'subject'
    >,
    now = new Date()
): Promise<boolean> => {
    if (isRecent(identity.lastAuthTime, now)) return true;
    const own = identity.lastFirebaseSignIn;
    if (own?.uid === identity.firebaseUid && isRecent(own.at, now)) return true;
    const record = identity.primaryEmail;
    if (record?.state !== 'active' || record.uid !== identity.firebaseUid) return false;
    const subject = await findAuthSubjectByIdentityKey(`email:${normalize(record.email)}`);
    return Boolean(
        subject &&
        subject.subject === identity.subject &&
        isRecent(subject.lastLoginAt, now) &&
        subject.lastLoginAt.getTime() > new Date(record.at).getTime()
    );
};

/**
 * Record a fresh sign-in to the Firebase login `uid` (`lastFirebaseSignIn`) on every ClassLink
 * identity whose T it is, keeping the latest. Only for sign-ins that proved a sign-in method of
 * `uid` itself (never a custom token lca-api minted, which verify and remove hand out). Best
 * effort: never throws.
 */
export const recordFirebaseSignIn = async (uid: string, at = new Date()): Promise<boolean> => {
    if (!uid || !Number.isFinite(at.getTime())) return false;
    try {
        await getClassLinkIdentitiesCollection().updateMany(
            {
                firebaseUid: uid,
                $or: [
                    { 'lastFirebaseSignIn.uid': { $ne: uid } },
                    { 'lastFirebaseSignIn.at': { $lt: at } },
                ],
            },
            { $set: { lastFirebaseSignIn: { uid, at } } }
        );
        return true;
    } catch {
        console.warn('classlink.identity.sign_in_update_failed');
        return false;
    }
};

/** Sign-ins with a custom token lca-api minted (or anonymous ones) prove no sign-in method. */
const UNPROVEN_SIGN_IN_PROVIDERS = new Set(['custom', 'anonymous']);

/**
 * Record a client-side sign-in to T (email link, Google, Apple, phone; they never reach
 * lca-api) from its verified ID token, so `hasRecentSignIn` counts it. Only for T
 * (`identity.firebaseUid`), only when the token's `auth_time` is within the window, and never
 * for a custom-token sign-in (verify and remove hand those out, and the email-code and ClassLink
 * sign-ins are recorded server-side). Returns whether a recent sign-in now counts.
 */
export const recordReportedSignIn = async (
    identity: Pick<MongoClassLinkIdentityType, 'firebaseUid'>,
    signIn: VerifiedFirebaseSignIn,
    now = new Date()
): Promise<boolean> => {
    if (!signIn.signInProvider || UNPROVEN_SIGN_IN_PROVIDERS.has(signIn.signInProvider))
        return false;
    if (signIn.uid !== identity.firebaseUid || !isRecent(signIn.authTime, now)) return false;
    const at = signIn.authTime.getTime() > now.getTime() ? now : signIn.authTime;
    return recordFirebaseSignIn(signIn.uid, at);
};

/**
 * Record an email-code sign-in on the address's `email:` subject (`lastLoginAt`), when one
 * exists; never creates a subject. Best effort: never throws.
 */
export const recordEmailCodeSignIn = async (rawEmail: string): Promise<void> => {
    const email = normalize(rawEmail);
    if (!email) return;
    try {
        await getAuthSubjectsCollection().updateOne(
            { identityKey: `email:${email}` },
            { $set: { lastLoginAt: new Date() } }
        );
    } catch {
        console.warn('auth_subject.last_login_update_failed');
    }
};

/**
 * Release the `email:<address>` reservation an unfinished verify inserted: only while it still
 * carries that call's `reservedBy` token and points at `subject`, so a reservation a later call
 * took over, or one that was committed (the token is removed then), is never deleted.
 */
export const releaseEmailReservation = async (
    email: string,
    subject: string,
    reservedBy: string
): Promise<void> => {
    await getAuthSubjectsCollection().deleteOne({
        identityKey: `email:${normalize(email)}`,
        subject,
        reservedBy,
    });
};

/**
 * Release every `email:` reservation an unfinished verify left on `subject` (still tokened),
 * except the addresses in `keep` (the address T holds, or this call's own reservation).
 * A reservation is tokened only until its verify commits, and every verify, demote and
 * reconcile of the account holds the email-change lock, so under that lock a tokened
 * reservation is always one an earlier verify abandoned: one a retry took over (its token no
 * longer matches the pending record's), or one a later verify for a different address
 * replaced. Call only under the lock.
 */
export const releaseAbandonedEmailReservations = async (
    subject: string,
    keep: ReadonlyArray<string | null | undefined> = []
): Promise<void> => {
    const kept = keep
        .map(normalize)
        .filter((value): value is string => Boolean(value))
        .map(value => `email:${value}`);
    await getAuthSubjectsCollection().deleteMany({
        subject,
        reservedBy: { $exists: true },
        identityKey: { $regex: /^email:/, ...(kept.length ? { $nin: kept } : {}) },
    });
};

/**
 * LC-2485: whether the account's escrow backup is sealed to one of its ClassLink school
 * emails that another ClassLink identity now also has (a district reused the address after
 * enrollment). Reset codes and notices for that copy could reach the other student, so the
 * waiting-period reset is refused and sign-in asks the account to add another method.
 */
export const isSealedSchoolContactShared = async (
    userKey: Pick<MongoUserKeyType, 'primaryDid' | 'linkedDids' | 'escrowContactDigest'>
): Promise<boolean> => {
    if (!userKey.escrowContactDigest || !userKey.primaryDid) return false;
    const identities = await getClassLinkIdentitiesCollection()
        .find({ primaryDid: { $in: getAccountDids(userKey) } })
        .toArray();
    const ownKeys = new Set(identities.map(identity => identity.identityKey));
    for (const identity of identities) {
        const current = normalize(identity.email);
        // The backup may be sealed to an address the district has since replaced
        // (`pastSchoolEmails`), so check those too, not only the current one.
        const candidates = new Set(
            [current, ...(identity.pastSchoolEmails ?? []).map(normalize)].filter(
                (school): school is string => Boolean(school) && !isSyntheticEmail(school!)
            )
        );
        for (const school of candidates) {
            if (contactDigest(school) !== userKey.escrowContactDigest) continue;
            if (school === current) {
                const sole = await findSoleSchoolEmailIdentity(school);
                if (sole?.identityKey !== identity.identityKey) return true;
                continue;
            }
            // An address this identity no longer has: shared if any identity outside the
            // account has it now, or several do.
            const holders = await getClassLinkIdentitiesCollection()
                .find({ email: school })
                .limit(2)
                .toArray();
            if (holders.length > 1 || holders.some(holder => !ownKeys.has(holder.identityKey)))
                return true;
        }
    }
    return false;
};

/**
 * LC-2485: the school email the account's escrow backup is sealed to, when it is one of the
 * account's own ClassLink identities' emails and no other identity has it. For a district
 * that does not trust its email domain the sign-in email is a placeholder, so without this
 * the "Not you?" PIN sign-in notice and reset notices would reach nobody. It is the address
 * PIN resets already go to, so it adds no new trust.
 */
const getSealedSchoolContact = async (
    userKey: Pick<MongoUserKeyType, 'primaryDid' | 'linkedDids' | 'escrowContactDigest'>
): Promise<string | undefined> => {
    if (!userKey.escrowContactDigest) return undefined;
    const identities = await getClassLinkIdentitiesCollection()
        .find({ primaryDid: { $in: getAccountDids(userKey) } })
        .toArray();
    for (const identity of identities) {
        const school = normalize(identity.email);
        if (!school || isSyntheticEmail(school)) continue;
        if (contactDigest(school) !== userKey.escrowContactDigest) continue;
        const sole = await findSoleSchoolEmailIdentity(school);
        if (sole?.identityKey === identity.identityKey) return school;
    }
    return undefined;
};

/**
 * School addresses that also get the account's security notices (LC-2409): for each ClassLink
 * identity of the account with an active promotion, its school email under the same rules as
 * the sign-in alias (`hasLiveSchoolEmailAlias`: trusted domain, not idle, a verified
 * `email:<school>` subject linked to the identity; and exactly one identity with the address,
 * so a recycled school inbox hears nothing). Best effort: never throws, and never helps
 * against a compromised lca-api (it sends these itself).
 */
export const getSchoolNoticeRecipients = async (
    userKey:
        | Pick<MongoUserKeyType, 'primaryDid' | 'linkedDids' | 'escrowContactDigest'>
        | null
        | undefined,
    now = new Date()
): Promise<string[]> => {
    try {
        if (!userKey?.primaryDid) return [];
        const identities = await getClassLinkIdentitiesCollection()
            .find({
                primaryDid: { $in: getAccountDids(userKey) },
                'primaryEmail.state': 'active',
            })
            .toArray();
        const schools = identities
            .map(identity => normalize(identity.email))
            .filter((school): school is string => Boolean(school));
        const recipients = await filterNoticeRecipients(schools, userKey, now);
        // Its own failure only omits the sealed contact, never the recipients above.
        const sealed = await getSealedSchoolContact(userKey).catch(() => {
            console.warn('classlink.sealed_contact.lookup_failed');
            return undefined;
        });
        return sealed && !recipients.includes(sealed) ? [...recipients, sealed] : recipients;
    } catch {
        console.warn('classlink.school_notice.lookup_failed');
        return [];
    }
};

/**
 * The one eligibility rule for every account security notice recipient (LC-2409), so the
 * school notices and the previous-address list cannot drift apart. Drops empty and synthetic
 * addresses, and any address that is a known school address (the email of any ClassLink
 * identity, lowercased) unless exactly one identity has it (`findSoleSchoolEmailIdentity`), that
 * identity belongs to the account and its alias is live (`hasLiveSchoolEmailAlias`). A recycled
 * school inbox therefore never hears, whether it comes in as a school recipient or as a
 * previous sign-in email (a promotion can replace T's school email). Other real addresses (a
 * previous personal email) pass. Deduplicated, in order. Throws on a lookup failure (callers
 * treat that as "send nothing to the unverified addresses").
 */
export const filterNoticeRecipients = async (
    addresses: ReadonlyArray<string | null | undefined>,
    userKey: Pick<MongoUserKeyType, 'primaryDid' | 'linkedDids'> | null | undefined,
    now = new Date()
): Promise<string[]> => {
    const accountDids = userKey?.primaryDid ? getAccountDids(userKey) : [];
    const unique = [
        ...new Set(
            addresses
                .map(normalize)
                .filter((address): address is string => Boolean(address))
                .filter(address => !isSyntheticEmail(address))
        ),
    ];
    const eligible: string[] = [];
    for (const address of unique) {
        const holders = await getClassLinkIdentitiesCollection()
            .find({ email: address })
            .limit(2)
            .toArray();
        if (!holders.length) {
            eligible.push(address);
            continue;
        }
        const sole = holders.length === 1 ? holders[0] : undefined;
        if (
            sole?.primaryDid &&
            accountDids.includes(sole.primaryDid) &&
            (await hasLiveSchoolEmailAlias(sole, now))
        )
            eligible.push(address);
    }
    return eligible;
};

// ---------------------------------------------------------------------------------------
// Plan, promote, demote
// ---------------------------------------------------------------------------------------

export type PrimaryEmailPlan =
    /** T (or another uid of the account) already signs in with a real email: alias only. */
    | { kind: 'own-email' }
    | {
          kind: 'primary';
          uid: string;
          email: string;
          prevFirebaseEmail: string | null;
          prevContactMethod?: ContactMethod;
          /** An empty email-code user holding the address, deleted at promote time. */
          reclaimUid?: string;
      };

/**
 * A Firebase user nobody depends on: no account, no ClassLink identity, and no linked
 * providers (it was made by an email-code login that never created a wallet).
 */
const isStrayFirebaseUser = async (user: admin.auth.UserRecord): Promise<boolean> =>
    (user.providerData ?? []).length === 0 &&
    !(await findUserKeyByAuthProvider('firebase', user.uid)) &&
    !(await getClassLinkIdentitiesCollection().findOne({ firebaseUid: user.uid }));

/**
 * Renew a previously verified school alias despite an unused, unverified Firebase
 * email placeholder. Do not change or delete that Firebase record: the existing
 * alias resolver already prefers a live verified alias over an unverified holder.
 * A real account, linked login, or a different address must never qualify.
 */
export const canRenewSchoolEmailWithPlaceholder = async (
    identity: MongoClassLinkIdentityType | null | undefined,
    email: string,
    exactVerified: boolean,
    holder: admin.auth.UserRecord
): Promise<boolean> => {
    if (
        !identity ||
        !exactVerified ||
        normalize(identity.email) !== email ||
        normalize(identity.verifiedSchoolEmail?.address) !== email ||
        !isTrustedSchoolEmail(identity) ||
        holder.emailVerified !== false ||
        normalize(holder.email) !== email ||
        holder.phoneNumber ||
        holder.disabled ||
        Object.keys(holder.customClaims ?? {}).length > 0
    )
        return false;
    const aliasUid = identity.primaryEmail
        ? identity.primaryEmail.state === 'active' && identity.primaryEmail.uid
        : identity.demotedPrimaryEmail?.uid;
    return aliasUid === identity.firebaseUid && (await isStrayFirebaseUser(holder));
};

/**
 * Decide, after the code proof and before any write, whether `email` can become the sign-in
 * email of T (`identity.firebaseUid`). Throws `PRECONDITION_FAILED` (reason `account_moved`)
 * when T is not a login of the account, `CONFLICT` when another account uses the address.
 */
export const planPrimaryEmail = async ({
    auth,
    identity,
    userKey,
    email: rawEmail,
}: {
    auth: AdminAuth;
    identity: MongoClassLinkIdentityType;
    userKey: MongoUserKeyType;
    email: string;
}): Promise<PrimaryEmailPlan> => {
    const email = normalize(rawEmail) as string;
    const uid = identity.firebaseUid;
    const moved = () =>
        new TRPCError({
            code: 'PRECONDITION_FAILED',
            message:
                'Your school sign-in is not linked to this account any more. Reconnect it from School Connect.',
            cause: { reason: 'account_moved' },
        });
    if (!hasFirebaseProvider(userKey, uid)) throw moved();
    const user = await getFirebaseUserOrUndefined(auth, uid);
    if (!user) throw moved();
    const current = normalize(user.email);
    const replaceable =
        !current ||
        isSyntheticEmail(current) ||
        current === normalize(identity.email) ||
        (identity.primaryEmail?.uid === uid &&
            (current === normalize(identity.primaryEmail.email) ||
                current === normalize(identity.primaryEmail.replacedEmail)));
    if (!replaceable) return { kind: 'own-email' };

    let reclaimUid: string | undefined;
    const holder = await getFirebaseUserByEmailOrUndefined(auth, email);
    if (holder && holder.uid !== uid) {
        if (hasFirebaseProvider(userKey, holder.uid)) return { kind: 'own-email' };
        if (await isStrayFirebaseUser(holder)) reclaimUid = holder.uid;
        else conflict();
    }
    const contactHolder = await findUserKeyByContactMethod({ type: 'email', value: email });
    if (contactHolder && String(contactHolder._id) !== String(userKey._id)) conflict();

    return {
        kind: 'primary',
        uid,
        email,
        prevFirebaseEmail: user.email ?? null,
        ...(userKey.contactMethod ? { prevContactMethod: userKey.contactMethod } : {}),
        ...(reclaimUid ? { reclaimUid } : {}),
    };
};

/**
 * Write the pending marker, then make the address T's Firebase email. Keeps the `prev*`
 * values of an earlier record for the same uid, so changing the address still restores the
 * original on demote. Returns the pending record, the record it replaced (for rollback) and
 * whether Firebase changed (T's sessions were revoked).
 */
export const promotePersonalEmail = async ({
    auth,
    identity,
    plan,
    lock,
    reservedBy,
}: {
    auth: AdminAuth;
    identity: MongoClassLinkIdentityType;
    plan: Extract<PrimaryEmailPlan, { kind: 'primary' }>;
    lock: EmailChangeLock;
    /** The token of the `email:` reservation this call inserted (demote releases it). */
    reservedBy?: string;
}): Promise<{
    record: ClassLinkPrimaryEmail;
    previous?: ClassLinkPrimaryEmail;
    firebaseChanged: boolean;
}> => {
    let previous = identity.primaryEmail;
    if (previous && previous.uid !== plan.uid) {
        // A record left on another uid: put that uid back first.
        await demotePersonalEmail({
            auth,
            identity,
            reason: 'uid_changed',
            lock,
            keepReservation: plan.email,
        });
        previous = undefined;
    }
    // Changing the address: remember the promoted address T may still hold (the one it holds
    // now, else the earlier record's), so an interrupted change converges or is demoted.
    const current = normalize(plan.prevFirebaseEmail);
    const earlier = previous
        ? [previous.email, previous.replacedEmail].filter(
              (value): value is string => Boolean(value) && value !== plan.email
          )
        : [];
    const replacedEmail = current && earlier.includes(current) ? current : earlier[0];
    const record: ClassLinkPrimaryEmail = {
        email: plan.email,
        uid: plan.uid,
        prevFirebaseEmail: previous ? previous.prevFirebaseEmail : plan.prevFirebaseEmail,
        ...((previous ? previous.prevContactMethod : plan.prevContactMethod)
            ? {
                  prevContactMethod: (previous
                      ? previous.prevContactMethod
                      : plan.prevContactMethod) as ContactMethod,
              }
            : {}),
        ...(replacedEmail ? { replacedEmail } : {}),
        ...(reservedBy ? { reservedBy } : {}),
        state: 'pending',
        at: new Date(),
    };
    await lock.assertHeld();
    await ensureClassLinkIdentityIndexes();
    // Compare-and-set on the record this call read (or its absence): a write that lands after
    // the lock expired must not replace another holder's record.
    const written = await getClassLinkIdentitiesCollection().updateOne(
        {
            identityKey: identity.identityKey,
            ...(previous
                ? { 'primaryEmail.uid': previous.uid, 'primaryEmail.at': previous.at }
                : { primaryEmail: { $exists: false } }),
        },
        { $set: { primaryEmail: record, updatedAt: new Date() } }
    );
    if (!written.matchedCount) lockBusy();

    if (plan.reclaimUid) {
        await lock.assertHeld();
        const stray = await getFirebaseUserOrUndefined(auth, plan.reclaimUid);
        if (stray) {
            if (normalize(stray.email) !== plan.email || !(await isStrayFirebaseUser(stray)))
                conflict();
            await auth.deleteUser(plan.reclaimUid);
            console.info('classlink.primary_email.stray_reclaimed');
        }
    }

    let firebaseChanged = false;
    const user = await getFirebaseUserOrUndefined(auth, plan.uid);
    if (normalize(user?.email) !== plan.email) {
        await lock.assertHeld();
        try {
            await auth.updateUser(plan.uid, { email: plan.email, emailVerified: true });
        } catch (error) {
            if (firebaseErrorCode(error) === 'auth/email-already-exists') conflict();
            throw error;
        }
        firebaseChanged = true;
        // The write may have outlived the lock: undo it if another change took over.
        await settleFirebaseEmailWrite({
            auth,
            lock,
            identityKey: identity.identityKey,
            uid: plan.uid,
            wrote: plan.email,
            stillOurs: stored => isSameRecord(stored, record),
            fallback: record,
        });
    }
    // Firebase has no compare-and-set: re-read to make sure the write is the one that stuck.
    const after = await getFirebaseUserOrUndefined(auth, plan.uid);
    if (normalize(after?.email) !== plan.email) conflict();
    return { record, ...(previous ? { previous } : {}), firebaseChanged };
};

/**
 * Undo a failed promote's marker: restore the record it replaced, or remove it. Only while
 * the stored record is still the one this call wrote.
 */
export const rollbackPrimaryEmailRecord = async (
    identityKey: string,
    record: Pick<ClassLinkPrimaryEmail, 'email' | 'uid' | 'at'>,
    previous?: ClassLinkPrimaryEmail
): Promise<void> => {
    await getClassLinkIdentitiesCollection().updateOne(
        {
            identityKey,
            'primaryEmail.email': record.email,
            'primaryEmail.uid': record.uid,
            'primaryEmail.at': record.at,
        },
        previous
            ? { $set: { primaryEmail: previous, updatedAt: new Date() } }
            : { $unset: { primaryEmail: '' }, $set: { updatedAt: new Date() } }
    );
};

/**
 * The Firebase email demote puts back on T (see `demotePersonalEmail`): always the reserved,
 * undeliverable synthetic address, never the previous real one (LC-2409 review). The previous
 * address is usually the school email, which a district can recycle, rename or let expire;
 * as a Firebase email it would sign in to T with no further checks. After a demote the school
 * email signs in only through the alias (`resolveClassLinkAliasUid`), which checks the school
 * rules at every sign-in. Firebase Admin cannot remove an email, hence the synthetic address;
 * the contact method is restored exactly.
 */
const restoredSignInEmail = (uid: string): ExpectedSignInEmail => ({
    email: syntheticEmailForUid(uid),
    emailVerified: false,
});

/** Whether `stored` is the record `mine` (same uid, address, state and `at`). */
export const isSameRecord = (
    stored: Pick<ClassLinkPrimaryEmail, 'uid' | 'email' | 'state' | 'at'> | undefined,
    mine: Pick<ClassLinkPrimaryEmail, 'uid' | 'email' | 'state' | 'at'>
): boolean =>
    Boolean(
        stored &&
        stored.uid === mine.uid &&
        normalize(stored.email) === normalize(mine.email) &&
        stored.state === mine.state &&
        new Date(stored.at).getTime() === new Date(mine.at).getTime()
    );

export type ExpectedSignInEmail = { email: string; emailVerified: boolean };

/**
 * What `uid`'s Firebase email should be under the committed state of `identity` (LC-2409), or
 * undefined when that cannot be told safely:
 *
 * - an `active` record on `uid`: its address;
 * - a `pending` record (a change in flight, or one left for the reconcile), or a record on
 *   another uid: undefined (the change, its retry or the reconcile settles it);
 * - no record, after a demote of `uid` (`demotedPrimaryEmail`, else `fallback`, the record
 *   the caller wrote or demoted): the synthetic address a demote restores
 *   (`restoredSignInEmail`), so a drift repair never moves T onto a real previous address.
 */
export const expectedSignInEmail = async (
    _auth: AdminAuth,
    identity: MongoClassLinkIdentityType | null | undefined,
    uid: string,
    fallback?: Pick<ClassLinkPrimaryEmail, 'uid' | 'prevFirebaseEmail'>
): Promise<ExpectedSignInEmail | undefined> => {
    if (!identity) return undefined;
    const record = identity.primaryEmail;
    if (record) {
        if (record.uid !== uid || record.state !== 'active') return undefined;
        return { email: normalize(record.email) as string, emailVerified: true };
    }
    const demoted =
        identity.demotedPrimaryEmail?.uid === uid
            ? identity.demotedPrimaryEmail
            : fallback?.uid === uid
              ? fallback
              : undefined;
    if (!demoted) return undefined;
    return restoredSignInEmail(uid);
};

/**
 * Compensation for a Firebase email write (Firebase has no compare-and-set, and a write in
 * flight can outlive the lock). Call right after each `updateUser` of a sign-in email made
 * under the lock. Returns when this call still holds the lock and the identity's record still
 * reflects its intent (`stillOurs`, on a fresh read). Otherwise, best effort, puts `uid` back on
 * what the committed state expects (`expectedSignInEmail`), and only while `uid` still holds
 * the value this call wrote (read, compare, then write, so a newer writer is not clobbered),
 * then throws `PRECONDITION_FAILED` (reason `busy`). Never throws anything else. What it
 * cannot settle is left for `findSignInEmailDrift` and the continuity reconcile.
 */
export const settleFirebaseEmailWrite = async ({
    auth,
    lock,
    identityKey,
    uid,
    wrote,
    stillOurs,
    fallback,
}: {
    auth: AdminAuth;
    lock: EmailChangeLock;
    identityKey: string;
    uid: string;
    wrote: string;
    stillOurs: (record: ClassLinkPrimaryEmail | undefined) => boolean;
    fallback?: Pick<ClassLinkPrimaryEmail, 'uid' | 'prevFirebaseEmail'>;
}): Promise<void> => {
    let held = true;
    try {
        await lock.assertHeld();
    } catch {
        held = false;
    }
    let fresh: MongoClassLinkIdentityType | null | undefined;
    try {
        fresh = await getClassLinkIdentitiesCollection().findOne({ identityKey });
    } catch {
        // Cannot tell: while still held, the compare-and-set writes that follow decide.
        if (held) return;
        fresh = undefined;
    }
    if (held && fresh && stillOurs(fresh.primaryEmail)) return;
    try {
        const expected = await expectedSignInEmail(auth, fresh, uid, fallback);
        const written = normalize(wrote);
        if (!expected) {
            console.warn('classlink.primary_email.compensate_skipped');
        } else if (expected.email !== written) {
            const current = await getFirebaseUserOrUndefined(auth, uid);
            if (current && normalize(current.email) === written) {
                await auth.updateUser(uid, expected);
                console.warn('classlink.primary_email.compensated');
            }
        }
    } catch {
        console.warn('classlink.primary_email.compensate_failed');
    }
    lockBusy();
};

export type SignInEmailDrift = { uid: string; current: string; expected: ExpectedSignInEmail };

/**
 * Whether `identity`'s promoted uid holds a Firebase email the committed state does not
 * expect (LC-2409; e.g. a promote or demote write that outlived the lock and landed after
 * another change): an `active` record on T whose address T does not hold (including a
 * synthetic or empty email, which `current` then is), or, with no record,
 * the uid of the last demote holding one of the addresses that demote took off it. Never for a
 * `pending` record (a verify in progress, or an interrupted one `needsReconcile` demotes), a
 * `demotePending`, a uid that is not a Firebase login of the account, or an account whose T
 * signs in with its own email and was never demoted (`signInEmailSource` `account`, an
 * alias-only verify). Undefined when the expected value cannot be told safely (logged).
 */
export const findSignInEmailDrift = async (
    auth: AdminAuth | undefined,
    identity: MongoClassLinkIdentityType,
    userKey: Pick<MongoUserKeyType, 'authProviders'> | null | undefined
): Promise<SignInEmailDrift | undefined> => {
    if (!auth || identity.demotePending) return undefined;
    const record = identity.primaryEmail;
    const demoted = identity.demotedPrimaryEmail;
    let uid: string;
    if (record) {
        if (record.state !== 'active' || record.uid !== identity.firebaseUid) return undefined;
        uid = record.uid;
    } else if (demoted?.uid) {
        uid = demoted.uid;
    } else return undefined;
    if (!hasFirebaseProvider(userKey, uid)) return undefined;
    try {
        const user = await getFirebaseUserOrUndefined(auth, uid);
        if (!user) return undefined;
        // An active record expects T on its address, so a synthetic or empty email there (a
        // late demote write restoring the placeholder) is drift too. With no record, the
        // synthetic placeholder is a legitimate restore and never drift.
        const current = normalize(user.email) ?? '';
        if (record) {
            if (current === normalize(record.email)) return undefined;
        } else if (
            !current ||
            isSyntheticEmail(current) ||
            !(demoted?.emails ?? []).map(normalize).includes(current)
        ) {
            return undefined;
        }
        const expected = await expectedSignInEmail(auth, identity, uid);
        if (!expected) {
            console.warn('classlink.primary_email.drift_unresolved', {
                tenantId: identity.tenantId,
            });
            return undefined;
        }
        if (expected.email === current) return undefined;
        if (expected.emailVerified) {
            // Never move T onto an address another Firebase user now holds.
            const holder = await getFirebaseUserByEmailOrUndefined(auth, expected.email);
            if (holder && holder.uid !== uid) {
                console.warn('classlink.primary_email.drift_unresolved', {
                    tenantId: identity.tenantId,
                });
                return undefined;
            }
        }
        console.warn('classlink.primary_email.drift', { tenantId: identity.tenantId });
        return { uid, current, expected };
    } catch {
        console.warn('classlink.primary_email.drift_unresolved', { tenantId: identity.tenantId });
        return undefined;
    }
};

/**
 * Repair a `findSignInEmailDrift` under the lock (the continuity reconcile): re-read inside the
 * lock, put the uid back on the expected email (only while it still holds the drifted value),
 * settle the write like any other (`settleFirebaseEmailWrite`), and release the reservations an
 * abandoned verify left on the subject. Returns whether Firebase changed and the uid.
 */
export const repairSignInEmailDrift = async ({
    auth,
    identityKey,
    userKey,
    lock,
}: {
    auth: AdminAuth;
    identityKey: string;
    userKey: Pick<MongoUserKeyType, 'authProviders'> | null | undefined;
    lock: EmailChangeLock;
}): Promise<{ changed: boolean; uid?: string }> => {
    const fresh = await getClassLinkIdentitiesCollection().findOne({ identityKey });
    if (!fresh) return { changed: false };
    const drift = await findSignInEmailDrift(auth, fresh, userKey);
    if (!drift) return { changed: false };
    const before = fresh.primaryEmail;
    await lock.assertHeld();
    const current = await getFirebaseUserOrUndefined(auth, drift.uid);
    if ((normalize(current?.email) ?? '') !== drift.current) lockBusy();
    await auth.updateUser(drift.uid, drift.expected);
    await settleFirebaseEmailWrite({
        auth,
        lock,
        identityKey,
        uid: drift.uid,
        wrote: drift.expected.email,
        stillOurs: record =>
            before
                ? record?.uid === before.uid &&
                  new Date(record.at).getTime() === new Date(before.at).getTime() &&
                  record.state === before.state
                : !record,
    });
    await lock.assertHeld();
    await releaseAbandonedEmailReservations(fresh.subject, [
        drift.expected.email,
        before?.email,
        fresh.personalEmailVerifiedAt ? fresh.personalEmail : undefined,
    ]);
    console.info('classlink.primary_email.drift_repaired', { tenantId: fresh.tenantId });
    return { changed: true, uid: drift.uid };
};

/**
 * Put T back exactly as it was before the promotion, release an unfinished verify's `email:`
 * reservation (`reservedBy`; under the lock, every reservation still tokened on the subject,
 * see `releaseAbandonedEmailReservations`), then clear `primaryEmail` and `demotePending` (only while the
 * record is still the one read). Each step is idempotent and only acts while T / the contact
 * still hold the personal address, so a retry converges. Returns a custom token for T when T is still a
 * login of the account and its Firebase email changed (the change revoked T's sessions).
 * Without Firebase Admin, the Firebase step is skipped and the record is kept as
 * `demotePending`, so the reconcile retries it.
 */
export const demotePersonalEmail = async ({
    auth,
    identity,
    userKey,
    reason,
    lock,
    keepReservation,
}: {
    auth: AdminAuth | undefined;
    identity: MongoClassLinkIdentityType;
    userKey?: MongoUserKeyType | null;
    reason: string;
    lock?: EmailChangeLock;
    /** An address whose reservation the caller (a verify in progress) still needs. */
    keepReservation?: string;
}): Promise<{ customToken?: string }> => {
    const record = identity.primaryEmail;
    if (!record) {
        if (identity.demotePending)
            await getClassLinkIdentitiesCollection().updateOne(
                { identityKey: identity.identityKey },
                { $unset: { demotePending: '' } }
            );
        return {};
    }
    if (!auth) {
        await markDemotePending(identity.identityKey, `${reason}:no_admin`);
        throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Your email could not be changed right now. Please try again.',
        });
    }
    let firebaseChanged = false;
    const promotedEmails = [record.email, record.replacedEmail].filter((value): value is string =>
        Boolean(value)
    );
    const uidOwner = await findUserKeyByAuthProvider('firebase', record.uid);
    const foreignOwner = Boolean(
        uidOwner && identity.primaryDid && !getAccountDids(uidOwner).includes(identity.primaryDid)
    );
    const user = foreignOwner ? undefined : await getFirebaseUserOrUndefined(auth, record.uid);
    const held = normalize(user?.email);
    let restoredEmail: string | undefined;
    if (user && held && promotedEmails.includes(held)) {
        const restored = restoredSignInEmail(record.uid);
        await lock?.assertHeld();
        await auth.updateUser(record.uid, restored);
        firebaseChanged = true;
        restoredEmail = restored.email;
        if (lock)
            await settleFirebaseEmailWrite({
                auth,
                lock,
                identityKey: identity.identityKey,
                uid: record.uid,
                wrote: restored.email,
                stillOurs: stored =>
                    stored?.uid === record.uid &&
                    new Date(stored.at).getTime() === new Date(record.at).getTime(),
                fallback: record,
            });
    }

    const account =
        userKey ??
        (foreignOwner ? null : uidOwner) ??
        (identity.primaryDid ? await findUserKeyByDid(identity.primaryDid) : null);
    if (account?._id && record.prevContactMethod) {
        for (const address of promotedEmails) {
            await lock?.assertHeld();
            if (
                await setContactMethodIfUnchanged(
                    account._id,
                    { type: 'email', value: address },
                    record.prevContactMethod
                )
            )
                break;
        }
    }

    // An unfinished verify's `email:` reservation goes with its pending record. Under the lock,
    // also every other one left on the subject (a takeover's newer token, or an address a
    // later verify replaced), except what T holds now, the committed personal email (in case
    // its token removal failed) and the caller's own reservation.
    if (lock) {
        await lock.assertHeld();
        await releaseAbandonedEmailReservations(identity.subject, [
            firebaseChanged ? restoredEmail : held,
            identity.personalEmailVerifiedAt ? identity.personalEmail : undefined,
            keepReservation,
        ]);
    } else if (record.reservedBy) {
        await releaseEmailReservation(record.email, identity.subject, record.reservedBy);
    }

    await lock?.assertHeld();
    await getClassLinkIdentitiesCollection().updateOne(
        {
            identityKey: identity.identityKey,
            'primaryEmail.uid': record.uid,
            'primaryEmail.at': record.at,
        },
        {
            $unset: { primaryEmail: '', demotePending: '' },
            $set: {
                // What `findSignInEmailDrift` checks once no record tracks the uid.
                demotedPrimaryEmail: {
                    uid: record.uid,
                    emails: promotedEmails.map(value => normalize(value) as string),
                    prevFirebaseEmail: record.prevFirebaseEmail,
                    at: new Date(),
                },
                updatedAt: new Date(),
            },
        }
    );
    console.info('classlink.primary_email.demoted', { reason });

    const live = account?._id ? await findUserKeyByDid(account.primaryDid) : null;
    if (!firebaseChanged || !hasFirebaseProvider(live, record.uid)) return {};
    return { customToken: await auth.createCustomToken(record.uid) };
};

/** Record a demote that could not run, for the reconcile and the login orphan guard. */
export const markDemotePending = async (identityKey: string, reason: string): Promise<void> => {
    await getClassLinkIdentitiesCollection().updateOne(
        { identityKey, primaryEmail: { $exists: true } },
        { $set: { demotePending: { reason, at: new Date() }, updatedAt: new Date() } }
    );
};

/**
 * After a rebind or revoke: demote every identity whose promoted uid is no longer a Firebase
 * login of the account. A busy lock or a failure sets `demotePending` (the reconcile and the
 * login orphan guard cover the gap). Never throws.
 */
export const demoteUnlinkedPrimaryEmails = async (
    accountDid: string,
    reason: string
): Promise<void> => {
    try {
        const userKey = await findUserKeyByDid(accountDid);
        const dids = userKey ? getAccountDids(userKey) : [accountDid];
        const identities = await getClassLinkIdentitiesCollection()
            .find({ primaryDid: { $in: dids }, primaryEmail: { $exists: true } })
            .toArray();
        const stale = identities.filter(
            identity => !hasFirebaseProvider(userKey, identity.primaryEmail!.uid)
        );
        if (!stale.length) return;
        const auth = getAdminAuth();
        const lockKey = userKey?.primaryDid ?? accountDid;
        for (const identity of stale) {
            try {
                await withEmailChangeLock(lockKey, async lock => {
                    const fresh = await getClassLinkIdentitiesCollection().findOne({
                        identityKey: identity.identityKey,
                    });
                    if (fresh?.primaryEmail)
                        await demotePersonalEmail({
                            auth,
                            identity: fresh,
                            userKey,
                            reason,
                            lock,
                        });
                });
            } catch {
                console.warn('classlink.primary_email.demote_deferred', { reason });
                await markDemotePending(identity.identityKey, reason).catch(() => undefined);
            }
        }
    } catch {
        console.error('classlink.primary_email.demote_failed', { reason });
    }
};

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

const isBusy = (error: unknown): boolean =>
    error instanceof TRPCError &&
    (error.cause as { reason?: unknown } | undefined)?.reason === 'busy';

/**
 * `withEmailChangeLock`, retried briefly while the lock is busy (a verify or remove holds it
 * for seconds). For paths with no later caller to retry them: account deletion, the login
 * orphan guard and the orphan cleanup.
 */
export const withEmailChangeLockRetry = async <T>(
    accountKey: string,
    fn: (lock: EmailChangeLock) => Promise<T>,
    delaysMs: readonly number[] = [250, 750, 1500]
): Promise<T> => {
    for (let attempt = 0; ; attempt += 1) {
        try {
            return await withEmailChangeLock(accountKey, fn);
        } catch (error) {
            const delay = delaysMs[attempt];
            if (delay === undefined || !isBusy(error)) throw error;
            await sleep(delay);
        }
    }
};

/**
 * Demote a promotion whose uid no longer holds the identity's account (deleted, or T unlinked
 * by a rebind or revoke), under the lock keyed by that account. On failure the identity keeps
 * (or gets) `demotePending`, so the orphan guard keeps blocking the address. Returns whether the
 * demote ran. Never throws.
 */
export const demoteOrphanedPrimaryEmail = async (
    auth: AdminAuth | undefined,
    identity: Pick<MongoClassLinkIdentityType, 'identityKey' | 'primaryDid'>,
    reason: string
): Promise<boolean> => {
    try {
        const lockKey = identity.primaryDid
            ? await getEmailChangeLockKey(identity.primaryDid)
            : identity.identityKey;
        await withEmailChangeLockRetry(lockKey, async lock => {
            const fresh = await getClassLinkIdentitiesCollection().findOne({
                identityKey: identity.identityKey,
            });
            if (fresh?.primaryEmail)
                await demotePersonalEmail({ auth, identity: fresh, reason, lock });
        });
        return true;
    } catch {
        console.warn('classlink.primary_email.demote_deferred', { reason });
        await markDemotePending(identity.identityKey, reason).catch(() => undefined);
        return false;
    }
};

// ---------------------------------------------------------------------------------------
// Login-time resolution
// ---------------------------------------------------------------------------------------

/**
 * The uid a school email signs in to through the alias, `'moved'` when the identity's account
 * moved off that uid, or undefined when no alias applies. Requires a verified `email:<school>`
 * subject, exactly one identity with that email (school addresses can be recycled), a trusted
 * domain, its subject, a verified school-email assertion within the district's idle limit, and either an
 * active promotion on the identity's own uid or, with no record, a completed demote of that
 * uid (`demotedPrimaryEmail`: T is back on its synthetic address, so after a demote the school
 * email signs in only through these checks, LC-2409 review).
 */
export const resolveClassLinkAliasUid = async (
    rawEmail: string,
    now = new Date()
): Promise<string | 'moved' | undefined> => {
    const email = normalize(rawEmail);
    if (!email || isSyntheticEmail(email)) return undefined;
    const subject = await findAuthSubjectByIdentityKey(`email:${email}`);
    if (!subject?.emailVerified) return undefined;
    const identity = await findSoleSchoolEmailIdentity(email);
    if (!identity) return undefined;
    const onOwnUid = identity.primaryEmail
        ? identity.primaryEmail.state === 'active' &&
          identity.primaryEmail.uid === identity.firebaseUid
        : identity.demotedPrimaryEmail?.uid === identity.firebaseUid;
    if (identity.subject !== subject.subject || !onOwnUid || !isSchoolEmailAliasLive(identity, now))
        return undefined;
    if (identity.primaryDid) {
        const account = await findUserKeyByAuthProvider('firebase', identity.firebaseUid);
        if (!account || !getAccountDids(account).includes(identity.primaryDid)) {
            console.warn('classlink.alias.account_moved', { tenantId: identity.tenantId });
            return 'moved';
        }
    }
    console.info('classlink.alias.resolved', { tenantId: identity.tenantId });
    return identity.firebaseUid;
};

export type FirebaseUserResolution =
    | { status: 'found' | 'alias' | 'created'; uid: string }
    | { status: 'moved' | 'blocked' | 'missing' };

/**
 * The one server-side way to turn a sign-in email into a Firebase user (email-code login,
 * network hand-off, Keycloak bridge):
 *
 * 1. an existing user with the address wins, unless it is a promoted uid that no longer holds
 *    its identity's account (orphan guard: `'blocked'`, and the identity gets `demotePending`),
 *    or it never verified the address and a school-email alias resolves for it;
 * 2. otherwise the school-email alias (`resolveClassLinkAliasUid`), `'moved'` included;
 * 3. otherwise a new user when `allowCreate` (`create` overrides the request).
 */
export const resolveOrCreateFirebaseUserByEmail = async (
    auth: AdminAuth,
    rawEmail: string,
    { allowCreate, create }: { allowCreate: boolean; create?: admin.auth.CreateRequest } = {
        allowCreate: true,
    }
): Promise<FirebaseUserResolution> => {
    const email = normalize(rawEmail) as string;
    const found = await getFirebaseUserByEmailOrUndefined(auth, email);
    if (found) {
        const promoted = await getClassLinkIdentitiesCollection()
            .find({ 'primaryEmail.uid': found.uid, primaryDid: { $exists: true } })
            .toArray();
        if (promoted.length) {
            const account = await findUserKeyByAuthProvider('firebase', found.uid);
            const dids = account ? getAccountDids(account) : [];
            const orphaned = promoted.filter(
                identity => !dids.includes(identity.primaryDid as string)
            );
            if (orphaned.length) {
                console.warn('classlink.primary_email.orphan_blocked');
                // Finish the demote here when possible: once the account is deleted (or T was
                // unlinked from it), no account route can, and T must not keep the address.
                for (const identity of orphaned)
                    await demoteOrphanedPrimaryEmail(auth, identity, 'orphaned_login');
                return { status: 'blocked' };
            }
        }
        // A user that holds the address without having verified it (e.g. one made by the
        // Keycloak bridge before it stopped writing unverified emails) never beats a live
        // school-email alias: the alias owner proved this inbox through ClassLink.
        if (!found.emailVerified) {
            const alias = await resolveClassLinkAliasUid(email);
            if (alias === 'moved') return { status: 'moved' };
            if (alias && alias !== found.uid) {
                console.warn('classlink.alias.unverified_holder');
                return { status: 'alias', uid: alias };
            }
        }
        return { status: 'found', uid: found.uid };
    }
    const alias = await resolveClassLinkAliasUid(email);
    if (alias === 'moved') return { status: 'moved' };
    if (alias) return { status: 'alias', uid: alias };
    if (!allowCreate) return { status: 'missing' };
    try {
        return { status: 'created', uid: (await auth.createUser(create ?? { email })).uid };
    } catch (error) {
        // A concurrent sign-in created it first.
        if (firebaseErrorCode(error) !== 'auth/email-already-exists') throw error;
        const raced = await getFirebaseUserByEmailOrUndefined(auth, email);
        if (!raced) throw error;
        return { status: 'found', uid: raced.uid };
    }
};
