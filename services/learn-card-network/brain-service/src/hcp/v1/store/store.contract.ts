/**
 * Behavior every HcpV1Store adapter must have. Run against the memory adapter in
 * unit tests (`memory.test.ts`) and against Neo4j in `test/hcp-v1-store.neo4j.spec.ts`.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { GENERAL_CONTEXT_PROFILE, type Category, type EntryStatus } from '../schemas';
import type {
    EntryRecord,
    EntryVersion,
    HcpV1Store,
    StoredCredentialLink,
    StoredEvent,
    StoredGrant,
    StoredRefreshToken,
} from './port';
import { NOT_DELETED } from './port';

const SUBJECT = 'did:key:z6MkSubjectContract';
const OTHER_SUBJECT = 'did:key:z6MkOtherContract';

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 16, 12, minute)).toISOString();

const version = (entryId: string, n: number, subjectDid = SUBJECT): EntryVersion => ({
    entryId,
    subjectDid,
    version: n,
    content: { profile: GENERAL_CONTEXT_PROFILE, value: `value ${n}`, language: 'en' },
    assertion: { declarationType: 'person-declared', confidence: null, validUntil: null },
    evidence: [],
    provenance: {
        assertedBy: { id: subjectDid, assurance: 'authenticated' },
        assertedAt: at(n),
        source: 'person-input',
        submittedByClient: { id: subjectDid, name: 'Context Subject' },
        authorizedUnder: null,
        recordedByProvider: 'did:web:provider',
        recordedAt: at(n),
    },
});

const entry = (
    id: string,
    options: {
        categories?: Category[];
        status?: EntryStatus;
        minute?: number;
        subjectDid?: string;
    } = {}
): EntryRecord => {
    const subjectDid = options.subjectDid ?? SUBJECT;
    return {
        header: {
            id,
            subjectDid,
            status: options.status ?? 'active',
            version: 1,
            categories: options.categories ?? ['general_preferences'],
            dimension: null,
            permittedPurposes: null,
            createdAt: at(options.minute ?? 0),
            updatedAt: at(options.minute ?? 0),
        },
        current: version(id, 1, subjectDid),
    };
};

const grant = (grantId: string, options: Partial<StoredGrant> = {}): StoredGrant => ({
    grantId,
    subjectDid: SUBJECT,
    client: { id: 'did:key:z6MkClient', name: 'Agent' },
    access: [
        {
            type: 'https://hcp.example/spec/authorization/context-access',
            actions: ['read'],
            categories: ['general_preferences'],
            purposes: [{ code: 'https://purpose.example/assist', description: 'Assist' }],
        },
    ],
    grantType: 'temporary',
    issuedAt: at(0),
    expiresAt: at(240),
    status: 'active',
    statusChangedAt: null,
    source: { type: 'direct' },
    canWrite: false,
    ...options,
});

const event = (
    eventId: string,
    minute: number,
    options: Partial<StoredEvent> = {}
): StoredEvent => ({
    eventId,
    eventType: 'context.created',
    timestamp: at(minute),
    subjectDid: SUBJECT,
    providerId: 'did:web:provider',
    initiator: { role: 'management-client', id: SUBJECT },
    entryId: null,
    categories: [],
    purpose: null,
    grantId: null,
    data: { version: 1 },
    ...options,
});

const link = (
    sourceKey: string,
    options: Partial<StoredCredentialLink> = {}
): StoredCredentialLink => ({
    subjectDid: SUBJECT,
    sourceKey,
    state: 'added',
    entryId: `urn:uuid:${sourceKey}-entry`,
    sourceUris: [`lc:network:example.com/trpc:credential:${sourceKey}`],
    forgetUri: null,
    profileId: 'contract-profile',
    createdAt: at(0),
    updatedAt: at(0),
    ...options,
});

let auditSeq = 0;
/** A fresh lifecycle event to pass with a change. */
const audit = (options: Partial<StoredEvent> = {}): StoredEvent =>
    event(`urn:uuid:audit-${++auditSeq}`, 0, options);

export type StoreHarness = { store: HcpV1Store; reset: () => Promise<void> };

export const describeHcpV1StoreContract = (
    name: string,
    makeHarness: () => StoreHarness | Promise<StoreHarness>
): void => {
    describe(`HcpV1Store contract: ${name}`, () => {
        let store: HcpV1Store;

        beforeEach(async () => {
            const harness = await makeHarness();
            await harness.reset();
            store = harness.store;
        });

        it('round-trips an entry and scopes reads to its subject', async () => {
            const record = entry('urn:uuid:e1');
            await store.insertEntry(record, audit());

            expect(await store.getEntry(SUBJECT, 'urn:uuid:e1')).toEqual(record);
            expect(await store.getEntry(OTHER_SUBJECT, 'urn:uuid:e1')).toBeNull();
            expect(await store.getEntry(SUBJECT, 'urn:uuid:missing')).toBeNull();
        });

        it('lists newest first, filtering by status and category before the limit', async () => {
            await store.insertEntry(entry('urn:uuid:a', { minute: 1 }), audit());
            await store.insertEntry(
                entry('urn:uuid:b', { minute: 2, categories: ['health_context'] }),
                audit()
            );
            await store.insertEntry(entry('urn:uuid:c', { minute: 3, status: 'deleted' }), audit());
            await store.insertEntry(
                entry('urn:uuid:d', { minute: 4, subjectDid: OTHER_SUBJECT }),
                audit()
            );
            await store.insertEntry(
                entry('urn:uuid:e', {
                    minute: 5,
                    categories: ['work_context', 'general_preferences'],
                }),
                audit()
            );

            const all = await store.listEntries(SUBJECT, { limit: 10 });
            expect(all.map(r => r.header.id)).toEqual([
                'urn:uuid:e',
                'urn:uuid:c',
                'urn:uuid:b',
                'urn:uuid:a',
            ]);

            const active = await store.listEntries(SUBJECT, {
                statuses: ['active'],
                categories: ['general_preferences'],
                limit: 10,
            });
            expect(active.map(r => r.header.id)).toEqual(['urn:uuid:e', 'urn:uuid:a']);

            const limited = await store.listEntries(SUBJECT, { statuses: ['active'], limit: 1 });
            expect(limited.map(r => r.header.id)).toEqual(['urn:uuid:e']);
        });

        it('filters by a custom category with exact matching (Draft 3 §4.5)', async () => {
            const badges = 'https://learncard.com/hcp/categories/badges';
            await store.insertEntry(
                entry('urn:uuid:a', { minute: 1, categories: [badges] }),
                audit()
            );
            await store.insertEntry(
                entry('urn:uuid:b', { minute: 2, categories: ['general_preferences', badges] }),
                audit()
            );
            await store.insertEntry(
                entry('urn:uuid:c', { minute: 3, categories: [`${badges}/sub`] }),
                audit()
            );

            const found = await store.listEntries(SUBJECT, { categories: [badges], limit: 10 });
            expect(found.map(r => r.header.id)).toEqual(['urn:uuid:b', 'urn:uuid:a']);
            expect(found[0]?.header.categories).toEqual(['general_preferences', badges]);

            const unfiltered = await store.listEntries(SUBJECT, { limit: 10 });
            expect(unfiltered.map(r => r.header.id)).toEqual([
                'urn:uuid:c',
                'urn:uuid:b',
                'urn:uuid:a',
            ]);
        });

        it('appends a version only from the expected version, keeping prior versions', async () => {
            await store.insertEntry(entry('urn:uuid:v'), audit());

            expect(
                await store.appendVersion(
                    'urn:uuid:v',
                    1,
                    version('urn:uuid:v', 2),
                    'active',
                    at(9),
                    audit(),
                    NOT_DELETED
                )
            ).toBe(true);
            expect(
                await store.appendVersion(
                    'urn:uuid:v',
                    1,
                    version('urn:uuid:v', 2),
                    'active',
                    at(9),
                    audit(),
                    NOT_DELETED
                )
            ).toBe(false);

            const current = await store.getEntry(SUBJECT, 'urn:uuid:v');
            expect(current?.header.version).toBe(2);
            expect(current?.header.updatedAt).toBe(at(9));
            expect(current?.current.content.value).toBe('value 2');
            expect((await store.getEntryVersion('urn:uuid:v', 1))?.content.value).toBe('value 1');
            expect(await store.getEntryVersion('urn:uuid:v', 3)).toBeNull();
            expect((await store.listVersions(SUBJECT)).map(v => [v.entryId, v.version])).toEqual([
                ['urn:uuid:v', 1],
                ['urn:uuid:v', 2],
            ]);
        });

        it('serializes concurrent revisions of one version: exactly one wins', async () => {
            await store.insertEntry(entry('urn:uuid:race'), audit());
            const results = await Promise.all(
                [0, 1, 2, 3].map(() =>
                    store.appendVersion(
                        'urn:uuid:race',
                        1,
                        version('urn:uuid:race', 2),
                        'active',
                        at(9),
                        audit(),
                        NOT_DELETED
                    )
                )
            );
            expect(results.filter(Boolean)).toHaveLength(1);
            expect((await store.listVersions(SUBJECT)).length).toBe(2);
            // One event for the insert, one for the single winning revision.
            expect(await store.listEvents(SUBJECT, {}, { limit: 10 })).toHaveLength(2);
        });

        it('keeps an accepted suggestion: a stale suggest-only revise or withdraw does not apply (LC-2423)', async () => {
            await store.insertEntry(entry('urn:uuid:acc', { status: 'suggested' }), audit());
            // A suggestion may still be revised as a suggestion.
            expect(
                await store.appendVersion(
                    'urn:uuid:acc',
                    1,
                    version('urn:uuid:acc', 2),
                    'suggested',
                    at(2),
                    audit(),
                    ['suggested']
                )
            ).toBe(true);
            // The subject accepts version 2: status changes, version does not.
            expect(
                await store.transitionEntryStatus(
                    'urn:uuid:acc',
                    ['suggested'],
                    'active',
                    at(3),
                    audit(),
                    2
                )
            ).toBe(true);

            // Writes that read the entry before the accept carry version 2 and expect a suggestion.
            expect(
                await store.appendVersion(
                    'urn:uuid:acc',
                    2,
                    version('urn:uuid:acc', 3),
                    'suggested',
                    at(4),
                    audit(),
                    ['suggested']
                )
            ).toBe(false);
            expect(
                await store.transitionEntryStatus(
                    'urn:uuid:acc',
                    ['suggested'],
                    'deleted',
                    at(4),
                    audit()
                )
            ).toBe(false);

            expect((await store.getEntry(SUBJECT, 'urn:uuid:acc'))?.header).toMatchObject({
                status: 'active',
                version: 2,
                updatedAt: at(3),
            });
            expect(await store.getEntryVersion('urn:uuid:acc', 3)).toBeNull();
            // Insert, revise, accept: nothing from the refused writes.
            expect(await store.listEvents(SUBJECT, {}, { limit: 10 })).toHaveLength(3);
        });

        it('appends a version only from an allowed status', async () => {
            await store.insertEntry(entry('urn:uuid:gone'), audit());
            await store.transitionEntryStatus(
                'urn:uuid:gone',
                ['active'],
                'deleted',
                at(2),
                audit()
            );
            expect(
                await store.appendVersion(
                    'urn:uuid:gone',
                    1,
                    version('urn:uuid:gone', 2),
                    'active',
                    at(3),
                    audit(),
                    NOT_DELETED
                )
            ).toBe(false);
            expect((await store.getEntry(SUBJECT, 'urn:uuid:gone'))?.header).toMatchObject({
                status: 'deleted',
                version: 1,
            });
        });

        it('transitions status only from an allowed status', async () => {
            await store.insertEntry(entry('urn:uuid:s'), audit());
            expect(
                await store.transitionEntryStatus(
                    'urn:uuid:s',
                    ['active'],
                    'deleted',
                    at(3),
                    audit()
                )
            ).toBe(true);
            expect(
                await store.transitionEntryStatus(
                    'urn:uuid:s',
                    ['active'],
                    'deleted',
                    at(4),
                    audit()
                )
            ).toBe(false);
            expect(
                await store.transitionEntryStatus(
                    'urn:uuid:missing',
                    ['active'],
                    'deleted',
                    at(4),
                    audit()
                )
            ).toBe(false);
            expect((await store.getEntry(SUBJECT, 'urn:uuid:s'))?.header).toMatchObject({
                status: 'deleted',
                updatedAt: at(3),
            });
        });

        it('transitions status only at the expected version', async () => {
            await store.insertEntry(entry('urn:uuid:v'), audit());
            expect(
                await store.transitionEntryStatus(
                    'urn:uuid:v',
                    ['active'],
                    'deleted',
                    at(3),
                    audit(),
                    2
                )
            ).toBe(false);
            expect((await store.getEntry(SUBJECT, 'urn:uuid:v'))?.header.status).toBe('active');
            // The rejected attempt wrote no event.
            expect(await store.listEvents(SUBJECT, {}, { limit: 10 })).toHaveLength(1);
            expect(
                await store.transitionEntryStatus(
                    'urn:uuid:v',
                    ['active'],
                    'deleted',
                    at(4),
                    audit(),
                    1
                )
            ).toBe(true);
        });

        it('keeps one stable ref per grant and entry, and resolves it only under that grant', async () => {
            const first = await store.refFor('urn:uuid:g1', 'urn:uuid:e1', 'ref-a');
            const again = await store.refFor('urn:uuid:g1', 'urn:uuid:e1', 'ref-b');
            const otherGrant = await store.refFor('urn:uuid:g2', 'urn:uuid:e1', 'ref-c');

            expect(first).toBe('ref-a');
            expect(again).toBe('ref-a');
            expect(otherGrant).toBe('ref-c');
            expect(await store.resolveRef('urn:uuid:g1', 'ref-a')).toBe('urn:uuid:e1');
            expect(await store.resolveRef('urn:uuid:g2', 'ref-a')).toBeNull();
            expect(await store.resolveRef('urn:uuid:g1', 'nope')).toBeNull();
        });

        it('stores grants, lists by subject and status, and moves only active grants', async () => {
            await store.insertGrant(grant('urn:uuid:g1', { issuedAt: at(1) }), audit());
            await store.insertGrant(
                grant('urn:uuid:g2', { issuedAt: at(2), expiresAt: null, grantType: 'persistent' }),
                audit()
            );
            await store.insertGrant(grant('urn:uuid:g3', { subjectDid: OTHER_SUBJECT }), audit());

            expect(await store.getGrant('urn:uuid:g2')).toEqual(
                grant('urn:uuid:g2', { issuedAt: at(2), expiresAt: null, grantType: 'persistent' })
            );
            expect(await store.getGrant('urn:uuid:none')).toBeNull();
            expect((await store.listGrants(SUBJECT, 'active')).map(g => g.grantId)).toEqual([
                'urn:uuid:g2',
                'urn:uuid:g1',
            ]);

            expect(
                await store.transitionGrantStatus('urn:uuid:g1', 'revoked', at(5), audit())
            ).toBe(true);
            expect(
                await store.transitionGrantStatus('urn:uuid:g1', 'expired', at(6), audit())
            ).toBe(false);
            expect(await store.getGrant('urn:uuid:g1')).toMatchObject({
                status: 'revoked',
                statusChangedAt: at(5),
            });
            expect((await store.listGrants(SUBJECT, 'revoked')).map(g => g.grantId)).toEqual([
                'urn:uuid:g1',
            ]);
        });

        it('pages events newest first, filtering before the limit', async () => {
            await store.appendEvent(event('urn:uuid:ev1', 1, { entryId: 'urn:uuid:e1' }));
            await store.appendEvent(
                event('urn:uuid:ev2', 2, { eventType: 'grant.issued', grantId: 'urn:uuid:g1' })
            );
            await store.appendEvent(event('urn:uuid:ev3', 3, { entryId: 'urn:uuid:e1' }));
            await store.appendEvent(event('urn:uuid:ev4', 3, { entryId: 'urn:uuid:e2' }));
            await store.appendEvent(event('urn:uuid:ev5', 4, { subjectDid: OTHER_SUBJECT }));

            const first = await store.listEvents(SUBJECT, {}, { limit: 2 });
            expect(first.map(e => e.eventId)).toEqual(['urn:uuid:ev4', 'urn:uuid:ev3']);

            const next = await store.listEvents(SUBJECT, {}, { limit: 2, after: first[1] });
            expect(next.map(e => e.eventId)).toEqual(['urn:uuid:ev2', 'urn:uuid:ev1']);

            const byEntry = await store.listEvents(
                SUBJECT,
                { entryId: 'urn:uuid:e1' },
                { limit: 1 }
            );
            expect(byEntry.map(e => e.eventId)).toEqual(['urn:uuid:ev3']);

            const byType = await store.listEvents(
                SUBJECT,
                { eventTypes: ['grant.issued'], grantId: 'urn:uuid:g1' },
                { limit: 10 }
            );
            expect(byType).toEqual([
                event('urn:uuid:ev2', 2, { eventType: 'grant.issued', grantId: 'urn:uuid:g1' }),
            ]);

            const window = await store.listEvents(
                SUBJECT,
                { since: at(2), until: at(3) },
                { limit: 10 }
            );
            expect(window.map(e => e.eventId)).toEqual(['urn:uuid:ev2']);
        });

        it('round-trips access-log members, and leaves them absent where unset (LC-2422)', async () => {
            const read = event('urn:uuid:read', 1, {
                eventType: 'context.read',
                initiator: { role: 'context-client', id: 'did:key:z6MkClient' },
                categories: ['goals_and_constraints'],
                purpose: 'https://purpose.example/assist',
                purposeDescription: 'Plan my week',
                grantId: 'urn:uuid:g1',
                retrievalId: 'urn:uuid:r1',
                disclosed: [
                    { entryId: 'urn:uuid:e1', version: 2, useUntil: at(61) },
                    { entryId: 'urn:uuid:e2', version: 1 },
                ],
                data: { maxEntries: 5, categoriesSearched: ['goals_and_constraints'] },
            });
            const empty = event('urn:uuid:read-empty', 2, {
                eventType: 'context.read',
                retrievalId: 'urn:uuid:r2',
                disclosed: [],
            });
            const lifecycle = event('urn:uuid:created', 3);
            for (const e of [read, empty, lifecycle]) await store.appendEvent(e);

            expect(await store.listEvents(SUBJECT, {}, { limit: 10 })).toEqual([
                lifecycle,
                empty,
                read,
            ]);
            const [stored] = await store.listEvents(SUBJECT, {}, { limit: 1 });
            expect(stored).not.toHaveProperty('disclosed');
            expect(stored).not.toHaveProperty('retrievalId');
            expect(stored).not.toHaveProperty('purposeDescription');
        });

        it('keeps registered OAuth clients by client_id', async () => {
            const client = {
                client_id: 'hcp_oauth_contract',
                client_name: 'Claude Code',
                redirect_uris: ['http://127.0.0.1:33418/callback'],
                grant_types: ['authorization_code'],
                response_types: ['code'],
                token_endpoint_auth_method: 'none',
                created_at: 1_800_000_000,
            };
            expect(await store.getOAuthClient(client.client_id)).toBeNull();
            await store.saveOAuthClient(client);
            expect(await store.getOAuthClient(client.client_id)).toEqual(client);
            const { client_name: _, ...unnamed } = client;
            await store.saveOAuthClient(unnamed);
            expect(await store.getOAuthClient(client.client_id)).toEqual(unnamed);
            expect(await store.getOAuthClient('hcp_oauth_other')).toBeNull();
        });

        describe('refresh tokens (LC-2464)', () => {
            const rt = (
                hash: string,
                options: Partial<StoredRefreshToken> = {}
            ): StoredRefreshToken => ({
                tokenHash: hash,
                familyId: 'fam-1',
                grantId: 'urn:uuid:rt-grant',
                subjectDid: SUBJECT,
                clientId: 'https://client.example/cimd.json',
                resource: 'https://auth.example/mcp',
                scope: 'hcp:general_preferences:read',
                status: 'active',
                issuedAt: at(1),
                idleExpiresAt: at(100),
                absoluteExpiresAt: at(200),
                replacedByHash: null,
                revokedReason: null,
                ...options,
            });

            it('stores, reads back and refuses a duplicate hash', async () => {
                expect(await store.getRefreshToken('h-none')).toBeNull();
                await store.insertRefreshToken(rt('h1'));
                expect(await store.getRefreshToken('h1')).toEqual(rt('h1'));
                await expect(store.insertRefreshToken(rt('h1'))).rejects.toThrow();
            });

            it('rotates only an active token, once, even when raced', async () => {
                await store.insertRefreshToken(rt('h1'));
                const results = await Promise.all([
                    store.rotateRefreshToken('h1', rt('h2'), at(2)),
                    store.rotateRefreshToken('h1', rt('h3'), at(2)),
                ]);
                expect(results.filter(Boolean)).toHaveLength(1);
                const winner = results[0] ? 'h2' : 'h3';
                const loser = results[0] ? 'h3' : 'h2';
                expect(await store.getRefreshToken('h1')).toMatchObject({
                    status: 'rotated',
                    replacedByHash: winner,
                });
                expect(await store.getRefreshToken(winner)).toMatchObject({ status: 'active' });
                expect(await store.getRefreshToken(loser)).toBeNull();
                expect(await store.rotateRefreshToken('h1', rt('h4'), at(3))).toBe(false);
                expect(await store.rotateRefreshToken('h-none', rt('h5'), at(3))).toBe(false);
            });

            it('a rotation that fails part-way commits nothing: old stays active, no successor', async () => {
                await store.insertRefreshToken(rt('h1'));
                await store.insertRefreshToken(rt('taken', { familyId: 'fam-other' }));
                // The successor's hash collides, so storing it fails after the old token
                // was matched: the whole rotation must roll back.
                await expect(store.rotateRefreshToken('h1', rt('taken'), at(2))).rejects.toThrow();
                expect(await store.getRefreshToken('h1')).toMatchObject({
                    status: 'active',
                    replacedByHash: null,
                });
                expect(await store.getRefreshToken('taken')).toMatchObject({
                    familyId: 'fam-other',
                });
                // And it can still rotate normally afterwards.
                expect(await store.rotateRefreshToken('h1', rt('h2'), at(3))).toBe(true);
                expect(await store.getRefreshToken('h2')).toMatchObject({ status: 'active' });
            });

            it('revokes a whole family, or everything for a grant, and nothing else', async () => {
                await store.insertRefreshToken(rt('a1'));
                await store.rotateRefreshToken('a1', rt('a2'), at(2));
                await store.insertRefreshToken(rt('b1', { familyId: 'fam-2' }));
                await store.insertRefreshToken(
                    rt('c1', { familyId: 'fam-3', grantId: 'urn:uuid:other-grant' })
                );
                expect(await store.revokeRefreshFamily('fam-1', 'refresh_token_reuse', at(3))).toBe(
                    2
                );
                expect(await store.revokeRefreshFamily('fam-1', 'again', at(4))).toBe(0);
                expect(await store.getRefreshToken('a1')).toMatchObject({
                    status: 'revoked',
                    revokedReason: 'refresh_token_reuse',
                });
                expect(await store.getRefreshToken('b1')).toMatchObject({ status: 'active' });
                expect(
                    await store.revokeRefreshTokensForGrant(
                        'urn:uuid:rt-grant',
                        'grant_superseded',
                        at(5)
                    )
                ).toBe(1);
                expect(await store.getRefreshToken('b1')).toMatchObject({ status: 'revoked' });
                expect(await store.getRefreshToken('c1')).toMatchObject({ status: 'active' });
            });

            it("deleteSubjectData removes the subject's refresh tokens only", async () => {
                await store.insertRefreshToken(rt('mine'));
                await store.insertRefreshToken(
                    rt('theirs', { subjectDid: OTHER_SUBJECT, familyId: 'f9' })
                );
                await store.deleteSubjectData(SUBJECT);
                expect(await store.getRefreshToken('mine')).toBeNull();
                expect(await store.getRefreshToken('theirs')).not.toBeNull();
            });

            it('setGrantDuration changes an active grant in place, with its active tokens and event (LC-2462)', async () => {
                const id = 'urn:uuid:rt-grant';
                await store.insertGrant(
                    grant(id, { duration: '1h', expiresAt: at(60) }),
                    audit({ grantId: id })
                );
                await store.insertRefreshToken(rt('live'));
                await store.insertRefreshToken(rt('old', { status: 'rotated', familyId: 'f0' }));
                await store.insertRefreshToken(
                    rt('elsewhere', { familyId: 'f2', grantId: 'urn:uuid:other-grant' })
                );
                const changed = await store.setGrantDuration(
                    id,
                    { grantType: 'persistent', expiresAt: null, duration: 'ongoing' },
                    audit({ eventId: 'urn:uuid:changed', grantId: id }),
                    token => ({ idleExpiresAt: token.issuedAt, absoluteExpiresAt: at(500) }),
                    { notAfter: null, now: () => new Date(at(0)) }
                );
                expect(changed).toBe(true);
                expect(await store.getGrant(id)).toEqual(
                    grant(id, { grantType: 'persistent', expiresAt: null, duration: 'ongoing' })
                );
                expect(await store.getRefreshToken('live')).toMatchObject({
                    idleExpiresAt: at(1),
                    absoluteExpiresAt: at(500),
                });
                expect(await store.getRefreshToken('old')).toMatchObject({
                    absoluteExpiresAt: at(200),
                });
                expect(await store.getRefreshToken('elsewhere')).toMatchObject({
                    absoluteExpiresAt: at(200),
                });
                const ids = (await store.listEvents(SUBJECT, {}, { limit: 10 })).map(
                    e => e.eventId
                );
                expect(ids).toContain('urn:uuid:changed');

                await store.transitionGrantStatus(id, 'revoked', at(3), audit({ grantId: id }));
                expect(
                    await store.setGrantDuration(
                        id,
                        { grantType: 'temporary', expiresAt: at(90), duration: '1h' },
                        audit({ eventId: 'urn:uuid:not-recorded', grantId: id }),
                        () => ({ idleExpiresAt: at(9), absoluteExpiresAt: at(9) }),
                        { notAfter: null, now: () => new Date(at(0)) }
                    )
                ).toBe(false);
                expect(await store.getGrant(id)).toMatchObject({ duration: 'ongoing' });
                const after = (await store.listEvents(SUBJECT, {}, { limit: 10 })).map(
                    e => e.eventId
                );
                expect(after).not.toContain('urn:uuid:not-recorded');
            });

            it('setGrantDuration refuses a grant whose deadline passes before the write, changing nothing (LC-2462 review)', async () => {
                // Active as stored (expiry settles lazily), ending at at(60); an effective
                // deadline, e.g. the contract's, at at(30).
                const cases = [
                    { id: 'urn:uuid:own-end', notAfter: null, writeAt: at(61) },
                    { id: 'urn:uuid:effective-end', notAfter: at(30), writeAt: at(31) },
                ];
                for (const { id, notAfter, writeAt } of cases) {
                    await store.insertGrant(
                        grant(id, { duration: '1h', expiresAt: at(60) }),
                        audit({ grantId: id })
                    );
                    await store.insertRefreshToken(rt('live-' + id, { grantId: id }));
                    // The service checked it was live; its end has passed by the time of the write.
                    const changed = await store.setGrantDuration(
                        id,
                        { grantType: 'persistent', expiresAt: null, duration: 'ongoing' },
                        audit({ eventId: 'urn:uuid:late-' + id, grantId: id }),
                        () => ({ idleExpiresAt: at(9), absoluteExpiresAt: at(500) }),
                        {
                            notAfter,
                            now: () => new Date(writeAt),
                        }
                    );
                    expect(changed, id).toBe(false);
                    expect(await store.getGrant(id), id).toEqual(
                        grant(id, { duration: '1h', expiresAt: at(60), status: 'active' })
                    );
                    expect(await store.getRefreshToken('live-' + id), id).toMatchObject({
                        idleExpiresAt: at(100),
                        absoluteExpiresAt: at(200),
                    });
                    const ids = (await store.listEvents(SUBJECT, {}, { limit: 50 })).map(
                        e => e.eventId
                    );
                    expect(ids, id).not.toContain('urn:uuid:late-' + id);
                }

                // Still live at the write: the same change goes through.
                const id = 'urn:uuid:effective-end';
                expect(
                    await store.setGrantDuration(
                        id,
                        { grantType: 'persistent', expiresAt: null, duration: 'ongoing' },
                        audit({ eventId: 'urn:uuid:in-time', grantId: id }),
                        () => ({ idleExpiresAt: at(9), absoluteExpiresAt: at(500) }),
                        { notAfter: at(30), now: () => new Date(at(29)) }
                    )
                ).toBe(true);
            });
        });

        describe('writes each lifecycle change and its event atomically', () => {
            const DUP = 'urn:uuid:dup';
            const dup = (): StoredEvent => event(DUP, 0);
            const eventIds = async (subjectDid = SUBJECT): Promise<string[]> =>
                (await store.listEvents(subjectDid, {}, { limit: 100 })).map(e => e.eventId);

            beforeEach(async () => {
                await store.appendEvent(dup());
            });

            it('records the event with the change, and none when the change does not happen', async () => {
                await store.insertEntry(entry('urn:uuid:e'), audit({ eventId: 'urn:uuid:c1' }));
                expect(
                    await store.appendVersion(
                        'urn:uuid:e',
                        7,
                        version('urn:uuid:e', 8),
                        'active',
                        at(9),
                        audit({ eventId: 'urn:uuid:skipped' }),
                        NOT_DELETED
                    )
                ).toBe(false);
                expect(
                    await store.transitionGrantStatus(
                        'urn:uuid:none',
                        'revoked',
                        at(9),
                        audit({ eventId: 'urn:uuid:skipped2' })
                    )
                ).toBe(false);
                expect((await eventIds()).sort()).toEqual(['urn:uuid:c1', DUP]);
            });

            it('insertEntry: a failed event leaves no entry or version', async () => {
                await expect(store.insertEntry(entry('urn:uuid:e'), dup())).rejects.toThrow();
                expect(await store.getEntry(SUBJECT, 'urn:uuid:e')).toBeNull();
                expect(await store.listVersions(SUBJECT)).toEqual([]);
                expect(await eventIds()).toEqual([DUP]);
            });

            it('appendVersion: a failed event leaves the current version', async () => {
                await store.insertEntry(entry('urn:uuid:e'), audit());
                const before = await store.getEntry(SUBJECT, 'urn:uuid:e');
                await expect(
                    store.appendVersion(
                        'urn:uuid:e',
                        1,
                        version('urn:uuid:e', 2),
                        'active',
                        at(9),
                        dup(),
                        NOT_DELETED
                    )
                ).rejects.toThrow();
                expect(await store.getEntry(SUBJECT, 'urn:uuid:e')).toEqual(before);
                expect(await store.getEntryVersion('urn:uuid:e', 2)).toBeNull();
            });

            it('transitionEntryStatus: a failed event leaves the status', async () => {
                await store.insertEntry(entry('urn:uuid:e'), audit());
                await expect(
                    store.transitionEntryStatus('urn:uuid:e', ['active'], 'deleted', at(9), dup())
                ).rejects.toThrow();
                expect((await store.getEntry(SUBJECT, 'urn:uuid:e'))?.header).toMatchObject({
                    status: 'active',
                    updatedAt: at(0),
                });
            });

            it('insertEntryWithCredentialLink: a failed event leaves no entry and no link', async () => {
                await expect(
                    store.insertEntryWithCredentialLink(
                        entry('urn:uuid:e'),
                        dup(),
                        link('a', { entryId: 'urn:uuid:e' }),
                        null
                    )
                ).rejects.toThrow();
                expect(await store.getEntry(SUBJECT, 'urn:uuid:e')).toBeNull();
                expect(await store.listVersions(SUBJECT)).toEqual([]);
                expect(await store.getCredentialLink(SUBJECT, 'a')).toBeNull();
                expect(await eventIds()).toEqual([DUP]);
            });

            it('insertEntryWithCredentialLink: a failed event leaves an existing link unchanged', async () => {
                const dismissed = link('b', { state: 'dismissed', entryId: null });
                await store.putCredentialLink(dismissed, null);
                await expect(
                    store.insertEntryWithCredentialLink(
                        entry('urn:uuid:e'),
                        dup(),
                        link('b', { entryId: 'urn:uuid:e' }),
                        { entryId: null }
                    )
                ).rejects.toThrow();
                expect(await store.getEntry(SUBJECT, 'urn:uuid:e')).toBeNull();
                expect(await store.getCredentialLink(SUBJECT, 'b')).toEqual(dismissed);
            });

            it('commitReissue: stores the replacement and supersedes the active predecessor', async () => {
                const source = {
                    type: 'consentflow' as const,
                    contractUri: 'urn:contract:a',
                    contractVersion: 1,
                };
                await store.insertGrant(grant('urn:uuid:p', { source }), audit());
                await store.insertGrant(
                    grant('urn:uuid:other', {
                        source: { ...source, contractUri: 'urn:contract:b' },
                    }),
                    audit()
                );
                const ok = await store.commitReissue(
                    grant('urn:uuid:r', { source, issuedAt: at(3) }),
                    audit(),
                    'urn:uuid:p',
                    at(3),
                    g => audit({ eventType: 'grant.revoked', grantId: g.grantId })
                );
                expect(ok).toBe(true);
                expect(await store.getGrant('urn:uuid:r')).toMatchObject({ status: 'active' });
                expect(await store.getGrant('urn:uuid:p')).toMatchObject({
                    status: 'revoked',
                    statusChangedAt: at(3),
                });
                expect(await store.getGrant('urn:uuid:other')).toMatchObject({ status: 'active' });
            });

            it('commitReissue: a predecessor no longer active leaves no replacement', async () => {
                const source = {
                    type: 'consentflow' as const,
                    contractUri: 'urn:contract:a',
                    contractVersion: 1,
                };
                await store.insertGrant(grant('urn:uuid:p', { source }), audit());
                await store.transitionGrantStatus('urn:uuid:p', 'revoked', at(2), audit());
                const ok = await store.commitReissue(
                    grant('urn:uuid:r', { source, issuedAt: at(3) }),
                    audit(),
                    'urn:uuid:p',
                    at(3),
                    g => audit({ eventType: 'grant.revoked', grantId: g.grantId })
                );
                expect(ok).toBe(false);
                expect(await store.getGrant('urn:uuid:r')).toBeNull();
                expect(
                    await store.commitReissue(
                        grant('urn:uuid:r2', { source }),
                        audit(),
                        'urn:uuid:none',
                        at(3),
                        () => audit()
                    )
                ).toBe(false);
                expect(await store.getGrant('urn:uuid:r2')).toBeNull();
            });

            it('insertGrant: a failed event leaves no grant', async () => {
                await expect(store.insertGrant(grant('urn:uuid:g'), dup())).rejects.toThrow();
                expect(await store.getGrant('urn:uuid:g')).toBeNull();
            });

            it('transitionGrantStatus: a failed event leaves the grant active', async () => {
                await store.insertGrant(grant('urn:uuid:g'), audit());
                await expect(
                    store.transitionGrantStatus('urn:uuid:g', 'revoked', at(9), dup())
                ).rejects.toThrow();
                expect(await store.getGrant('urn:uuid:g')).toMatchObject({
                    status: 'active',
                    statusChangedAt: null,
                });
            });
        });

        describe('entry stored with its credential link (LC-2419)', () => {
            it('stores the entry, its event and the link together', async () => {
                expect(
                    await store.insertEntryWithCredentialLink(
                        entry('urn:uuid:e'),
                        audit({ eventId: 'urn:uuid:c1' }),
                        link('a', { entryId: 'urn:uuid:e' }),
                        null
                    )
                ).toBe(true);
                expect((await store.getEntry(SUBJECT, 'urn:uuid:e'))?.header.status).toBe('active');
                expect(await store.getCredentialLink(SUBJECT, 'a')).toEqual(
                    link('a', { entryId: 'urn:uuid:e' })
                );
            });

            it('serializes concurrent re-adds of one dismissed credential: exactly one wins', async () => {
                // Repeated, so a race between the check and the write shows up reliably.
                for (let round = 0; round < 10; round++) {
                    const key = `re-add-${round}`;
                    await store.putCredentialLink(
                        link(key, { state: 'dismissed', entryId: null }),
                        null
                    );
                    const ids = [0, 1, 2].map(n => `urn:uuid:${key}-entry-${n}`);
                    const results = await Promise.all(
                        ids.map(id =>
                            store.insertEntryWithCredentialLink(
                                entry(id),
                                audit(),
                                link(key, { entryId: id }),
                                { entryId: null }
                            )
                        )
                    );
                    expect(results.filter(Boolean)).toHaveLength(1);
                    const winner = ids[results.indexOf(true)]!;
                    expect((await store.getCredentialLink(SUBJECT, key))?.entryId).toBe(winner);
                    // Losers stored nothing: no active entry is left unlinked.
                    for (const id of ids.filter(id => id !== winner))
                        expect(await store.getEntry(SUBJECT, id)).toBeNull();
                }
            });

            it('stores nothing when the link compare-and-set loses', async () => {
                await store.putCredentialLink(link('a'), null);
                expect(
                    await store.insertEntryWithCredentialLink(
                        entry('urn:uuid:e'),
                        audit(),
                        link('a', { entryId: 'urn:uuid:e' }),
                        null
                    )
                ).toBe(false);
                expect(await store.getEntry(SUBJECT, 'urn:uuid:e')).toBeNull();
                expect(await store.getCredentialLink(SUBJECT, 'a')).toEqual(link('a'));
            });
        });

        describe('credential links', () => {
            it('creates a link once per subject and sourceKey', async () => {
                expect(await store.putCredentialLink(link('a'), null)).toBe(true);
                expect(
                    await store.putCredentialLink(link('a', { entryId: 'urn:uuid:other' }), null)
                ).toBe(false);
                expect(
                    await store.putCredentialLink(link('a', { subjectDid: OTHER_SUBJECT }), null)
                ).toBe(true);

                expect(await store.getCredentialLink(SUBJECT, 'a')).toEqual(link('a'));
                expect(await store.getCredentialLink(SUBJECT, 'missing')).toBeNull();
                expect(await store.listCredentialLinks(SUBJECT)).toEqual([link('a')]);
            });

            it('updates a link only from the expected entryId, null included', async () => {
                await store.putCredentialLink(link('b'), null);
                const dismissed = link('b', {
                    state: 'dismissed',
                    entryId: null,
                    updatedAt: at(3),
                });

                expect(
                    await store.putCredentialLink(dismissed, { entryId: 'urn:uuid:stale' })
                ).toBe(false);
                expect(
                    await store.putCredentialLink(dismissed, { entryId: 'urn:uuid:b-entry' })
                ).toBe(true);
                expect(await store.getCredentialLink(SUBJECT, 'b')).toEqual(dismissed);

                const readded = link('b', { entryId: 'urn:uuid:b2', updatedAt: at(4) });
                expect(await store.putCredentialLink(readded, { entryId: 'urn:uuid:b' })).toBe(
                    false
                );
                expect(await store.putCredentialLink(readded, { entryId: null })).toBe(true);
                expect(await store.getCredentialLink(SUBJECT, 'b')).toEqual(readded);
                expect(await store.putCredentialLink(link('none'), { entryId: null })).toBe(false);
            });
        });

        it("deletes all of one subject's data and nothing of another's", async () => {
            const seed = async (subjectDid: string, tag: string): Promise<void> => {
                const id = `urn:uuid:${tag}-e`;
                await store.insertEntry(entry(id, { subjectDid }), audit({ subjectDid }));
                await store.appendVersion(
                    id,
                    1,
                    version(id, 2, subjectDid),
                    'active',
                    at(5),
                    audit({ subjectDid }),
                    NOT_DELETED
                );
                const grantId = `urn:uuid:${tag}-g`;
                await store.insertGrant(grant(grantId, { subjectDid }), audit({ subjectDid }));
                await store.transitionGrantStatus(grantId, 'revoked', at(6), audit({ subjectDid }));
                await store.insertGrant(
                    grant(`${grantId}2`, { subjectDid }),
                    audit({ subjectDid })
                );
                await store.refFor(grantId, id, `${tag}-ref`);
                await store.refFor(`${grantId}2`, id, `${tag}-ref2`);
                await store.appendEvent(audit({ subjectDid, eventType: 'context.exported' }));
            };
            await seed(SUBJECT, 'mine');
            await seed(OTHER_SUBJECT, 'theirs');

            await store.putCredentialLink(link('mine-cred'), null);
            await store.putCredentialLink(link('theirs-cred', { subjectDid: OTHER_SUBJECT }), null);

            await store.deleteSubjectData(SUBJECT);
            await store.deleteSubjectData(SUBJECT);

            expect(await store.listCredentialLinks(SUBJECT)).toEqual([]);
            expect(await store.listCredentialLinks(OTHER_SUBJECT)).toHaveLength(1);

            expect(await store.getEntry(SUBJECT, 'urn:uuid:mine-e')).toBeNull();
            expect(await store.getEntryVersion('urn:uuid:mine-e', 1)).toBeNull();
            expect(await store.listEntries(SUBJECT, { limit: 10 })).toEqual([]);
            expect(await store.listVersions(SUBJECT)).toEqual([]);
            for (const status of ['active', 'revoked', 'expired'] as const)
                expect(await store.listGrants(SUBJECT, status)).toEqual([]);
            expect(await store.getGrant('urn:uuid:mine-g')).toBeNull();
            expect(await store.resolveRef('urn:uuid:mine-g', 'mine-ref')).toBeNull();
            expect(await store.resolveRef('urn:uuid:mine-g2', 'mine-ref2')).toBeNull();
            expect(await store.listEvents(SUBJECT, {}, { limit: 100 })).toEqual([]);

            expect((await store.getEntry(OTHER_SUBJECT, 'urn:uuid:theirs-e'))?.header.version).toBe(
                2
            );
            expect(await store.listVersions(OTHER_SUBJECT)).toHaveLength(2);
            expect(await store.listGrants(OTHER_SUBJECT, 'active')).toHaveLength(1);
            expect(await store.listGrants(OTHER_SUBJECT, 'revoked')).toHaveLength(1);
            expect(await store.resolveRef('urn:uuid:theirs-g', 'theirs-ref')).toBe(
                'urn:uuid:theirs-e'
            );
            expect(await store.listEvents(OTHER_SUBJECT, {}, { limit: 100 })).toHaveLength(6);
        });
    });
};
