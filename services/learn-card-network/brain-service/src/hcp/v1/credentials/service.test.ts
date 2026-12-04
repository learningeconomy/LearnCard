import { beforeEach, describe, expect, it } from 'vitest';

import { queryEntries } from '../service/entries';
import type { HcpV1Store } from '../store/port';
import { listOwnEntries } from '../service/governance';
import {
    client,
    issueGrant,
    makeHarness,
    PURPOSE,
    subject,
    SUBJECT_DID,
    type Harness,
} from '../service/test-harness';
import {
    addCredential,
    credentialSourceSettler,
    credentialSourceStatus,
    dismissCredential,
    forgetCredentials,
    HeldSearchIncomplete,
    previewCredentials,
    REVOKED_REASON,
    type CredentialSources,
    type LifecycleStatus,
} from './service';
import { credentialSourceKey } from './mapping';
import { badge } from './test-fixtures';

const HOLDER = {
    profileId: 'holder',
    didWeb: 'did:web:brain.test:users:holder',
    domain: 'brain.test',
};

const OTHER_SUBJECT = 'did:key:z6MkSubjectB';
const otherSubject = { did: OTHER_SUBJECT, subjectDid: OTHER_SUBJECT };
const OTHER_HOLDER = {
    profileId: 'other',
    didWeb: 'did:web:brain.test:users:other',
    domain: 'brain.test',
};
const URI = 'lc:network:brain.test/trpc:credential:cred-1';

const held = (
    subjectId = SUBJECT_DID,
    achievement: Record<string, unknown> = {},
    overrides: Record<string, unknown> = {}
) => {
    const base = badge();
    return badge({
        credentialSubject: {
            ...base.credentialSubject,
            id: subjectId,
            achievement: { ...base.credentialSubject.achievement, ...achievement },
        },
        ...overrides,
    });
};

type FakeSources = CredentialSources & {
    /** What the profile holds on the network by URI; null is stored encrypted (unreadable). */
    held: Record<string, Record<string, unknown> | null>;
    valid: boolean;
    statuses: Record<string, LifecycleStatus>;
    lookups: string[][];
};

const fakeSources = (): FakeSources => {
    const sources: FakeSources = {
        held: {},
        valid: true,
        statuses: {},
        lookups: [],
        verify: async () => sources.valid,
        heldReadable: async () =>
            Object.entries(sources.held).flatMap(([uri, credential]) =>
                credential ? [{ uri, credential }] : []
            ),
        heldAt: async (_holder, uri) =>
            uri in sources.held ? { uri, credential: sources.held[uri]! } : null,
        lifecycle: async (_profileId, uris) => {
            sources.lookups.push(uris);
            return Object.fromEntries(
                uris.filter(uri => sources.statuses[uri]).map(uri => [uri, sources.statuses[uri]!])
            );
        },
    };
    return sources;
};

let h: Harness;
let sources: FakeSources;

beforeEach(() => {
    h = makeHarness();
    sources = fakeSources();
    h.deps.settleSources = credentialSourceSettler(sources);
});

const add = (
    credential: Record<string, unknown> = held(),
    extra: { confirmSensitive?: boolean; uri?: string; hold?: boolean } = {}
) => {
    // By default the credential is in the holder's wallet at the uri it is sent with.
    if (extra.hold !== false) sources.held[extra.uri ?? URI] = credential;
    return addCredential(h.deps, sources, subject, HOLDER, {
        uri: extra.uri ?? URI,
        credential,
        ...(extra.confirmSensitive === undefined
            ? {}
            : { confirmSensitive: extra.confirmSensitive }),
    });
};

const entry = async (entryId: string) =>
    (
        await listOwnEntries(h.deps, subject, {
            statuses: ['active', 'suggested', 'expired', 'deleted'],
        })
    ).entries.find(e => e.id === entryId);

describe('previewCredentials', () => {
    it('stages what each credential would add, and writes nothing', async () => {
        const before = await h.snapshot();
        const items = await previewCredentials(h.deps, subject, HOLDER, [
            { uri: URI, credential: held() },
            { uri: 'lc:x:2', credential: held('did:key:z6MkSomeoneElse') },
            {
                uri: 'lc:x:3',
                credential: held(
                    SUBJECT_DID,
                    {},
                    { type: ['VerifiableCredential', 'EndorsementCredential'] }
                ),
            },
        ]);

        expect(items).toEqual([
            {
                uri: URI,
                state: 'new',
                sourceKey: 'urn:uuid:11111111-1111-4111-8111-111111111111',
                name: 'Intro to Python',
                category: 'education_learner_profile',
                statement:
                    'Earned "Intro to Python" (Course) from Example School, Mar 2025. Completed a 10-week Python course.',
                autoSuggest: true,
                sensitive: false,
            },
            { uri: 'lc:x:2', state: 'skipped', reason: 'not-yours' },
            { uri: 'lc:x:3', state: 'skipped', reason: 'endorsement' },
        ]);
        expect(await h.snapshot()).toEqual(before);
        expect(await h.store.listCredentialLinks(SUBJECT_DID)).toEqual([]);
    });
});

describe('addCredential', () => {
    it('adds an active person-declared entry with no credential in evidence', async () => {
        const result = await add();
        expect(result.status).toBe('added');

        const added = await entry(result.entryId);
        expect(added).toMatchObject({
            content: {
                value: 'Earned "Intro to Python" (Course) from Example School, Mar 2025. Completed a 10-week Python course.',
                language: 'en',
            },
            classification: {
                categories: ['education_learner_profile'],
                dimension: 'https://school.example/achievements/python',
            },
            assertion: {
                declarationType: 'person-declared',
                basis: { drawnFrom: ['document'] },
            },
            evidence: [],
            record: {
                status: 'active',
                provenance: {
                    assertedBy: { id: SUBJECT_DID, assurance: 'authenticated' },
                    // Asserted when the person accepted it, not when the credential was issued.
                    assertedAt: '2026-11-16T20:00:00.000Z',
                    source: 'learncard-credential',
                },
            },
        });
        // Nothing in the entry names the credential: the link is internal (Draft 3 §7.4).
        expect(JSON.stringify(added)).not.toContain('urn:uuid:11111111');
        expect(JSON.stringify(added)).not.toContain(URI);

        const [created] = await h.store.listEvents(SUBJECT_DID, {}, { limit: 10 });
        expect(created).toMatchObject({
            eventType: 'context.created',
            data: { fromCredential: true, version: 1 },
        });
        expect(await h.store.listCredentialLinks(SUBJECT_DID)).toEqual([
            expect.objectContaining({
                state: 'added',
                entryId: result.entryId,
                sourceUris: [URI],
                forgetUri: URI,
                profileId: 'holder',
            }),
        ]);
    });

    it('dedupes on the credential: a second add returns the first entry', async () => {
        const first = await add();
        const again = await add();
        expect(again).toEqual({ status: 'already-added', entryId: first.entryId });
        expect((await listOwnEntries(h.deps, subject, {})).entries).toHaveLength(1);

        const [item] = await previewCredentials(h.deps, subject, HOLDER, [
            { uri: URI, credential: held() },
        ]);
        expect(item).toMatchObject({ state: 'added', entryId: first.entryId });
    });

    it('dedupes a credential without an id on its hash', async () => {
        const { id: _id, ...noId } = held();
        const first = await add(noId);
        expect(await add({ ...noId, proof: { jws: 'other' } })).toEqual({
            status: 'already-added',
            entryId: first.entryId,
        });
    });

    it("accepts the profile's LearnCard did:web as the credential subject", async () => {
        await expect(add(held(HOLDER.didWeb))).resolves.toMatchObject({ status: 'added' });
    });

    it('refuses a credential issued to anyone else, unverifiable, revoked or suspended', async () => {
        const before = await h.snapshot();
        await expect(add(held('did:web:brain.test:users:someone'))).rejects.toMatchObject({
            type: 'malformed-request',
        });
        sources.valid = false;
        await expect(add()).rejects.toMatchObject({ type: 'malformed-request' });
        sources.valid = true;
        for (const status of ['revoked', 'suspended'] as const) {
            sources.statuses[URI] = status;
            await expect(add()).rejects.toMatchObject({
                type: 'malformed-request',
                message: `This credential is ${status}.`,
            });
        }
        expect(await h.snapshot()).toEqual(before);
    });

    it('needs confirmation for health information', async () => {
        const accommodation = held(SUBJECT_DID, { achievementType: 'ext:ExamAdjustments' });
        await expect(add(accommodation)).rejects.toMatchObject({ type: 'malformed-request' });
        const added = await add(accommodation, { confirmSensitive: true });
        expect((await entry(added.entryId))?.classification.categories).toEqual(['health_context']);
    });

    it('adds the credential again after the person removed its entry', async () => {
        const first = await add();
        await forgetCredentials(h.deps, subject, { uris: [URI] });
        const again = await add();
        expect(again.status).toBe('added');
        expect(again.entryId).not.toBe(first.entryId);
    });
});

describe('dismissCredential', () => {
    it('remembers the dismissal, and the person can still add it later', async () => {
        const sourceKey = credentialSourceKey(held());
        sources.held[URI] = held();
        await dismissCredential(h.deps, sources, subject, HOLDER, { sourceKey, uri: URI });
        const [item] = await previewCredentials(h.deps, subject, HOLDER, [
            { uri: URI, credential: held() },
        ]);
        expect(item?.state).toBe('dismissed');

        await expect(add()).resolves.toMatchObject({ status: 'added' });
        await expect(
            dismissCredential(h.deps, sources, subject, HOLDER, { sourceKey, uri: URI })
        ).rejects.toMatchObject({ type: 'malformed-request' });
    });
});

describe('credential lifecycle', () => {
    const agentQuery = async (grantId: string) =>
        (await queryEntries(h.deps, client, { grantId, query: 'python', purpose: PURPOSE }))
            .entries;

    it('withdraws the entry before an agent reads it once the credential is revoked', async () => {
        const { entryId } = await add();
        const grantId = await issueGrant(h.deps, { categories: ['education_learner_profile'] });
        expect(await agentQuery(grantId)).toHaveLength(1);

        sources.statuses[URI] = 'revoked';
        expect(await agentQuery(grantId)).toEqual([]);
        expect((await entry(entryId))?.record.status).toBe('deleted');

        const withdrawn = (await h.store.listEvents(SUBJECT_DID, {}, { limit: 50 })).find(
            e => e.eventType === 'context.withdrawn'
        );
        expect(withdrawn).toMatchObject({
            entryId,
            initiator: { role: 'hcp-provider', id: 'did:web:brain.test' },
            data: { reason: REVOKED_REASON, source: 'credential' },
        });
    });

    it('reports a suspended credential and leaves its entry alone', async () => {
        const { entryId } = await add();
        sources.statuses[URI] = 'suspended';
        expect(await credentialSourceStatus(h.deps, sources, subject)).toEqual({
            withdrawn: [],
            suspended: [entryId],
        });
        expect((await entry(entryId))?.record.status).toBe('active');
    });

    it('status withdraws revoked entries for My info', async () => {
        const { entryId } = await add();
        sources.statuses[URI] = 'revoked';
        expect(await credentialSourceStatus(h.deps, sources, subject)).toEqual({
            withdrawn: [entryId],
            suspended: [],
        });
        expect(await credentialSourceStatus(h.deps, sources, subject)).toEqual({
            withdrawn: [],
            suspended: [],
        });
    });

    it('does not look anything up for entries not drawn from credentials', async () => {
        const grantId = await issueGrant(h.deps, { categories: ['education_learner_profile'] });
        await agentQuery(grantId);
        expect(sources.lookups).toEqual([]);
    });

    it('withdraws the entry when the holder deletes the credential', async () => {
        const { entryId } = await add();
        expect(await forgetCredentials(h.deps, subject, { uris: [URI, 'lc:other'] })).toEqual({
            withdrawn: [entryId],
        });
        expect((await entry(entryId))?.record.status).toBe('deleted');
        expect(await forgetCredentials(h.deps, subject, { uris: [URI] })).toEqual({
            withdrawn: [],
        });
    });
});

describe('subject only', () => {
    it('refuses callers without a profile', async () => {
        await expect(
            previewCredentials(h.deps, client, HOLDER, [{ uri: URI, credential: held() }])
        ).rejects.toMatchObject({ type: 'scope-denied' });
        await expect(
            addCredential(h.deps, sources, client, HOLDER, { uri: URI, credential: held() })
        ).rejects.toMatchObject({ type: 'scope-denied' });
        await expect(forgetCredentials(h.deps, client, { uris: [URI] })).rejects.toMatchObject({
            type: 'scope-denied',
        });
    });
});

describe('the uri must be the credential the body is (Critic P1)', () => {
    const MADE_UP = 'lc:network:brain.test/trpc:credential:made-up';
    const link = async (credential: Record<string, unknown>) =>
        h.deps.store.getCredentialLink(SUBJECT_DID, credentialSourceKey(credential));

    it('refuses a network uri the profile does not hold', async () => {
        const before = await h.snapshot();
        await expect(add(held(), { uri: MADE_UP, hold: false })).rejects.toMatchObject({
            type: 'malformed-request',
            message: expect.stringContaining('credential-not-held'),
        });
        expect(await h.snapshot()).toEqual(before);
    });

    it('refuses a revoked credential sent with an unknown or unrelated uri', async () => {
        const credential = held();
        sources.held[URI] = credential;
        sources.statuses[URI] = 'revoked';
        const before = await h.snapshot();
        // The key finds the credential the profile holds, whatever uri came with it.
        for (const uri of [MADE_UP, 'lc:network:brain.test/trpc:credential:unrelated']) {
            await expect(add(credential, { uri, hold: false })).rejects.toMatchObject({
                type: 'malformed-request',
                message: 'This credential is revoked.',
            });
        }
        expect(await h.snapshot()).toEqual(before);
    });

    it('refuses a uri that points at a different credential than the body', async () => {
        sources.held[URI] = held();
        const other = held(SUBJECT_DID, {}, { id: 'urn:uuid:a-different-credential' });
        const before = await h.snapshot();
        await expect(add(other, { uri: URI, hold: false })).rejects.toMatchObject({
            type: 'malformed-request',
            message: expect.stringContaining('credential-mismatch'),
        });
        expect(await h.snapshot()).toEqual(before);
    });

    it('still withdraws or refuses a revoked network credential relabeled as lc:cloud', async () => {
        const credential = held();
        sources.held[URI] = credential;
        sources.statuses[URI] = 'revoked';
        await expect(
            add(credential, { uri: 'lc:cloud:brain.test/trpc:credential:relabeled', hold: false })
        ).rejects.toMatchObject({ message: 'This credential is revoked.' });

        // Added while live, then revoked: the link follows the held copy, not the label.
        sources.statuses[URI] = 'active';
        const { entryId } = await add(credential, {
            uri: 'lc:cloud:brain.test/trpc:credential:relabeled',
            hold: false,
        });
        expect((await link(credential))?.sourceUris).toEqual([URI]);
        sources.statuses[URI] = 'revoked';
        expect(await credentialSourceStatus(h.deps, sources, subject)).toEqual({
            withdrawn: [entryId],
            suspended: [],
        });
    });

    it('adds an honest lc:cloud credential, with no lifecycle tracking and a forget-only uri', async () => {
        const credential = held();
        const uri = 'lc:cloud:learncard.example:credential:abc';
        const { entryId } = await add(credential, { uri, hold: false });
        expect(await link(credential)).toMatchObject({ sourceUris: [], forgetUri: uri });
        expect((await entry(entryId))?.record.status).toBe('active');
        expect(await credentialSourceStatus(h.deps, sources, subject)).toEqual({
            withdrawn: [],
            suspended: [],
        });
        expect(sources.lookups).toEqual([]);
    });

    it('adds a network credential stored encrypted, untracked, with a forget-only uri', async () => {
        sources.held[URI] = null;
        const credential = held();
        await expect(add(credential, { uri: URI, hold: false })).resolves.toMatchObject({
            status: 'added',
        });
        expect(await link(credential)).toMatchObject({ sourceUris: [], forgetUri: URI });
    });

    it('withdraws the entry when an lc:cloud or encrypted credential is deleted from the wallet', async () => {
        const cloudUri = 'lc:cloud:learncard.example:credential:abc';
        const cloud = held();
        const { entryId: cloudId } = await add(cloud, { uri: cloudUri, hold: false });

        const encryptedUri = 'lc:network:brain.test/trpc:credential:encrypted';
        const encrypted = held(SUBJECT_DID, {}, { id: 'urn:uuid:encrypted-one' });
        sources.held[encryptedUri] = null;
        const { entryId: encryptedId } = await add(encrypted, { uri: encryptedUri, hold: false });

        expect(
            await forgetCredentials(h.deps, subject, { uris: [cloudUri, encryptedUri] })
        ).toEqual({ withdrawn: [cloudId, encryptedId] });
        expect((await entry(cloudId))?.record.status).toBe('deleted');
        expect((await entry(encryptedId))?.record.status).toBe('deleted');
        expect(
            await forgetCredentials(h.deps, subject, { uris: [cloudUri, encryptedUri] })
        ).toEqual({ withdrawn: [] });
    });

    it("does not withdraw another profile's entry that shares a forget-only uri", async () => {
        const uri = 'lc:cloud:learncard.example:credential:shared';
        const mine = held();
        const { entryId: mineId } = await add(mine, { uri, hold: false });

        const theirs = held(OTHER_SUBJECT, {}, { id: 'urn:uuid:theirs' });
        const { entryId: theirsId } = await addCredential(
            h.deps,
            sources,
            otherSubject,
            OTHER_HOLDER,
            {
                uri,
                credential: theirs,
            }
        );

        expect(await forgetCredentials(h.deps, subject, { uris: [uri] })).toEqual({
            withdrawn: [mineId],
        });
        expect((await entry(mineId))?.record.status).toBe('deleted');
        expect((await h.deps.store.getEntry(OTHER_SUBJECT, theirsId))?.header.status).toBe(
            'active'
        );
    });

    it('refuses a revoked pending credential relabeled as lc:cloud', async () => {
        const credential = held();
        const pending = 'lc:network:brain.test/trpc:credential:pending';
        sources.held[pending] = credential;
        sources.statuses[pending] = 'revoked';
        const before = await h.snapshot();
        await expect(
            add(credential, { uri: 'lc:cloud:learncard.example:credential:relabeled', hold: false })
        ).rejects.toMatchObject({ message: 'This credential is revoked.' });
        expect(await h.snapshot()).toEqual(before);
    });

    it('applies the same check to dismiss', async () => {
        const credential = held();
        const sourceKey = credentialSourceKey(credential);
        await expect(
            dismissCredential(h.deps, sources, subject, HOLDER, { sourceKey, uri: MADE_UP })
        ).rejects.toMatchObject({ message: expect.stringContaining('credential-not-held') });

        sources.held[URI] = held(SUBJECT_DID, {}, { id: 'urn:uuid:another' });
        await expect(
            dismissCredential(h.deps, sources, subject, HOLDER, { sourceKey, uri: URI })
        ).rejects.toMatchObject({ message: expect.stringContaining('credential-mismatch') });

        await expect(
            dismissCredential(h.deps, sources, subject, HOLDER, {
                sourceKey,
                uri: 'lc:cloud:learncard.example:credential:abc',
            })
        ).resolves.toEqual({ status: 'dismissed' });
        expect(await link(credential)).toMatchObject({
            sourceUris: [],
            forgetUri: 'lc:cloud:learncard.example:credential:abc',
        });
    });
});

describe('wallet and network URIs on the link (gerardopar)', () => {
    const WALLET_COPY = 'lc:cloud:learncard.example:credential:wallet-copy';
    const SECOND_COPY = 'lc:network:brain.test/trpc:credential:cred-2';
    const link = async (credential: Record<string, unknown>) =>
        h.store.getCredentialLink(SUBJECT_DID, credentialSourceKey(credential));

    it('withdraws a network credential when its LearnCloud wallet copy is deleted', async () => {
        const credential = held();
        sources.held[URI] = credential;
        const { entryId } = await add(credential, { uri: WALLET_COPY, hold: false });
        expect(await link(credential)).toMatchObject({ sourceUris: [URI], forgetUri: WALLET_COPY });

        await expect(forgetCredentials(h.deps, subject, { uris: [WALLET_COPY] })).resolves.toEqual({
            withdrawn: [entryId],
        });
        expect((await entry(entryId))?.record.status).toBe('deleted');
    });

    it('still withdraws on a delete of the network URI itself', async () => {
        const credential = held();
        sources.held[URI] = credential;
        const { entryId } = await add(credential, { uri: WALLET_COPY, hold: false });
        await expect(forgetCredentials(h.deps, subject, { uris: [URI] })).resolves.toEqual({
            withdrawn: [entryId],
        });
    });

    it('withdraws the entry when any held copy is revoked, not just the first', async () => {
        const credential = held();
        sources.held[URI] = credential;
        sources.held[SECOND_COPY] = credential;
        const { entryId } = await add(credential, { uri: URI, hold: false });
        expect((await link(credential))?.sourceUris).toEqual([URI, SECOND_COPY]);

        sources.statuses[SECOND_COPY] = 'revoked';
        expect(await credentialSourceStatus(h.deps, sources, subject)).toEqual({
            withdrawn: [entryId],
            suspended: [],
        });
        expect((await entry(entryId))?.record.status).toBe('deleted');
    });

    it('refuses an add, storing nothing, when the held-credential search is incomplete', async () => {
        const credential = held(SUBJECT_DID, {}, { id: undefined });
        sources.heldReadable = async () => {
            throw new HeldSearchIncomplete();
        };
        const before = await h.snapshot();
        await expect(add(credential, { uri: WALLET_COPY, hold: false })).rejects.toMatchObject({
            message: expect.stringContaining('credential-lookup-incomplete'),
        });
        expect(await h.snapshot()).toEqual(before);
    });

    it('reports a suspension on any held copy', async () => {
        const credential = held();
        sources.held[URI] = credential;
        sources.held[SECOND_COPY] = credential;
        const { entryId } = await add(credential, { uri: URI, hold: false });
        sources.statuses[SECOND_COPY] = 'suspended';
        expect(await credentialSourceStatus(h.deps, sources, subject)).toEqual({
            withdrawn: [],
            suspended: [entryId],
        });
    });
});

describe('an interrupted credential link write (Custard7)', () => {
    type LinkWriter = Pick<HcpV1Store, 'putCredentialLink' | 'insertEntryWithCredentialLink'>;

    /** Makes whichever store call writes the credential link throw, as a dropped write would. */
    const interruptLinkWrites = () => {
        const store = h.deps.store as LinkWriter;
        const fail = async (): Promise<never> => {
            throw new Error('interrupted link write');
        };
        store.putCredentialLink = fail;
        store.insertEntryWithCredentialLink = fail;
    };

    it('leaves no readable or active entry behind', async () => {
        interruptLinkWrites();
        await expect(add()).rejects.toThrow('interrupted link write');

        const readable = await listOwnEntries(h.deps, subject, {});
        expect(readable.entries).toEqual([]);
        expect(await h.deps.store.listEntries(SUBJECT_DID, { limit: 100 })).toEqual([]);
        expect(await h.deps.store.listCredentialLinks(SUBJECT_DID)).toEqual([]);
    });

    it('a retry after the interruption adds exactly one linked entry', async () => {
        const store = h.deps.store as LinkWriter;
        const real = {
            put: store.putCredentialLink.bind(store),
            atomic: store.insertEntryWithCredentialLink.bind(store),
        };
        interruptLinkWrites();
        await expect(add()).rejects.toThrow('interrupted link write');
        store.putCredentialLink = real.put;
        store.insertEntryWithCredentialLink = real.atomic;

        const retry = await add();
        expect(retry.status).toBe('added');
        const after = await listOwnEntries(h.deps, subject, {});
        expect(after.entries.map(e => e.id)).toEqual([retry.entryId]);
        expect(await h.deps.store.listCredentialLinks(SUBJECT_DID)).toEqual([
            expect.objectContaining({ state: 'added', entryId: retry.entryId }),
        ]);
        await expect(add()).resolves.toEqual({ status: 'already-added', entryId: retry.entryId });
    });
});
