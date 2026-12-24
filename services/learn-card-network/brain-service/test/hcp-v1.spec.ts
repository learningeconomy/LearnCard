import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { fastifyTRPCPlugin } from '@trpc/server/adapters/fastify';
import { fastifyTRPCOpenApiPlugin } from 'trpc-to-openapi';

import { Profile } from '@models';
import { neogma } from '@instance';
import { environment } from '@environment';
import { setValidChallengeForDid } from '@cache/challenges';
import { deleteProfile } from '@accesslayer/profile/delete';
import { getProfileByProfileId } from '@accesslayer/profile/read';

import { mutateCredentialStatus } from '@helpers/credential-status-mutation.helpers';
import { acceptCredential, sendCredential } from '@helpers/credential.helpers';
import { getUriParts } from '@helpers/uri.helpers';

import { appRouter, createContext } from '../src/app';
import {
    OAUTH_REQUEST_AUDIENCE,
    signOAuthRequestTicket,
    supersedeEarlierOAuthGrants,
    verifyConsentAssertion,
} from '../src/hcp/v1/service/oauth-consent';
import { createNeo4jHcpV1DepsFactory } from '../src/hcp/v1/neo4j-deps';
import { resolveBearerToGrant } from '../src/hcp/oauth/rs';
import { mintAccessToken } from '../src/hcp/oauth/tokens';
import { generateLocalSigner, localSignerFromSecret } from '../src/hcp/oauth/signer';
import { credentialSourceKey } from '../src/hcp/v1/credentials/mapping';
import { minimalContract, minimalTerms } from './helpers/contract';
import { getClient, getUser } from './helpers/getClient';

const PURPOSE = 'https://purpose.example/tutoring';
const READ_DENIED = 'https://learncard.com/hcp/v1/events/read-denied' as const;
const GENERAL = 'https://hcp.example/spec/profiles/general-context/2.0';
const BADGES = 'https://learncard.com/hcp/categories/badges';
const LABELS = [
    'HcpV1ContextEntry',
    'HcpV1EntryVersion',
    'HcpV1EntryRef',
    'HcpV1Grant',
    'HcpV1Event',
    'HcpV1CredentialLink',
];

let subject: Awaited<ReturnType<typeof getUser>>;
let agent: Awaited<ReturnType<typeof getUser>>;
let otherAgent: Awaited<ReturnType<typeof getUser>>;
let readOnlyToken: Awaited<ReturnType<typeof getUser>>;

const entry = (subjectDid: string, value: string, extra: Record<string, unknown> = {}) => ({
    schema: 'https://hcp.example/spec/entry/2.0' as const,
    subject: { id: subjectDid },
    content: { profile: GENERAL as typeof GENERAL, value },
    classification: { categories: ['education_learner_profile'] },
    assertion: { declarationType: 'person-declared' as const },
    record: { provenance: { source: 'person-input' } },
    ...extra,
});

const resetHcp = async (): Promise<void> => {
    await neogma.queryRunner.run(
        'MATCH (n) WHERE any(label IN labels(n) WHERE label IN $labels) DETACH DELETE n',
        { labels: LABELS }
    );
};

describe('HCP v1 router (hcp.v1.*)', () => {
    beforeAll(async () => {
        subject = await getUser('a'.repeat(64));
        agent = await getUser('b'.repeat(64));
        otherAgent = await getUser('e'.repeat(64));
        readOnlyToken = await getUser('a'.repeat(64), 'credentials:read');
    });

    beforeEach(async () => {
        await resetHcp();
        await Profile.delete({ detach: true, where: {} });
        await subject.clients.fullAuth.profile.createProfile({ profileId: 'hcp-subject' });
    });

    it('serves discovery without authentication', async () => {
        const meta = await getClient().hcp.v1.meta();
        expect(meta).toMatchObject({ api_version: 'v1', hcp_version: '2.0-draft-3' });
        expect(meta.spec.commit).toBe('b790561830702c067cd7810c96ee78dd3d84741c');
    });

    it('lists the subject entries with the subject id that create accepts (LC-2424)', async () => {
        const own = subject.clients.fullAuth.hcp.v1;
        const profile = await subject.clients.fullAuth.profile.getProfile();
        const empty = await own.entries.list();

        // The HCP subject is profile.did (did:key), not the did:web profile routes return.
        expect(empty).toEqual({
            subject: { id: subject.learnCard.id.did() },
            entries: [],
            truncated: false,
        });
        expect(profile?.did).toMatch(/^did:web:/);
        await expect(own.entries.create(entry(profile!.did, 'wrong id'))).rejects.toMatchObject({
            hcp: { type: 'scope-denied' },
        });

        const created = await own.entries.create(entry(empty.subject.id, 'Prefers mornings'));
        const listed = await own.entries.list({});
        expect(listed.entries.map(e => e.id)).toEqual([(created as { id: string }).id]);
        expect((await own.audit.list({})).events.map(e => e.eventType)).toEqual([
            'context.created',
        ]);
        await expect(agent.clients.fullAuth.hcp.v1.entries.list()).rejects.toMatchObject({
            hcp: { type: 'scope-denied' },
        });
    });

    it('requires DID auth with a valid challenge, and the hcp scope for API tokens', async () => {
        await expect(
            getClient().hcp.v1.entries.query({ query: 'x', purpose: PURPOSE })
        ).rejects.toMatchObject({ code: 'UNAUTHORIZED', hcp: { type: 'invalid-token' } });
        await expect(
            agent.clients.partialAuth.hcp.v1.entries.query({ query: 'x', purpose: PURPOSE })
        ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
        await expect(
            readOnlyToken.clients.fullAuth.hcp.v1.entries.query({ query: 'x', purpose: PURPOSE })
        ).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
            hcp: { type: 'invalid-token', detail: 'This operation requires hcp:read scope' },
        });
    });

    it('runs the grant lifecycle end to end for a profile-less agent DID', async () => {
        const subjectDid = subject.learnCard.id.did();
        const agentDid = agent.learnCard.id.did();
        const own = subject.clients.fullAuth.hcp.v1;
        const asAgent = agent.clients.fullAuth.hcp.v1;

        await own.entries.create(entry(subjectDid, 'Learns best with worked examples'));
        await own.entries.create(
            entry(subjectDid, 'Has a peanut allergy', {
                classification: { categories: ['health_context'] },
            })
        );

        // No grant: the agent has no profile, so it cannot act as a subject either.
        await expect(
            asAgent.entries.query({ query: 'examples', purpose: PURPOSE })
        ).rejects.toMatchObject({
            code: 'FORBIDDEN',
            hcp: {
                type: 'scope-denied',
                detail: "The request is outside the caller's grant, or the entry does not exist.",
            },
        });
        await expect(
            asAgent.grants.create({
                client: { id: agentDid, name: 'Self-granted' },
                access: [
                    {
                        actions: ['read'],
                        categories: ['education_learner_profile'],
                        purposes: [{ code: PURPOSE, description: 'Tutoring' }],
                    },
                ],
            })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });

        const grant = await own.grants.create({
            client: { id: agentDid, name: 'Tutor Agent' },
            access: [
                {
                    actions: ['read', 'write'],
                    categories: ['education_learner_profile'],
                    purposes: [{ code: PURPOSE, description: 'Tutoring' }],
                },
            ],
            canWrite: true,
        });
        expect(grant).toMatchObject({
            subject: { id: subjectDid },
            status: 'active',
            grantType: 'temporary',
            canWrite: true,
        });
        await expect(asAgent.grants.get({ grantId: grant.grantId })).resolves.toMatchObject({
            grantId: grant.grantId,
        });
        await expect(
            otherAgent.clients.fullAuth.hcp.v1.entries.query({
                grantId: grant.grantId,
                query: 'examples',
                purpose: PURPOSE,
            })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });

        const result = await asAgent.entries.query({
            grantId: grant.grantId,
            query: 'examples',
            purpose: PURPOSE,
        });
        expect(result.categoriesSearched).toEqual(['education_learner_profile']);
        expect(result.entries).toHaveLength(1);
        const [disclosure] = result.entries;
        expect(disclosure).toHaveProperty('ref');
        expect(disclosure).not.toHaveProperty('id');
        const ref = (disclosure as { ref: string }).ref;

        await expect(
            asAgent.entries.query({
                grantId: grant.grantId,
                query: 'allergy',
                purpose: PURPOSE,
                categories: ['health_context'],
            })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });

        const revised = await asAgent.entries.revise({
            grantId: grant.grantId,
            ref,
            expectedVersion: 1,
            content: { profile: GENERAL, value: 'Learns best with worked examples and diagrams' },
            reason: 'Observed in session',
            record: { provenance: { source: 'conversation' } },
        });
        expect(revised).toMatchObject({ ref, version: 2 });
        await expect(
            asAgent.entries.revise({
                grantId: grant.grantId,
                ref,
                expectedVersion: 1,
                content: { profile: GENERAL, value: 'stale' },
                reason: 'race',
                record: { provenance: { source: 'conversation' } },
            })
        ).rejects.toMatchObject({ code: 'CONFLICT', hcp: { type: 'version-conflict' } });

        await expect(
            asAgent.entries.withdraw({ grantId: grant.grantId, ref, reason: 'outdated' })
        ).resolves.toMatchObject({ ref, status: 'deleted' });
        await expect(
            asAgent.entries.withdraw({ grantId: grant.grantId, ref, reason: 'outdated' })
        ).resolves.toMatchObject({ status: 'deleted' });
        await expect(
            asAgent.entries.get({ grantId: grant.grantId, ref, purpose: PURPOSE })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });

        const exported = await own.export({ includeVersions: true });
        const learner = exported.entries.find(e =>
            e.classification.categories.includes('education_learner_profile')
        );
        expect(learner?.record).toMatchObject({ status: 'deleted', version: 2 });
        expect(exported.versions.map(v => v.record.version)).toEqual([1]);
        await expect(asAgent.export({})).rejects.toMatchObject({ code: 'FORBIDDEN' });

        await asAgent.grants.revoke({ grantId: grant.grantId });
        await expect(own.grants.revoke({ grantId: grant.grantId })).resolves.toMatchObject({
            status: 'revoked',
        });
        await expect(
            asAgent.entries.query({ grantId: grant.grantId, query: 'examples', purpose: PURPOSE })
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect(await own.grants.list()).toEqual([]);
        expect((await own.grants.list({ status: 'revoked' })).map(g => g.grantId)).toEqual([
            grant.grantId,
        ]);

        const audit = await own.audit.list({ limit: 100 });
        expect(audit.events.map(e => e.eventType).reverse()).toEqual([
            'context.created',
            'context.created',
            'grant.issued',
            READ_DENIED, // otherAgent presented the agent's grant
            'context.read',
            READ_DENIED, // health_context is outside the grant
            'context.revised',
            'context.withdrawn',
            READ_DENIED, // get of the withdrawn entry
            'context.exported',
            'grant.revoked',
            READ_DENIED, // query under the revoked grant
        ]);
        await expect(asAgent.audit.list({})).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it("shows an agent's reads and refusals to the subject in audit.list (LC-2422)", async () => {
        const subjectDid = subject.learnCard.id.did();
        const agentDid = agent.learnCard.id.did();
        const own = subject.clients.fullAuth.hcp.v1;
        const asAgent = agent.clients.fullAuth.hcp.v1;

        const created = (await own.entries.create(
            entry(subjectDid, 'Learns best with examples')
        )) as { id: string };
        const { grantId } = await own.grants.create({
            client: { id: agentDid, name: 'Demo Tutor' },
            access: [
                {
                    actions: ['read'],
                    categories: ['education_learner_profile', 'goals_and_constraints'],
                    purposes: [{ code: PURPOSE, description: 'Tutoring' }],
                },
            ],
        });

        const result = await asAgent.entries.query({
            grantId,
            query: 'examples',
            purpose: PURPOSE,
            purposeDescription: 'Plan a lesson',
        });
        const ref = (result.entries[0] as { ref: string }).ref;
        const got = await asAgent.entries.get({ grantId, ref, purpose: PURPOSE });
        await expect(
            asAgent.entries.query({
                grantId,
                query: 'x',
                purpose: 'https://purpose.example/advertising',
            })
        ).rejects.toMatchObject({ code: 'FORBIDDEN', hcp: { type: 'scope-denied' } });

        const reads = await own.audit.list({ eventTypes: ['context.read'] });
        expect(reads.events).toHaveLength(2);
        const [getRead, queryRead] = reads.events;
        expect(queryRead).toMatchObject({
            participants: {
                initiator: { role: 'context-client', id: agentDid },
                retrievalId: result.retrievalId,
            },
            categories: ['education_learner_profile'],
            purpose: PURPOSE,
            purposeDescription: 'Plan a lesson',
            grantId,
            disclosed: [{ entryId: created.id, version: 1 }],
            data: {
                maxEntries: 5,
                categoriesSearched: ['goals_and_constraints', 'education_learner_profile'],
            },
        });
        expect(getRead).toMatchObject({
            entryId: created.id,
            participants: { retrievalId: got.retrievalId },
            disclosed: [{ entryId: created.id, version: 1 }],
        });
        expect(JSON.stringify(reads)).not.toContain(ref);

        // Another DID presenting the grant: same response, logged as a stranger.
        const strangerError = await otherAgent.clients.fullAuth.hcp.v1.entries
            .query({ grantId, query: 'x', purpose: PURPOSE })
            .catch((error: { code?: string; message?: string; data?: { hcp?: unknown } }) => error);
        const ownError = await asAgent.entries
            .query({ grantId, query: 'x', purpose: 'https://purpose.example/advertising' })
            .catch((error: { code?: string; message?: string; data?: { hcp?: unknown } }) => error);
        expect(strangerError).toMatchObject({ code: 'FORBIDDEN' });
        expect({
            code: (strangerError as { data?: { code?: string } }).data?.code,
            message: (strangerError as { message?: string }).message,
            hcp: (strangerError as { data?: { hcp?: unknown } }).data?.hcp,
        }).toEqual({
            code: (ownError as { data?: { code?: string } }).data?.code,
            message: (ownError as { message?: string }).message,
            hcp: (ownError as { data?: { hcp?: unknown } }).data?.hcp,
        });

        const denials = await own.audit.list({ eventTypes: [READ_DENIED] });
        expect(denials.events).toEqual([
            expect.objectContaining({
                grantId,
                data: { operation: 'query', reason: 'outside-grant', grantStatus: 'active' },
            }),
            expect.objectContaining({
                grantId,
                participants: expect.objectContaining({
                    initiator: {
                        role: 'context-client',
                        id: otherAgent.learnCard.id.did(),
                    },
                }),
                data: { operation: 'query', reason: 'not-grant-client', grantStatus: 'active' },
            }),
            expect.objectContaining({
                grantId,
                purpose: 'https://purpose.example/advertising',
                data: { operation: 'query', reason: 'outside-grant', grantStatus: 'active' },
            }),
        ]);
    });

    it('issues grants from a ConsentFlow contract HCP section and follows its versions (LC-2421)', async () => {
        await neogma.queryRunner.run(
            'MATCH (n) WHERE n:ConsentFlowContract OR n:ConsentFlowContractVersion DETACH DELETE n'
        );
        const operator = await getUser('f'.repeat(64));
        await operator.clients.fullAuth.profile.createProfile({
            profileId: 'hcp-operator',
            displayName: 'Tutor Co',
        });
        const own = subject.clients.fullAuth.hcp.v1;
        const asAgent = agent.clients.fullAuth.hcp.v1;
        const agentDid = agent.learnCard.id.did();
        const { subject: id } = await own.entries.list({});
        await own.entries.create(entry(id.id, 'My study plan for June'));
        await own.entries.create(
            entry(id.id, 'Exam plan: pass algebra', {
                classification: { categories: ['goals_and_constraints'] },
            })
        );
        await own.entries.create(
            entry(id.id, 'Morning plan person', {
                classification: { categories: ['general_preferences'] },
            })
        );

        const hcp = {
            agents: [agentDid],
            categories: ['education_learner_profile', 'goals_and_constraints'],
            actions: ['read' as const],
            purposes: [{ code: PURPOSE, description: 'Tutoring' }],
            duration: '4h' as const,
        };
        const contractUri = await operator.clients.fullAuth.contracts.createConsentFlowContract({
            name: 'Demo Tutor',
            contract: { hcp },
        });
        const update = (next: typeof hcp | Record<string, unknown>, reason?: string) =>
            operator.clients.fullAuth.contracts.updateConsentFlowContract({
                uri: contractUri,
                changes: { contract: { hcp: next as typeof hcp } },
                ...(reason ? { reason } : {}),
            });
        const read = (grantId: string, client = asAgent) =>
            client.entries
                .query({ grantId, query: 'plan', purpose: PURPOSE })
                .then(result => result.categoriesSearched);

        const offer = await own.grants.offer({ contractUri });
        expect(offer).toMatchObject({
            version: 1,
            name: 'Demo Tutor',
            owner: { profileId: 'hcp-operator', displayName: 'Tutor Co' },
            agents: [agentDid],
            duration: '4h',
        });

        const first = await own.grants.create({
            client: { id: agentDid },
            source: { type: 'consentflow', contractUri, contractVersion: 1 },
        });
        expect(first).toMatchObject({
            client: { id: agentDid, name: 'Demo Tutor' },
            grantType: 'temporary',
            source: { type: 'consentflow', contractUri, contractVersion: 1 },
        });
        expect(await read(first.grantId)).toEqual([
            'goals_and_constraints',
            'education_learner_profile',
        ]);

        // A DID the grant was not issued to gets nothing, even with the grant id.
        await expect(read(first.grantId, otherAgent.clients.fullAuth.hcp.v1)).rejects.toMatchObject(
            { hcp: { type: 'scope-denied' } }
        );

        // relaxed: narrowing applies to the existing grant at once.
        const relaxed = await update({ ...hcp, categories: ['education_learner_profile'] });
        expect(relaxed.version).toBe(2);
        expect(await read(first.grantId)).toEqual(['education_learner_profile']);

        // Widening needs a reason, and does not reach the existing grant.
        const wider = {
            ...hcp,
            categories: [
                'education_learner_profile',
                'goals_and_constraints',
                'general_preferences',
            ],
        };
        await expect(update(wider)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        expect((await update(wider, 'Adds your preferences')).version).toBe(3);
        // The grant reaches no further than its v1 pin: goals again, never preferences.
        expect(await read(first.grantId)).toEqual([
            'goals_and_constraints',
            'education_learner_profile',
        ]);

        // Allowing the reviewed version needs that version; then the new grant replaces the old.
        await expect(
            own.grants.create({
                client: { id: agentDid },
                source: { type: 'consentflow', contractUri, contractVersion: 2 },
            })
        ).rejects.toMatchObject({ hcp: { type: 'version-conflict' } });
        const second = await own.grants.create({
            client: { id: agentDid },
            source: { type: 'consentflow', contractUri, contractVersion: 3 },
        });
        expect(await read(second.grantId)).toEqual([
            'general_preferences',
            'goals_and_constraints',
            'education_learner_profile',
        ]);
        expect((await own.grants.get({ grantId: first.grantId })).status).toBe('revoked');
        await expect(read(first.grantId)).rejects.toMatchObject({ hcp: { type: 'scope-denied' } });

        // Dropping the agent from the contract ends its access.
        // (Naming a new agent asks for more, so it needs a reason too.)
        await update({ ...wider, agents: [otherAgent.learnCard.id.did()] }, 'New tutor agent');
        await expect(read(second.grantId)).rejects.toMatchObject({ hcp: { type: 'scope-denied' } });

        // No ConsentFlow terms were created for the person.
        const terms = await neogma.queryRunner.run(
            'MATCH (t:ConsentFlowTerms)-[:CONSENTS_TO]->(c:ConsentFlowContract) RETURN count(t) AS n'
        );
        expect(Number(terms.records[0]?.get('n'))).toBe(0);
    });

    it("ties a contract grant to the person's live terms: withdrawn or expired → 401", async () => {
        await neogma.queryRunner.run(
            'MATCH (n) WHERE n:ConsentFlowContract OR n:ConsentFlowContractVersion OR n:ConsentFlowTerms DETACH DELETE n'
        );
        const operator = await getUser('f'.repeat(64));
        await operator.clients.fullAuth.profile.createProfile({
            profileId: 'hcp-operator',
            displayName: 'Tutor Co',
        });
        const own = subject.clients.fullAuth.hcp.v1;
        const agentDid = agent.learnCard.id.did();
        const contractUri = await operator.clients.fullAuth.contracts.createConsentFlowContract({
            name: 'Demo Tutor',
            contract: {
                ...minimalContract,
                hcp: {
                    agents: [agentDid],
                    categories: ['education_learner_profile', 'goals_and_constraints'],
                    actions: ['read' as const],
                    purposes: [{ code: PURPOSE, description: 'Tutoring' }],
                    duration: '4h' as const,
                },
            },
        });
        const { termsUri } = await subject.clients.fullAuth.contracts.consentToContract({
            contractUri,
            terms: minimalTerms,
        });
        const source = { type: 'consentflow' as const, contractUri, contractVersion: 1, termsUri };

        // Someone else's terms do not tie a grant.
        const stranger = await getUser('d'.repeat(64));
        await stranger.clients.fullAuth.profile.createProfile({ profileId: 'hcp-stranger' });
        const { termsUri: theirs } = await stranger.clients.fullAuth.contracts.consentToContract({
            contractUri,
            terms: minimalTerms,
        });
        await expect(
            own.grants.create({ client: { id: agentDid }, source: { ...source, termsUri: theirs } })
        ).rejects.toMatchObject({ hcp: { type: 'malformed-request' } });

        // The selection narrows the contract's access.
        const grant = await own.grants.create({
            client: { id: agentDid },
            access: [
                {
                    actions: ['read', 'write'],
                    categories: ['goals_and_constraints', 'general_preferences'],
                    purposes: [{ code: PURPOSE, description: 'Tutoring' }],
                },
            ],
            source,
        });
        expect(grant.source).toEqual(source);
        expect(grant.access.flatMap(detail => detail.categories)).toEqual([
            'goals_and_constraints',
        ]);
        expect(grant.access.flatMap(detail => detail.actions)).toEqual(['read']);

        const deps = createNeo4jHcpV1DepsFactory()();
        const tokens = {
            signer: generateLocalSigner(),
            issuerUrl: 'http://as.test',
            resourceUrl: 'http://rs.test/mcp',
        };
        const bearer = async () => {
            const { accessToken } = await mintAccessToken(tokens, {
                grantId: grant.grantId,
                clientDid: agentDid,
                oauthClientId: 'client-1',
                scope: 'hcp:goals_and_constraints:read',
            });
            return resolveBearerToGrant(deps, tokens, accessToken);
        };
        const setTermsExpiry = (expiresAt: string | null) =>
            neogma.queryRunner.run(
                'MATCH (t:ConsentFlowTerms) WHERE t.id = $id SET t.expiresAt = $expiresAt',
                { id: termsUri.split(':').pop(), expiresAt }
            );

        expect(await bearer()).toMatchObject({ ok: true });

        await setTermsExpiry(new Date(Date.now() - 1000).toISOString());
        expect(await bearer()).toEqual({ ok: false, status: 401, error: 'revoked_grant' });
        await setTermsExpiry(new Date(Date.now() + 60 * 60 * 1000).toISOString());
        expect(await bearer()).toMatchObject({ ok: true });

        await subject.clients.fullAuth.contracts.withdrawConsent({ uri: termsUri });
        expect(await bearer()).toEqual({ ok: false, status: 401, error: 'revoked_grant' });
        await expect(
            agent.clients.fullAuth.hcp.v1.entries.query({
                grantId: grant.grantId,
                query: 'plan',
                purpose: PURPOSE,
            })
        ).rejects.toMatchObject({ hcp: { type: 'scope-denied' } });
    });

    it("follows the HCP categories in the person's ConsentFlow terms (terms.hcp)", async () => {
        await neogma.queryRunner.run(
            'MATCH (n) WHERE n:ConsentFlowContract OR n:ConsentFlowContractVersion OR n:ConsentFlowTerms DETACH DELETE n'
        );
        const operator = await getUser('f'.repeat(64));
        await operator.clients.fullAuth.profile.createProfile({
            profileId: 'hcp-operator',
            displayName: 'Tutor Co',
        });
        const own = subject.clients.fullAuth.hcp.v1;
        const asAgent = agent.clients.fullAuth.hcp.v1;
        const agentDid = agent.learnCard.id.did();
        const contractUri = await operator.clients.fullAuth.contracts.createConsentFlowContract({
            name: 'Demo Tutor',
            contract: {
                ...minimalContract,
                hcp: {
                    agents: [agentDid],
                    categories: ['education_learner_profile', 'goals_and_constraints'],
                    actions: ['read' as const],
                    purposes: [{ code: PURPOSE, description: 'Tutoring' }],
                    duration: '4h' as const,
                },
            },
        });
        const read = (grantId: string) =>
            asAgent.entries
                .query({ grantId, query: 'plan', purpose: PURPOSE })
                .then(result => result.categoriesSearched);
        const termsWith = (categories?: string[]) => ({
            ...minimalTerms,
            ...(categories ? { hcp: { categories } } : {}),
        });
        const storedHcp = async (termsUri: string) => {
            const records = await subject.clients.fullAuth.contracts.getConsentedContracts();
            return records.records.find(record => record.uri === termsUri)?.terms.hcp;
        };

        // A category the contract does not offer is not valid terms.
        await expect(
            subject.clients.fullAuth.contracts.consentToContract({
                contractUri,
                terms: termsWith(['health_context']),
            })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

        const { termsUri } = await subject.clients.fullAuth.contracts.consentToContract({
            contractUri,
            terms: termsWith(['education_learner_profile']),
        });
        expect(await storedHcp(termsUri)).toEqual({ categories: ['education_learner_profile'] });

        // The grant comes from the terms: no access in the request.
        const source = { type: 'consentflow' as const, contractUri, contractVersion: 1, termsUri };
        const first = await own.grants.create({ client: { id: agentDid }, source });
        expect(first.access.flatMap(detail => detail.categories)).toEqual([
            'education_learner_profile',
        ]);
        expect(await read(first.grantId)).toEqual(['education_learner_profile']);

        // Adding a category in the terms does not widen the live grant; a new grant does.
        const update = (terms: ReturnType<typeof termsWith>) =>
            subject.clients.fullAuth.contracts.updateConsentedContractTerms({
                uri: termsUri,
                terms,
            });
        await update(termsWith(['education_learner_profile', 'goals_and_constraints']));
        expect(await storedHcp(termsUri)).toEqual({
            categories: ['education_learner_profile', 'goals_and_constraints'],
        });
        expect(await read(first.grantId)).toEqual(['education_learner_profile']);
        const second = await own.grants.create({ client: { id: agentDid }, source });
        expect(await read(second.grantId)).toEqual([
            'goals_and_constraints',
            'education_learner_profile',
        ]);
        expect((await own.grants.get({ grantId: first.grantId })).status).toBe('revoked');

        // Dropping a category narrows the live grant at once.
        await update(termsWith(['goals_and_constraints']));
        expect(await storedHcp(termsUri)).toEqual({ categories: ['goals_and_constraints'] });
        expect(await read(second.grantId)).toEqual(['goals_and_constraints']);

        // Choosing none ends its access; terms stay live.
        await update(termsWith([]));
        expect(await storedHcp(termsUri)).toEqual({ categories: [] });
        await expect(read(second.grantId)).rejects.toMatchObject({ hcp: { type: 'scope-denied' } });
        await expect(own.grants.create({ client: { id: agentDid }, source })).rejects.toMatchObject(
            {
                hcp: { type: 'malformed-request' },
            }
        );

        // Terms that say nothing about HCP leave the grant as the contract offers it.
        await update(termsWith());
        expect(await storedHcp(termsUri)).toBeUndefined();
        expect(await read(second.grantId)).toEqual([
            'goals_and_constraints',
            'education_learner_profile',
        ]);

        // Withdrawing the terms ends it.
        await subject.clients.fullAuth.contracts.withdrawConsent({ uri: termsUri });
        await expect(read(second.grantId)).rejects.toMatchObject({ hcp: { type: 'scope-denied' } });
    });

    it('rejects malformed requests at the boundary', async () => {
        const subjectDid = subject.learnCard.id.did();
        const own = subject.clients.fullAuth.hcp.v1;

        await expect(
            own.entries.create(entry(subjectDid, 'x', { classification: { categories: [] } }))
        ).rejects.toMatchObject({ code: 'BAD_REQUEST', hcp: { type: 'malformed-request' } });
        await expect(
            own.entries.create(
                entry(subjectDid, 'x', { assertion: { declarationType: 'model-inferred' } })
            )
        ).rejects.toMatchObject({
            code: 'BAD_REQUEST',
            message: 'model-inferred entries require assertion.confidence.',
            hcp: {
                type: 'malformed-request',
                detail: 'model-inferred entries require assertion.confidence.',
            },
        });
        await expect(
            own.entries.get({ entryId: 'urn:uuid:a', ref: 'b', purpose: PURPOSE })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });

    it('stores, queries and grants custom categories through the router (Draft 3 §4.5)', async () => {
        const subjectDid = subject.learnCard.id.did();
        const own = subject.clients.fullAuth.hcp.v1;
        const asAgent = agent.clients.fullAuth.hcp.v1;

        await own.entries.create(
            entry(subjectDid, 'Earned the robotics badge', {
                classification: { categories: [BADGES] },
            })
        );
        await own.entries.create(entry(subjectDid, 'Learns robotics with worked examples'));

        const mine = await own.entries.query({ query: 'robotics', purpose: PURPOSE });
        expect(mine.entries).toHaveLength(2);
        expect(mine.categoriesSearched).toContain(BADGES);

        const grant = await own.grants.create({
            client: { id: agent.learnCard.id.did(), name: 'Badge Agent' },
            access: [
                {
                    actions: ['read'],
                    categories: [BADGES],
                    purposes: [{ code: PURPOSE, description: 'Tutoring' }],
                },
            ],
        });
        expect(grant.scopes).toEqual([]);
        const read = await asAgent.entries.query({
            grantId: grant.grantId,
            query: 'robotics',
            purpose: PURPOSE,
        });
        expect(read.entries.map(e => e.content.value)).toEqual(['Earned the robotics badge']);
        await expect(
            asAgent.entries.query({
                grantId: grant.grantId,
                query: 'robotics',
                purpose: PURPOSE,
                categories: ['education_learner_profile'],
            })
        ).rejects.toMatchObject({ code: 'FORBIDDEN', hcp: { type: 'scope-denied' } });
        await expect(
            own.entries.create(
                entry(subjectDid, 'x', { classification: { categories: ['urn:learncard:x'] } })
            )
        ).rejects.toMatchObject({ code: 'BAD_REQUEST', hcp: { type: 'malformed-request' } });
    });

    describe('profile delete cascade', () => {
        const PURPOSE_GRANT = [{ code: PURPOSE, description: 'Tutoring' }];

        /** Counts HcpV1 nodes for a subject; refs are reached through the subject's grants. */
        const hcpNodes = async (subjectDid: string, grantIds: string[]) => {
            const result = await neogma.queryRunner.run(
                `UNWIND $labels AS label
                CALL (label) {
                    MATCH (n) WHERE label IN labels(n)
                      AND (n.subjectDid = $subjectDid OR n.grantId IN $grantIds)
                    RETURN count(n) AS c
                }
                RETURN label, c`,
                { labels: LABELS, subjectDid, grantIds }
            );
            return Object.fromEntries(
                result.records.map(r => [r.get('label'), Number(r.get('c'))])
            );
        };

        /** Entries with a revision, a grant the agent reads under (refs), and audit events. */
        const seed = async (user: typeof subject, value: string): Promise<string> => {
            const did = user.learnCard.id.did();
            const own = user.clients.fullAuth.hcp.v1;
            const created = await own.entries.create(entry(did, value));
            await own.entries.revise({
                entryId: (created as { id: string }).id,
                expectedVersion: 1,
                content: { profile: GENERAL, value: `${value}, revised` },
                reason: 'Updated',
                record: { provenance: { source: 'person-input' } },
            });
            const grant = await own.grants.create({
                client: { id: agent.learnCard.id.did(), name: 'Tutor Agent' },
                access: [
                    {
                        actions: ['read'],
                        categories: ['education_learner_profile'],
                        purposes: PURPOSE_GRANT,
                    },
                ],
            });
            const read = await agent.clients.fullAuth.hcp.v1.entries.query({
                grantId: grant.grantId,
                query: value.split(' ')[0]!,
                purpose: PURPOSE,
            });
            expect(read.entries).toHaveLength(1);
            return grant.grantId;
        };

        it("deletes every HcpV1 node of the profile through the real route, and no one else's", async () => {
            await otherAgent.clients.fullAuth.profile.createProfile({ profileId: 'hcp-other' });
            const profile = await getProfileByProfileId('hcp-subject');
            const mineDid = subject.learnCard.id.did();
            const theirsDid = otherAgent.learnCard.id.did();
            const mineGrant = await seed(subject, 'Worked examples help');
            const theirsGrant = await seed(otherAgent, 'Diagrams help');

            // The cascade's key is exactly the subjectDid HCP stored for this profile.
            expect(profile?.did).toBe(mineDid);
            const before = await hcpNodes(mineDid, [mineGrant]);
            expect(before).toEqual({
                HcpV1ContextEntry: 1,
                HcpV1EntryVersion: 2,
                HcpV1EntryRef: 1,
                HcpV1Grant: 1,
                // created, revised, grant.issued, and the agent's context.read
                HcpV1Event: 4,
                HcpV1CredentialLink: 0,
            });
            const theirsBefore = await hcpNodes(theirsDid, [theirsGrant]);
            expect(theirsBefore).toEqual(before);

            await expect(subject.clients.fullAuth.profile.deleteProfile()).resolves.toBe(true);

            expect(await getProfileByProfileId('hcp-subject')).toBeFalsy();
            expect(await hcpNodes(mineDid, [mineGrant])).toEqual({
                HcpV1ContextEntry: 0,
                HcpV1EntryVersion: 0,
                HcpV1EntryRef: 0,
                HcpV1Grant: 0,
                HcpV1Event: 0,
                HcpV1CredentialLink: 0,
            });
            expect(await hcpNodes(theirsDid, [theirsGrant])).toEqual(theirsBefore);
        });

        it('keeps the profile when the HCP cascade fails', async () => {
            const profile = await getProfileByProfileId('hcp-subject');
            await seed(subject, 'Worked examples help');
            const session = vi.spyOn(neogma.driver, 'session').mockImplementationOnce(() => {
                throw new Error('neo4j unavailable');
            });
            try {
                await expect(deleteProfile(profile!)).rejects.toThrow('neo4j unavailable');
            } finally {
                session.mockRestore();
            }
            expect(await getProfileByProfileId('hcp-subject')).toBeTruthy();
            const left = await subject.clients.fullAuth.hcp.v1.entries.query({
                query: 'examples',
                purpose: PURPOSE,
            });
            expect(left.entries).toHaveLength(1);
        });
    });

    it('lands a write without canWrite as a suggestion the subject accepts (LC-2423)', async () => {
        const subjectDid = subject.learnCard.id.did();
        const own = subject.clients.fullAuth.hcp.v1;
        const asAgent = agent.clients.fullAuth.hcp.v1;
        const grant = await own.grants.create({
            client: { id: agent.learnCard.id.did(), name: 'Suggesting Agent' },
            access: [
                {
                    actions: ['read', 'write'],
                    categories: ['goals_and_constraints'],
                    purposes: [{ code: PURPOSE, description: 'Tutoring' }],
                },
            ],
        });
        expect(grant.canWrite).toBe(false);

        const created = await asAgent.entries.create({
            ...entry(subjectDid, 'Pass algebra in June', {
                classification: { categories: ['goals_and_constraints'] },
            }),
            grantId: grant.grantId,
        });
        expect(created).toMatchObject({ suggested: true });
        const query = () =>
            asAgent.entries.query({ grantId: grant.grantId, query: 'algebra', purpose: PURPOSE });
        expect((await query()).entries).toEqual([]);

        const suggested = (await own.entries.list({})).entries.find(
            e => e.record.status === 'suggested'
        );
        expect(suggested?.content).toMatchObject({ value: 'Pass algebra in June' });

        await expect(
            asAgent.entries.accept({ entryId: suggested!.id, version: suggested!.record.version })
        ).rejects.toMatchObject({
            code: 'FORBIDDEN',
        });
        await expect(
            own.entries.accept({ entryId: suggested!.id, version: suggested!.record.version })
        ).resolves.toMatchObject({
            record: { status: 'active' },
        });
        expect((await query()).entries).toHaveLength(1);
        const events = await own.audit.list({});
        expect(events.events.map(e => e.eventType)).toContain(
            'https://learncard.com/hcp/v1/events/suggestion-accepted'
        );
    });

    it('documents every v1 procedure in the OpenAPI document under /hcp/v1', async () => {
        const { openApiDocument } = await import('../src/openapi');
        const paths = Object.keys(openApiDocument.paths ?? {}).filter(path =>
            path.startsWith('/hcp/v1')
        );
        expect(paths.sort()).toEqual([
            '/hcp/v1/audit',
            '/hcp/v1/contract-offer',
            '/hcp/v1/credentials/add',
            '/hcp/v1/credentials/dismiss',
            '/hcp/v1/credentials/forget',
            '/hcp/v1/credentials/lookup',
            '/hcp/v1/credentials/status',
            '/hcp/v1/entries',
            '/hcp/v1/entries/accept',
            '/hcp/v1/entries/get',
            '/hcp/v1/entries/list',
            '/hcp/v1/entries/query',
            '/hcp/v1/entries/revisions',
            '/hcp/v1/entries/withdraw',
            '/hcp/v1/export',
            '/hcp/v1/grants',
            '/hcp/v1/grants/{grantId}',
            '/hcp/v1/grants/{grantId}/duration',
            '/hcp/v1/meta',
            '/hcp/v1/oauth/approve',
            '/hcp/v1/oauth/approve-from-terms',
            '/hcp/v1/oauth/contract',
            '/hcp/v1/oauth/deny',
        ]);
    });
});

describe('HCP v1 Core errors over HTTP (Draft 3 §5.5)', () => {
    let server: FastifyInstance;

    const bearer = async (user: Awaited<ReturnType<typeof getUser>>): Promise<string> => {
        const challenge = randomUUID();
        await setValidChallengeForDid(user.learnCard.id.did(), challenge);
        const token = await user.learnCard.invoke.getDidAuthVp({ proofFormat: 'jwt', challenge });
        return `Bearer ${token}`;
    };

    /** OpenAPI: POST /api/hcp/v1/...; the error body is the tRPC error shape. */
    const rest = async (path: string, body: object, user?: Awaited<ReturnType<typeof getUser>>) => {
        const response = await server.inject({
            method: 'POST',
            url: `/api/hcp/v1${path}`,
            payload: body,
            headers: user ? { authorization: await bearer(user) } : {},
        });
        return { status: response.statusCode, body: response.json() };
    };

    /** tRPC HTTP: the error is `{ error: shape }`. */
    const trpcQuery = async (
        procedure: string,
        input: object,
        user?: Awaited<ReturnType<typeof getUser>>
    ) => {
        const response = await server.inject({
            method: 'GET',
            url: `/trpc/hcp.v1.${procedure}?input=${encodeURIComponent(JSON.stringify(input))}`,
            headers: user ? { authorization: await bearer(user) } : {},
        });
        return { status: response.statusCode, body: response.json() };
    };

    beforeAll(async () => {
        subject = await getUser('a'.repeat(64));
        agent = await getUser('b'.repeat(64));
        server = Fastify();
        await server.register(fastifyTRPCOpenApiPlugin, {
            basePath: '/api',
            router: appRouter,
            createContext,
        });
        await server.register(fastifyTRPCPlugin, {
            prefix: '/trpc',
            trpcOptions: { router: appRouter, createContext },
        });
    });

    afterAll(async () => {
        await server.close();
    });

    beforeEach(async () => {
        await resetHcp();
        await Profile.delete({ detach: true, where: {} });
        await subject.clients.fullAuth.profile.createProfile({ profileId: 'hcp-subject' });
    });

    const QUERY = { query: 'examples', purpose: PURPOSE };

    it('invalid-token: no DID auth', async () => {
        const viaRest = await rest('/entries/query', QUERY);
        expect(viaRest.status).toBe(401);
        expect(viaRest.body).toMatchObject({
            code: 'UNAUTHORIZED',
            data: {
                hcp: {
                    type: 'invalid-token',
                    detail: 'Missing, malformed, or expired authorization evidence.',
                },
            },
        });

        const viaTrpc = await trpcQuery('entries.query', QUERY);
        expect(viaTrpc.status).toBe(401);
        expect(viaTrpc.body.error.data).toMatchObject({
            code: 'UNAUTHORIZED',
            hcp: { type: 'invalid-token' },
        });
    });

    it('scope-denied: an agent without a grant', async () => {
        const viaRest = await rest('/entries/query', QUERY, agent);
        expect(viaRest.status).toBe(403);
        expect(viaRest.body).toMatchObject({
            code: 'FORBIDDEN',
            message: "The request is outside the caller's grant, or the entry does not exist.",
            data: {
                hcp: {
                    type: 'scope-denied',
                    detail: "The request is outside the caller's grant, or the entry does not exist.",
                },
            },
        });

        const viaTrpc = await trpcQuery('entries.query', QUERY, agent);
        expect(viaTrpc.status).toBe(403);
        expect(viaTrpc.body.error.data.hcp).toEqual({
            type: 'scope-denied',
            detail: "The request is outside the caller's grant, or the entry does not exist.",
        });
    });

    it('malformed-request: a service rule and a schema failure', async () => {
        const subjectDid = subject.learnCard.id.did();
        const rule = await rest(
            '/entries',
            entry(subjectDid, 'x', { assertion: { declarationType: 'model-inferred' } }),
            subject
        );
        expect(rule.status).toBe(400);
        expect(rule.body.data.hcp).toEqual({
            type: 'malformed-request',
            detail: 'model-inferred entries require assertion.confidence.',
        });

        const schema = await rest(
            '/entries',
            entry(subjectDid, 'x', { classification: { categories: ['not_a_category'] } }),
            subject
        );
        expect(schema.status).toBe(400);
        expect(schema.body).toMatchObject({
            code: 'BAD_REQUEST',
            message: 'Input validation failed',
            data: {
                hcp: {
                    type: 'malformed-request',
                    detail: expect.stringMatching(/^classification\.categories\.0: /),
                },
            },
        });
        expect(schema.body.issues).toHaveLength(1);
    });

    it('version-conflict: a stale expectedVersion', async () => {
        const subjectDid = subject.learnCard.id.did();
        const created = await rest('/entries', entry(subjectDid, 'Learns by doing'), subject);
        expect(created.status).toBe(200);
        const revise = (expectedVersion: number) => ({
            entryId: created.body.id,
            expectedVersion,
            content: { profile: GENERAL, value: 'Learns by doing and reading' },
            reason: 'Updated',
            record: { provenance: { source: 'person-input' } },
        });
        expect((await rest('/entries/revisions', revise(1), subject)).status).toBe(200);

        const stale = await rest('/entries/revisions', revise(1), subject);
        expect(stale.status).toBe(409);
        expect(stale.body).toMatchObject({
            code: 'CONFLICT',
            data: {
                hcp: {
                    type: 'version-conflict',
                    detail: "expectedVersion is not the entry's current version.",
                },
            },
        });
    });

    it('leaves other routes without data.hcp', async () => {
        const response = await server.inject({
            method: 'GET',
            url: `/trpc/profile.getProfile`,
        });
        expect(response.statusCode).toBe(401);
        expect(response.json().error.data).not.toHaveProperty('hcp');
    });
});

describe('HCP v1 credentials (LC-2419)', () => {
    const CREDENTIAL_CATEGORY = 'https://learncard.com/hcp/categories/credential';
    beforeAll(async () => {
        subject = await getUser('a'.repeat(64));
        agent = await getUser('b'.repeat(64));
    });

    beforeEach(async () => {
        await resetHcp();
        await Profile.delete({ detach: true, where: {} });
        await subject.clients.fullAuth.profile.createProfile({ profileId: 'hcp-subject' });
        await agent.clients.fullAuth.profile.createProfile({ profileId: 'hcp-issuer' });
    });

    /** A course credential the issuer signs for the subject and sends to their wallet. */
    const issue = async (subjectId = subject.learnCard.id.did(), name = 'Intro to Python') =>
        (await agent.learnCard.invoke.issueCredential({
            '@context': [
                'https://www.w3.org/ns/credentials/v2',
                'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
            ],
            id: `urn:uuid:${randomUUID()}`,
            type: ['VerifiableCredential', 'OpenBadgeCredential'],
            name,
            issuer: { id: agent.learnCard.id.did(), type: ['Profile'], name: 'Example School' },
            validFrom: '2025-03-14T00:00:00Z',
            credentialSubject: {
                id: subjectId,
                type: ['AchievementSubject'],
                achievement: {
                    id: 'https://school.example/achievements/python',
                    type: ['Achievement'],
                    achievementType: 'Course',
                    name,
                    description: 'Completed a 10-week Python course.',
                    criteria: { narrative: 'Finish every module.' },
                },
            },
        })) as unknown as Record<string, unknown>;

    /** Issued, sent to the subject and accepted: held in their wallet on the network. */
    const receive = async (subjectId = subject.learnCard.id.did(), name = 'Intro to Python') => {
        const credential = await issue(subjectId, name);
        const from = await getProfileByProfileId('hcp-issuer');
        const to = await getProfileByProfileId('hcp-subject');
        const uri = await sendCredential(
            from!,
            to!,
            credential as unknown as Parameters<typeof sendCredential>[2],
            'localhost:3000'
        );
        await acceptCredential(to!, uri, { skipNotification: true });
        return { credential, uri };
    };

    /** Issued and sent, but not accepted: pending in the holder's inbox. */
    const pending = async (subjectId = subject.learnCard.id.did(), name = 'Intro to Python') => {
        const credential = await issue(subjectId, name);
        const from = await getProfileByProfileId('hcp-issuer');
        const to = await getProfileByProfileId('hcp-subject');
        const uri = await sendCredential(
            from!,
            to!,
            credential as unknown as Parameters<typeof sendCredential>[2],
            'localhost:3000'
        );
        return { credential, uri };
    };

    /** A real credential whose stored copy is a JWE the brain cannot read. */
    const receiveEncrypted = async (
        subjectId = subject.learnCard.id.did(),
        name = 'Encrypted Python'
    ) => {
        const credential = await issue(subjectId, name);
        const jwe = {
            protected: 'eyJhbGciOiJkaXIifQ',
            iv: 'AAAAAAAA',
            ciphertext: 'BBBBBBBB',
            tag: 'CCCCCCCC',
        };
        const from = await getProfileByProfileId('hcp-issuer');
        const to = await getProfileByProfileId('hcp-subject');
        const uri = await sendCredential(
            from!,
            to!,
            jwe as unknown as Parameters<typeof sendCredential>[2],
            'localhost:3000'
        );
        await acceptCredential(to!, uri, { skipNotification: true });
        return { credential, uri };
    };

    const grantAgent = async () =>
        (
            await subject.clients.fullAuth.hcp.v1.grants.create({
                client: { id: agent.learnCard.id.did(), name: 'Tutor Agent' },
                access: [
                    {
                        actions: ['read'],
                        categories: ['education_learner_profile'],
                        purposes: [{ code: PURPOSE, description: 'Tutoring' }],
                    },
                ],
            })
        ).grantId;

    it('round-trips a held credential: lookup, add, agent read, revoke', async () => {
        const own = subject.clients.fullAuth.hcp.v1;
        const held = await receive();
        const sourceKey = credentialSourceKey(held.credential);

        const before = await own.entries.list();
        const { items } = await own.credentials.lookup({ sourceKeys: [sourceKey] });
        expect(items).toEqual([{ sourceKey, state: 'new' }]);
        expect(await own.entries.list()).toEqual(before);

        const added = await own.credentials.add(held);
        expect(added.status).toBe('added');
        await expect(own.credentials.add(held)).resolves.toEqual({
            status: 'already-added',
            entryId: added.entryId,
        });
        await expect(own.credentials.lookup({ sourceKeys: [sourceKey] })).resolves.toEqual({
            items: [{ sourceKey, state: 'added', entryId: added.entryId }],
        });

        const [listed] = (await own.entries.list()).entries;
        expect(listed).toMatchObject({
            id: added.entryId,
            evidence: [],
            assertion: { declarationType: 'person-declared' },
            record: { status: 'active', provenance: { source: 'learncard-credential' } },
        });
        expect(JSON.stringify(listed)).not.toContain(held.uri);

        const grantId = await grantAgent();
        const asAgent = agent.clients.fullAuth.hcp.v1;
        const read = await asAgent.entries.query({ grantId, query: 'python', purpose: PURPOSE });
        expect(read.entries).toHaveLength(1);
        expect(JSON.stringify(read.entries)).not.toContain(held.uri);

        // What the issuer's revoke/suspend route stores on the holder's copy: the
        // CREDENTIAL_SENT relationship keyed by the recipient's profileId.
        await mutateCredentialStatus(getUriParts(held.uri).id, 'hcp-subject', 'revocation', true);

        const after = await asAgent.entries.query({ grantId, query: 'python', purpose: PURPOSE });
        expect(after.entries).toEqual([]);
        const events = (await own.audit.list({})).events;
        expect(events.find(e => e.eventType === 'context.withdrawn')).toMatchObject({
            entryId: added.entryId,
            participants: { initiator: { role: 'hcp-provider' } },
            data: { reason: 'source credential revoked' },
        });
    });

    it('reports a suspended credential without changing its entry', async () => {
        const own = subject.clients.fullAuth.hcp.v1;
        const held = await receive();
        const { entryId } = await own.credentials.add(held);
        // What the issuer's revoke/suspend route stores on the holder's copy: the
        // CREDENTIAL_SENT relationship keyed by the recipient's profileId.
        await mutateCredentialStatus(getUriParts(held.uri).id, 'hcp-subject', 'suspension', true);
        await expect(own.credentials.status()).resolves.toEqual({
            withdrawn: [],
            suspended: [entryId],
        });
        expect((await own.entries.list()).entries[0]?.record.status).toBe('active');
    });

    it("binds to the profile's did:web, and refuses tampered or someone else's credentials", async () => {
        const own = subject.clients.fullAuth.hcp.v1;
        const profile = await subject.clients.fullAuth.profile.getProfile();
        await expect(own.credentials.add(await receive(profile!.did))).resolves.toMatchObject({
            status: 'added',
        });

        const theirs = await receive(agent.learnCard.id.did());
        await expect(own.credentials.add(theirs)).rejects.toMatchObject({
            hcp: { type: 'malformed-request' },
        });

        const genuine = await receive(undefined, 'Advanced Python');
        const tampered = { ...genuine.credential, name: 'Doctorate in Python' };
        await expect(
            own.credentials.add({ uri: genuine.uri, credential: tampered })
        ).rejects.toMatchObject({
            hcp: { type: 'malformed-request', detail: 'This credential could not be verified.' },
        });
    });

    it('withdraws the entry when the holder deletes the credential, and dismissal sticks', async () => {
        const own = subject.clients.fullAuth.hcp.v1;
        const held = await receive();
        const { entryId } = await own.credentials.add(held);
        await expect(own.credentials.forget({ uris: [held.uri] })).resolves.toEqual({
            withdrawn: [entryId],
        });
        expect((await own.entries.list()).entries).toEqual([]);

        const other = await receive(undefined, 'Data Science');
        const sourceKey = credentialSourceKey(other.credential);
        await own.credentials.dismiss({ sourceKey, uri: other.uri });
        const [again] = (await own.credentials.lookup({ sourceKeys: [sourceKey] })).items;
        expect(again?.state).toBe('dismissed');
    });

    it('ties the uri to the credential: refuses made-up uris and relabeled revoked credentials', async () => {
        const own = subject.clients.fullAuth.hcp.v1;
        const credential = await issue(undefined, 'Not in the wallet');
        await expect(
            own.credentials.add({
                uri: 'lc:network:localhost%3A3000/trpc:credential:made-up',
                credential,
            })
        ).rejects.toMatchObject({
            hcp: {
                type: 'malformed-request',
                detail: expect.stringContaining('credential-not-held'),
            },
        });

        const revoked = await receive(undefined, 'Revoked later');
        await mutateCredentialStatus(
            getUriParts(revoked.uri).id,
            'hcp-subject',
            'revocation',
            true
        );
        for (const uri of [revoked.uri, 'lc:cloud:localhost%3A3000/trpc:credential:relabeled']) {
            await expect(
                own.credentials.add({ uri, credential: revoked.credential })
            ).rejects.toMatchObject({
                hcp: { type: 'malformed-request', detail: 'This credential is revoked.' },
            });
        }
        expect((await own.entries.list()).entries).toEqual([]);

        const first = await receive(undefined, 'First');
        const second = await receive(undefined, 'Second');
        await expect(
            own.credentials.add({ uri: first.uri, credential: second.credential })
        ).resolves.toMatchObject({ status: 'added' });
        await expect(
            own.credentials.add({ uri: second.uri, credential: await issue(undefined, 'Third') })
        ).rejects.toMatchObject({
            hcp: { detail: expect.stringContaining('credential-mismatch') },
        });
    });

    it('adds an honest lc:cloud credential untracked, and forgets it by the submitted uri', async () => {
        const own = subject.clients.fullAuth.hcp.v1;
        const credential = await issue(undefined, 'Stored in LearnCloud');
        const uri = 'lc:cloud:learncard.example/trpc:credential:abc';
        const { entryId } = await own.credentials.add({ uri, credential });
        const links = await neogma.queryRunner.run(
            'MATCH (l:HcpV1CredentialLink) RETURN l.sourceUris AS source, l.forgetUri AS forget'
        );
        expect(links.records.map(r => r.toObject())).toEqual([{ source: [], forget: uri }]);
        await expect(own.credentials.status()).resolves.toEqual({ withdrawn: [], suspended: [] });
        await expect(own.credentials.forget({ uris: [uri] })).resolves.toEqual({
            withdrawn: [entryId],
        });
        expect((await own.entries.list()).entries).toEqual([]);
    });

    it('withdraws an encrypted network credential when the holder deletes it', async () => {
        const own = subject.clients.fullAuth.hcp.v1;
        const held = await receiveEncrypted();
        const { entryId } = await own.credentials.add(held);
        const links = await neogma.queryRunner.run(
            'MATCH (l:HcpV1CredentialLink) RETURN l.sourceUris AS source, l.forgetUri AS forget'
        );
        expect(links.records.map(r => r.toObject())).toEqual([{ source: [], forget: held.uri }]);
        await expect(own.credentials.forget({ uris: [held.uri] })).resolves.toEqual({
            withdrawn: [entryId],
        });
        expect((await own.entries.list()).entries).toEqual([]);
    });

    it("does not withdraw another profile's entry that shares a forget-only uri", async () => {
        const other = await getUser('c'.repeat(64));
        await other.clients.fullAuth.profile.createProfile({ profileId: 'hcp-other' });
        const uri = 'lc:cloud:learncard.example/trpc:credential:shared';
        const { entryId: mineId } = await subject.clients.fullAuth.hcp.v1.credentials.add({
            uri,
            credential: await issue(subject.learnCard.id.did(), 'Mine'),
        });
        const { entryId: theirsId } = await other.clients.fullAuth.hcp.v1.credentials.add({
            uri,
            credential: await issue(other.learnCard.id.did(), 'Theirs'),
        });
        await expect(
            subject.clients.fullAuth.hcp.v1.credentials.forget({ uris: [uri] })
        ).resolves.toEqual({ withdrawn: [mineId] });
        expect((await other.clients.fullAuth.hcp.v1.entries.list()).entries.map(e => e.id)).toEqual(
            [theirsId]
        );
    });

    it('refuses a revoked pending credential relabeled as lc:cloud', async () => {
        const own = subject.clients.fullAuth.hcp.v1;
        const held = await pending(undefined, 'Pending revoked');
        await mutateCredentialStatus(getUriParts(held.uri).id, 'hcp-subject', 'revocation', true);
        await expect(
            own.credentials.add({
                uri: 'lc:cloud:learncard.example/trpc:credential:relabeled',
                credential: held.credential,
            })
        ).rejects.toMatchObject({
            hcp: { type: 'malformed-request', detail: 'This credential is revoked.' },
        });
        expect((await own.entries.list()).entries).toEqual([]);
    });

    it('declares the credential category in discovery, and the delete cascade removes links', async () => {
        const meta = await getClient().hcp.v1.meta();
        expect(meta.supported_categories).toContainEqual(
            expect.objectContaining({ id: CREDENTIAL_CATEGORY, sensitivity: 'high' })
        );

        const held = await receive();
        await subject.clients.fullAuth.hcp.v1.credentials.add(held);
        await deleteProfile((await getProfileByProfileId('hcp-subject'))!);
        const links = await neogma.queryRunner.run(
            'MATCH (n:HcpV1CredentialLink) RETURN count(n) AS n'
        );
        expect(Number(links.records[0]!.get('n'))).toBe(0);
    });
});

describe('HCP v1 OAuth consent (hcp.v1.oauth.approve)', () => {
    const ISSUER = 'http://127.0.0.1:18799';
    const SECRET = 'integration-test-hcp-oauth-secret-32b!';
    // The brain derives its dev signer from HCP_OAUTH_TOKEN_SECRET; the AS here does too.
    const CONFIG = { issuerUrl: ISSUER, signer: localSignerFromSecret(SECRET) };
    const CLIENT_DID = 'did:web:127.0.0.1%3A18799:hcp:oauth-clients:hcp_oauth_0011223344556677';

    const ticket = (overrides: Partial<Parameters<typeof signOAuthRequestTicket>[1]> = {}) =>
        signOAuthRequestTicket(CONFIG, {
            requestId: randomUUID(),
            clientId: 'hcp_oauth_0011223344556677',
            clientName: 'Claude Code',
            clientDid: CLIENT_DID,
            scope: 'hcp:general_preferences:read hcp:health_context:read',
            clientKind: 'registered',
            clientIdHost: null,
            redirectHost: '127.0.0.1',
            localhostOnly: true,
            resource: ISSUER,
            ...overrides,
        });

    beforeAll(async () => {
        subject = await getUser('a'.repeat(64));
        agent = await getUser('b'.repeat(64));
    });

    const ORIGINAL = {
        HCP_OAUTH_ISSUER_URL: environment.HCP_OAUTH_ISSUER_URL,
        HCP_OAUTH_TOKEN_SECRET: environment.HCP_OAUTH_TOKEN_SECRET,
    };

    beforeEach(async () => {
        Object.assign(environment, {
            HCP_OAUTH_ISSUER_URL: ISSUER,
            HCP_OAUTH_TOKEN_SECRET: SECRET,
        });
        await resetHcp();
        await Profile.delete({ detach: true, where: {} });
        await subject.clients.fullAuth.profile.createProfile({ profileId: 'hcp-subject' });
    });

    afterEach(() => {
        Object.assign(environment, ORIGINAL);
    });

    it('requires DID auth with a valid challenge', async () => {
        const input = { ticket: await ticket() };
        await expect(getClient().hcp.v1.oauth.approve(input)).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
            hcp: { type: 'invalid-token' },
        });
        await expect(subject.clients.partialAuth.hcp.v1.oauth.approve(input)).rejects.toMatchObject(
            { code: 'UNAUTHORIZED' }
        );
        expect(await subject.clients.fullAuth.hcp.v1.grants.list()).toEqual([]);
    });

    it('issues a grant from the authenticated subject to the ticket client and signs the assertion', async () => {
        const subjectDid = subject.learnCard.id.did();
        const result = await subject.clients.fullAuth.hcp.v1.oauth.approve({
            ticket: await ticket(),
        });

        const completeUrl = new URL(result.completeUrl);
        expect(`${completeUrl.origin}${completeUrl.pathname}`).toBe(
            `${ISSUER}/oauth/consent/complete`
        );
        const verified = await verifyConsentAssertion(
            CONFIG,
            completeUrl.searchParams.get('assertion')!
        );
        expect(verified).toMatchObject({
            ok: true,
            claims: { grantId: result.grantId, subjectDid },
        });

        const grants = await subject.clients.fullAuth.hcp.v1.grants.list();
        expect(grants).toHaveLength(1);
        expect(grants[0]).toMatchObject({
            grantId: result.grantId,
            subject: { id: subjectDid },
            client: { id: CLIENT_DID, name: 'Claude Code' },
            scopes: ['hcp:general_preferences:read', 'hcp:health_context:read'],
            grantType: 'temporary',
            canWrite: false,
            status: 'active',
        });
        const audit = await subject.clients.fullAuth.hcp.v1.audit.list({ grantId: result.grantId });
        expect(audit.events.map(e => e.eventType)).toEqual(['grant.issued']);

        // Same client and scopes again: approving only adds a grant. Superseding the
        // earlier one is the AS's job after a successful token exchange (consent.test.ts),
        // so a replayed or failed approval can never revoke the working grant.
        const again = await subject.clients.fullAuth.hcp.v1.oauth.approve({
            ticket: await ticket(),
        });
        expect(again.grantId).not.toBe(result.grantId);
        const after = await subject.clients.fullAuth.hcp.v1.grants.list();
        expect(after.map(g => g.grantId).sort()).toEqual([again.grantId, result.grantId].sort());
        expect(await subject.clients.fullAuth.hcp.v1.grants.list({ status: 'revoked' })).toEqual(
            []
        );
        const firstAudit = await subject.clients.fullAuth.hcp.v1.audit.list({
            grantId: result.grantId,
        });
        expect(firstAudit.events.map(e => e.eventType)).toEqual(['grant.issued']);
    });

    it('re-login near expiry gets a full default term (4h), persisted in Neo4j', async () => {
        const HOUR = 4 * 60 * 60 * 1000; // OAUTH_DEFAULT_GRANT_DURATION
        const realNow = Date.now();
        const first = await subject.clients.fullAuth.hcp.v1.oauth.approve({
            ticket: await ticket(),
        });
        // 3h55m later (the brain's clock). The ticket below is signed at that time.
        vi.useFakeTimers({ now: realNow + HOUR - 5 * 60 * 1000, toFake: ['Date'] });
        try {
            const [old] = await subject.clients.fullAuth.hcp.v1.grants.list();
            expect(new Date(old!.expiresAt!).getTime() - Date.now()).toBeLessThanOrEqual(
                5 * 60 * 1000 + 5000
            );
            const second = await subject.clients.fullAuth.hcp.v1.oauth.approve({
                ticket: await ticket(),
            });
            const grants = (await subject.clients.fullAuth.hcp.v1.grants.list()).filter(
                g => g.grantId === second.grantId
            );
            expect(grants).toHaveLength(1);
            const remaining = new Date(grants[0]!.expiresAt!).getTime() - Date.now();
            expect(remaining).toBeGreaterThan(HOUR - 5000);
            expect(remaining).toBeLessThanOrEqual(HOUR);
            // Approving revokes nothing; the AS supersedes the first grant at token exchange.
            const firstNow = await subject.clients.fullAuth.hcp.v1.grants.get({
                grantId: first.grantId,
            });
            expect(firstNow.status).toBe('active');
        } finally {
            vi.useRealTimers();
        }
    });

    it('overlapping supersedes from two instances converge on the newest grant, once each', async () => {
        const realNow = Date.now();
        const approveAt = async (offsetMs: number) => {
            vi.useFakeTimers({ now: realNow + offsetMs, toFake: ['Date'] });
            try {
                return (
                    await subject.clients.fullAuth.hcp.v1.oauth.approve({ ticket: await ticket() })
                ).grantId;
            } finally {
                vi.useRealTimers();
            }
        };
        const base = await approveAt(0);
        const a = await approveAt(1000);
        const b = await approveAt(2000);

        // Two brain instances (separate deps, same Neo4j), both exchanging at once.
        const one = createNeo4jHcpV1DepsFactory()();
        const two = createNeo4jHcpV1DepsFactory()();
        const grantOf = async (grantId: string) => (await one.store.getGrant(grantId))!;
        const subjectDid = subject.learnCard.id.did();
        const [byA, byB, byBAgain] = await Promise.all([
            supersedeEarlierOAuthGrants(one, await grantOf(a), subjectDid),
            supersedeEarlierOAuthGrants(two, await grantOf(b), subjectDid),
            supersedeEarlierOAuthGrants(one, await grantOf(b), subjectDid),
        ]);

        expect((await grantOf(b)).status).toBe('active');
        expect((await grantOf(a)).status).toBe('revoked');
        expect((await grantOf(base)).status).toBe('revoked');
        // Every older grant was revoked by exactly one call.
        expect([...byA, ...byB, ...byBAgain].sort()).toEqual([a, base].sort());
        for (const grantId of [a, base]) {
            const audit = await subject.clients.fullAuth.hcp.v1.audit.list({ grantId });
            expect(audit.events.filter(e => e.eventType === 'grant.revoked')).toHaveLength(1);
        }
    });

    it("Don't allow issues nothing and returns the AS URL with a signed denial", async () => {
        const subjectDid = subject.learnCard.id.did();
        const result = await subject.clients.fullAuth.hcp.v1.oauth.deny({
            ticket: await ticket(),
        });
        const completeUrl = new URL(result.completeUrl);
        expect(`${completeUrl.origin}${completeUrl.pathname}`).toBe(
            `${ISSUER}/oauth/consent/complete`
        );
        expect(
            await verifyConsentAssertion(CONFIG, completeUrl.searchParams.get('assertion')!)
        ).toMatchObject({ ok: true, claims: { subjectDid, denied: true } });
        expect(await subject.clients.fullAuth.hcp.v1.grants.list()).toEqual([]);

        await expect(
            getClient().hcp.v1.oauth.deny({ ticket: await ticket() })
        ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
        await expect(
            subject.clients.fullAuth.hcp.v1.oauth.deny({ ticket: 'not-a-jwt' })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST', hcp: { type: 'malformed-request' } });
    });

    it('refuses a profile-less caller, and bad, expired or wrong-typ tickets', async () => {
        await expect(
            agent.clients.fullAuth.hcp.v1.oauth.approve({ ticket: await ticket() })
        ).rejects.toMatchObject({ hcp: { type: 'scope-denied' } });

        const now = Math.floor(Date.now() / 1000);
        const claims = {
            typ: 'hcp-oauth-request',
            request_id: randomUUID(),
            client_id: 'hcp_oauth_0011223344556677',
            client_name: 'Claude Code',
            client_did: CLIENT_DID,
            scope: 'hcp:general_preferences:read',
            iss: ISSUER,
            aud: OAUTH_REQUEST_AUDIENCE,
        };
        const sign = (payload: Record<string, unknown>, signer = CONFIG.signer) =>
            signer.signJwt(payload, 'JWT');
        const bad = [
            await sign({ ...claims, iat: now - 1200, exp: now - 600 }),
            await sign({ ...claims, typ: 'hcp-consent', exp: now + 60 }),
            await sign({ ...claims, exp: now + 60 }, generateLocalSigner()),
            await sign({ ...claims, iss: 'https://auth.unknown.test', exp: now + 60 }),
            await ticket({ scope: 'hcp:not_a_category:read' }),
            'not-a-jwt',
        ];
        for (const candidate of bad) {
            await expect(
                subject.clients.fullAuth.hcp.v1.oauth.approve({ ticket: candidate })
            ).rejects.toMatchObject({ code: 'BAD_REQUEST', hcp: { type: 'malformed-request' } });
        }
        expect(await subject.clients.fullAuth.hcp.v1.grants.list()).toEqual([]);
    });

    it('grant length: 4h by default, 1h/4h/24h on request, ongoing only with its own confirmation', async () => {
        const HOUR = 60 * 60 * 1000;
        const lengthOf = async (grantId: string) => {
            const grant = await subject.clients.fullAuth.hcp.v1.grants.get({ grantId });
            return grant.expiresAt ? new Date(grant.expiresAt).getTime() - Date.now() : null;
        };
        const byDefault = await subject.clients.fullAuth.hcp.v1.oauth.approve({
            ticket: await ticket(),
        });
        expect(await lengthOf(byDefault.grantId)).toBeGreaterThan(4 * HOUR - 10_000);
        expect(await lengthOf(byDefault.grantId)).toBeLessThanOrEqual(4 * HOUR);

        for (const [duration, hours] of [
            ['1h', 1],
            ['24h', 24],
        ] as const) {
            const approved = await subject.clients.fullAuth.hcp.v1.oauth.approve({
                ticket: await ticket(),
                duration,
            });
            expect(await lengthOf(approved.grantId)).toBeGreaterThan(hours * HOUR - 10_000);
            expect(await lengthOf(approved.grantId)).toBeLessThanOrEqual(hours * HOUR);
        }

        await expect(
            subject.clients.fullAuth.hcp.v1.oauth.approve({
                ticket: await ticket(),
                duration: 'ongoing',
            })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST', hcp: { type: 'malformed-request' } });
        await expect(
            subject.clients.fullAuth.hcp.v1.oauth.approve({
                ticket: await ticket(),
                duration: '48h' as '24h',
            })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

        const ongoing = await subject.clients.fullAuth.hcp.v1.oauth.approve({
            ticket: await ticket(),
            duration: 'ongoing',
            confirmOngoing: true,
        });
        const grant = await subject.clients.fullAuth.hcp.v1.grants.get({
            grantId: ongoing.grantId,
        });
        expect(grant).toMatchObject({ grantType: 'persistent', expiresAt: null });
    });

    it('says so when this brain has no HCP OAuth AS configured', async () => {
        Object.assign(environment, { HCP_OAUTH_ISSUER_URL: undefined });
        await expect(
            subject.clients.fullAuth.hcp.v1.oauth.approve({ ticket: await ticket() })
        ).rejects.toMatchObject({
            code: 'PRECONDITION_FAILED',
            message: expect.stringContaining('HCP_OAUTH_TENANTS'),
        });
    });
});

describe('HCP v1 OAuth sign-in through ConsentFlow (LC-2461)', () => {
    const ISSUER = 'http://127.0.0.1:18799';
    const SECRET = 'integration-test-hcp-oauth-secret-32b!';
    const CONFIG = { issuerUrl: ISSUER, signer: localSignerFromSecret(SECRET) };
    const CLIENT_ID = 'https://claude.example/oauth/mcp-client.json';
    const CLIENT_DID =
        'did:web:127.0.0.1%3A18799:hcp:oauth-clients:https%3A%2F%2Fclaude.example%2Foauth%2Fmcp-client.json';
    const ORIGINAL = {
        HCP_OAUTH_ISSUER_URL: environment.HCP_OAUTH_ISSUER_URL,
        HCP_OAUTH_TOKEN_SECRET: environment.HCP_OAUTH_TOKEN_SECRET,
    };

    const ticket = (overrides: Partial<Parameters<typeof signOAuthRequestTicket>[1]> = {}) =>
        signOAuthRequestTicket(CONFIG, {
            requestId: randomUUID(),
            clientId: CLIENT_ID,
            clientName: 'Totally Claude',
            clientDid: CLIENT_DID,
            scope: 'hcp:general_preferences:read hcp:health_context:read',
            clientKind: 'cimd',
            clientIdHost: 'claude.example',
            redirectHost: '127.0.0.1',
            localhostOnly: true,
            resource: ISSUER,
            ...overrides,
        });

    const consent = async (contractUri: string, categories: string[]) =>
        subject.clients.fullAuth.contracts.consentToContract({
            contractUri,
            terms: {
                read: {
                    personal: {},
                    credentials: { shareAll: false, sharing: false, categories: {} },
                },
                write: { personal: {}, credentials: { categories: {} } },
                hcp: { categories },
            },
        });

    const allowFromTerms = async (contractUri: string, termsUri: string) => {
        const own = subject.clients.fullAuth.hcp.v1;
        const offer = await own.grants.offer({ contractUri });
        expect(offer.agents).toEqual([CLIENT_DID]);
        return own.grants.create({
            client: { id: CLIENT_DID },
            source: { type: 'consentflow', contractUri, contractVersion: offer.version, termsUri },
        });
    };

    beforeAll(async () => {
        subject = await getUser('a'.repeat(64));
    });

    beforeEach(async () => {
        Object.assign(environment, {
            HCP_OAUTH_ISSUER_URL: ISSUER,
            HCP_OAUTH_TOKEN_SECRET: SECRET,
        });
        await resetHcp();
        await neogma.queryRunner.run(
            'MATCH (n) WHERE n:ConsentFlowContract OR n:ConsentFlowContractVersion OR n:ConsentFlowTerms DETACH DELETE n'
        );
        await Profile.delete({ detach: true, where: {} });
        await subject.clients.fullAuth.profile.createProfile({ profileId: 'hcp-subject' });
    });

    afterEach(() => {
        Object.assign(environment, ORIGINAL);
    });

    it('names one contract per client and categories, owned by a keyless service profile', async () => {
        const own = subject.clients.fullAuth.hcp.v1.oauth;
        const first = await own.contract({ ticket: await ticket() });
        expect(first.clientDid).toBe(CLIENT_DID);

        // Same client again (and two at once): the same contract, created once.
        const again = await Promise.all([
            own.contract({ ticket: await ticket() }),
            own.contract({ ticket: await ticket() }),
        ]);
        expect(again.map(r => r.contractUri)).toEqual([first.contractUri, first.contractUri]);
        const count = await neogma.queryRunner.run(
            'MATCH (c:ConsentFlowContract) RETURN count(c) AS n'
        );
        expect(Number(count.records[0]?.get('n'))).toBe(1);

        const details = await subject.clients.fullAuth.contracts.getConsentFlowContract({
            uri: first.contractUri,
        });
        expect(details).toMatchObject({
            name: 'claude.example',
            owner: { displayName: 'claude.example', isServiceProfile: true },
            contract: {
                hcp: {
                    agents: [CLIENT_DID],
                    categories: ['general_preferences', 'health_context'],
                    actions: ['read'],
                    duration: 'ongoing',
                },
            },
        });

        // The owner stands for the client: its DID is the client's keyless one, and nobody
        // can take its profile id.
        const owner = await getProfileByProfileId(details.owner.profileId);
        expect(owner?.did).toBe(CLIENT_DID);
        expect(details.owner.profileId).toMatch(/^hcp-oauth-[0-9a-f]{24}$/);
        const squatter = await getUser('c'.repeat(64));
        await expect(
            squatter.clients.fullAuth.profile.createProfile({
                profileId: 'hcp-oauth-0123456789abcdef01234567',
            })
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

        // Another client, or other categories: another contract.
        const other = await own.contract({
            ticket: await ticket({ clientDid: `${CLIENT_DID}x`, clientId: `${CLIENT_ID}x` }),
        });
        const fewer = await own.contract({
            ticket: await ticket({ scope: 'hcp:general_preferences:read' }),
        });
        expect(new Set([first.contractUri, other.contractUri, fewer.contractUri]).size).toBe(3);

        await expect(
            getClient().hcp.v1.oauth.contract({ ticket: await ticket() })
        ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
        await expect(own.contract({ ticket: 'not-a-jwt' })).rejects.toMatchObject({
            code: 'BAD_REQUEST',
        });
    });

    it("carries a registered client's self-asserted name marked as unverified, not a CIMD client's", async () => {
        const own = subject.clients.fullAuth.hcp.v1.oauth;
        const nameOf = async (contractUri: string) =>
            (await subject.clients.fullAuth.contracts.getConsentFlowContract({ uri: contractUri }))
                .name;
        const dcr = await own.contract({
            ticket: await ticket({
                clientDid: `${CLIENT_DID}-dcr`,
                clientId: 'hcp_oauth_dcr',
                clientKind: 'registered',
                clientIdHost: null,
            }),
        });
        expect(await nameOf(dcr.contractUri)).toBe('Totally Claude (unverified)');
        const cimd = await own.contract({ ticket: await ticket() });
        expect(await nameOf(cimd.contractUri)).toBe('claude.example');
    });

    it('creates one owner and one contract when the first sign-ins of a new client race', async () => {
        const own = subject.clients.fullAuth.hcp.v1.oauth;
        // From a clean graph: nothing exists yet for any of these clients.
        for (const n of [1, 2, 3]) {
            const clientDid = `${CLIENT_DID}-race${n}`;
            const racers = await Promise.all(
                Array.from({ length: 8 }, async () =>
                    own.contract({
                        ticket: await ticket({ clientDid, clientId: `${CLIENT_ID}-race${n}` }),
                    })
                )
            );
            expect(new Set(racers.map(r => r.contractUri)).size).toBe(1);
        }
        const owners = await neogma.queryRunner.run(
            "MATCH (p:Profile) WHERE p.profileId STARTS WITH 'hcp-oauth-' RETURN count(p) AS n"
        );
        expect(Number(owners.records[0]?.get('n'))).toBe(3);
        const contractsMade = await neogma.queryRunner.run(
            'MATCH (c:ConsentFlowContract) RETURN count(c) AS n'
        );
        expect(Number(contractsMade.records[0]?.get('n'))).toBe(3);
    });

    it("keeps the host's token working when a grant is issued again after a category is switched back on", async () => {
        const own = subject.clients.fullAuth.hcp.v1;
        const { contractUri } = await own.oauth.contract({ ticket: await ticket() });
        const { termsUri } = await consent(contractUri, ['general_preferences']);
        const first = await allowFromTerms(contractUri, termsUri);

        const deps = createNeo4jHcpV1DepsFactory()();
        const tokens = {
            signer: generateLocalSigner(),
            issuerUrl: ISSUER,
            resourceUrl: `${ISSUER}/mcp`,
        };
        const { accessToken } = await mintAccessToken(tokens, {
            grantId: first.grantId,
            clientDid: CLIENT_DID,
            oauthClientId: CLIENT_ID,
            scope: 'hcp:general_preferences:read hcp:health_context:read',
        });
        const bearer = () => resolveBearerToGrant(deps, tokens, accessToken);
        expect(await bearer()).toMatchObject({ ok: true });

        // The person widens their terms; a grant issued from them must not revoke the one
        // the token is bound to (the app no longer issues it, but nothing here may cut the
        // host off if it does).
        await subject.clients.fullAuth.contracts.updateConsentedContractTerms({
            uri: termsUri,
            terms: {
                read: {
                    personal: {},
                    credentials: { shareAll: false, sharing: false, categories: {} },
                },
                write: { personal: {}, credentials: { categories: {} } },
                hcp: { categories: ['general_preferences', 'health_context'] },
            },
            expiresAt: '',
            oneTime: false,
        });
        const widened = await allowFromTerms(contractUri, termsUri);
        expect(widened.grantId).not.toBe(first.grantId);
        expect(await own.grants.get({ grantId: first.grantId })).toMatchObject({
            status: 'active',
        });
        expect(await bearer()).toMatchObject({ ok: true });
    });

    it('signs the sign-in for the grant issued from the terms, and nothing without one', async () => {
        const signIn = await ticket();
        const own = subject.clients.fullAuth.hcp.v1;
        const { contractUri } = await own.oauth.contract({ ticket: signIn });

        // No terms, no grant: nothing to sign.
        await expect(own.oauth.approveFromTerms({ ticket: signIn })).rejects.toMatchObject({
            code: 'BAD_REQUEST',
        });

        // The person turned one category off.
        const { termsUri } = await consent(contractUri, ['general_preferences']);
        const grant = await allowFromTerms(contractUri, termsUri);
        const result = await own.oauth.approveFromTerms({ ticket: signIn });
        expect(result.grantId).toBe(grant.grantId);

        const completeUrl = new URL(result.completeUrl);
        expect(`${completeUrl.origin}${completeUrl.pathname}`).toBe(
            `${ISSUER}/oauth/consent/complete`
        );
        expect(
            await verifyConsentAssertion(CONFIG, completeUrl.searchParams.get('assertion')!)
        ).toMatchObject({
            ok: true,
            claims: { grantId: grant.grantId, subjectDid: subject.learnCard.id.did() },
        });

        const stored = await own.grants.get({ grantId: grant.grantId });
        expect(stored).toMatchObject({
            client: { id: CLIENT_DID },
            source: { type: 'consentflow', contractUri, termsUri },
            grantType: 'temporary',
            status: 'active',
        });

        // The terms are the source of truth: a token for this grant reads only what they allow.
        const deps = createNeo4jHcpV1DepsFactory()();
        const tokens = {
            signer: generateLocalSigner(),
            issuerUrl: ISSUER,
            resourceUrl: `${ISSUER}/mcp`,
        };
        const bearer = async () => {
            const { accessToken } = await mintAccessToken(tokens, {
                grantId: grant.grantId,
                clientDid: CLIENT_DID,
                oauthClientId: CLIENT_ID,
                scope: 'hcp:general_preferences:read hcp:health_context:read',
            });
            return resolveBearerToGrant(deps, tokens, accessToken);
        };
        const live = await bearer();
        expect(live).toMatchObject({ ok: true });
        if (live.ok) expect(live.auth.scopes).toEqual(['hcp:general_preferences:read']);

        // Privacy & data saves edited terms with a blank expiresAt ("no expiry"): the
        // host keeps what is still allowed instead of being cut off.
        await subject.clients.fullAuth.contracts.updateConsentedContractTerms({
            uri: termsUri,
            terms: {
                read: {
                    personal: {},
                    credentials: { shareAll: false, sharing: false, categories: {} },
                },
                write: { personal: {}, credentials: { categories: {} } },
                hcp: { categories: ['general_preferences'] },
            },
            expiresAt: '',
            oneTime: false,
        });
        const edited = await bearer();
        expect(edited).toMatchObject({ ok: true });
        if (edited.ok) expect(edited.auth.scopes).toEqual(['hcp:general_preferences:read']);

        // Withdrawn terms: the grant no longer signs a sign-in.
        await subject.clients.fullAuth.contracts.withdrawConsent({ uri: termsUri });
        expect(await bearer()).toEqual({ ok: false, status: 401, error: 'revoked_grant' });
        await expect(own.oauth.approveFromTerms({ ticket: await ticket() })).rejects.toMatchObject({
            code: 'BAD_REQUEST',
        });
    });
});
