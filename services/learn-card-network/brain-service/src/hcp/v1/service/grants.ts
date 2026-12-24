/**
 * Grants (Draft 3 §6.1.5, §6.2). Issuing and listing are governance operations for
 * the Context Subject. Reading and revoking one grant are open to the subject and to
 * the grant's own client: the client's forms are "read own grant" (§5.2.6) and
 * "relinquish own grant" (§5.2.7).
 */
import { requireSubject, settleGrantExpiry } from '../auth';
import type { StoredEvent, StoredGrant } from '../store/port';
import { scopesForAccess } from '../scopes';
import {
    orderCategories,
    type AccessDetail,
    type ContractGrantInput,
    type ContractOffer,
    type CreateGrantInput,
    type DirectGrantInput,
    type Grant,
    type GrantStatus,
    GRANT_DURATION_CHANGED_EVENT,
    type SetGrantDurationInput,
} from '../schemas';
import { familyAbsoluteExpiry, idleExpiry } from './refresh-limits';
import {
    contractAccess,
    DURATION_MS,
    durationsUpTo,
    contractLimit,
    earlier,
    effectiveGrant,
    isOAuthClientContract,
    OAUTH_SIGN_IN_DEFAULT_DURATION,
    liveTerms,
    namesContract,
    narrow,
    onlyCategories,
    usableContract,
} from './contracts';
import { urn, type HcpV1Caller, type HcpV1Deps } from './deps';
import { contractChanged, malformed, scopeDenied } from './errors';

const HOUR_MS = 60 * 60 * 1000;
/** Draft 3 §6.1.3. */
export const TEMPORARY_GRANT_DEFAULT_MS = 4 * HOUR_MS;
export const TEMPORARY_GRANT_MAX_MS = 24 * HOUR_MS;

const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];

export const normalizeAccess = (access: AccessDetail[]): AccessDetail[] =>
    access.map(detail => ({
        type: detail.type,
        actions: detail.actions,
        categories: orderCategories(detail.categories),
        purposes: detail.purposes.filter(
            (purpose, index, all) => all.findIndex(p => p.code === purpose.code) === index
        ),
    }));

export const toGrant = (grant: StoredGrant): Grant => ({
    grantId: grant.grantId,
    subject: { id: grant.subjectDid },
    authorizingPrincipal: { id: grant.subjectDid },
    client: grant.client,
    access: grant.access,
    scopes: scopesForAccess(grant.access),
    grantType: grant.grantType,
    issuedAt: grant.issuedAt,
    expiresAt: grant.expiresAt,
    status: grant.status,
    source: grant.source,
    canWrite: grant.canWrite === true,
    duration: grant.duration ?? null,
});

const expiryFor = (input: DirectGrantInput, now: Date): string | null => {
    if ((input.grantType ?? 'temporary') === 'persistent') {
        if (input.expiresAt !== undefined)
            throw malformed('A persistent grant has no expiresAt (Draft 3 §6.1.5).');
        return null;
    }
    if (input.expiresAt === undefined)
        return new Date(now.getTime() + TEMPORARY_GRANT_DEFAULT_MS).toISOString();

    const expiresAt = Date.parse(input.expiresAt);
    if (expiresAt <= now.getTime()) throw malformed('expiresAt must be in the future.');
    if (expiresAt > now.getTime() + TEMPORARY_GRANT_MAX_MS)
        throw malformed('A temporary grant expires at most 24 hours after issuance.');
    return new Date(expiresAt).toISOString();
};

type GrantTerms = Pick<
    StoredGrant,
    'client' | 'access' | 'grantType' | 'expiresAt' | 'source' | 'canWrite' | 'duration'
>;

const directTerms = (input: DirectGrantInput, now: Date): GrantTerms => ({
    client: input.client,
    access: normalizeAccess(input.access),
    grantType: input.grantType ?? 'temporary',
    expiresAt: expiryFor(input, now),
    source: input.source,
    // LC-2423: direct write needs both the subject's say-so and a write action.
    canWrite:
        input.canWrite === true && input.access.some(detail => detail.actions.includes('write')),
    duration: null,
});

const NO_HCP_OFFER = 'The contract does not offer HCP access.';

/**
 * LC-2421: the grant a contract's HCP section gives the named client. The client's name
 * comes from the contract, never from the request. The duration is the person's pick
 * (LC-2462), at most the contract's; without one, the contract's own (1 hour for an OAuth
 * client's sign-in, OAUTH_SIGN_IN_DEFAULT_DURATION), and never longer than the grant it
 * replaces when re-issued without a pick. The request says which
 * agent and which version the person reviewed, optionally which of the offered access
 * they selected (intersected with the contract's section, never wider), and optionally
 * the person's live terms for the contract, which the grant then depends on. When those
 * terms carry an HCP choice (`terms.hcp`), the grant covers only the categories they name.
 */
const contractTerms = async (
    deps: HcpV1Deps,
    subjectDid: string,
    input: ContractGrantInput,
    now: Date
): Promise<GrantTerms & { reissueOf?: string }> => {
    const contract = usableContract(await deps.contracts.current(input.source.contractUri), now);
    const access = contract && contractAccess(contract.hcp);
    if (!contract || !access) throw malformed(NO_HCP_OFFER);
    if (contract.version !== input.source.contractVersion) throw contractChanged();
    if (!contract.hcp.agents.includes(input.client.id))
        throw malformed('The contract does not name this client.');
    const { termsUri } = input.source;
    // What the contract offers, then what the person's terms chose from it, then what
    // the request narrows further. Never wider at any step.
    let granted = access;
    if (termsUri !== undefined) {
        const terms = await deps.contracts.terms(termsUri);
        if (
            !liveTerms(terms, now) ||
            terms.consenterDid !== subjectDid ||
            !namesContract(contract.uri, terms.contractId)
        )
            throw malformed("termsUri does not name this person's live terms for this contract.");
        if (terms.hcpCategories !== null) {
            const chosen = onlyCategories(granted, terms.hcpCategories);
            if (chosen.length === 0)
                throw malformed('The terms select no HCP access from this contract.');
            // LC-2461: an OAuth client's grant pins everything it asked for. The person's
            // choice is applied on every use (effectiveGrant), so turning on a category
            // they left off at sign-in widens the grant in place and the host's token
            // keeps working. Never past what the client asked for: that is this offer.
            if (!isOAuthClientContract(contract)) granted = chosen;
        }
    }
    if (input.access) granted = narrow(normalizeAccess(input.access), granted);
    if (granted.length === 0)
        throw malformed('The selected access is not offered by the contract.');

    const duration =
        input.duration ??
        (isOAuthClientContract(contract) ? OAUTH_SIGN_IN_DEFAULT_DURATION : contract.hcp.duration);
    if (!durationsUpTo(contract.hcp.duration).includes(duration))
        throw malformed('The contract does not offer access for that long.');
    const ms = DURATION_MS[duration];
    const picked = ms === null ? null : new Date(now.getTime() + ms).toISOString();
    // Re-issued with no pick, as a terms edit does (LC-2462): never outlast the grant it
    // replaces, so a 1 hour grant stays 1 hour and never becomes the contract's default.
    const replaced =
        (input.reissue || input.duration === undefined) && !isOAuthClientContract(contract)
            ? await grantItReplaces(deps, subjectDid, input.client.id, contract.uri, now)
            : undefined;
    // A duration pick for a grant the person holds (LC-2462 review): only while that very
    // grant is still the live one; the commit then checks it is still active.
    if (input.replaces !== undefined) {
        const held = await grantItReplaces(deps, subjectDid, input.client.id, contract.uri, now);
        if (held?.grantId !== input.replaces)
            throw malformed('This app no longer holds that grant under this contract.');
    }
    // A re-issue is a terms edit, not fresh consent: with no live grant left to replace (it
    // lapsed between the app's check and this write), refuse rather than start a new one.
    if (input.reissue && !replaced)
        throw malformed('This app no longer holds access under this contract to re-issue.');
    // The predecessor as it stands now: its linked consent may have expired, or the
    // contract's duration may have shortened since it was issued. A re-issue of a grant
    // that gives nothing any more is refused.
    const standing = input.reissue && replaced ? await effectiveGrant(deps, replaced) : undefined;
    if (standing && standing.access.length === 0)
        throw malformed('This app no longer holds access under this contract to re-issue.');
    const lasts = replaced
        ? input.reissue
            ? standing && standing.grantType === 'temporary'
                ? standing.expiresAt
                : replaced.expiresAt
            : earlier(replaced.expiresAt, picked)
        : picked;
    // A persistent predecessor ends when the contract's duration or expiry, counted from
    // its own issue, passes. The replacement is issued now, so pin that end on it rather
    // than letting the contract's clock restart.
    const pinnedEnd =
        input.reissue && replaced && standing?.grantType === 'persistent'
            ? contractLimit(contract, replaced.issuedAt)
            : null;
    // A re-issue stays tied to the consent its predecessor depended on when the request
    // names none, so it cannot drop an expiring consent.
    const linkedTerms =
        termsUri ??
        (input.reissue && replaced?.source.type === 'consentflow'
            ? replaced.source.termsUri
            : undefined);
    return {
        client: { id: input.client.id, name: contract.name },
        access: normalizeAccess(granted),
        grantType: pinnedEnd !== null || lasts !== null ? 'temporary' : 'persistent',
        // Capped by the contract's expiry. A persistent grant has none (Draft 3 §6.1.5);
        // the contract's expiry still ends its access when it passes.
        expiresAt:
            pinnedEnd !== null
                ? pinnedEnd
                : lasts === null
                  ? null
                  : earlier(lasts, contract.expiresAt),
        source: {
            type: 'consentflow',
            contractUri: contract.uri,
            contractVersion: contract.version,
            ...(linkedTerms !== undefined ? { termsUri: linkedTerms } : {}),
        },
        // A contract grant never writes directly: a client with write only suggests (LC-2423).
        canWrite: false,
        // LC-2462: the person's pick. A re-issue keeps its predecessor's, as it keeps its end.
        duration:
            input.reissue && replaced
                ? (replaced.duration ?? null)
                : (input.duration ?? (replaced ? (replaced.duration ?? null) : duration)),
        // Not stored: the grant a re-issue replaces, committed together with the replacement.
        ...(input.reissue && replaced
            ? { reissueOf: replaced.grantId }
            : input.replaces !== undefined
              ? { reissueOf: input.replaces }
              : {}),
    };
};

/** The subject's live grant to this client under this contract, which a new one replaces. */
const grantItReplaces = async (
    deps: HcpV1Deps,
    subjectDid: string,
    clientId: string,
    contractUri: string,
    now: Date
): Promise<StoredGrant | undefined> =>
    (await deps.store.listGrants(subjectDid, 'active')).find(
        grant =>
            grant.client.id === clientId &&
            grant.source.type === 'consentflow' &&
            grant.source.contractUri === contractUri &&
            (grant.expiresAt === null || Date.parse(grant.expiresAt) > now.getTime())
    );

const termsFor = async (
    deps: HcpV1Deps,
    subjectDid: string,
    input: CreateGrantInput,
    now: Date
): Promise<GrantTerms & { reissueOf?: string }> => {
    const { source, client, access } = input;
    if (source.type === 'consentflow')
        return contractTerms(deps, subjectDid, { ...input, source }, now);
    // The schema requires both for direct grants; this narrows the type.
    if (!client.name || !access) throw malformed('A direct grant names its client and access.');
    return directTerms(
        { ...input, client: { id: client.id, name: client.name }, access, source },
        now
    );
};

/** The audit event for an earlier grant that the replacement supersedes. */
const supersededEvent = (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    grant: StoredGrant,
    replacement: StoredGrant,
    at: string
): StoredEvent => ({
    eventId: urn(deps.newId()),
    eventType: 'grant.revoked',
    timestamp: at,
    subjectDid: grant.subjectDid,
    providerId: deps.providerId,
    initiator: { role: 'management-client', id: caller.did },
    entryId: null,
    categories: [],
    purpose: null,
    grantId: grant.grantId,
    data: { reason: 'superseded', supersededBy: replacement.grantId },
});

export const createGrant = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: CreateGrantInput
): Promise<Grant> => {
    const subjectDid = requireSubject(caller);
    const now = deps.now();
    const { reissueOf, ...terms } = await termsFor(deps, subjectDid, input, now);

    const issuedAt = now.toISOString();
    const grant: StoredGrant = {
        grantId: urn(deps.newId()),
        subjectDid,
        ...terms,
        issuedAt,
        status: 'active',
        statusChangedAt: null,
    };

    const issued: StoredEvent = {
        eventId: urn(deps.newId()),
        eventType: 'grant.issued',
        timestamp: issuedAt,
        subjectDid,
        providerId: deps.providerId,
        initiator: { role: 'management-client', id: caller.did },
        entryId: null,
        categories: unique(grant.access.flatMap(detail => detail.categories)),
        purpose: null,
        grantId: grant.grantId,
        data: {
            access: grant.access,
            grantType: grant.grantType,
            expiresAt: grant.expiresAt,
            modality: 'api',
            client: grant.client,
            source: grant.source,
            canWrite: grant.canWrite === true,
        },
    };
    if (reissueOf !== undefined) {
        // One conditional write: the replacement is stored and the predecessor superseded
        // only if the predecessor is still active, so a revoke that lands after the lookup
        // leaves no live replacement.
        const committed = await deps.store.commitReissue(
            grant,
            issued,
            reissueOf,
            issuedAt,
            replaced => supersededEvent(deps, caller, replaced, grant, issuedAt)
        );
        if (!committed)
            throw malformed('This app no longer holds access under this contract to re-issue.');
        return toGrant(grant);
    }
    await deps.store.insertGrant(grant, issued);
    if (grant.source.type === 'consentflow') await supersede(deps, caller, grant);
    return toGrant(grant);
};

/**
 * Allowing a contract again replaces the subject's earlier grants to the same client
 * under the same contract: they are revoked, naming the grant that replaced them.
 *
 * Not for an OAuth client's sign-in contract (LC-2461): there the earlier grant is the
 * one a working host holds a token for, and a sign-in that is abandoned or fails must not
 * cut it off. The AS supersedes it after the new code is exchanged
 * (`supersedeEarlierOAuthGrants`).
 */
const supersede = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    replacement: StoredGrant
): Promise<void> => {
    const { source } = replacement;
    if (source.type !== 'consentflow') return;
    const contract = await deps.contracts.current(source.contractUri);
    if (contract && isOAuthClientContract(contract)) return;
    const earlierGrants = (await deps.store.listGrants(replacement.subjectDid, 'active')).filter(
        grant =>
            grant.grantId !== replacement.grantId &&
            grant.client.id === replacement.client.id &&
            grant.source.type === 'consentflow' &&
            grant.source.contractUri === source.contractUri
    );
    for (const grant of earlierGrants) {
        const at = deps.now().toISOString();
        await deps.store.transitionGrantStatus(grant.grantId, 'revoked', at, {
            eventId: urn(deps.newId()),
            eventType: 'grant.revoked',
            timestamp: at,
            subjectDid: grant.subjectDid,
            providerId: deps.providerId,
            initiator: { role: 'management-client', id: caller.did },
            entryId: null,
            categories: [],
            purpose: null,
            grantId: grant.grantId,
            data: { reason: 'superseded', supersededBy: replacement.grantId },
        });
    }
};

/**
 * LearnCard addition (LC-2421): what allowing a contract's agents would grant, for
 * the consent screen. Context Subject only.
 */
export const getContractOffer = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    contractUri: string
): Promise<ContractOffer> => {
    requireSubject(caller);
    const contract = usableContract(await deps.contracts.current(contractUri), deps.now());
    const access = contract && contractAccess(contract.hcp);
    if (!contract || !access) throw malformed(NO_HCP_OFFER);
    return {
        contractUri: contract.uri,
        version: contract.version,
        name: contract.name,
        owner: contract.owner,
        agents: contract.hcp.agents,
        access: normalizeAccess(access),
        duration: contract.hcp.duration,
        expiresAt: contract.expiresAt,
    };
};

/** The grant as it stands now: narrowed by its contract (LC-2421), expiry settled. */
export const asItStands = async (deps: HcpV1Deps, grant: StoredGrant): Promise<StoredGrant> =>
    settleGrantExpiry(deps, await effectiveGrant(deps, grant));

/** Lists the subject's grants by status, settling any that lapsed (default `active`). */
export const listGrants = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    status: GrantStatus
): Promise<Grant[]> => {
    const subjectDid = requireSubject(caller);
    if (status !== 'active') return (await deps.store.listGrants(subjectDid, status)).map(toGrant);

    const settled = await Promise.all(
        (await deps.store.listGrants(subjectDid, 'active')).map(async grant =>
            asItStands(deps, grant)
        )
    );
    return settled.filter(grant => grant.status === 'active').map(toGrant);
};

type GrantParty = { grant: StoredGrant; role: 'management-client' | 'context-client' };

/** The grant, if the caller is its subject or its client. Never discloses another's grant. */
const grantForParty = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    grantId: string
): Promise<GrantParty> => {
    const stored = await deps.store.getGrant(grantId);
    if (!stored) throw scopeDenied();
    if (caller.subjectDid !== null && stored.subjectDid === caller.subjectDid)
        return { grant: await asItStands(deps, stored), role: 'management-client' };
    if (stored.client.id === caller.did)
        return { grant: await asItStands(deps, stored), role: 'context-client' };
    throw scopeDenied();
};

export const getGrant = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    grantId: string
): Promise<Grant> => toGrant((await grantForParty(deps, caller, grantId)).grant);

/** Idempotent: revoking a grant that is no longer active succeeds and records nothing. */
export const revokeGrant = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    grantId: string
): Promise<Grant> => {
    const { grant, role } = await grantForParty(deps, caller, grantId);
    if (grant.status !== 'active') return toGrant(grant);

    const at = deps.now().toISOString();
    const changed = await deps.store.transitionGrantStatus(grant.grantId, 'revoked', at, {
        eventId: urn(deps.newId()),
        eventType: 'grant.revoked',
        timestamp: at,
        subjectDid: grant.subjectDid,
        providerId: deps.providerId,
        initiator: { role, id: caller.did },
        entryId: null,
        categories: [],
        purpose: null,
        grantId: grant.grantId,
        data: {},
    });
    if (!changed) {
        const current = await deps.store.getGrant(grant.grantId);
        return toGrant(current ?? grant);
    }
    return toGrant({ ...grant, status: 'revoked', statusChangedAt: at });
};

/**
 * LC-2462: the Context Subject changes how long an OAuth sign-in's contract grant lasts,
 * from now, up to the contract's duration. The grant changes in place: the host's tokens
 * name it, and the AS replaces it only after a new sign-in, so a re-issue would leave the
 * host on the old one. Its refresh tokens move with it: a temporary grant's family ends at
 * the new end; an ongoing one gets the persistent family limit from now. Other contract
 * grants change their duration through a re-issue (createGrant with `duration`).
 */
export const setGrantDuration = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: SetGrantDurationInput
): Promise<Grant> => {
    const subjectDid = requireSubject(caller);
    const stored = await deps.store.getGrant(input.grantId);
    if (!stored || stored.subjectDid !== subjectDid) throw scopeDenied();
    const grant = await asItStands(deps, stored);
    if (grant.status !== 'active') throw malformed('This grant is no longer active.');
    if (grant.source.type !== 'consentflow')
        throw malformed('Only a contract grant has a duration to change.');
    const now = deps.now();
    const contract = usableContract(await deps.contracts.current(grant.source.contractUri), now);
    if (!contract || !contractAccess(contract.hcp)) throw malformed(NO_HCP_OFFER);
    if (!isOAuthClientContract(contract))
        throw malformed('Only an OAuth sign-in grant changes in place; re-issue this one.');
    if (!durationsUpTo(contract.hcp.duration).includes(input.duration))
        throw malformed('The contract does not offer access for that long.');

    const ms = DURATION_MS[input.duration];
    const expiresAt =
        ms === null
            ? null
            : earlier(new Date(now.getTime() + ms).toISOString(), contract.expiresAt);
    const change = {
        grantType: expiresAt === null ? ('persistent' as const) : ('temporary' as const),
        expiresAt,
        duration: input.duration,
    };
    const at = now.toISOString();
    const event: StoredEvent = {
        eventId: urn(deps.newId()),
        eventType: GRANT_DURATION_CHANGED_EVENT,
        timestamp: at,
        subjectDid,
        providerId: deps.providerId,
        initiator: { role: 'management-client', id: caller.did },
        entryId: null,
        categories: [],
        purpose: null,
        grantId: grant.grantId,
        data: change,
    };
    const absoluteExpiresAt = familyAbsoluteExpiry(change, now);
    // The end access has now, read again by the write itself: the effective end (the
    // grant's, the contract's duration or expiry), and the linked consent's end.
    let notAfter = grant.expiresAt;
    if (grant.grantType === 'persistent')
        notAfter = earlier(notAfter, contractLimit(contract, stored.issuedAt));
    if (stored.source.type === 'consentflow' && stored.source.termsUri !== undefined) {
        const terms = await deps.contracts.terms(stored.source.termsUri);
        if (terms) notAfter = earlier(notAfter, terms.expiresAt);
    }
    const changed = await deps.store.setGrantDuration(
        grant.grantId,
        change,
        event,
        token => ({
            absoluteExpiresAt,
            idleExpiresAt: idleExpiry(absoluteExpiresAt, new Date(token.issuedAt)),
        }),
        { notAfter, now: () => deps.now() }
    );
    if (!changed) throw malformed('This grant is no longer active.');
    return toGrant({ ...stored, ...change });
};
