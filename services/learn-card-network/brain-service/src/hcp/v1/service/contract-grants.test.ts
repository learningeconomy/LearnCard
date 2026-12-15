/** LC-2421: grants issued from a ConsentFlow contract's HCP section. */
import { describe, expect, it } from 'vitest';

import { CreateGrantInputSchema, type CreateGrantInput } from '../schemas';
import type { HcpContract, HcpTerms } from './deps';
import { queryEntries } from './entries';
import { createGrant, getContractOffer, getGrant, listGrants, revokeGrant } from './grants';
import { listAudit } from './governance';
import { ListAuditInputSchema } from '../schemas';
import {
    CLIENT_DID,
    grantInput,
    OTHER_CLIENT_DID,
    SUBJECT_DID,
    PURPOSE,
    client,
    makeHarness,
    otherClient,
    subject,
    type Harness,
} from './test-harness';

const URI = 'lc:network:brain.test/trpc:contract:tutor';
const HOUR = 60 * 60 * 1000;
const DENIED = { type: 'scope-denied' };

const contract = (overrides: Partial<HcpContract> = {}, hcp: Partial<HcpContract['hcp']> = {}) =>
    ({
        uri: URI,
        version: 1,
        name: 'Demo Tutor',
        owner: { profileId: 'tutor-co', displayName: 'Tutor Co' },
        status: 'active',
        expiresAt: null,
        ...overrides,
        hcp: {
            agents: [CLIENT_DID],
            categories: ['goals_and_constraints', 'education_learner_profile'],
            actions: ['read'],
            purposes: [{ code: PURPOSE, description: 'Tutoring' }],
            duration: '4h',
            ...hcp,
        },
    }) as HcpContract;

const allow = (version = 1, clientDid = CLIENT_DID): CreateGrantInput =>
    CreateGrantInputSchema.parse({
        client: { id: clientDid },
        source: { type: 'consentflow', contractUri: URI, contractVersion: version },
    });

const publish = (h: Harness, next: HcpContract) => h.contracts.set(URI, next);

const searched = async (h: Harness, grantId: string, caller = client) =>
    (await queryEntries(h.deps, caller, { grantId, query: 'plan', purpose: PURPOSE }))
        .categoriesSearched;

describe('HCP v1 contract grants (LC-2421)', () => {
    it('resolves access, duration and name from the contract, and pins its version', async () => {
        const h = makeHarness();
        publish(h, contract());
        const grant = await createGrant(h.deps, subject, allow());

        expect(grant).toMatchObject({
            client: { id: CLIENT_DID, name: 'Demo Tutor' },
            access: [
                {
                    actions: ['read'],
                    categories: ['goals_and_constraints', 'education_learner_profile'],
                    purposes: [{ code: PURPOSE, description: 'Tutoring' }],
                },
            ],
            grantType: 'temporary',
            expiresAt: new Date(h.deps.now().getTime() + 4 * HOUR).toISOString(),
            source: { type: 'consentflow', contractUri: URI, contractVersion: 1 },
        });
        expect(await searched(h, grant.grantId)).toEqual([
            'goals_and_constraints',
            'education_learner_profile',
        ]);
    });

    it('ignores any name in the request, and never widens past the contract', async () => {
        const h = makeHarness();
        publish(h, contract());
        const input = CreateGrantInputSchema.parse({
            client: { id: CLIENT_DID, name: 'Totally Legit Bank' },
            access: [
                {
                    actions: ['read', 'write'],
                    categories: ['health_context'],
                    purposes: [{ code: PURPOSE, description: 'x' }],
                },
            ],
            source: { type: 'consentflow', contractUri: URI, contractVersion: 1 },
        });
        // Nothing asked for is offered, so the selection is refused rather than widened.
        await expect(createGrant(h.deps, subject, input)).rejects.toMatchObject({
            type: 'malformed-request',
        });

        const named = CreateGrantInputSchema.parse({ ...input, access: undefined });
        const grant = await createGrant(h.deps, subject, named);
        expect(grant.client.name).toBe('Demo Tutor');
        expect(grant.access.flatMap(detail => detail.actions)).toEqual(['read']);
        expect(grant.access.flatMap(detail => detail.categories)).not.toContain('health_context');
    });

    it('makes ongoing persistent, and caps temporary grants at the contract expiry', async () => {
        const h = makeHarness();
        publish(h, contract({}, { duration: 'ongoing' }));
        expect(await createGrant(h.deps, subject, allow())).toMatchObject({
            grantType: 'persistent',
            expiresAt: null,
        });

        const soon = new Date(h.deps.now().getTime() + HOUR).toISOString();
        publish(h, contract({ expiresAt: soon }, { duration: '24h' }));
        expect((await createGrant(h.deps, subject, allow())).expiresAt).toBe(soon);
    });

    it('refuses a contract without HCP access, a changed version, or an agent it does not name', async () => {
        const h = makeHarness();
        await expect(createGrant(h.deps, subject, allow())).rejects.toMatchObject({
            type: 'malformed-request',
        });
        publish(h, { ...contract(), hcp: null });
        await expect(createGrant(h.deps, subject, allow())).rejects.toMatchObject({
            type: 'malformed-request',
        });
        publish(h, contract({ status: 'retired' }));
        await expect(createGrant(h.deps, subject, allow())).rejects.toMatchObject({
            type: 'malformed-request',
        });
        publish(h, contract({ version: 2 }));
        await expect(createGrant(h.deps, subject, allow(1))).rejects.toMatchObject({
            type: 'version-conflict',
        });
        await expect(
            createGrant(h.deps, subject, allow(2, OTHER_CLIENT_DID))
        ).rejects.toMatchObject({ type: 'malformed-request' });
        expect(await listGrants(h.deps, subject, 'active')).toEqual([]);
    });

    it('applies a narrowing version to the existing grant at once', async () => {
        const h = makeHarness();
        publish(h, contract());
        const { grantId } = await createGrant(h.deps, subject, allow());

        publish(h, contract({ version: 2 }, { categories: ['education_learner_profile'] }));
        expect(await searched(h, grantId)).toEqual(['education_learner_profile']);
        const shown = await getGrant(h.deps, subject, grantId);
        expect(shown.access[0]!.categories).toEqual(['education_learner_profile']);
        expect(shown.source).toMatchObject({ contractVersion: 1 });
    });

    it('shortens a grant when the contract duration shrinks', async () => {
        const h = makeHarness();
        publish(h, contract());
        const { grantId } = await createGrant(h.deps, subject, allow());
        publish(h, contract({ version: 2 }, { duration: '1h' }));
        h.advance(2 * HOUR);
        await expect(searched(h, grantId)).rejects.toMatchObject(DENIED);
        expect((await getGrant(h.deps, subject, grantId)).status).toBe('expired');
    });

    it('keeps the pinned access after a widening version until the person allows again', async () => {
        const h = makeHarness();
        publish(h, contract());
        const first = await createGrant(h.deps, subject, allow());

        publish(
            h,
            contract(
                { version: 2 },
                {
                    categories: [
                        'goals_and_constraints',
                        'education_learner_profile',
                        'general_preferences',
                    ],
                }
            )
        );
        expect(await searched(h, first.grantId)).not.toContain('general_preferences');

        const second = await createGrant(h.deps, subject, allow(2));
        expect(await searched(h, second.grantId)).toContain('general_preferences');
        expect(second.source).toMatchObject({ contractVersion: 2 });

        // The earlier grant is replaced, not left beside the new one.
        expect((await getGrant(h.deps, subject, first.grantId)).status).toBe('revoked');
        expect((await listGrants(h.deps, subject, 'active')).map(g => g.grantId)).toEqual([
            second.grantId,
        ]);
        const { events } = await listAudit(
            h.deps,
            subject,
            ListAuditInputSchema.parse({ eventTypes: ['grant.revoked'] })
        );
        expect(events[0]).toMatchObject({
            grantId: first.grantId,
            data: { reason: 'superseded', supersededBy: second.grantId },
        });
    });

    it('denies the grant once the contract no longer names the agent, or is gone', async () => {
        const h = makeHarness();
        publish(h, contract({}, { agents: [CLIENT_DID, OTHER_CLIENT_DID] }));
        const { grantId } = await createGrant(h.deps, subject, allow());

        publish(h, contract({ version: 2 }, { agents: [OTHER_CLIENT_DID] }));
        await expect(searched(h, grantId)).rejects.toMatchObject(DENIED);

        publish(h, contract({ version: 3 }));
        expect(await searched(h, grantId)).toHaveLength(2);
        h.contracts.delete(URI);
        await expect(searched(h, grantId)).rejects.toMatchObject(DENIED);
    });

    it('never lets another DID the contract names use a grant issued to someone else', async () => {
        const h = makeHarness();
        publish(h, contract({}, { agents: [CLIENT_DID, OTHER_CLIENT_DID] }));
        const { grantId } = await createGrant(h.deps, subject, allow());
        await expect(searched(h, grantId, otherClient)).rejects.toMatchObject(DENIED);
    });

    it("offers the contract's resolved access and owner to the subject only", async () => {
        const h = makeHarness();
        publish(h, contract());
        expect(await getContractOffer(h.deps, subject, URI)).toMatchObject({
            contractUri: URI,
            version: 1,
            name: 'Demo Tutor',
            owner: { profileId: 'tutor-co', displayName: 'Tutor Co' },
            agents: [CLIENT_DID],
            duration: '4h',
            access: [{ categories: ['goals_and_constraints', 'education_learner_profile'] }],
        });
        await expect(getContractOffer(h.deps, client, URI)).rejects.toMatchObject(DENIED);
        await expect(
            getContractOffer(h.deps, subject, 'lc:network:brain.test/trpc:contract:none')
        ).rejects.toMatchObject({ type: 'malformed-request' });
    });
});

describe('the duration the person picks (LC-2462)', () => {
    const allowFor = (duration: string) => CreateGrantInputSchema.parse({ ...allow(), duration });
    const ALL = ['goals_and_constraints', 'education_learner_profile'];

    it('lasts the picked duration when the contract offers that long, then stops', async () => {
        const h = makeHarness();
        publish(h, contract({}, { duration: '24h' }));
        const grant = await createGrant(h.deps, subject, allowFor('1h'));
        expect(grant).toMatchObject({
            grantType: 'temporary',
            expiresAt: new Date(h.deps.now().getTime() + HOUR).toISOString(),
        });

        h.advance(HOUR - 1);
        expect(await searched(h, grant.grantId)).toEqual(ALL);
        h.advance(1);
        await expect(searched(h, grant.grantId)).rejects.toMatchObject(DENIED);
        expect((await getGrant(h.deps, subject, grant.grantId)).status).toBe('expired');
    });

    it('refuses a duration longer than the contract offers', async () => {
        const h = makeHarness();
        publish(h, contract());
        for (const duration of ['24h', 'ongoing'])
            await expect(createGrant(h.deps, subject, allowFor(duration))).rejects.toMatchObject({
                type: 'malformed-request',
            });
        expect(await listGrants(h.deps, subject, 'active')).toEqual([]);
    });

    it('makes an ongoing pick under an ongoing contract persistent, and it does not lapse', async () => {
        const h = makeHarness();
        publish(h, contract({}, { duration: 'ongoing' }));
        const grant = await createGrant(h.deps, subject, allowFor('ongoing'));
        expect(grant).toMatchObject({ grantType: 'persistent', expiresAt: null });

        h.advance(365 * 24 * HOUR);
        expect(await searched(h, grant.grantId)).toEqual(ALL);
        expect((await getGrant(h.deps, subject, grant.grantId)).status).toBe('active');
    });

    it('keeps the contract expiry as a cap on a shorter pick', async () => {
        const h = makeHarness();
        const end = new Date(h.deps.now().getTime() + 2 * HOUR).toISOString();
        publish(h, contract({ expiresAt: end }, { duration: 'ongoing' }));
        const grant = await createGrant(h.deps, subject, allowFor('4h'));
        expect(grant.expiresAt).toBe(end);
    });

    it('only takes a duration on a contract grant: a direct grant names its own expiry', () => {
        expect(CreateGrantInputSchema.safeParse({ ...grantInput(), duration: '1h' }).success).toBe(
            false
        );
        for (const duration of ['48h', '7d', ''])
            expect(CreateGrantInputSchema.safeParse({ ...allow(), duration }).success).toBe(false);
    });
});

describe('a terms edit re-issues the grant without lengthening it (LC-2462)', () => {
    const TERMS = 'lc:network:brain.test/trpc:terms:edit';
    const terms = (hcpCategories: string[]): HcpTerms => ({
        uri: TERMS,
        consenterDid: SUBJECT_DID,
        contractId: 'tutor',
        status: 'live',
        expiresAt: null,
        hcpCategories,
    });
    const withTerms = (duration?: string) =>
        CreateGrantInputSchema.parse({
            client: { id: CLIENT_DID },
            source: { type: 'consentflow', contractUri: URI, contractVersion: 1, termsUri: TERMS },
            ...(duration ? { duration } : {}),
        });

    it('keeps a 1 hour pick when Privacy & data adds a category', async () => {
        const h = makeHarness();
        publish(h, contract({}, { duration: 'ongoing' }));
        h.terms.set(TERMS, terms(['goals_and_constraints']));
        const first = await createGrant(h.deps, subject, withTerms('1h'));

        h.advance(20 * 60 * 1000);
        h.terms.set(TERMS, terms(['goals_and_constraints', 'education_learner_profile']));
        const reissued = await createGrant(h.deps, subject, withTerms());

        expect(reissued.grantType).toBe('temporary');
        expect(Date.parse(reissued.expiresAt!)).toBeLessThanOrEqual(Date.parse(first.expiresAt!));
        expect(reissued.expiresAt).toBe(first.expiresAt);
        expect((await getGrant(h.deps, subject, first.grantId)).status).toBe('revoked');
        expect(await searched(h, reissued.grantId)).toEqual([
            'goals_and_constraints',
            'education_learner_profile',
        ]);

        h.advance(40 * 60 * 1000);
        await expect(searched(h, reissued.grantId)).rejects.toMatchObject(DENIED);
    });

    it('keeps an ongoing pick ongoing', async () => {
        const h = makeHarness();
        publish(h, contract({}, { duration: 'ongoing' }));
        h.terms.set(TERMS, terms(['goals_and_constraints']));
        await createGrant(h.deps, subject, withTerms('ongoing'));
        h.terms.set(TERMS, terms(['goals_and_constraints', 'education_learner_profile']));
        const reissued = await createGrant(h.deps, subject, withTerms());
        expect(reissued).toMatchObject({ grantType: 'persistent', expiresAt: null });
    });

    it('still lets the person pick again when they consent again', async () => {
        const h = makeHarness();
        publish(h, contract({}, { duration: '24h' }));
        h.terms.set(TERMS, terms(['goals_and_constraints']));
        await createGrant(h.deps, subject, withTerms('1h'));
        const again = await createGrant(h.deps, subject, withTerms('4h'));
        expect(again.expiresAt).toBe(new Date(h.deps.now().getTime() + 4 * HOUR).toISOString());
    });

    describe('the server tells a re-issue from fresh consent (LC-2462 review)', () => {
        const reissue = () =>
            CreateGrantInputSchema.parse({
                client: { id: CLIENT_DID },
                source: {
                    type: 'consentflow',
                    contractUri: URI,
                    contractVersion: 1,
                    termsUri: TERMS,
                },
                reissue: true,
            });

        it('a grant that expires during the save: the stale edit is refused and extends nothing', async () => {
            const h = makeHarness();
            publish(h, contract({}, { duration: 'ongoing' }));
            h.terms.set(TERMS, terms(['goals_and_constraints']));
            const first = await createGrant(h.deps, subject, withTerms('1h'));

            // The app saw the live grant and started the edit; the grant lapses meanwhile.
            h.advance(HOUR + 1000);
            h.terms.set(TERMS, terms(['goals_and_constraints', 'education_learner_profile']));
            await expect(createGrant(h.deps, subject, reissue())).rejects.toThrow(
                'no longer holds access'
            );
            expect(await listGrants(h.deps, subject, 'active')).toEqual([]);
            expect((await h.store.getGrant(first.grantId))?.status).not.toBe('active');
        });

        it("a re-issue keeps the live grant's own end", async () => {
            const h = makeHarness();
            publish(h, contract({}, { duration: 'ongoing' }));
            h.terms.set(TERMS, terms(['goals_and_constraints']));
            const first = await createGrant(h.deps, subject, withTerms('1h'));
            h.advance(10 * 60 * 1000);
            const again = await createGrant(h.deps, subject, reissue());
            expect(again).toMatchObject({ grantType: 'temporary', expiresAt: first.expiresAt });
        });

        it('a re-issue keeps an ongoing grant ongoing', async () => {
            const h = makeHarness();
            publish(h, contract({}, { duration: 'ongoing' }));
            h.terms.set(TERMS, terms(['goals_and_constraints']));
            await createGrant(h.deps, subject, withTerms('ongoing'));
            const again = await createGrant(h.deps, subject, reissue());
            expect(again).toMatchObject({ grantType: 'persistent', expiresAt: null });
        });

        it('a re-issue never outlasts a predecessor the contract has since shortened', async () => {
            const h = makeHarness();
            publish(h, contract({}, { duration: '24h' }));
            h.terms.set(TERMS, terms(['goals_and_constraints']));
            const first = await createGrant(h.deps, subject, withTerms('24h'));

            // The contract shortens to 1 hour: the first grant now ends an hour after issue.
            publish(h, contract({ version: 2 }, { duration: '1h' }));
            h.advance(50 * 60 * 1000);
            const again = await createGrant(
                h.deps,
                subject,
                CreateGrantInputSchema.parse({
                    ...reissue(),
                    source: { ...reissue().source, contractVersion: 2 },
                })
            );
            const end = Date.parse(first.issuedAt) + HOUR;
            expect(Date.parse(again.expiresAt!)).toBeLessThanOrEqual(end);
            h.advance(end - h.deps.now().getTime() + 1000);
            expect(await listGrants(h.deps, subject, 'active')).toEqual([]);
        });

        it('a re-issue of a grant whose linked consent expired is refused', async () => {
            const h = makeHarness();
            publish(h, contract({}, { duration: 'ongoing' }));
            h.terms.set(TERMS, {
                ...terms(['goals_and_constraints']),
                expiresAt: new Date(h.deps.now().getTime() + HOUR).toISOString(),
            });
            const first = await createGrant(h.deps, subject, withTerms('ongoing'));
            h.advance(HOUR + 1000);
            const { termsUri: _none, ...source } = reissue().source as {
                type: 'consentflow';
                contractUri: string;
                contractVersion: number;
                termsUri?: string;
            };
            await expect(
                createGrant(h.deps, subject, CreateGrantInputSchema.parse({ ...reissue(), source }))
            ).rejects.toThrow('no longer holds access');
            // The predecessor stays stored, but gives nothing and nothing replaced it.
            expect(
                (await listGrants(h.deps, subject, 'active')).map(g => [g.grantId, g.access])
            ).toEqual([[first.grantId, []]]);
        });

        it('a re-issue that names no terms stays tied to the consent it replaces', async () => {
            const h = makeHarness();
            publish(h, contract({}, { duration: 'ongoing' }));
            h.terms.set(TERMS, terms(['goals_and_constraints']));
            await createGrant(h.deps, subject, withTerms('ongoing'));
            const { termsUri: _none, ...source } = reissue().source as {
                type: 'consentflow';
                contractUri: string;
                contractVersion: number;
                termsUri?: string;
            };
            const again = await createGrant(
                h.deps,
                subject,
                CreateGrantInputSchema.parse({ ...reissue(), source })
            );
            expect(again.source).toMatchObject({ termsUri: TERMS });
        });

        it('a predecessor revoked between the active-grant check and the supersede is not brought back', async () => {
            const h = makeHarness();
            publish(h, contract({}, { duration: 'ongoing' }));
            h.terms.set(TERMS, terms(['goals_and_constraints']));
            const first = await createGrant(h.deps, subject, withTerms('1h'));

            // Before the conditional write, the re-issue checked for another active grant
            // after inserting the replacement and then superseded. Revoke the predecessor
            // right after that check returns, before the supersede runs.
            let inserted = false;
            const insert = h.deps.store.insertGrant.bind(h.deps.store);
            h.deps.store.insertGrant = async (grant, event) => {
                inserted = true;
                return insert(grant, event);
            };
            const list = h.deps.store.listGrants.bind(h.deps.store);
            h.deps.store.listGrants = async (subjectDid, status) => {
                const grants = await list(subjectDid, status);
                if (inserted) {
                    inserted = false;
                    await revokeGrant(h.deps, subject, first.grantId);
                }
                return grants;
            };
            // With the conditional write, the same moment is just before it commits.
            const commit = h.deps.store.commitReissue?.bind(h.deps.store);
            if (commit)
                h.deps.store.commitReissue = async (...args) => {
                    h.deps.store.commitReissue = commit;
                    await revokeGrant(h.deps, subject, first.grantId);
                    return commit(...args);
                };
            await expect(createGrant(h.deps, subject, reissue())).rejects.toThrow(
                'no longer holds access'
            );
            expect(await listGrants(h.deps, subject, 'active')).toEqual([]);
            expect((await h.store.getGrant(first.grantId))?.status).toBe('revoked');
        });

        it('a predecessor revoked while the re-issue is written is not brought back', async () => {
            const h = makeHarness();
            publish(h, contract({}, { duration: 'ongoing' }));
            h.terms.set(TERMS, terms(['goals_and_constraints']));
            const first = await createGrant(h.deps, subject, withTerms('1h'));

            // The person stops sharing in another session after the lookup, before the write.
            const commit = h.deps.store.commitReissue.bind(h.deps.store);
            h.deps.store.commitReissue = async (...args) => {
                h.deps.store.commitReissue = commit;
                await revokeGrant(h.deps, subject, first.grantId);
                return commit(...args);
            };
            await expect(createGrant(h.deps, subject, reissue())).rejects.toThrow(
                'no longer holds access'
            );
            expect(await listGrants(h.deps, subject, 'active')).toEqual([]);
        });

        it('fresh consent after a lapsed grant still issues at the contract default', async () => {
            const h = makeHarness();
            publish(h, contract({}, { duration: 'ongoing' }));
            h.terms.set(TERMS, terms(['goals_and_constraints']));
            await createGrant(h.deps, subject, withTerms('1h'));
            h.advance(HOUR + 1000);
            const fresh = await createGrant(h.deps, subject, withTerms());
            expect(fresh).toMatchObject({ grantType: 'persistent', expiresAt: null });
        });
    });
});
