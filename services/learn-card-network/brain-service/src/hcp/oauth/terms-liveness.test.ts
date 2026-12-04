/**
 * Contract grants tied to the person's ConsentFlow terms: the bearer token and the grant
 * work only while those terms are live and unexpired, read fresh on every use.
 */
import { describe, expect, it } from 'vitest';

import { CreateGrantInputSchema } from '../v1/schemas';
import type { HcpContract, HcpTerms } from '../v1/service/deps';
import { queryEntries } from '../v1/service/entries';
import { createGrant } from '../v1/service/grants';
import {
    CLIENT_DID,
    PURPOSE,
    SUBJECT_DID,
    client,
    makeHarness,
    subject,
    type Harness,
} from '../v1/service/test-harness';
import { resolveBearerToGrant } from './rs';
import { mintAccessToken, type TokenSignerConfig } from './tokens';
import { generateLocalSigner } from './signer';

const URI = 'lc:network:brain.test/trpc:contract:tutor';
const HOUR = 60 * 60 * 1000;
const DENIED = { type: 'scope-denied' };

const contract = (): HcpContract => ({
    uri: URI,
    version: 1,
    name: 'Demo Tutor',
    owner: { profileId: 'tutor-co', displayName: 'Tutor Co' },
    status: 'active',
    expiresAt: null,
    hcp: {
        agents: [CLIENT_DID],
        categories: ['goals_and_constraints', 'education_learner_profile'],
        actions: ['read'],
        purposes: [{ code: PURPOSE, description: 'Tutoring' }],
        duration: '4h',
    },
});

const publish = (h: Harness, next: HcpContract) => h.contracts.set(URI, next);

const searched = async (h: Harness, grantId: string) =>
    (await queryEntries(h.deps, client, { grantId, query: 'plan', purpose: PURPOSE }))
        .categoriesSearched;

describe('HCP v1 contract grants tied to ConsentFlow terms', () => {
    const TERMS = 'lc:network:brain.test/trpc:terms:t1';
    const tokens: TokenSignerConfig = {
        signer: generateLocalSigner(),
        issuerUrl: 'http://as.test',
        resourceUrl: 'http://rs.test/mcp',
    };
    const terms = (overrides: Partial<HcpTerms> = {}): HcpTerms => ({
        uri: TERMS,
        consenterDid: SUBJECT_DID,
        contractId: 'tutor',
        status: 'live',
        expiresAt: null,
        hcpCategories: null,
        ...overrides,
    });
    const allowWithTerms = (extra: Record<string, unknown> = {}) =>
        CreateGrantInputSchema.parse({
            client: { id: CLIENT_DID },
            source: { type: 'consentflow', contractUri: URI, contractVersion: 1, termsUri: TERMS },
            ...extra,
        });
    const bearer = async (h: Harness, grantId: string) => {
        const { accessToken } = await mintAccessToken(tokens, {
            grantId,
            clientDid: CLIENT_DID,
            oauthClientId: 'client-1',
            scope: 'hcp:goals_and_constraints:read hcp:education_learner_profile:read',
        });
        return resolveBearerToGrant(h.deps, tokens, accessToken);
    };
    const setup = async () => {
        const h = makeHarness();
        publish(h, contract());
        h.terms.set(TERMS, terms());
        const grant = await createGrant(h.deps, subject, allowWithTerms());
        return { h, grant };
    };

    it('works while the terms are live, and records the link', async () => {
        const { h, grant } = await setup();
        expect(grant.source).toEqual({
            type: 'consentflow',
            contractUri: URI,
            contractVersion: 1,
            termsUri: TERMS,
        });
        expect(await bearer(h, grant.grantId)).toMatchObject({ ok: true });
        expect(await searched(h, grant.grantId)).toEqual([
            'goals_and_constraints',
            'education_learner_profile',
        ]);
    });

    it('stops the bearer token and the grant once the terms are withdrawn', async () => {
        const { h, grant } = await setup();
        h.terms.set(TERMS, terms({ status: 'withdrawn' }));
        expect(await bearer(h, grant.grantId)).toEqual({
            ok: false,
            status: 401,
            error: 'revoked_grant',
        });
        await expect(searched(h, grant.grantId)).rejects.toMatchObject(DENIED);
    });

    it('stops the bearer token once the terms expire', async () => {
        const { h, grant } = await setup();
        h.terms.set(
            TERMS,
            terms({ expiresAt: new Date(h.deps.now().getTime() + HOUR).toISOString() })
        );
        expect(await bearer(h, grant.grantId)).toMatchObject({ ok: true });
        h.terms.set(
            TERMS,
            terms({ expiresAt: new Date(h.deps.now().getTime() - 1).toISOString() })
        );
        expect(await bearer(h, grant.grantId)).toMatchObject({ ok: false, error: 'revoked_grant' });
    });

    it('stops the bearer token when the terms are gone or not live', async () => {
        for (const next of [
            null,
            terms({ status: 'needs_reconsent' }),
            terms({ status: 'suspended' }),
        ]) {
            const { h, grant } = await setup();
            if (next) h.terms.set(TERMS, next);
            else h.terms.delete(TERMS);
            expect(await bearer(h, grant.grantId)).toMatchObject({
                ok: false,
                error: 'revoked_grant',
            });
        }
    });

    it("refuses terms that are not this person's live terms for this contract", async () => {
        for (const bad of [
            undefined,
            terms({ consenterDid: 'did:key:z6MkSomeoneElse' }),
            terms({ contractId: 'other-contract' }),
            terms({ status: 'withdrawn' }),
            terms({ expiresAt: '2000-01-01T00:00:00.000Z' }),
        ]) {
            const h = makeHarness();
            publish(h, contract());
            if (bad) h.terms.set(TERMS, bad);
            await expect(createGrant(h.deps, subject, allowWithTerms())).rejects.toMatchObject({
                type: 'malformed-request',
            });
        }
    });

    it("grants only the person's selection, intersected with the contract", async () => {
        const h = makeHarness();
        publish(h, contract());
        h.terms.set(TERMS, terms());
        const grant = await createGrant(
            h.deps,
            subject,
            allowWithTerms({
                access: [
                    {
                        actions: ['read', 'write'],
                        categories: ['goals_and_constraints', 'health_context'],
                        purposes: [{ code: PURPOSE, description: 'Tutoring' }],
                    },
                ],
            })
        );
        expect(grant.access).toEqual([
            expect.objectContaining({
                actions: ['read'],
                categories: ['goals_and_constraints'],
            }),
        ]);
        expect(await searched(h, grant.grantId)).toEqual(['goals_and_constraints']);
    });
});

describe('HCP v1 contract grants follow the categories chosen in ConsentFlow terms (terms.hcp)', () => {
    const TERMS = 'lc:network:brain.test/trpc:terms:t2';
    const tokens: TokenSignerConfig = {
        secret: 'unit-test-hcp-terms-secret-32bytes!!!!',
        issuerUrl: 'http://as.test',
        resourceUrl: 'http://rs.test/mcp',
    };
    const terms = (hcpCategories: string[] | null): HcpTerms => ({
        uri: TERMS,
        consenterDid: SUBJECT_DID,
        contractId: 'tutor',
        status: 'live',
        expiresAt: null,
        hcpCategories,
    });
    const allow = (extra: Record<string, unknown> = {}) =>
        CreateGrantInputSchema.parse({
            client: { id: CLIENT_DID },
            source: { type: 'consentflow', contractUri: URI, contractVersion: 1, termsUri: TERMS },
            ...extra,
        });
    const setup = (chosen: string[] | null) => {
        const h = makeHarness();
        publish(h, contract());
        h.terms.set(TERMS, terms(chosen));
        return h;
    };

    it('issues the grant from the terms, with no access in the request', async () => {
        const h = setup(['education_learner_profile']);
        const grant = await createGrant(h.deps, subject, allow());
        expect(grant.access).toEqual([
            expect.objectContaining({
                actions: ['read'],
                categories: ['education_learner_profile'],
            }),
        ]);
        expect(await searched(h, grant.grantId)).toEqual(['education_learner_profile']);
    });

    it('never goes wider than the terms, even when the request asks for more', async () => {
        const h = setup(['education_learner_profile']);
        const grant = await createGrant(
            h.deps,
            subject,
            allow({
                access: [
                    {
                        actions: ['read'],
                        categories: ['education_learner_profile', 'goals_and_constraints'],
                        purposes: [{ code: PURPOSE, description: 'Tutoring' }],
                    },
                ],
            })
        );
        expect(grant.access[0]?.categories).toEqual(['education_learner_profile']);
    });

    it('refuses a grant when the terms chose no HCP categories', async () => {
        const h = setup([]);
        await expect(createGrant(h.deps, subject, allow())).rejects.toMatchObject({
            type: 'malformed-request',
        });
    });

    it('keeps the contract-wide grant when the terms say nothing about HCP', async () => {
        const h = setup(null);
        const grant = await createGrant(h.deps, subject, allow());
        expect(grant.access[0]?.categories).toEqual([
            'goals_and_constraints',
            'education_learner_profile',
        ]);
    });

    it('narrows a live grant when the person drops a category in the terms, and the bearer follows', async () => {
        const h = setup(['goals_and_constraints', 'education_learner_profile']);
        const grant = await createGrant(h.deps, subject, allow());
        const { accessToken } = await mintAccessToken(tokens, {
            grantId: grant.grantId,
            clientDid: CLIENT_DID,
            oauthClientId: 'client-1',
            scope: 'hcp:goals_and_constraints:read hcp:education_learner_profile:read',
        });
        expect(await searched(h, grant.grantId)).toEqual([
            'goals_and_constraints',
            'education_learner_profile',
        ]);

        h.terms.set(TERMS, terms(['education_learner_profile']));
        expect(await searched(h, grant.grantId)).toEqual(['education_learner_profile']);
        expect(await resolveBearerToGrant(h.deps, tokens, accessToken)).toMatchObject({
            ok: true,
            auth: { scopes: ['hcp:education_learner_profile:read'] },
        });

        h.terms.set(TERMS, terms([]));
        expect(await resolveBearerToGrant(h.deps, tokens, accessToken)).toMatchObject({
            ok: false,
            error: 'revoked_grant',
        });
    });

    it('does not widen a live grant when the person adds a category later', async () => {
        const h = setup(['goals_and_constraints']);
        const grant = await createGrant(h.deps, subject, allow());
        h.terms.set(TERMS, terms(['goals_and_constraints', 'education_learner_profile']));
        expect(await searched(h, grant.grantId)).toEqual(['goals_and_constraints']);
        // The app issues a new grant from the updated terms; it supersedes the old one.
        const next = await createGrant(h.deps, subject, allow());
        expect(await searched(h, next.grantId)).toEqual([
            'goals_and_constraints',
            'education_learner_profile',
        ]);
    });
});
