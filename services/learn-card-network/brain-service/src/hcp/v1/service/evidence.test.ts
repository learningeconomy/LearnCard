/** Draft 3 §4.2.2 evidence handling for a provider that is not a §14 verifier. */
import { describe, expect, it } from 'vitest';

import { CreateEntryInputSchema, ReviseEntryInputSchema } from '../schemas';
import { createEntry, getEntry, reviseEntry } from './entries';
import { hcpV1Meta } from './meta';
import { client, entryInput, issueGrant, makeHarness, PURPOSE, subject } from './test-harness';
import { CREDENTIAL_CATEGORY } from '../credentials/mapping';

const SUPPORTS = { type: 'VerifiableCredential', role: 'supports', id: 'urn:uuid:vc-1' };

describe('evidence on writes', () => {
    it('rejects role "content": v1 cannot verify a §14 attestation', () => {
        const parsed = CreateEntryInputSchema.safeParse({
            ...entryInput(),
            evidence: [{ ...SUPPORTS, role: 'content' }],
        });
        expect(parsed.success).toBe(false);
        expect(
            ReviseEntryInputSchema.safeParse({
                entryId: 'urn:uuid:x',
                expectedVersion: 1,
                content: entryInput().content,
                reason: 'edit',
                record: { provenance: { source: 'person-input' } },
                evidence: [{ role: 'content' }],
            }).success
        ).toBe(false);
    });

    it('keeps supports evidence but records no verification', async () => {
        const h = makeHarness();
        const input = CreateEntryInputSchema.parse({
            ...entryInput(),
            evidence: [{ ...SUPPORTS, verification: { status: 'verified' } }],
        });
        expect(input.evidence).toEqual([SUPPORTS]);
        const created = await createEntry(h.deps, subject, input);
        expect('evidence' in created && created.evidence).toEqual([SUPPORTS]);
    });

    it('never returns a verification held from before', async () => {
        const h = makeHarness();
        const created = (await createEntry(h.deps, subject, entryInput())) as { id: string };
        const record = (await h.store.getEntry(subject.subjectDid!, created.id))!;
        record.current.evidence = [{ ...SUPPORTS, verification: { status: 'verified' } }];
        // Rewrite the stored version as an older build would have held it.
        await h.store.appendVersion(
            created.id,
            1,
            { ...record.current, version: 2 },
            'active',
            '2026-11-16T20:00:00.000Z',
            {
                eventId: 'urn:uuid:legacy',
                eventType: 'context.revised',
                timestamp: '2026-11-16T20:00:00.000Z',
                subjectDid: subject.subjectDid!,
                providerId: h.deps.providerId,
                initiator: { role: 'management-client', id: subject.did },
                entryId: created.id,
                categories: ['general_preferences'],
                purpose: null,
                grantId: null,
                data: {},
            },
            ['active']
        );
        const own = await getEntry(h.deps, subject, { entryId: created.id, purpose: PURPOSE });
        expect(own.entry.evidence).toEqual([SUPPORTS]);

        const grantId = await issueGrant(h.deps);
        const ref = await h.store.refFor(grantId, created.id, 'ref-1');
        const disclosed = await getEntry(h.deps, client, { grantId, ref, purpose: PURPOSE });
        expect(disclosed.entry.evidence).toEqual([SUPPORTS]);
    });

    it('revise keeps "omitted means none" (Draft 3 §5.2.4)', async () => {
        const h = makeHarness();
        const created = (await createEntry(
            h.deps,
            subject,
            CreateEntryInputSchema.parse({ ...entryInput(), evidence: [SUPPORTS] })
        )) as { id: string };
        const revised = await reviseEntry(
            h.deps,
            subject,
            ReviseEntryInputSchema.parse({
                entryId: created.id,
                expectedVersion: 1,
                content: entryInput({ value: 'Prefers short answers' }).content,
                reason: 'edit',
                record: { provenance: { source: 'person-input' } },
            })
        );
        expect('evidence' in revised && revised.evidence).toEqual([]);
    });
});

describe('meta', () => {
    it('declares the credential category it writes, with its definer and high sensitivity', () => {
        const meta = hcpV1Meta();
        expect(meta.supported_categories).toContainEqual(
            expect.objectContaining({
                id: CREDENTIAL_CATEGORY,
                sensitivity: 'high',
                definer: 'https://learncard.com',
            })
        );
        expect(
            meta.supported_categories.find(c => c.id === CREDENTIAL_CATEGORY)
        ).not.toHaveProperty('registry');
        expect(meta.operations).toEqual(
            expect.arrayContaining(['credentials.preview', 'credentials.add', 'credentials.forget'])
        );
    });
});
