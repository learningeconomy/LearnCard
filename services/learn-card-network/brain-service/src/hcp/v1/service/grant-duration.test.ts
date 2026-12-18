/** LC-2462: the picked duration is stored on the grant, and an OAuth sign-in's grant changes it in place. */
import { describe, expect, it } from 'vitest';

import {
    CreateGrantInputSchema,
    GRANT_DURATION_CHANGED_EVENT,
    ListAuditInputSchema,
} from '../schemas';
import type { StoredRefreshToken } from '../store/port';
import type { HcpContract, HcpTerms } from './deps';
import { listAudit } from './governance';
import { createGrant, getGrant, listGrants, revokeGrant, setGrantDuration } from './grants';
import { REFRESH_ABSOLUTE_MS } from './refresh-limits';
import {
    CLIENT_DID,
    PURPOSE,
    SUBJECT_DID,
    grantInput,
    makeHarness,
    subject,
    type Harness,
} from './test-harness';

const URI = 'lc:network:brain.test/trpc:contract:tutor';
const OAUTH_URI = 'lc:network:brain.test/trpc:contract:hcp-oauth-claude';
const TERMS = 'lc:network:brain.test/trpc:terms:edit';
const HOUR = 60 * 60 * 1000;

const contract = (uri: string, hcp: Partial<HcpContract['hcp']> = {}, oauth = false): HcpContract =>
    ({
        uri,
        version: 1,
        name: oauth ? 'Claude Code' : 'Demo Tutor',
        owner: oauth
            ? { profileId: 'hcp-oauth-claude', displayName: 'Claude Code' }
            : { profileId: 'tutor-co', displayName: 'Tutor Co' },
        status: 'active',
        expiresAt: null,
        hcp: {
            agents: [CLIENT_DID],
            categories: ['goals_and_constraints', 'education_learner_profile'],
            actions: ['read'],
            purposes: [{ code: PURPOSE, description: 'Tutoring' }],
            duration: 'ongoing',
            ...hcp,
        },
    }) as HcpContract;

const terms = (hcpCategories: string[]): HcpTerms => ({
    uri: TERMS,
    consenterDid: SUBJECT_DID,
    contractId: 'tutor',
    status: 'live',
    expiresAt: null,
    hcpCategories,
});

const allow = (uri: string, extra: Record<string, unknown> = {}) =>
    CreateGrantInputSchema.parse({
        client: { id: CLIENT_DID },
        source: { type: 'consentflow', contractUri: uri, contractVersion: 1 },
        ...extra,
    });

const withTerms = (extra: Record<string, unknown> = {}) =>
    CreateGrantInputSchema.parse({
        client: { id: CLIENT_DID },
        source: { type: 'consentflow', contractUri: URI, contractVersion: 1, termsUri: TERMS },
        ...extra,
    });

const token = (h: Harness, grantId: string): StoredRefreshToken => ({
    tokenHash: 'rt-hash',
    familyId: 'fam',
    grantId,
    subjectDid: SUBJECT_DID,
    clientId: 'https://claude.example/cimd.json',
    resource: 'https://brain.test/mcp',
    scope: 'hcp:goals_and_constraints:read',
    status: 'active',
    issuedAt: h.deps.now().toISOString(),
    idleExpiresAt: new Date(h.deps.now().getTime() + HOUR).toISOString(),
    absoluteExpiresAt: new Date(h.deps.now().getTime() + HOUR).toISOString(),
    replacedByHash: null,
    revokedReason: null,
});

describe('the grant keeps the duration the person picked (LC-2462)', () => {
    it('stores the pick, or the contract default, and reads it back', async () => {
        const h = makeHarness();
        h.contracts.set(URI, contract(URI, { duration: '24h' }));
        const picked = await createGrant(h.deps, subject, allow(URI, { duration: '4h' }));
        expect(picked.duration).toBe('4h');
        expect((await getGrant(h.deps, subject, picked.grantId)).duration).toBe('4h');
        expect((await listGrants(h.deps, subject, 'active'))[0]!.duration).toBe('4h');

        const fresh = makeHarness();
        fresh.contracts.set(URI, contract(URI, { duration: '24h' }));
        expect((await createGrant(fresh.deps, subject, allow(URI))).duration).toBe('24h');

        // Allowed again with no pick: the end and the duration stay the live grant's.
        expect((await createGrant(h.deps, subject, allow(URI))).duration).toBe('4h');
    });

    it('a terms-edit re-issue keeps the stored duration, as it keeps the end', async () => {
        const h = makeHarness();
        h.contracts.set(URI, contract(URI));
        h.terms.set(TERMS, terms(['goals_and_constraints']));
        const first = await createGrant(h.deps, subject, withTerms({ duration: '1h' }));

        h.advance(20 * 60 * 1000);
        h.terms.set(TERMS, terms(['goals_and_constraints', 'education_learner_profile']));
        const reissued = await createGrant(h.deps, subject, withTerms({ reissue: true }));
        expect(reissued.grantId).not.toBe(first.grantId);
        expect(reissued.duration).toBe('1h');
        expect(reissued.expiresAt).toBe(first.expiresAt);

        // An edit with no pick and no reissue flag keeps it too.
        const again = await createGrant(h.deps, subject, withTerms());
        expect(again.duration).toBe('1h');
    });

    it('a new pick is stored on the grant that replaces the old one', async () => {
        const h = makeHarness();
        h.contracts.set(URI, contract(URI));
        await createGrant(h.deps, subject, allow(URI, { duration: '1h' }));
        const repicked = await createGrant(h.deps, subject, allow(URI, { duration: 'ongoing' }));
        expect(repicked).toMatchObject({
            duration: 'ongoing',
            grantType: 'persistent',
            expiresAt: null,
        });
    });

    it('a direct grant has no duration', async () => {
        const h = makeHarness();
        expect((await createGrant(h.deps, subject, grantInput())).duration).toBeNull();
    });
});

describe("an OAuth sign-in's grant changes its duration in place (LC-2462)", () => {
    const signedIn = async (hcp: Partial<HcpContract['hcp']> = {}) => {
        const h = makeHarness();
        h.contracts.set(OAUTH_URI, contract(OAUTH_URI, hcp, true));
        const grant = await createGrant(h.deps, subject, allow(OAUTH_URI, { duration: '1h' }));
        await h.store.insertRefreshToken(token(h, grant.grantId));
        return { h, grant };
    };

    it("lengthens the token's grant, keeping its id, and moves its refresh tokens with it", async () => {
        const { h, grant } = await signedIn();
        h.advance(30 * 60 * 1000);
        const changed = await setGrantDuration(h.deps, subject, {
            grantId: grant.grantId,
            duration: '24h',
        });
        const end = new Date(h.deps.now().getTime() + 24 * HOUR).toISOString();
        expect(changed).toMatchObject({
            grantId: grant.grantId,
            duration: '24h',
            grantType: 'temporary',
            expiresAt: end,
            status: 'active',
        });
        expect(await h.store.getRefreshToken('rt-hash')).toMatchObject({
            absoluteExpiresAt: end,
            status: 'active',
        });

        // Past the old 1 hour end the grant the host's token names still works.
        h.advance(2 * HOUR);
        expect(await getGrant(h.deps, subject, grant.grantId)).toMatchObject({
            status: 'active',
            duration: '24h',
        });

        const { events } = await listAudit(
            h.deps,
            subject,
            ListAuditInputSchema.parse({ eventTypes: [GRANT_DURATION_CHANGED_EVENT] })
        );
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({ grantId: grant.grantId, data: { duration: '24h' } });
    });

    it('makes an ongoing pick persistent, with the persistent refresh limit', async () => {
        const { h, grant } = await signedIn();
        const changed = await setGrantDuration(h.deps, subject, {
            grantId: grant.grantId,
            duration: 'ongoing',
        });
        expect(changed).toMatchObject({
            grantType: 'persistent',
            expiresAt: null,
            duration: 'ongoing',
        });
        expect((await h.store.getRefreshToken('rt-hash'))!.absoluteExpiresAt).toBe(
            new Date(h.deps.now().getTime() + REFRESH_ABSOLUTE_MS).toISOString()
        );
    });

    it('refuses longer than the contract offers, and changes nothing', async () => {
        const { h, grant } = await signedIn({ duration: '4h' });
        await expect(
            setGrantDuration(h.deps, subject, { grantId: grant.grantId, duration: '24h' })
        ).rejects.toMatchObject({ type: 'malformed-request' });
        expect((await getGrant(h.deps, subject, grant.grantId)).duration).toBe('1h');
    });

    it('refuses another subject, a revoked grant, and a grant that is not an OAuth sign-in', async () => {
        const { h, grant } = await signedIn();
        const stranger = { did: 'did:key:z6MkStranger', subjectDid: 'did:key:z6MkStranger' };
        await expect(
            setGrantDuration(h.deps, stranger, { grantId: grant.grantId, duration: '4h' })
        ).rejects.toMatchObject({ type: 'scope-denied' });

        h.contracts.set(URI, contract(URI));
        const tutor = await createGrant(h.deps, subject, allow(URI, { duration: '1h' }));
        await expect(
            setGrantDuration(h.deps, subject, { grantId: tutor.grantId, duration: '4h' })
        ).rejects.toMatchObject({ type: 'malformed-request' });

        await revokeGrant(h.deps, subject, grant.grantId);
        await expect(
            setGrantDuration(h.deps, subject, { grantId: grant.grantId, duration: '4h' })
        ).rejects.toMatchObject({ type: 'malformed-request' });
    });
});

describe('a duration pick replaces only the grant the person still holds (LC-2462 review)', () => {
    it('applies the pick from now, longer than the grant it replaces', async () => {
        const h = makeHarness();
        h.contracts.set(URI, contract(URI));
        const first = await createGrant(h.deps, subject, allow(URI, { duration: '1h' }));
        h.advance(20 * 60 * 1000);
        const picked = await createGrant(
            h.deps,
            subject,
            allow(URI, { duration: '24h', replaces: first.grantId })
        );
        expect(picked.duration).toBe('24h');
        expect(picked.expiresAt).toBe(new Date(h.deps.now().getTime() + 24 * HOUR).toISOString());
        expect((await listGrants(h.deps, subject, 'active')).map(g => g.grantId)).toEqual([
            picked.grantId,
        ]);
        expect((await h.store.getGrant(first.grantId))?.status).toBe('revoked');
    });

    it('a grant stopped before the pick is sent stays stopped', async () => {
        const h = makeHarness();
        h.contracts.set(URI, contract(URI));
        const first = await createGrant(h.deps, subject, allow(URI, { duration: '1h' }));
        await revokeGrant(h.deps, subject, first.grantId);
        await expect(
            createGrant(h.deps, subject, allow(URI, { duration: '24h', replaces: first.grantId }))
        ).rejects.toThrow('no longer holds');
        expect(await listGrants(h.deps, subject, 'active')).toEqual([]);
    });

    it('a grant stopped while the pick is written stays stopped', async () => {
        const h = makeHarness();
        h.contracts.set(URI, contract(URI));
        const first = await createGrant(h.deps, subject, allow(URI, { duration: '1h' }));
        const commit = h.deps.store.commitReissue.bind(h.deps.store);
        h.deps.store.commitReissue = async (...args) => {
            h.deps.store.commitReissue = commit;
            await revokeGrant(h.deps, subject, first.grantId);
            return commit(...args);
        };
        await expect(
            createGrant(h.deps, subject, allow(URI, { duration: '24h', replaces: first.grantId }))
        ).rejects.toThrow('no longer holds');
        expect(await listGrants(h.deps, subject, 'active')).toEqual([]);
        expect((await h.store.getGrant(first.grantId))?.status).toBe('revoked');
    });

    it('a grant already replaced by another is not the one held', async () => {
        const h = makeHarness();
        h.contracts.set(URI, contract(URI));
        const first = await createGrant(h.deps, subject, allow(URI, { duration: '1h' }));
        const second = await createGrant(h.deps, subject, allow(URI, { duration: '4h' }));
        await expect(
            createGrant(h.deps, subject, allow(URI, { duration: '24h', replaces: first.grantId }))
        ).rejects.toThrow('no longer holds');
        expect((await listGrants(h.deps, subject, 'active')).map(g => g.grantId)).toEqual([
            second.grantId,
        ]);
    });

    it('a grant that ran out is not brought back by a pick', async () => {
        const h = makeHarness();
        h.contracts.set(URI, contract(URI));
        const first = await createGrant(h.deps, subject, allow(URI, { duration: '1h' }));
        h.advance(HOUR + 1000);
        await expect(
            createGrant(h.deps, subject, allow(URI, { duration: '24h', replaces: first.grantId }))
        ).rejects.toThrow('no longer holds');
        expect(await listGrants(h.deps, subject, 'active')).toEqual([]);
    });

    it('a direct grant cannot name one to replace', () => {
        expect(CreateGrantInputSchema.safeParse({ ...grantInput(), replaces: 'g1' }).success).toBe(
            false
        );
    });
});
