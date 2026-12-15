/**
 * LC-2461: MCP OAuth login through ConsentFlow. authorize -> app ticket -> the brain
 * names the client's ConsentFlow contract -> the person's terms (with their category
 * choice) -> grant from the terms (what allowHcpFromTerms does) -> approveFromTerms ->
 * consent assertion -> complete -> code + PKCE -> token. The token follows the terms:
 * narrowing them narrows it, withdrawing them stops it and its refresh.
 */
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CreateGrantInputSchema, QueryInputSchema } from '../v1/schemas';
import type { HcpTerms } from '../v1/service/deps';
import { createGrant } from '../v1/service/grants';
import { contractAccess } from '../v1/service/contracts';
import { createEntry, ownPendingSuggestion, queryEntries } from '../v1/service/entries';
import {
    OAUTH_CONTRACT_DURATION,
    OAUTH_GRANT_PURPOSE_CODE,
    approveOAuthFromTerms,
    approveOAuthRequest,
    oauthClientContract,
    prepareOAuthConsent,
    type OAuthClientContract,
    type OAuthConsentConfig,
} from '../v1/service/oauth-consent';
import { SUBJECT_DID, entryInput, makeHarness, subject } from '../v1/service/test-harness';
import { createHcpOAuthApp } from './app';
import { deriveOAuthClientDid } from './client-did';
import { createCodeChallenge, createCodeVerifier } from './pkce';
import { resolveBearerToGrant } from './rs';
import { withTokenScopedGrant } from '../mcp/auth-bridge';
import { generateLocalSigner } from './signer';
import type { TokenSignerConfig } from './tokens';

const SIGNER = generateLocalSigner();
const APP_URL = 'http://app.test';
const REDIRECT = 'http://127.0.0.1/cb';
const SCOPE =
    'hcp:general_preferences:read hcp:health_context:read hcp:education_learner_profile:read';
const SCOPES_SORTED = SCOPE.split(' ').sort().join(' ');
const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();

const freePort = async (): Promise<number> => {
    const probe = createServer();
    await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
    const address = probe.address();
    if (!address || typeof address === 'string') throw new Error('expected TCP port');
    await new Promise<void>(resolve => probe.close(() => resolve()));
    return address.port;
};

describe('oauthClientContract (LC-2461)', () => {
    const ticket = {
        clientDid: 'did:web:auth.example:hcp:oauth-clients:abc',
        clientName: 'Claude Code',
        clientIdHost: 'claude.ai' as string | null,
        scope: SCOPE,
    };

    it("offers read of the requested categories to the client's DID, for up to until they stop sharing", () => {
        const contract = oauthClientContract(ticket)!;
        expect(contract.hcp).toEqual({
            agents: [ticket.clientDid],
            categories: ['general_preferences', 'health_context', 'education_learner_profile'],
            actions: ['read'],
            purposes: [
                { code: OAUTH_GRANT_PURPOSE_CODE, description: 'Use your info in claude.ai' },
            ],
            duration: OAUTH_CONTRACT_DURATION,
        });
        // LC-2462: the longest the person may pick; the grant lasts what they pick.
        expect(OAUTH_CONTRACT_DURATION).toBe('ongoing');
        // The verified CIMD host names it, not the self-asserted client_name.
        expect(contract.name).toBe('claude.ai');
        expect(oauthClientContract({ ...ticket, clientIdHost: null })!.name).toBe(
            'Claude Code (unverified)'
        );
    });

    it("marks a registered (DCR) client's self-asserted name as unverified, and only that one", () => {
        const dcr = oauthClientContract({ ...ticket, clientIdHost: null })!;
        expect(dcr.name).toBe('Claude Code (unverified)');
        expect(dcr.owner.displayName).toBe('Claude Code (unverified)');
        expect(dcr.description).toBe('Use your info in Claude Code (unverified)');
        // A long name still ends with the marker, within the contract name's limit.
        const long = oauthClientContract({
            ...ticket,
            clientIdHost: null,
            clientName: 'x'.repeat(300),
        })!;
        expect(long.name).toHaveLength(200);
        expect(long.name.endsWith(' (unverified)')).toBe(true);
        // A CIMD client is named by its verified host, unmarked.
        const cimd = oauthClientContract(ticket)!;
        expect(cimd.name).toBe('claude.ai');
        expect(cimd.name).not.toContain('unverified');
    });

    it('is one contract per client and set of categories, owned by one profile per client', () => {
        const a = oauthClientContract(ticket)!;
        expect(oauthClientContract({ ...ticket, clientName: 'renamed' })!.contractId).toBe(
            a.contractId
        );
        // Scope order does not matter.
        expect(
            oauthClientContract({
                ...ticket,
                scope: 'hcp:education_learner_profile:read hcp:health_context:read hcp:general_preferences:read',
            })!.contractId
        ).toBe(a.contractId);
        // Asking to write a category is a different request from asking to read it.
        expect(
            oauthClientContract({ ...ticket, scope: SCOPE.replace(/:read/g, ':write') })!.contractId
        ).not.toBe(a.contractId);
        const fewer = oauthClientContract({ ...ticket, scope: 'hcp:general_preferences:read' })!;
        expect(fewer.contractId).not.toBe(a.contractId);
        expect(fewer.owner.profileId).toBe(a.owner.profileId);
        const other = oauthClientContract({ ...ticket, clientDid: `${ticket.clientDid}x` })!;
        expect(other.contractId).not.toBe(a.contractId);
        expect(other.owner.profileId).not.toBe(a.owner.profileId);
        expect(a.contractId).toMatch(/^hcp-oauth-[0-9a-f]{32}$/);
    });

    it('is null when no scope names a registered category', () => {
        expect(oauthClientContract({ ...ticket, scope: 'openid offline_access' })).toBeNull();
    });
});

describe('HCP OAuth login through ConsentFlow (LC-2461)', () => {
    const harness = makeHarness();
    let server: Server;
    let baseUrl = '';
    let config: OAuthConsentConfig;
    let tokens: TokenSignerConfig;
    const ensured: OAuthClientContract[] = [];

    const uriFor = (id: string) => `lc:network:brain.test/trpc:contract:${id}`;
    const ensure = async (spec: OAuthClientContract) => {
        ensured.push(spec);
        const uri = uriFor(spec.contractId);
        harness.contracts.set(uri, {
            uri,
            version: 1,
            name: spec.name,
            owner: spec.owner,
            status: 'active',
            expiresAt: null,
            hcp: spec.hcp,
        });
        return uri;
    };

    beforeAll(async () => {
        // The harness clock starts in the past; tickets are signed on the wall clock.
        harness.advance(Date.now() - harness.deps.now().getTime());
        const port = await freePort();
        baseUrl = `http://127.0.0.1:${port}`;
        config = { signer: SIGNER, issuers: [baseUrl] };
        tokens = { signer: SIGNER, issuerUrl: baseUrl, resourceUrl: baseUrl };
        server = createServer(
            createHcpOAuthApp({
                store: harness.store,
                hcp: harness.deps,
                issuerUrl: baseUrl,
                resourceUrl: baseUrl,
                signer: SIGNER,
                now: harness.deps.now,
                consentAppUrl: APP_URL,
            })
        );
        await new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve));
    });

    afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

    /** A new sign-in; `again` signs in a client that registered earlier. */
    const signIn = async (scope = SCOPE, again?: string) => {
        let clientId = again;
        if (!clientId) {
            const registered = await fetch(`${baseUrl}/oauth/register`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    redirect_uris: [REDIRECT],
                    client_name: 'Claude Code (test)',
                    grant_types: ['authorization_code', 'refresh_token'],
                }),
            });
            expect(registered.status).toBe(201);
            clientId = ((await registered.json()) as { client_id: string }).client_id;
        }
        const verifier = createCodeVerifier();
        const url = new URL(`${baseUrl}/oauth/authorize`);
        for (const [key, value] of Object.entries({
            response_type: 'code',
            client_id: clientId,
            redirect_uri: REDIRECT,
            code_challenge: createCodeChallenge(verifier),
            code_challenge_method: 'S256',
            resource: baseUrl,
            state: 'st',
            scope,
        }))
            url.searchParams.set(key, value);
        const res = await fetch(url, { redirect: 'manual' });
        const ticket = new URL(res.headers.get('location')!).searchParams.get('oauth_request')!;
        return { clientId, verifier, ticket, clientDid: deriveOAuthClientDid(baseUrl, clientId) };
    };

    /** The person accepts with these categories on; the app issues the grant from the terms. */
    const accept = async (
        contractUri: string,
        clientDid: string,
        categories: string[],
        duration?: '1h' | '4h' | '24h' | 'ongoing'
    ) => {
        const termsUri = `lc:network:brain.test/trpc:terms:${clientDid.slice(-8)}`;
        const terms: HcpTerms = {
            uri: termsUri,
            consenterDid: SUBJECT_DID,
            contractId: contractUri.split(':').pop()!,
            status: 'live',
            expiresAt: null,
            hcpCategories: categories,
        };
        harness.terms.set(termsUri, terms);
        const grant = await createGrant(
            harness.deps,
            subject,
            CreateGrantInputSchema.parse({
                client: { id: clientDid },
                source: { type: 'consentflow', contractUri, contractVersion: 1, termsUri },
                ...(duration ? { duration } : {}),
            })
        );
        return { terms, grant };
    };

    const finish = async (completeUrl: string, clientId: string) => {
        const done = await fetch(completeUrl, { redirect: 'manual' });
        expect(done.status).toBe(302);
        const code = new URL(done.headers.get('location')!).searchParams.get('code')!;
        const exchange = (codeVerifier: string) =>
            fetch(`${baseUrl}/oauth/token`, {
                method: 'POST',
                headers: { 'content-type': 'application/x-www-form-urlencoded' },
                body: form({
                    grant_type: 'authorization_code',
                    code,
                    redirect_uri: REDIRECT,
                    client_id: clientId,
                    code_verifier: codeVerifier,
                    resource: baseUrl,
                }),
            });
        return { exchange };
    };

    const refresh = (clientId: string, refreshToken: string) =>
        fetch(`${baseUrl}/oauth/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: form({
                grant_type: 'refresh_token',
                refresh_token: refreshToken,
                client_id: clientId,
            }),
        });

    it('issues the token from the terms, and narrowing or withdrawing them applies over MCP', async () => {
        const { clientId, verifier, ticket, clientDid } = await signIn();
        const prepared = await prepareOAuthConsent(subject, { ticket }, config, ensure);
        expect(prepared.clientDid).toBe(clientDid);
        expect(prepared.contractUri).toBe(uriFor(ensured.at(-1)!.contractId));

        // The person turns education_learner_profile off in the ConsentFlow confirmation.
        const { terms } = await accept(prepared.contractUri, clientDid, [
            'general_preferences',
            'health_context',
        ]);
        const approval = await approveOAuthFromTerms(harness.deps, subject, { ticket }, config);
        const { exchange } = await finish(approval.completeUrl, clientId);

        const tokenRes = await exchange(verifier);
        expect(tokenRes.status).toBe(200);
        const token = (await tokenRes.json()) as {
            access_token: string;
            refresh_token: string;
            scope: string;
        };
        // The token's scope is the ceiling (all the client asked for); the live grant decides
        // each call, so the category turned off is not granted.
        expect(token.scope).toBe(SCOPES_SORTED);
        expect(token.refresh_token).toMatch(/^hcp_rt_/);

        const bearer = () => resolveBearerToGrant(harness.deps, tokens, token.access_token);
        expect(await bearer()).toMatchObject({
            ok: true,
            auth: { scopes: ['hcp:general_preferences:read', 'hcp:health_context:read'] },
        });

        // Privacy & data: turn health_context off. The same token narrows at once.
        harness.terms.set(terms.uri, { ...terms, hcpCategories: ['general_preferences'] });
        expect(await bearer()).toMatchObject({
            ok: true,
            auth: { scopes: ['hcp:general_preferences:read'] },
        });
        const rotated = await refresh(clientId, token.refresh_token);
        expect(rotated.status).toBe(200);
        const next = (await rotated.json()) as { scope: string; refresh_token: string };
        expect(next.scope).toBe(SCOPES_SORTED);
        expect(await bearer()).toMatchObject({
            ok: true,
            auth: { scopes: ['hcp:general_preferences:read'] },
        });

        // Withdraw consent: the token and its refresh stop.
        harness.terms.set(terms.uri, { ...terms, status: 'withdrawn' });
        expect(await bearer()).toEqual({ ok: false, status: 401, error: 'revoked_grant' });
        const dead = await refresh(clientId, next.refresh_token);
        expect(dead.status).toBe(400);
        expect(await dead.json()).toMatchObject({ error: 'invalid_grant' });
    });

    describe('categories turned on after sign-in (LC-2461)', () => {
        const READ = (category: string) => `hcp:${category}:read`;
        const connect = async (scope: string, on: string[]) => {
            const { clientId, verifier, ticket, clientDid } = await signIn(scope);
            const prepared = await prepareOAuthConsent(subject, { ticket }, config, ensure);
            const { terms, grant } = await accept(prepared.contractUri, clientDid, on);
            const approval = await approveOAuthFromTerms(harness.deps, subject, { ticket }, config);
            const { exchange } = await finish(approval.completeUrl, clientId);
            const token = (await (await exchange(verifier)).json()) as {
                access_token: string;
                refresh_token: string;
            };
            const bearer = () => resolveBearerToGrant(harness.deps, tokens, token.access_token);
            const choose = (categories: string[]) =>
                harness.terms.set(terms.uri, { ...terms, hcpCategories: categories });
            return { clientId, clientDid, grant, token, bearer, choose };
        };

        it('widens the live grant in place: a category left off at sign-in works on the same token', async () => {
            const host = await connect(SCOPE, ['general_preferences', 'health_context']);
            expect(await host.bearer()).toMatchObject({
                ok: true,
                auth: { scopes: [READ('general_preferences'), READ('health_context')] },
            });

            // Privacy & data: education_learner_profile, left off at sign-in, is turned on.
            host.choose(['general_preferences', 'health_context', 'education_learner_profile']);
            expect(await host.bearer()).toMatchObject({
                ok: true,
                auth: {
                    scopes: [
                        READ('education_learner_profile'),
                        READ('general_preferences'),
                        READ('health_context'),
                    ],
                },
            });
            // The refresh token carries the same ceiling.
            expect((await refresh(host.clientId, host.token.refresh_token)).status).toBe(200);
        });

        it('narrows a category that was widened in place on the next call, with the same token', async () => {
            const host = await connect(SCOPE, ['general_preferences', 'health_context']);
            host.choose(['general_preferences', 'health_context', 'education_learner_profile']);
            expect(await host.bearer()).toMatchObject({
                ok: true,
                auth: { scopes: expect.arrayContaining([READ('education_learner_profile')]) },
            });
            host.choose(['general_preferences', 'health_context']);
            expect(await host.bearer()).toMatchObject({
                ok: true,
                auth: { scopes: [READ('general_preferences'), READ('health_context')] },
            });
            host.choose(['general_preferences']);
            expect(await host.bearer()).toMatchObject({
                ok: true,
                auth: { scopes: [READ('general_preferences')] },
            });
        });

        it('does not widen to a category the client never asked for', async () => {
            const host = await connect('hcp:general_preferences:read hcp:health_context:read', [
                'general_preferences',
            ]);
            host.choose(['general_preferences', 'education_learner_profile']);
            expect(await host.bearer()).toMatchObject({
                ok: true,
                auth: { scopes: [READ('general_preferences')] },
            });
            // Nor to a category of a contract that never offered it.
            host.choose(['general_preferences', 'health_context', 'education_learner_profile']);
            const widened = await host.bearer();
            expect(widened).toMatchObject({ ok: true });
            expect(widened.ok && widened.auth.scopes).not.toContain(
                READ('education_learner_profile')
            );
        });

        it('widens a write category as suggest-write, and the host can then suggest to it', async () => {
            const host = await connect('hcp:general_preferences:write hcp:health_context:read', [
                'health_context',
            ]);
            expect(await host.bearer()).toMatchObject({
                ok: true,
                auth: { scopes: [READ('health_context')] },
            });
            host.choose(['health_context', 'general_preferences']);
            const resolved = await host.bearer();
            expect(resolved).toMatchObject({
                ok: true,
                auth: { scopes: ['hcp:general_preferences:write', READ('health_context')] },
            });
            const suggested = await createEntry(
                harness.deps,
                { did: host.clientDid, subjectDid: null },
                entryInput({ grantId: host.grant.grantId, value: 'Likes short answers' })
            );
            expect(suggested).toMatchObject({ suggested: true });
        });
    });

    it('replaces the working grant only once a second sign-in is exchanged, not when it is abandoned', async () => {
        const first = await signIn();
        const prepared = await prepareOAuthConsent(
            subject,
            { ticket: first.ticket },
            config,
            ensure
        );
        const { grant: working } = await accept(prepared.contractUri, first.clientDid, [
            'general_preferences',
        ]);
        const firstApproval = await approveOAuthFromTerms(
            harness.deps,
            subject,
            { ticket: first.ticket },
            config
        );
        const firstFinish = await finish(firstApproval.completeUrl, first.clientId);
        const firstToken = (await (await firstFinish.exchange(first.verifier)).json()) as {
            access_token: string;
        };
        const bearer = (accessToken: string) =>
            resolveBearerToGrant(harness.deps, tokens, accessToken);
        expect(await bearer(firstToken.access_token)).toMatchObject({ ok: true });

        // The same host signs in again and the person continues, which issues a new grant.
        harness.advance(1000);
        const second = await signIn(SCOPE, first.clientId);
        const again = await prepareOAuthConsent(subject, { ticket: second.ticket }, config, ensure);
        expect(again.contractUri).toBe(prepared.contractUri);
        const { grant: replacement } = await accept(again.contractUri, second.clientDid, [
            'general_preferences',
        ]);
        expect(replacement.grantId).not.toBe(working.grantId);
        const secondApproval = await approveOAuthFromTerms(
            harness.deps,
            subject,
            { ticket: second.ticket },
            config
        );

        // Abandoned here (the code is never exchanged): the host's token still works.
        expect(await bearer(firstToken.access_token)).toMatchObject({ ok: true });
        expect((await harness.store.getGrant(working.grantId))?.status).toBe('active');

        // Exchanged: now the earlier grant gives way and its token stops.
        const secondFinish = await finish(secondApproval.completeUrl, second.clientId);
        const secondRes = await secondFinish.exchange(second.verifier);
        expect(secondRes.status).toBe(200);
        const secondToken = (await secondRes.json()) as { access_token: string };
        expect(await bearer(secondToken.access_token)).toMatchObject({ ok: true });
        expect(await bearer(firstToken.access_token)).toEqual({
            ok: false,
            status: 401,
            error: 'revoked_grant',
        });
        expect((await harness.store.getGrant(working.grantId))?.status).toBe('revoked');
    });

    it('gives a host that asked only to write a category suggest-write and no read', async () => {
        const { clientId, verifier, ticket, clientDid } = await signIn(
            'hcp:general_preferences:write'
        );
        const prepared = await prepareOAuthConsent(subject, { ticket }, config, ensure);
        expect(ensured.at(-1)!.hcp.actions).toEqual(['write']);
        const { grant } = await accept(prepared.contractUri, clientDid, ['general_preferences']);
        const approval = await approveOAuthFromTerms(harness.deps, subject, { ticket }, config);
        const { exchange } = await finish(approval.completeUrl, clientId);
        const res = await exchange(verifier);
        expect(res.status).toBe(200);
        const token = (await res.json()) as { scope: string; access_token: string };
        expect(token.scope).toBe('hcp:general_preferences:write');

        const resolved = await resolveBearerToGrant(harness.deps, tokens, token.access_token);
        expect(resolved).toMatchObject({
            ok: true,
            auth: { scopes: ['hcp:general_preferences:write'] },
        });

        // It can suggest, and the suggestion waits for the person. It cannot read.
        const host = { did: clientDid, subjectDid: null };
        const suggested = await createEntry(
            harness.deps,
            host,
            entryInput({ grantId: grant.grantId, value: 'Likes short answers' })
        );
        expect(suggested).toMatchObject({ suggested: true });
        await expect(
            queryEntries(
                harness.deps,
                host,
                QueryInputSchema.parse({
                    query: 'answers',
                    purpose: OAUTH_GRANT_PURPOSE_CODE,
                    grantId: grant.grantId,
                })
            )
        ).rejects.toMatchObject({ type: 'scope-denied' });
    });

    it('offers each category only the actions the host asked for', () => {
        const mixed = oauthClientContract({
            clientDid: 'did:web:auth.example:hcp:oauth-clients:abc',
            clientName: 'Claude Code',
            clientIdHost: 'claude.ai',
            scope: 'hcp:general_preferences:write hcp:health_context:read',
        })!;
        expect(mixed.hcp.categoryActions).toEqual({
            general_preferences: ['write'],
            health_context: ['read'],
        });
        expect(
            contractAccess(mixed.hcp)!.map(({ actions, categories }) => ({ actions, categories }))
        ).toEqual([
            { actions: ['write'], categories: ['general_preferences'] },
            { actions: ['read'], categories: ['health_context'] },
        ]);
    });

    it('keeps PKCE: a wrong code_verifier gets no token', async () => {
        const { clientId, ticket, clientDid } = await signIn();
        const prepared = await prepareOAuthConsent(subject, { ticket }, config, ensure);
        await accept(prepared.contractUri, clientDid, ['general_preferences']);
        const approval = await approveOAuthFromTerms(harness.deps, subject, { ticket }, config);
        const { exchange } = await finish(approval.completeUrl, clientId);
        const res = await exchange(createCodeVerifier());
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ error: 'invalid_grant' });
    });

    it('finds the same contract on the next sign-in by the same client and categories', async () => {
        const first = await signIn();
        const a = await prepareOAuthConsent(subject, { ticket: first.ticket }, config, ensure);
        const again = await fetch(
            (() => {
                const url = new URL(`${baseUrl}/oauth/authorize`);
                for (const [key, value] of Object.entries({
                    response_type: 'code',
                    client_id: first.clientId,
                    redirect_uri: REDIRECT,
                    code_challenge: createCodeChallenge(createCodeVerifier()),
                    code_challenge_method: 'S256',
                    resource: baseUrl,
                    scope: SCOPE,
                }))
                    url.searchParams.set(key, value);
                return url;
            })(),
            { redirect: 'manual' }
        );
        const ticket = new URL(again.headers.get('location')!).searchParams.get('oauth_request')!;
        const b = await prepareOAuthConsent(subject, { ticket }, config, ensure);
        expect(b.contractUri).toBe(a.contractUri);
    });

    it('approves only a grant from this sign-in, under this client contract', async () => {
        const { ticket, clientDid } = await signIn();
        const prepared = await prepareOAuthConsent(subject, { ticket }, config, ensure);
        const refused = () =>
            expect(
                approveOAuthFromTerms(harness.deps, subject, { ticket }, config)
            ).rejects.toMatchObject({ type: 'malformed-request' });

        // Not accepted yet.
        await refused();

        // A grant issued before this sign-in started does not count.
        harness.advance(-10 * 60 * 1000);
        await accept(prepared.contractUri, clientDid, ['general_preferences']);
        harness.advance(10 * 60 * 1000);
        await refused();

        // Another client's grant does not count either.
        const other = await signIn();
        const otherPrepared = await prepareOAuthConsent(
            subject,
            { ticket: other.ticket },
            config,
            ensure
        );
        await accept(otherPrepared.contractUri, other.clientDid, ['general_preferences']);
        await refused();

        // Accepting now does.
        const { grant } = await accept(prepared.contractUri, clientDid, ['general_preferences']);
        await expect(
            approveOAuthFromTerms(harness.deps, subject, { ticket }, config)
        ).resolves.toMatchObject({ grantId: grant.grantId });
    });

    it("refuses another person's approval and a bad ticket", async () => {
        const { ticket, clientDid } = await signIn();
        const prepared = await prepareOAuthConsent(subject, { ticket }, config, ensure);
        await accept(prepared.contractUri, clientDid, ['general_preferences']);
        const someoneElse = {
            did: 'did:key:z6MkSomeoneElse',
            subjectDid: 'did:key:z6MkSomeoneElse',
        };
        await expect(
            approveOAuthFromTerms(harness.deps, someoneElse, { ticket }, config)
        ).rejects.toMatchObject({ type: 'malformed-request' });
        const forged = `${ticket.slice(0, -8)}${ticket.endsWith('AAAAAAAA') ? 'BBBBBBBB' : 'AAAAAAAA'}`;
        await expect(
            prepareOAuthConsent(subject, { ticket: forged }, config, ensure)
        ).rejects.toMatchObject({ type: 'malformed-request' });
        await expect(
            approveOAuthFromTerms(harness.deps, subject, { ticket: forged }, config)
        ).rejects.toMatchObject({ type: 'malformed-request' });
    });

    it('rechecks the live terms at exchange: withdrawn between the code and the exchange fails and leaves the earlier grant alone', async () => {
        const first = await signIn();
        const prepared = await prepareOAuthConsent(
            subject,
            { ticket: first.ticket },
            config,
            ensure
        );
        const { grant: earlier } = await accept(prepared.contractUri, first.clientDid, [
            'general_preferences',
            'health_context',
        ]);
        const firstApproval = await approveOAuthFromTerms(
            harness.deps,
            subject,
            { ticket: first.ticket },
            config
        );
        const firstFinish = await finish(firstApproval.completeUrl, first.clientId);
        const firstToken = (await (await firstFinish.exchange(first.verifier)).json()) as {
            access_token: string;
        };
        const bearer = (accessToken: string) =>
            resolveBearerToGrant(harness.deps, tokens, accessToken);
        expect(await bearer(firstToken.access_token)).toMatchObject({ ok: true });

        // The host signs in again and gets a code.
        harness.advance(1000);
        const second = await signIn(SCOPE, first.clientId);
        const again = await prepareOAuthConsent(subject, { ticket: second.ticket }, config, ensure);
        const { terms } = await accept(again.contractUri, second.clientDid, [
            'general_preferences',
            'health_context',
        ]);
        const secondApproval = await approveOAuthFromTerms(
            harness.deps,
            subject,
            { ticket: second.ticket },
            config
        );
        const secondFinish = await finish(secondApproval.completeUrl, second.clientId);

        // Consent is withdrawn after the code was issued, before it is exchanged.
        harness.terms.set(terms.uri, { ...terms, status: 'withdrawn' });
        const res = await secondFinish.exchange(second.verifier);
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ error: 'invalid_grant' });

        // The failed exchange supersedes nothing: the earlier grant is still active. (Its
        // token stops anyway, because it reads the same withdrawn terms.)
        expect((await harness.store.getGrant(earlier.grantId))?.status).toBe('active');
    });

    it('rechecks the live terms at exchange: narrowed between the code and the exchange narrows the token', async () => {
        const { clientId, verifier, ticket, clientDid } = await signIn();
        const prepared = await prepareOAuthConsent(subject, { ticket }, config, ensure);
        const { terms } = await accept(prepared.contractUri, clientDid, [
            'general_preferences',
            'health_context',
        ]);
        const approval = await approveOAuthFromTerms(harness.deps, subject, { ticket }, config);
        const { exchange } = await finish(approval.completeUrl, clientId);

        // health_context is turned off after the code was issued, before it is exchanged.
        harness.terms.set(terms.uri, { ...terms, hcpCategories: ['general_preferences'] });
        const res = await exchange(verifier);
        expect(res.status).toBe(200);
        const token = (await res.json()) as { access_token: string };
        expect(await resolveBearerToGrant(harness.deps, tokens, token.access_token)).toMatchObject({
            ok: true,
            auth: { scopes: ['hcp:general_preferences:read'] },
        });
    });

    it('rechecks the live terms at exchange: narrowed to nothing fails', async () => {
        const { clientId, verifier, ticket, clientDid } = await signIn();
        const prepared = await prepareOAuthConsent(subject, { ticket }, config, ensure);
        const { terms } = await accept(prepared.contractUri, clientDid, ['general_preferences']);
        const approval = await approveOAuthFromTerms(harness.deps, subject, { ticket }, config);
        const { exchange } = await finish(approval.completeUrl, clientId);

        harness.terms.set(terms.uri, { ...terms, hcpCategories: [] });
        const res = await exchange(verifier);
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ error: 'invalid_grant' });
    });

    it('retires every earlier grant of the client on a ConsentFlow exchange, with its access and refresh tokens', async () => {
        // A broader direct grant from before ConsentFlow: its token and refresh token work.
        const first = await signIn(SCOPE);
        const direct = await approveOAuthRequest(
            harness.deps,
            subject,
            { ticket: first.ticket },
            config
        );
        const directFinish = await finish(direct.completeUrl, first.clientId);
        const old = (await (await directFinish.exchange(first.verifier)).json()) as {
            access_token: string;
            refresh_token: string;
        };
        const bearer = (accessToken: string) =>
            resolveBearerToGrant(harness.deps, tokens, accessToken);
        expect(await bearer(old.access_token)).toMatchObject({ ok: true });
        expect((await harness.store.getGrant(direct.grantId))?.source.type).toBe('direct');

        // The same client reconnects through ConsentFlow with fewer categories.
        harness.advance(1000);
        const second = await signIn('hcp:general_preferences:read', first.clientId);
        const prepared = await prepareOAuthConsent(
            subject,
            { ticket: second.ticket },
            config,
            ensure
        );
        const { terms } = await accept(prepared.contractUri, second.clientDid, [
            'general_preferences',
        ]);
        const approval = await approveOAuthFromTerms(
            harness.deps,
            subject,
            { ticket: second.ticket },
            config
        );
        const secondFinish = await finish(approval.completeUrl, second.clientId);
        expect((await secondFinish.exchange(second.verifier)).status).toBe(200);

        // The person withdraws the terms. Nothing the client held before may still read.
        harness.terms.set(terms.uri, { ...terms, status: 'withdrawn' });
        expect((await harness.store.getGrant(direct.grantId))?.status).toBe('revoked');
        expect(await bearer(old.access_token)).toEqual({
            ok: false,
            status: 401,
            error: 'revoked_grant',
        });
        const dead = await refresh(first.clientId, old.refresh_token);
        expect(dead.status).toBe(400);
        expect(await dead.json()).toMatchObject({ error: 'invalid_grant' });
    });

    it('fails closed when retiring earlier grants fails at exchange, and the same code can be retried', async () => {
        // A broader direct grant from before ConsentFlow: its token works.
        const first = await signIn(SCOPE);
        const direct = await approveOAuthRequest(
            harness.deps,
            subject,
            { ticket: first.ticket },
            config
        );
        const directFinish = await finish(direct.completeUrl, first.clientId);
        const old = (await (await directFinish.exchange(first.verifier)).json()) as {
            access_token: string;
        };
        const bearer = (accessToken: string) =>
            resolveBearerToGrant(harness.deps, tokens, accessToken);
        expect(await bearer(old.access_token)).toMatchObject({ ok: true });

        // The same client reconnects through ConsentFlow with fewer categories.
        harness.advance(1000);
        const second = await signIn('hcp:general_preferences:read', first.clientId);
        const prepared = await prepareOAuthConsent(
            subject,
            { ticket: second.ticket },
            config,
            ensure
        );
        await accept(prepared.contractUri, second.clientDid, ['general_preferences']);
        const approval = await approveOAuthFromTerms(
            harness.deps,
            subject,
            { ticket: second.ticket },
            config
        );
        const secondFinish = await finish(approval.completeUrl, second.clientId);

        // The store fails while the exchange retires the earlier grant.
        const listGrants = harness.store.listGrants;
        harness.store.listGrants = async () => {
            throw new Error('store unavailable');
        };
        let failed: Response;
        try {
            failed = await secondFinish.exchange(second.verifier);
        } finally {
            harness.store.listGrants = listGrants;
        }
        expect(failed.status).toBe(500);
        expect(await failed.json()).toMatchObject({ error: 'server_error' });
        // No token was handed out, and the earlier grant is untouched.
        expect((await harness.store.getGrant(direct.grantId))?.status).toBe('active');

        // The code was not spent: retrying the same exchange succeeds and retires the old grant.
        const retried = await secondFinish.exchange(second.verifier);
        expect(retried.status).toBe(200);
        const fresh = (await retried.json()) as { access_token: string };
        expect(await bearer(fresh.access_token)).toMatchObject({ ok: true });
        expect((await harness.store.getGrant(direct.grantId))?.status).toBe('revoked');
        expect(await bearer(old.access_token)).toEqual({
            ok: false,
            status: 401,
            error: 'revoked_grant',
        });
        // And the code is single-use again after the successful exchange.
        expect((await secondFinish.exchange(second.verifier)).status).toBe(400);
    });

    it('stops showing a pending suggestion in a category once that category is off, the same as a ref that does not exist', async () => {
        // Preferences is suggest-write; Health is read. Only Preferences can hold a suggestion.
        const scope = 'hcp:general_preferences:write hcp:health_context:read';
        const { clientId, verifier, ticket, clientDid } = await signIn(scope);
        const prepared = await prepareOAuthConsent(subject, { ticket }, config, ensure);
        const { terms, grant } = await accept(prepared.contractUri, clientDid, [
            'general_preferences',
            'health_context',
        ]);
        const approval = await approveOAuthFromTerms(harness.deps, subject, { ticket }, config);
        const { exchange } = await finish(approval.completeUrl, clientId);
        expect((await exchange(verifier)).status).toBe(200);

        const caller = { did: clientDid, subjectDid: null };
        const created = await createEntry(
            harness.deps,
            caller,
            entryInput({ grantId: grant.grantId, categories: ['general_preferences'] })
        );
        if (!('ref' in created)) throw new Error('expected a client ref');
        const prefs = created.ref;
        const pending = (ref: string, deps = harness.deps) =>
            ownPendingSuggestion(deps, caller, { grantId: grant.grantId, ref });
        const missing = 'urn:uuid:00000000-0000-4000-8000-00000000dead';
        expect(await pending(prefs)).toMatchObject({ status: 'pending_suggestion', ref: prefs });

        // A token narrowed to Health cannot poll the Preferences suggestion.
        const narrowed = withTokenScopedGrant(harness.deps, grant.grantId, [
            'hcp:health_context:read',
        ]);
        expect(await pending(prefs, narrowed)).toBeNull();
        expect(await pending(prefs, narrowed)).toEqual(await pending(missing, narrowed));

        // The person turns Preferences off and keeps Health. The suggestion stops showing.
        harness.terms.set(terms.uri, { ...terms, hcpCategories: ['health_context'] });
        expect(await pending(prefs)).toBeNull();
        expect(await pending(prefs)).toEqual(await pending(missing));
    });

    describe('how long the person allows it (LC-2462)', () => {
        const HOUR = 60 * 60 * 1000;
        /** Sign in with the duration picked in the confirmation, through to a token. */
        const connect = async (duration?: '1h' | '4h' | '24h' | 'ongoing') => {
            const { clientId, verifier, ticket, clientDid } = await signIn();
            const prepared = await prepareOAuthConsent(subject, { ticket }, config, ensure);
            const { grant } = await accept(
                prepared.contractUri,
                clientDid,
                ['general_preferences'],
                duration
            );
            const approval = await approveOAuthFromTerms(harness.deps, subject, { ticket }, config);
            expect(approval.grantId).toBe(grant.grantId);
            const res = await (await finish(approval.completeUrl, clientId)).exchange(verifier);
            expect(res.status).toBe(200);
            const token = (await res.json()) as { access_token: string; refresh_token: string };
            const bearer = () => resolveBearerToGrant(harness.deps, tokens, token.access_token);
            return { clientId, grant, token, bearer };
        };
        const EXPIRED = { ok: false, status: 401, error: 'revoked_grant' };

        it('lasts 1 hour when the person picks nothing', async () => {
            const { grant, bearer } = await connect();
            expect(grant.grantType).toBe('temporary');
            expect(Date.parse(grant.expiresAt!) - harness.deps.now().getTime()).toBe(HOUR);
            expect(await bearer()).toMatchObject({ ok: true });
        });

        it.each([
            ['1h', 1],
            ['4h', 4],
            ['24h', 24],
        ] as const)(
            'carries a %s pick from the confirmation to the token, which works until then and stops after',
            async (duration, hours) => {
                const { clientId, grant, token, bearer } = await connect(duration);
                const expiresAt = new Date(
                    harness.deps.now().getTime() + hours * HOUR
                ).toISOString();
                expect(grant).toMatchObject({ grantType: 'temporary', expiresAt });
                // The token's live grant is the one with the pick.
                expect(await bearer()).toMatchObject({
                    ok: true,
                    auth: { grant: { grantId: grant.grantId, expiresAt } },
                });

                harness.advance(hours * HOUR - 1000);
                expect(await bearer()).toMatchObject({ ok: true });
                harness.advance(1000);
                expect(await bearer()).toEqual(EXPIRED);
                expect((await harness.store.getGrant(grant.grantId))?.status).toBe('expired');
                const dead = await refresh(clientId, token.refresh_token);
                expect(dead.status).toBe(400);
                expect(await dead.json()).toMatchObject({ error: 'invalid_grant' });
            }
        );

        it('makes "until you stop sharing" a persistent grant that does not lapse', async () => {
            const { grant, bearer } = await connect('ongoing');
            expect(grant).toMatchObject({ grantType: 'persistent', expiresAt: null });
            harness.advance(365 * 24 * HOUR);
            expect(await bearer()).toMatchObject({ ok: true });
            expect((await harness.store.getGrant(grant.grantId))?.status).toBe('active');
        });
    });
});
