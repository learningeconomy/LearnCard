/**
 * Draft 3 §5.2 context operations: create, query, get entry, revise, withdraw; and
 * the LearnCard addition accepting a suggested entry (LC-2423).
 */
import {
    disclosableCategories,
    grantedCategories,
    queryCategories,
    requireWrite,
    resolveActor,
    type Actor,
} from '../auth';
import type { EntryRecord, EntryVersion, StoredEvent } from '../store/port';
import { NOT_DELETED } from '../store/port';
import {
    orderCategories,
    READ_DENIED_EVENT,
    REGISTERED_CATEGORY_IDS,
    SUGGESTION_ACCEPTED_EVENT,
    type AcceptSuggestionInput,
    type Assertion,
    type AuditEventType,
    type Category,
    type CreateEntryInput,
    type DisclosedEntry,
    type EntryStatus,
    type EntryView,
    type GetEntryInput,
    type GetEntryResult,
    type Provenance,
    type QueryInput,
    type QueryResult,
    type ReviseEntryInput,
    type WithdrawEntryInput,
    type WithdrawResult,
} from '../schemas';
import { urn, type HcpV1Caller, type HcpV1Deps } from './deps';
import { HcpV1Error, malformed, scopeDenied, versionConflict } from './errors';
import { rankLexically, toDisclosure, toEntry } from './views';

/** Draft 3 §5.2.1 default and §7.2 ceiling. */
export const DEFAULT_MAX_ENTRIES = 5;
export const MAX_ENTRIES_CEILING = 20;
/**
 * Most recently updated entries considered for relevance ordering per query.
 * TODO(before real users): page through every entry instead of capping (README).
 */
export const QUERY_CANDIDATE_LIMIT = 500;

type EntryName = { ref?: string; entryId?: string };

/** LC-2423: the subject writes directly; a client only when its grant has canWrite. */
const mayWriteDirectly = (actor: Actor): boolean =>
    actor.kind === 'subject' || actor.grant.canWrite === true;

const initiator = (actor: Actor): StoredEvent['initiator'] => ({
    role: actor.kind === 'subject' ? 'management-client' : 'context-client',
    id: actor.did,
});

const entryEvent = (
    deps: HcpV1Deps,
    actor: Actor,
    eventType: AuditEventType,
    at: string,
    record: EntryRecord,
    data: Record<string, unknown>
): StoredEvent => ({
    eventId: urn(deps.newId()),
    eventType,
    timestamp: at,
    subjectDid: actor.subjectDid,
    providerId: deps.providerId,
    initiator: initiator(actor),
    entryId: record.header.id,
    categories: record.header.categories,
    purpose: null,
    grantId: actor.kind === 'client' ? actor.grant.grantId : null,
    data,
});

/**
 * Sets `expired` the first time a lapsed entry is touched (Draft 3 §4.2.4). Returns
 * the record with its settled status.
 */
const settleEntryExpiry = async (deps: HcpV1Deps, record: EntryRecord): Promise<EntryRecord> => {
    const { validUntil } = record.current.assertion;
    const now = deps.now();
    if (record.header.status !== 'active' || !validUntil || Date.parse(validUntil) > now.getTime())
        return record;

    const at = now.toISOString();
    await deps.store.transitionEntryStatus(record.header.id, ['active'], 'expired', at, {
        eventId: urn(deps.newId()),
        eventType: 'context.expired',
        timestamp: at,
        subjectDid: record.header.subjectDid,
        providerId: deps.providerId,
        initiator: { role: 'hcp-provider', id: deps.providerId },
        entryId: record.header.id,
        categories: record.header.categories,
        purpose: null,
        grantId: null,
        data: { version: record.header.version },
    });
    return { ...record, header: { ...record.header, status: 'expired', updatedAt: at } };
};

/** Clients name entries by grant-scoped `ref`; subjects by `entryId` (Draft 3 §5.2.2). */
const resolveEntry = async (
    deps: HcpV1Deps,
    actor: Actor,
    name: EntryName
): Promise<EntryRecord> => {
    let entryId: string | null;
    if (actor.kind === 'client') {
        if (name.ref === undefined) throw scopeDenied();
        entryId = await deps.store.resolveRef(actor.grant.grantId, name.ref);
    } else {
        if (name.entryId === undefined)
            throw malformed('The Context Subject names entries by entryId.');
        entryId = name.entryId;
    }
    const record = entryId ? await deps.store.getEntry(actor.subjectDid, entryId) : null;
    if (!record) throw scopeDenied();
    return settleEntryExpiry(deps, record);
};

/** Runs the source settler when one is wired (credential-sourced entries). */
const settleSources = (
    deps: HcpV1Deps,
    subjectDid: string,
    records: EntryRecord[]
): Promise<EntryRecord[]> =>
    deps.settleSources ? deps.settleSources(deps, subjectDid, records) : Promise.resolve(records);

/** Categories of the entry that any detail of the client's grant covers (Draft 3 §7.4). */
const coveredCategories = (
    actor: Actor & { kind: 'client' },
    categories: Category[]
): Category[] => {
    const covered = new Set(actor.grant.access.flatMap(detail => detail.categories));
    return categories.filter(category => covered.has(category));
};

const view = async (
    deps: HcpV1Deps,
    actor: Actor,
    record: EntryRecord,
    version: EntryVersion,
    visible: Category[]
): Promise<EntryView> => {
    if (actor.kind === 'subject') return toEntry(record.header, version);
    const ref = await deps.store.refFor(actor.grant.grantId, record.header.id, deps.newId());
    return toDisclosure(ref, record.header, version, visible, deps.now());
};

type AssertionInput = CreateEntryInput['assertion'];
type ProvenanceInput = CreateEntryInput['record']['provenance'];

/**
 * Builds a version's assertion and provenance (Draft 3 §3.5, §5.2.3). Who asserted
 * follows the declaration type; assurance is `authenticated` only where the asserter
 * is the DID that authenticated this request (or the subject writing for themself).
 */
const assertionAndProvenance = (
    deps: HcpV1Deps,
    actor: Actor,
    assertion: AssertionInput,
    provenance: ProvenanceInput,
    recordedAt: string
): { assertion: Assertion; provenance: Provenance } => {
    const { declarationType } = assertion;
    const confidence = assertion.confidence ?? null;
    if (declarationType === 'model-inferred' && confidence === null)
        throw malformed('model-inferred entries require assertion.confidence.');
    if (declarationType !== 'model-inferred' && confidence !== null)
        throw malformed('assertion.confidence is only for model-inferred entries.');

    const named = provenance.assertedBy?.id;
    let assertedBy: Provenance['assertedBy'];
    if (declarationType === 'person-declared') {
        if (named !== undefined && named !== actor.subjectDid)
            throw malformed('A person-declared entry is asserted by the Context Subject.');
        assertedBy = {
            id: actor.subjectDid,
            assurance: actor.kind === 'subject' ? 'authenticated' : 'unverified',
        };
    } else if (declarationType === 'issuer-attested') {
        // Accepted only from a client authenticated as the issuer (Draft 3 §5.2.3).
        if (named !== actor.did) throw scopeDenied();
        assertedBy = { id: named, assurance: 'authenticated' };
    } else {
        if (named === undefined)
            throw malformed(
                'record.provenance.assertedBy.id is required for model-inferred entries.'
            );
        assertedBy = { id: named, assurance: named === actor.did ? 'authenticated' : 'unverified' };
    }

    return {
        assertion: {
            declarationType,
            confidence,
            validUntil: assertion.validUntil ?? null,
            ...(assertion.basis ? { basis: assertion.basis } : {}),
            ...(assertion.permittedPurposes
                ? { permittedPurposes: assertion.permittedPurposes }
                : {}),
        },
        provenance: {
            assertedBy,
            assertedAt: provenance.assertedAt ?? recordedAt,
            source: provenance.source,
            submittedByClient: {
                id: actor.did,
                name: actor.kind === 'client' ? actor.grant.client.name : 'Context Subject',
            },
            authorizedUnder: actor.kind === 'client' ? actor.grant.grantId : null,
            recordedByProvider: deps.providerId,
            recordedAt,
        },
    };
};

/** A new entry and its `context.created` event, built but not yet stored. */
export type PreparedEntry = { record: EntryRecord; event: StoredEvent; actor: Actor };

/**
 * Checks the caller may create `input` and builds the entry and its created event
 * without storing them, so a caller can store them together with other writes
 * (LC-2419 stores the entry with its credential link in one transaction).
 */
export const prepareEntry = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: CreateEntryInput,
    /** Extra `context.created` event data, e.g. that the entry came from a credential. */
    options: { eventData?: Record<string, unknown> } = {}
): Promise<PreparedEntry> => {
    const actor = await resolveActor(deps, caller, input.grantId);
    if (input.subject.id !== actor.subjectDid) throw scopeDenied();
    const categories = input.classification.categories;
    requireWrite(actor, categories);

    const at = deps.now().toISOString();
    const { assertion, provenance } = assertionAndProvenance(
        deps,
        actor,
        input.assertion,
        input.record.provenance,
        at
    );
    const decision = await deps.writePolicy({
        operation: 'create',
        subjectDid: actor.subjectDid,
        actorDid: actor.did,
        grantId: actor.kind === 'client' ? actor.grant.grantId : null,
        categories,
        canWrite: mayWriteDirectly(actor),
    });
    const suggested = decision.kind === 'suggest';

    const id = urn(deps.newId());
    const record: EntryRecord = {
        header: {
            id,
            subjectDid: actor.subjectDid,
            status: suggested ? 'suggested' : 'active',
            version: 1,
            categories: orderCategories(categories),
            dimension: input.classification.dimension ?? null,
            permittedPurposes: null,
            createdAt: at,
            updatedAt: at,
        },
        current: {
            entryId: id,
            subjectDid: actor.subjectDid,
            version: 1,
            content: input.content,
            assertion,
            evidence: input.evidence ?? [],
            provenance,
        },
    };

    return {
        record,
        event: entryEvent(deps, actor, 'context.created', at, record, {
            ...options.eventData,
            version: 1,
            ...(suggested ? { suggested: true } : {}),
        }),
        actor,
    };
};

export const createEntry = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: CreateEntryInput,
    options: { eventData?: Record<string, unknown> } = {}
): Promise<EntryView> => {
    const { record, event, actor } = await prepareEntry(deps, caller, input, options);
    await deps.store.insertEntry(record, event);

    const visible =
        actor.kind === 'client' ? coveredCategories(actor, record.header.categories) : [];
    return view(deps, actor, record, record.current, visible);
};

type ReadRequest = {
    grantId?: string;
    purpose: string;
    purposeDescription?: string;
};

/** What `disclosed` records for one entry (Draft 3 §8.2): id, version, and any useUntil. */
const disclosedEntry = (
    record: EntryRecord,
    version: EntryVersion,
    shown: EntryView
): DisclosedEntry => ({
    entryId: record.header.id,
    version: version.version,
    ...('useUntil' in shown ? { useUntil: shown.useUntil } : {}),
});

/** Members every access-log event shares: purpose and, when stated, the task. */
const accessEvent = (deps: HcpV1Deps, request: ReadRequest, at: string) => ({
    eventId: urn(deps.newId()),
    timestamp: at,
    providerId: deps.providerId,
    purpose: request.purpose,
    ...(request.purposeDescription === undefined
        ? {}
        : { purposeDescription: request.purposeDescription }),
});

/**
 * Draft 3 §8.1 `context.read`, for any query or get entry, the subject's own
 * included. Recorded before the result is returned: v1 declares synchronous audit
 * durability (§8.4), so a read whose event does not record fails, returning
 * nothing. `categories` are those disclosed (to a client, only those its grant
 * covers); `data.categoriesSearched` holds what a query looked in.
 */
const recordRead = async (
    deps: HcpV1Deps,
    actor: Actor,
    request: ReadRequest,
    read: {
        at: string;
        retrievalId: string;
        entryId: string | null;
        disclosed: { entry: DisclosedEntry; categories: Category[] }[];
        data: Record<string, unknown>;
    }
): Promise<void> =>
    deps.activity.record({
        ...accessEvent(deps, request, read.at),
        eventType: 'context.read',
        subjectDid: actor.subjectDid,
        initiator: initiator(actor),
        entryId: read.entryId,
        categories: orderCategories(read.disclosed.flatMap(item => item.categories)),
        grantId: actor.kind === 'client' ? actor.grant.grantId : null,
        retrievalId: read.retrievalId,
        disclosed: read.disclosed.map(item => item.entry),
        data: read.data,
    });

/**
 * Runs a read. When a caller presenting a grant is refused, the refusal is recorded
 * in that grant's subject's log before the error is returned (READ_DENIED_EVENT, a
 * LearnCard extension): `data.reason` is `outside-grant` for the grant's own client
 * and `not-grant-client` for any other DID. No grant, an unknown grant, or the
 * subject presenting their own grant records nothing. The response is the same
 * `scope-denied` either way (Draft 3 §5.5).
 */
const loggingDenials = async <T>(
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    request: ReadRequest & { operation: 'query' | 'get'; categories?: Category[]; ref?: string },
    read: () => Promise<T>
): Promise<T> => {
    try {
        return await read();
    } catch (error) {
        if (
            !(error instanceof HcpV1Error) ||
            error.type !== 'scope-denied' ||
            request.grantId === undefined
        )
            throw error;
        const grant = await deps.store.getGrant(request.grantId);
        if (!grant || caller.subjectDid === grant.subjectDid) throw error;
        const ownClient = grant.client.id === caller.did;

        // Only the grant's own client holds refs under it; a stranger's ref names nothing.
        const entryId =
            ownClient && request.ref !== undefined
                ? await deps.store.resolveRef(grant.grantId, request.ref)
                : null;
        await deps.activity.record({
            ...accessEvent(deps, request, deps.now().toISOString()),
            eventType: READ_DENIED_EVENT,
            subjectDid: grant.subjectDid,
            initiator: { role: 'context-client', id: caller.did },
            entryId,
            categories: request.categories ? orderCategories(request.categories) : [],
            grantId: grant.grantId,
            data: {
                operation: request.operation,
                reason: ownClient ? 'outside-grant' : 'not-grant-client',
                grantStatus: grant.status,
            },
        });
        throw error;
    }
};

export const queryEntries = (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: QueryInput
): Promise<QueryResult> =>
    loggingDenials(deps, caller, { ...input, operation: 'query' }, () =>
        runQuery(deps, caller, input)
    );

const runQuery = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: QueryInput
): Promise<QueryResult> => {
    const actor = await resolveActor(deps, caller, input.grantId);
    const limitedTo = queryCategories(actor, input.categories, input.purpose);

    const candidates = await deps.store.listEntries(actor.subjectDid, {
        categories: limitedTo ?? undefined,
        statuses: ['active'],
        limit: QUERY_CANDIDATE_LIMIT,
    });
    // Unfiltered (the subject named none): every registered category, plus the
    // custom categories the candidates hold.
    const categoriesSearched =
        limitedTo ??
        orderCategories([
            ...REGISTERED_CATEGORY_IDS,
            ...candidates.flatMap(record => record.header.categories),
        ]);
    const settled = await settleSources(
        deps,
        actor.subjectDid,
        await Promise.all(candidates.map(record => settleEntryExpiry(deps, record)))
    );

    const reachable: { record: EntryRecord; visible: Category[] }[] = [];
    for (const record of settled) {
        if (record.header.status !== 'active') continue;
        if (actor.kind === 'subject') {
            reachable.push({ record, visible: [] });
            continue;
        }
        const visible = disclosableCategories(
            actor,
            {
                categories: record.header.categories,
                purposeLimits: [
                    record.header.permittedPurposes,
                    record.current.assertion.permittedPurposes,
                ],
            },
            input.purpose
        );
        if (visible) reachable.push({ record, visible });
    }

    const visibleById = new Map(
        reachable.map(({ record, visible }) => [record.header.id, visible])
    );
    const limit = Math.min(input.maxEntries ?? DEFAULT_MAX_ENTRIES, MAX_ENTRIES_CEILING);
    const ranked = rankLexically(
        input.query,
        reachable.map(({ record }) => record)
    ).slice(0, limit);

    const shown = await Promise.all(
        ranked.map(async record => {
            const visible = visibleById.get(record.header.id)!;
            const entry = await view(deps, actor, record, record.current, visible);
            return {
                entry,
                disclosed: {
                    entry: disclosedEntry(record, record.current, entry),
                    categories: actor.kind === 'client' ? visible : record.header.categories,
                },
            };
        })
    );

    const at = deps.now().toISOString();
    const retrievalId = urn(deps.newId());
    await recordRead(deps, actor, input, {
        at,
        retrievalId,
        entryId: null,
        disclosed: shown.map(item => item.disclosed),
        data: { maxEntries: limit, categoriesSearched, directives: [] },
    });

    return {
        entries: shown.map(item => item.entry),
        retrievalId,
        minimization: { method: 'lexical' },
        categoriesSearched,
        directives: [],
        timestamp: at,
    };
};

export const getEntry = (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: GetEntryInput
): Promise<GetEntryResult> =>
    loggingDenials(deps, caller, { ...input, operation: 'get' }, () => runGet(deps, caller, input));

/** What a client is told about a suggestion it made that the person has not reviewed. */
export const PENDING_SUGGESTION_NOTE =
    "Your suggestion is waiting for the person to review it in LearnCard. It won't show up in reads until they accept it.";

export type PendingSuggestion = {
    ref: string;
    status: 'pending_suggestion';
    note: string;
};

/**
 * LC-2461: the client reading, by its own ref, a suggestion it made that is still waiting
 * for the person. Null for anything else, so the caller falls through to `getEntry` and
 * its usual answer: a ref that is not this grant's, an entry another client suggested, one
 * the person already accepted or dismissed, and one that does not exist all look the same.
 * Returns no content, only that the suggestion is pending.
 */
export const ownPendingSuggestion = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: { grantId: string; ref: string }
): Promise<PendingSuggestion | null> => {
    let actor: Actor;
    try {
        actor = await resolveActor(deps, caller, input.grantId);
    } catch {
        return null;
    }
    if (actor.kind !== 'client') return null;
    const entryId = await deps.store.resolveRef(actor.grant.grantId, input.ref);
    const record = entryId ? await deps.store.getEntry(actor.subjectDid, entryId) : null;
    if (
        !record ||
        record.header.status !== 'suggested' ||
        record.current.provenance.submittedByClient.id !== actor.did
    )
        return null;
    // The person, or a narrowed token, may have taken away a category the suggestion is
    // in. Then it is out of reach like any other ref: null, so the caller gives the usual
    // denial. A suggest-only category carries `write`, so this keeps suggest-only reads.
    const reachable = new Set([
        ...grantedCategories(actor.grant, 'read'),
        ...grantedCategories(actor.grant, 'write'),
    ]);
    if (!record.header.categories.every(category => reachable.has(category))) return null;
    return { ref: input.ref, status: 'pending_suggestion', note: PENDING_SUGGESTION_NOTE };
};

const runGet = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: GetEntryInput
): Promise<GetEntryResult> => {
    const actor = await resolveActor(deps, caller, input.grantId);
    const [record] = await settleSources(deps, actor.subjectDid, [
        await resolveEntry(deps, actor, input),
    ]);
    if (!record) throw scopeDenied();

    const version =
        input.version === undefined || input.version === record.header.version
            ? record.current
            : await deps.store.getEntryVersion(record.header.id, input.version);
    if (!version) throw scopeDenied();

    let visible: Category[] = [];
    if (actor.kind === 'client') {
        if (record.header.status !== 'active') throw scopeDenied();
        const disclosable = disclosableCategories(
            actor,
            {
                categories: record.header.categories,
                purposeLimits: [
                    record.header.permittedPurposes,
                    version.assertion.permittedPurposes,
                ],
            },
            input.purpose
        );
        if (!disclosable) throw scopeDenied();
        visible = disclosable;
    }

    const entry = await view(deps, actor, record, version, visible);
    const at = deps.now().toISOString();
    const retrievalId = urn(deps.newId());
    await recordRead(deps, actor, input, {
        at,
        retrievalId,
        entryId: record.header.id,
        disclosed: [
            {
                entry: disclosedEntry(record, version, entry),
                categories: actor.kind === 'client' ? visible : record.header.categories,
            },
        ],
        data: { directives: [] },
    });

    return {
        entry,
        retrievalId,
        minimization: { method: 'none' },
        directives: [],
        timestamp: at,
    };
};

export const reviseEntry = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: ReviseEntryInput
): Promise<EntryView> => {
    const actor = await resolveActor(deps, caller, input.grantId);
    const record = await resolveEntry(deps, actor, input);

    const wasSuggested = record.header.status === 'suggested';
    if (actor.kind === 'client' && record.header.status !== 'active' && !wasSuggested)
        throw scopeDenied();
    requireWrite(actor, record.header.categories);
    if (record.header.status === 'deleted') throw malformed('A withdrawn entry cannot be revised.');
    if (input.expectedVersion !== record.header.version) throw versionConflict();

    const at = deps.now().toISOString();
    const { assertion, provenance } = assertionAndProvenance(
        deps,
        actor,
        {
            ...input.assertion,
            declarationType:
                input.assertion?.declarationType ?? record.current.assertion.declarationType,
        },
        input.record.provenance,
        at
    );
    const decision = await deps.writePolicy({
        operation: 'revise',
        subjectDid: actor.subjectDid,
        actorDid: actor.did,
        grantId: actor.kind === 'client' ? actor.grant.grantId : null,
        categories: record.header.categories,
        canWrite: mayWriteDirectly(actor),
    });
    // A suggestion may be revised as a suggestion; an entry the subject has (or
    // accepted) is changed only by a writer allowed to write directly (LC-2423).
    if (decision.kind === 'suggest' && !wasSuggested) throw scopeDenied();
    const nextStatus: EntryStatus = decision.kind === 'suggest' ? 'suggested' : 'active';

    const next: EntryVersion = {
        entryId: record.header.id,
        subjectDid: actor.subjectDid,
        version: record.header.version + 1,
        content: input.content,
        assertion,
        evidence: input.evidence ?? [],
        provenance,
    };
    // A revision returns the entry to active (Draft 3 §4.2.4: deprecated, conflicted
    // and expired are each left by a revision).
    if (
        !(await deps.store.appendVersion(
            record.header.id,
            input.expectedVersion,
            next,
            nextStatus,
            at,
            entryEvent(deps, actor, 'context.revised', at, record, {
                version: next.version,
                reason: input.reason,
            }),
            // A suggest-only revise needs the entry still suggested at write time: an accept
            // in between changes the status, not the version (LC-2423).
            decision.kind === 'suggest' ? ['suggested'] : NOT_DELETED
        ))
    )
        throw versionConflict();

    const revised: EntryRecord = {
        header: { ...record.header, version: next.version, status: nextStatus, updatedAt: at },
        current: next,
    };
    const visible =
        actor.kind === 'client' ? coveredCategories(actor, revised.header.categories) : [];
    return view(deps, actor, revised, next, visible);
};

/** Idempotent: withdrawing a withdrawn entry succeeds and records nothing new. */
export const withdrawEntry = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: WithdrawEntryInput
): Promise<WithdrawResult> => {
    const actor = await resolveActor(deps, caller, input.grantId);
    const record = await resolveEntry(deps, actor, input);

    if (
        actor.kind === 'client' &&
        record.header.status !== 'active' &&
        record.header.status !== 'suggested' &&
        record.header.status !== 'deleted'
    )
        throw scopeDenied();
    requireWrite(actor, record.header.categories);
    // LC-2423: without direct write a client may only take back a suggestion.
    if (!mayWriteDirectly(actor) && record.header.status === 'active') throw scopeDenied();

    const at = deps.now().toISOString();
    // A suggest-only client withdraws only a suggestion. The allowed status is checked in
    // the store's atomic write, so a stale withdraw cannot delete an entry the subject
    // accepted after this request read it (LC-2423).
    const suggestOnly = !mayWriteDirectly(actor);
    const withdrawn = await deps.store.transitionEntryStatus(
        record.header.id,
        suggestOnly ? ['suggested'] : NOT_DELETED,
        'deleted',
        at,
        entryEvent(deps, actor, 'context.withdrawn', at, record, { reason: input.reason })
    );
    if (!withdrawn && suggestOnly) {
        // Idempotent for an entry already withdrawn; refused for one accepted meanwhile.
        const now = await deps.store.getEntry(actor.subjectDid, record.header.id);
        if (now?.header.status !== 'deleted') throw scopeDenied();
    }

    return {
        ...(actor.kind === 'client' ? { ref: input.ref } : { entryId: record.header.id }),
        status: 'deleted',
        timestamp: at,
    };
};

/**
 * LearnCard addition (LC-2423), Context Subject only: accept a suggested entry, which
 * makes it active. Dismissing a suggestion is withdrawing it. Accepting an entry that
 * is already active is a no-op.
 */
export const acceptSuggestion = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: AcceptSuggestionInput
): Promise<EntryView> => {
    const actor = await resolveActor(deps, caller, undefined);
    if (actor.kind !== 'subject') throw scopeDenied();
    const record = await resolveEntry(deps, actor, input);
    if (record.header.version !== input.version) throw versionConflict();
    if (record.header.status === 'active') return view(deps, actor, record, record.current, []);
    if (record.header.status !== 'suggested')
        throw malformed('Only a suggested entry can be accepted.');

    const at = deps.now().toISOString();
    const accepted = await deps.store.transitionEntryStatus(
        record.header.id,
        ['suggested'],
        'active',
        at,
        entryEvent(deps, actor, SUGGESTION_ACCEPTED_EVENT, at, record, {
            version: input.version,
        }),
        input.version
    );
    if (!accepted) throw versionConflict();

    const active: EntryRecord = {
        header: { ...record.header, status: 'active', updatedAt: at },
        current: record.current,
    };
    return view(deps, actor, active, active.current, []);
};
