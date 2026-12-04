/**
 * LC-2419: entries drawn from credentials the person holds. One direction only,
 * credential to entry, and only at the person's request: preview stages candidates
 * and writes nothing; add makes one entry. The entry is person-declared and carries
 * no credential in `evidence` (Draft 3 §3.7/§14.10 leave content VCs to the issuer or
 * a client it authorizes). Its link to the credential stays internal: `sourceKey`
 * and the wallet URI live on a credential link that no response discloses (§7.4).
 */
import { requireSubject } from '../auth';
import {
    CreateEntryInputSchema,
    GENERAL_CONTEXT_PROFILE,
    HCP_ENTRY_SCHEMA,
    type Category,
} from '../schemas';
import type { EntryRecord, StoredCredentialLink, StoredEvent } from '../store/port';
import { NOT_DELETED } from '../store/port';
import { urn, type HcpV1Caller, type HcpV1Deps, type SourceSettler } from '../service/deps';
import { prepareEntry, withdrawEntry } from '../service/entries';
import { malformed } from '../service/errors';
import {
    credentialSourceKey,
    mapCredential,
    type CredentialMapping,
    type SkipReason,
} from './mapping';

export type LifecycleStatus = 'active' | 'revoked' | 'suspended';

/** What the brain tells v1 about a credential. Wired in `ports.ts`. */
export type CredentialSources = {
    /** Whether the credential's proof verifies. Status lists are not consulted. */
    verify(credential: Record<string, unknown>): Promise<boolean>;
    /** Lifecycle status of credentials the profile received, by URI; others omitted. */
    lifecycle(profileId: string, uris: string[]): Promise<Record<string, LifecycleStatus>>;
    /**
     * Plaintext credentials sent to or accepted by this profile on the network, with
     * their canonical URIs. Pending (not yet accepted) deliveries are included, so a
     * revoked credential can't be relabeled. `hint` narrows the search to credentials
     * whose stored text contains it. Throws `HeldSearchIncomplete` when it couldn't
     * search every held credential, so a missed match never reads as "not held".
     */
    heldReadable(holder: CredentialHolder, hint?: string): Promise<HeldNetworkCredential[]>;
    /**
     * The credential the profile holds at a network URI: `credential` is null when it
     * is stored encrypted (the brain cannot read it). Null when the profile holds none.
     */
    heldAt(holder: CredentialHolder, uri: string): Promise<HeldNetworkCredential | null>;
};

export type HeldNetworkCredential = { uri: string; credential: Record<string, unknown> | null };

/** A held-credential search that stopped before reading everything the profile holds. */
export class HeldSearchIncomplete extends Error {
    constructor() {
        super('The held-credential search stopped before it read every credential.');
        this.name = 'HeldSearchIncomplete';
    }
}

/** The signed-in holder, on the brain `domain` they called. A credential binds to them by their did:key or LearnCard did:web. */
export type CredentialHolder = { profileId: string; didWeb: string; domain: string };

export type HeldCredential = { uri: string; credential: Record<string, unknown> };

export const CREDENTIAL_PROVENANCE_SOURCE = 'learncard-credential';
export const REVOKED_REASON = 'source credential revoked';
export const DELETED_REASON = 'source credential deleted';

export type PreviewState = 'new' | 'added' | 'dismissed' | 'skipped';

export type PreviewItem = {
    uri: string;
    state: PreviewState;
    sourceKey?: string;
    reason?: SkipReason | 'not-yours';
    name?: string;
    category?: Category;
    statement?: string;
    autoSuggest?: boolean;
    sensitive?: boolean;
    entryId?: string;
};

const belongsTo = (mapping: CredentialMapping, subjectDid: string, holder: CredentialHolder) =>
    mapping.subjectIds.length > 0 &&
    mapping.subjectIds.every(id => id === subjectDid || id === holder.didWeb);

const NETWORK_URI_PREFIX = 'lc:network:';

/** Stable codes at the front of the `malformed-request` detail, for clients to branch on. */
export const SOURCE_NOT_HELD = 'credential-not-held';
export const SOURCE_MISMATCH = 'credential-mismatch';
export const SOURCE_LOOKUP_INCOMPLETE = 'credential-lookup-incomplete';

/**
 * The credential a request names, tied to what the brain knows the profile holds.
 * `uris` is every network copy found (all must be live now, and all are checked
 * later); empty when LearnCard can't track it. `walletUri` is the URI the person sent,
 * kept to match a later wallet delete even when it differs from the network URIs.
 */
type ResolvedSource = { uris: string[]; walletUri: string };

/**
 * The client's `uri` is a claim, not a fact. The credential's `sourceKey` is looked up
 * across the credentials this profile holds on the network, and a match wins whatever
 * URI was sent (so a revoked credential can't be relabeled). With no match, a
 * network-style URI must be a credential the profile holds whose key matches. Anything
 * else (lc:cloud, or a network credential stored encrypted) can't be read here, so it
 * is accepted with no lifecycle tracking. The submitted URI is kept only to match a
 * later wallet delete (`forgetUri`), never for status, and never shown to clients.
 */
const resolveSource = async (
    sources: CredentialSources,
    holder: CredentialHolder,
    sourceKey: string,
    submittedUri: string
): Promise<ResolvedSource> => {
    // A key that is a credential id appears verbatim in the stored text.
    const hint = sourceKey.startsWith('sha256:')
        ? undefined
        : JSON.stringify(sourceKey).slice(1, -1);
    let candidates: HeldNetworkCredential[];
    try {
        candidates = await sources.heldReadable(holder, hint);
    } catch (error) {
        // Not knowing whether a tracked copy exists must not accept this one untracked.
        if (error instanceof HeldSearchIncomplete)
            throw malformed(
                `${SOURCE_LOOKUP_INCOMPLETE}: we couldn't check every credential in your wallet.`
            );
        throw error;
    }
    const matches = candidates.filter(
        held => held.credential !== null && credentialSourceKey(held.credential) === sourceKey
    );
    if (matches.length > 0)
        return { uris: [...new Set(matches.map(m => m.uri))], walletUri: submittedUri };

    if (!submittedUri.startsWith(NETWORK_URI_PREFIX)) return { uris: [], walletUri: submittedUri };

    const held = await sources.heldAt(holder, submittedUri);
    if (!held) throw malformed(`${SOURCE_NOT_HELD}: this credential isn't in your wallet.`);
    if (held.credential === null) return { uris: [], walletUri: submittedUri };
    if (credentialSourceKey(held.credential) !== sourceKey)
        throw malformed(`${SOURCE_MISMATCH}: that wallet entry is a different credential.`);
    return { uris: [held.uri], walletUri: submittedUri };
};

/**
 * Fields written on the internal credential link: every network URI for lifecycle, and
 * the wallet URI the person sent for deletion. A network credential is often saved
 * under its own encrypted LearnCloud URI, and that is the URI a wallet delete sends.
 */
const linkUris = (source: ResolvedSource): { sourceUris: string[]; forgetUri: string } => ({
    sourceUris: source.uris,
    forgetUri: source.walletUri,
});

/** A link whose entry is still held (any status but withdrawn). */
const liveEntryId = async (
    deps: HcpV1Deps,
    subjectDid: string,
    link: StoredCredentialLink | null
): Promise<string | null> => {
    if (link?.state !== 'added' || !link.entryId) return null;
    const entry = await deps.store.getEntry(subjectDid, link.entryId);
    return entry && entry.header.status !== 'deleted' ? entry.header.id : null;
};

/**
 * Stages credentials for My info: what each would become and whether it is already
 * added or was dismissed. Writes nothing, verifies nothing: add does both.
 */
export const previewCredentials = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    holder: CredentialHolder,
    credentials: HeldCredential[]
): Promise<PreviewItem[]> => {
    const subjectDid = requireSubject(caller);
    const links = new Map(
        (await deps.store.listCredentialLinks(subjectDid)).map(link => [link.sourceKey, link])
    );
    return Promise.all(
        credentials.map(async ({ uri, credential }): Promise<PreviewItem> => {
            const mapping = mapCredential(credential);
            if (mapping.kind === 'skipped')
                return { uri, state: 'skipped', reason: mapping.reason };
            if (!belongsTo(mapping, subjectDid, holder))
                return { uri, state: 'skipped', reason: 'not-yours' };
            const link = links.get(mapping.sourceKey) ?? null;
            const entryId = await liveEntryId(deps, subjectDid, link);
            return {
                uri,
                state: entryId ? 'added' : link?.state === 'dismissed' ? 'dismissed' : 'new',
                sourceKey: mapping.sourceKey,
                name: mapping.name,
                category: mapping.category,
                statement: mapping.statement,
                autoSuggest: mapping.autoSuggest,
                sensitive: mapping.sensitive,
                ...(entryId ? { entryId } : {}),
            };
        })
    );
};

export type AddResult = { status: 'added' | 'already-added'; entryId: string };

/**
 * Adds one held credential to My info as an active, person-declared entry, asserted
 * now (the person's acceptance). Verifies the proof, that the credential names this
 * person, and that it is not revoked or suspended. Idempotent per credential.
 */
export const addCredential = async (
    deps: HcpV1Deps,
    sources: CredentialSources,
    caller: HcpV1Caller,
    holder: CredentialHolder,
    input: HeldCredential & { confirmSensitive?: boolean }
): Promise<AddResult> => {
    const subjectDid = requireSubject(caller);
    const mapping = mapCredential(input.credential);
    if (mapping.kind === 'skipped')
        throw malformed(`This credential can't be added to My info (${mapping.reason}).`);
    if (!belongsTo(mapping, subjectDid, holder))
        throw malformed('This credential was not issued to you.');
    if (mapping.sensitive && input.confirmSensitive !== true)
        throw malformed('This credential holds health information: confirm to add it.');

    const existing = await deps.store.getCredentialLink(subjectDid, mapping.sourceKey);
    const already = await liveEntryId(deps, subjectDid, existing);
    if (already) return { status: 'already-added', entryId: already };

    const source = await resolveSource(sources, holder, mapping.sourceKey, input.uri);
    if (!(await sources.verify(input.credential)))
        throw malformed('This credential could not be verified.');
    if (source.uris.length > 0) {
        const found = await sources.lifecycle(holder.profileId, source.uris);
        const status = source.uris
            .map(uri => found[uri])
            .find(s => s === 'revoked' || s === 'suspended');
        if (status) throw malformed(`This credential is ${status}.`);
    }

    const { record, event } = await prepareEntry(
        deps,
        caller,
        CreateEntryInputSchema.parse({
            schema: HCP_ENTRY_SCHEMA,
            subject: { id: subjectDid },
            content: { profile: GENERAL_CONTEXT_PROFILE, value: mapping.statement, language: 'en' },
            evidence: [],
            classification: { categories: [mapping.category], dimension: mapping.dimension },
            assertion: {
                declarationType: 'person-declared',
                validUntil: mapping.validUntil,
                basis: {
                    drawnFrom: ['document'],
                    rationale: 'Added by the person from a credential in their LearnCard wallet.',
                },
            },
            record: { provenance: { source: CREDENTIAL_PROVENANCE_SOURCE } },
        }),
        { eventData: { fromCredential: true } }
    );
    const entryId = record.header.id;

    // One atomic write: the entry and its link commit together, or neither does. A
    // failed link write leaves no active entry that revocation or deletion can't find,
    // and a lost compare-and-set (a concurrent add) stores nothing.
    const at = deps.now().toISOString();
    const linked = await deps.store.insertEntryWithCredentialLink(
        record,
        event,
        {
            subjectDid,
            sourceKey: mapping.sourceKey,
            state: 'added',
            entryId,
            ...linkUris(source),
            profileId: holder.profileId,
            createdAt: existing?.createdAt ?? at,
            updatedAt: at,
        },
        existing ? { entryId: existing.entryId } : null
    );
    if (linked) return { status: 'added', entryId };

    const winner = await liveEntryId(
        deps,
        subjectDid,
        await deps.store.getCredentialLink(subjectDid, mapping.sourceKey)
    );
    if (!winner) throw malformed('This credential is being changed; try again.');
    return { status: 'already-added', entryId: winner };
};

/** Remembers that the person dismissed a suggested credential, so it is not suggested again. */
export const dismissCredential = async (
    deps: HcpV1Deps,
    sources: CredentialSources,
    caller: HcpV1Caller,
    holder: CredentialHolder,
    input: { sourceKey: string; uri: string }
): Promise<{ status: 'dismissed' }> => {
    const subjectDid = requireSubject(caller);
    const existing = await deps.store.getCredentialLink(subjectDid, input.sourceKey);
    if (await liveEntryId(deps, subjectDid, existing))
        throw malformed('This credential is already in My info; remove the entry instead.');
    const source = await resolveSource(sources, holder, input.sourceKey, input.uri);
    const at = deps.now().toISOString();
    const written = await deps.store.putCredentialLink(
        {
            subjectDid,
            sourceKey: input.sourceKey,
            state: 'dismissed',
            entryId: null,
            ...linkUris(source),
            profileId: holder.profileId,
            createdAt: existing?.createdAt ?? at,
            updatedAt: at,
        },
        existing ? { entryId: existing.entryId } : null
    );
    if (!written) throw malformed('This credential is being changed; try again.');
    return { status: 'dismissed' };
};

/** Live links with a network URI to track, by entry id. */
const linksByEntry = (links: StoredCredentialLink[]): Map<string, StoredCredentialLink> =>
    new Map(
        links
            .filter(l => l.state === 'added' && l.entryId && l.sourceUris.length > 0)
            .map(l => [l.entryId!, l])
    );

/** The worst status across a credential's held copies: one revoked copy revokes it. */
const worstStatus = (found: (LifecycleStatus | undefined)[]): LifecycleStatus | undefined =>
    found.includes('revoked') ? 'revoked' : found.includes('suspended') ? 'suspended' : found[0];

const withdrawnByProvider = (
    deps: HcpV1Deps,
    record: EntryRecord,
    at: string,
    reason: string
): StoredEvent => ({
    eventId: urn(deps.newId()),
    eventType: 'context.withdrawn',
    timestamp: at,
    subjectDid: record.header.subjectDid,
    providerId: deps.providerId,
    initiator: { role: 'hcp-provider', id: deps.providerId },
    entryId: record.header.id,
    categories: record.header.categories,
    purpose: null,
    grantId: null,
    data: { reason, source: 'credential' },
});

/**
 * Reads each linked entry's credential status from what LearnCard already stores
 * (the revoke and suspend routes set it). A revoked credential withdraws its entry,
 * recorded as the provider's doing; a suspended one changes nothing here, and the
 * person decides (status reports it). Returns the records as settled and the
 * suspended entry ids.
 */
const settle = async (
    deps: HcpV1Deps,
    sources: CredentialSources,
    subjectDid: string,
    records: EntryRecord[]
): Promise<{ records: EntryRecord[]; suspended: string[] }> => {
    const live = records.filter(r => r.header.status !== 'deleted');
    if (live.length === 0) return { records, suspended: [] };
    const byEntry = linksByEntry(await deps.store.listCredentialLinks(subjectDid));
    const linked = live.filter(r => byEntry.has(r.header.id));
    if (linked.length === 0) return { records, suspended: [] };

    const byProfile = new Map<string, string[]>();
    for (const record of linked) {
        const link = byEntry.get(record.header.id)!;
        byProfile.set(link.profileId, [
            ...(byProfile.get(link.profileId) ?? []),
            ...link.sourceUris,
        ]);
    }
    const statuses = new Map<string, LifecycleStatus>();
    for (const [profileId, uris] of byProfile) {
        const found = await sources.lifecycle(profileId, [...new Set(uris)]);
        for (const [uri, status] of Object.entries(found))
            statuses.set(`${profileId} ${uri}`, status);
    }
    const statusOf = (record: EntryRecord): LifecycleStatus | undefined => {
        const link = byEntry.get(record.header.id);
        return link
            ? worstStatus(link.sourceUris.map(uri => statuses.get(`${link.profileId} ${uri}`)))
            : undefined;
    };

    const at = deps.now().toISOString();
    const withdrawn = new Set<string>();
    for (const record of linked) {
        if (statusOf(record) !== 'revoked') continue;
        // False only when another withdraw got there first: deleted all the same.
        await deps.store.transitionEntryStatus(
            record.header.id,
            NOT_DELETED,
            'deleted',
            at,
            withdrawnByProvider(deps, record, at, REVOKED_REASON)
        );
        withdrawn.add(record.header.id);
    }

    return {
        records: records.map(record =>
            withdrawn.has(record.header.id)
                ? { ...record, header: { ...record.header, status: 'deleted', updatedAt: at } }
                : record
        ),
        suspended: linked
            .filter(r => !withdrawn.has(r.header.id) && statusOf(r) === 'suspended')
            .map(r => r.header.id),
    };
};

/** The settler reads use (`HcpV1Deps.settleSources`): withdraws entries whose credential was revoked. */
export const credentialSourceSettler =
    (sources: CredentialSources): SourceSettler =>
    async (deps, subjectDid, records) =>
        (await settle(deps, sources, subjectDid, records)).records;

export type SourceStatusResult = {
    /** Entries just withdrawn because their credential was revoked. */
    withdrawn: string[];
    /** Entries whose credential is suspended; still shared until the person removes them. */
    suspended: string[];
};

/** For My info: settles every entry drawn from a credential and reports suspensions. */
export const credentialSourceStatus = async (
    deps: HcpV1Deps,
    sources: CredentialSources,
    caller: HcpV1Caller
): Promise<SourceStatusResult> => {
    const subjectDid = requireSubject(caller);
    const byEntry = linksByEntry(await deps.store.listCredentialLinks(subjectDid));
    const records = (
        await Promise.all([...byEntry.keys()].map(id => deps.store.getEntry(subjectDid, id)))
    ).filter((r): r is EntryRecord => r !== null && r.header.status !== 'deleted');
    const { records: settled, suspended } = await settle(deps, sources, subjectDid, records);
    return {
        withdrawn: settled.filter(r => r.header.status === 'deleted').map(r => r.header.id),
        suspended,
    };
};

/** The holder deleted these credentials from their wallet: withdraw the entries made from them. */
export const forgetCredentials = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: { uris: string[] }
): Promise<{ withdrawn: string[] }> => {
    const subjectDid = requireSubject(caller);
    const uris = new Set(input.uris);
    const links = (await deps.store.listCredentialLinks(subjectDid)).filter(
        link =>
            link.sourceUris.some(uri => uris.has(uri)) ||
            (link.forgetUri !== null && uris.has(link.forgetUri))
    );
    const withdrawn: string[] = [];
    for (const link of links) {
        const entryId = await liveEntryId(deps, subjectDid, link);
        if (!entryId) continue;
        await withdrawEntry(deps, caller, { entryId, reason: DELETED_REASON });
        withdrawn.push(entryId);
    }
    return { withdrawn };
};
