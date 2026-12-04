/**
 * DID-authenticated OAuth consent: authorize -> app ticket -> brain approve (issues a
 * grant to the client's derived DID) -> consent assertion -> complete -> code -> token.
 * The brain side runs the real approveOAuthRequest service against the memory harness;
 * the v1 router's DID auth around it is covered in test/hcp-v1.spec.ts.
 */
import { createServer, type Server } from 'node:http';
import { decodeJwt } from 'jose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { listAudit } from '../v1/service/governance';
import { revokeGrant } from '../v1/service/grants';
import {
    CONSENT_ASSERTION_TYP,
    OAUTH_GRANT_PURPOSE_CODE,
    OAUTH_REQUEST_AUDIENCE,
    approveOAuthRequest,
    denyOAuthRequest,
    signConsentAssertion,
    verifyConsentAssertion,
    supersedeEarlierOAuthGrants,
    type OAuthConsentConfig,
} from '../v1/service/oauth-consent';
import { SUBJECT_DID, makeHarness, subject } from '../v1/service/test-harness';
import type { HcpV1Caller } from '../v1/service/deps';
import { createHcpMcpApp, HCP_MCP_PATH } from '../mcp/app';
import { createHcpOAuthApp } from './app';
import { deriveOAuthClientDid } from './client-did';
import { DEFAULT_SCOPES_SUPPORTED } from './metadata';
import { createCodeChallenge, createCodeVerifier } from './pkce';
import { resolveBearerToGrant } from './rs';
import { generateLocalSigner, type HcpTokenSigner } from './signer';
import type { TokenSignerConfig } from './tokens';

const SIGNER = generateLocalSigner();
/** A key this AS never published: its signatures must not verify. */
const OTHER_SIGNER = generateLocalSigner();
/** OAUTH_DEFAULT_GRANT_DURATION (4h). */
const DEFAULT_MS = 4 * 60 * 60 * 1000;
const APP_URL = 'http://app.test';
const formBody = (fields: Record<string, string>) => new URLSearchParams(fields).toString();

const freePort = async (): Promise<number> => {
    const probe = createServer();
    await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
    const address = probe.address();
    if (!address || typeof address === 'string') throw new Error('expected TCP port');
    await new Promise<void>((resolve, reject) =>
        probe.close(error => (error ? reject(error) : resolve()))
    );
    return address.port;
};

const close = (server: Server) =>
    new Promise<void>((resolve, reject) =>
        server.close(error => (error ? reject(error) : resolve()))
    );

describe('deriveOAuthClientDid', () => {
    it('is stable, keeps the port as %3A, and names the client', () => {
        const did = deriveOAuthClientDid('http://127.0.0.1:18767', 'hcp_oauth_0123abcd');
        expect(did).toBe('did:web:127.0.0.1%3A18767:hcp:oauth-clients:hcp_oauth_0123abcd');
        expect(deriveOAuthClientDid('http://127.0.0.1:18767/', 'hcp_oauth_0123abcd')).toBe(did);
        expect(deriveOAuthClientDid('https://Brain.Example', 'hcp_oauth_x')).toBe(
            'did:web:brain.example:hcp:oauth-clients:hcp_oauth_x'
        );
        expect(deriveOAuthClientDid('http://127.0.0.1:18767', 'hcp_oauth_other')).not.toBe(did);
    });

    it('hashes a client_id that is not DID-safe', () => {
        const did = deriveOAuthClientDid('https://brain.example', 'a b:c/d');
        expect(did).toMatch(/^did:web:brain\.example:hcp:oauth-clients:[A-Za-z0-9_-]{43}$/);
        expect(deriveOAuthClientDid('https://brain.example', 'a b:c/d')).toBe(did);
    });
});

describe('HCP OAuth DID-authenticated consent', () => {
    const harness = makeHarness();
    let server: Server;
    let baseUrl = '';
    let config: OAuthConsentConfig;
    let tokenConfig: TokenSignerConfig;

    beforeAll(async () => {
        const port = await freePort();
        baseUrl = `http://127.0.0.1:${port}`;
        config = { signer: SIGNER, issuers: [baseUrl] };
        tokenConfig = { signer: SIGNER, issuerUrl: baseUrl, resourceUrl: baseUrl };
        server = createServer(
            createHcpMcpApp({
                store: harness.store,
                hcp: harness.deps,
                issuerUrl: baseUrl,
                resourceUrl: baseUrl,
                signer: SIGNER,
                now: harness.deps.now,
                consentAppUrl: APP_URL,
            })
        );
        await new Promise<void>((resolve, reject) => {
            server.listen(port, '127.0.0.1', resolve);
            server.on('error', reject);
        });
    });

    afterAll(() => close(server));

    const register = async (redirectUri: string, name = 'Claude Code (test)') => {
        const res = await fetch(`${baseUrl}/oauth/register`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ redirect_uris: [redirectUri], client_name: name }),
        });
        expect(res.status).toBe(201);
        return ((await res.json()) as { client_id: string }).client_id;
    };

    /** Authorize; returns the app handoff URL and its ticket. */
    const authorize = async (opts: {
        clientId: string;
        redirectUri: string;
        scope?: string;
        verifier: string;
    }) => {
        const url = new URL(`${baseUrl}/oauth/authorize`);
        url.searchParams.set('response_type', 'code');
        url.searchParams.set('client_id', opts.clientId);
        url.searchParams.set('redirect_uri', opts.redirectUri);
        url.searchParams.set('code_challenge', createCodeChallenge(opts.verifier));
        url.searchParams.set('code_challenge_method', 'S256');
        url.searchParams.set('resource', baseUrl);
        url.searchParams.set('state', 'st');
        if (opts.scope) url.searchParams.set('scope', opts.scope);
        const res = await fetch(url, { redirect: 'manual' });
        return { res, location: res.headers.get('location') };
    };

    const ticketFrom = (location: string | null): string => {
        const url = new URL(location!);
        expect(`${url.origin}${url.pathname}`).toBe(`${APP_URL}/connect-app`);
        return url.searchParams.get('oauth_request')!;
    };

    const complete = (assertion: string | null) =>
        fetch(
            `${baseUrl}/oauth/consent/complete${assertion === null ? '' : `?assertion=${encodeURIComponent(assertion)}`}`,
            { redirect: 'manual' }
        );

    /** RFC 6749 §4.1.2.1: the error went back to the registered redirect_uri with state. */
    const expectErrorRedirect = (
        res: Response,
        redirectUri: string,
        error: string,
        description?: string
    ) => {
        expect(res.status).toBe(302);
        const url = new URL(res.headers.get('location')!);
        expect(`${url.origin}${url.pathname}`).toBe(redirectUri);
        expect(url.searchParams.get('error')).toBe(error);
        expect(url.searchParams.get('state')).toBe('st');
        // RFC 9207: error redirects name this AS too.
        expect(url.searchParams.get('iss')).toBe(baseUrl);
        expect(url.searchParams.has('code')).toBe(false);
        if (description) expect(url.searchParams.get('error_description')).toBe(description);
        return url;
    };

    const exchange = async (opts: {
        location: string;
        clientId: string;
        redirectUri: string;
        verifier: string;
    }) => {
        const code = new URL(opts.location).searchParams.get('code');
        expect(code).toBeTruthy();
        const res = await fetch(`${baseUrl}/oauth/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: formBody({
                grant_type: 'authorization_code',
                code: code!,
                redirect_uri: opts.redirectUri,
                client_id: opts.clientId,
                code_verifier: opts.verifier,
                resource: baseUrl,
            }),
        });
        expect(res.status).toBe(200);
        return (await res.json()) as { access_token: string; scope: string };
    };

    /** Register + authorize + approve as `caller`; returns everything a test needs. */
    const approved = async (opts: {
        redirectUri: string;
        scope?: string;
        caller?: HcpV1Caller;
    }) => {
        const clientId = await register(opts.redirectUri);
        const verifier = createCodeVerifier();
        const { location } = await authorize({ ...opts, clientId, verifier });
        const ticket = ticketFrom(location);
        const approval = await approveOAuthRequest(
            harness.deps,
            opts.caller ?? subject,
            { ticket },
            config
        );
        const assertion = new URL(approval.completeUrl).searchParams.get('assertion')!;
        return { clientId, verifier, ticket, approval, assertion };
    };

    it('matches a loopback redirect_uri on any port, and nothing else loosely (RFC 8252 §7.3)', async () => {
        const status = async (registered: string, requested: string) => {
            const clientId = await register(registered);
            const { res } = await authorize({
                clientId,
                redirectUri: requested,
                verifier: createCodeVerifier(),
            });
            return res.status;
        };
        // Loopback: any port, with or without one registered.
        expect(await status('http://127.0.0.1/cb-loop', 'http://127.0.0.1:51234/cb-loop')).toBe(
            302
        );
        expect(await status('http://127.0.0.1:3000/cb', 'http://127.0.0.1:4000/cb')).toBe(302);
        expect(await status('http://[::1]/cb', 'http://[::1]:61000/cb')).toBe(302);
        expect(await status('http://localhost:8080/cb', 'http://localhost:9090/cb')).toBe(302);
        // Scheme, host and path still match exactly.
        expect(await status('http://127.0.0.1/cb', 'http://127.0.0.1:5000/other')).toBe(400);
        expect(await status('http://127.0.0.1/cb', 'http://localhost:5000/cb')).toBe(400);
        expect(await status('http://127.0.0.1/cb', 'https://127.0.0.1:5000/cb')).toBe(400);
        expect(await status('http://127.0.0.1/cb?a=1', 'http://127.0.0.1:5000/cb?a=2')).toBe(400);
        // Not loopback: the port is part of the exact match.
        expect(await status('https://app.example/cb', 'https://app.example:8443/cb')).toBe(400);
        expect(await status('http://127.0.0.2/cb', 'http://127.0.0.2:5000/cb')).toBe(400);
    });

    it('names this AS with iss on the authorization response (RFC 9207)', async () => {
        const { assertion } = await approved({ redirectUri: 'http://127.0.0.1/cb-iss' });
        const res = await complete(assertion);
        expect(res.status).toBe(302);
        const url = new URL(res.headers.get('location')!);
        expect(url.searchParams.get('code')).toBeTruthy();
        expect(url.searchParams.get('state')).toBe('st');
        expect(url.searchParams.get('iss')).toBe(baseUrl);
    });

    it('hands authorize off to the app with a signed ticket naming client, DID and scopes', async () => {
        const clientId = await register('http://127.0.0.1/cb-ticket', 'Claude Code');
        const { res, location } = await authorize({
            clientId,
            redirectUri: 'http://127.0.0.1/cb-ticket',
            scope: 'hcp:general_preferences:read',
            verifier: createCodeVerifier(),
        });
        expect(res.status).toBe(302);
        const claims = decodeJwt(ticketFrom(location));
        expect(claims).toMatchObject({
            typ: 'hcp-oauth-request',
            iss: baseUrl,
            aud: OAUTH_REQUEST_AUDIENCE,
            client_id: clientId,
            client_name: 'Claude Code',
            client_did: deriveOAuthClientDid(baseUrl, clientId),
            scope: 'hcp:general_preferences:read',
        });
        expect(claims.exp! - claims.iat!).toBe(600);
    });

    it('fills an empty or missing scope with the minimal read set, and refuses scopes it does not issue', async () => {
        const clientId = await register('http://127.0.0.1/cb-default');
        for (const scope of [undefined, '']) {
            const { location } = await authorize({
                clientId,
                redirectUri: 'http://127.0.0.1/cb-default',
                verifier: createCodeVerifier(),
                ...(scope === undefined ? {} : { scope }),
            });
            expect(decodeJwt(ticketFrom(location)).scope).toBe('hcp:general_preferences:read');
        }
        // An explicit request still gets what it names.
        const { location: wide } = await authorize({
            clientId,
            redirectUri: 'http://127.0.0.1/cb-default',
            scope: [...DEFAULT_SCOPES_SUPPORTED].join(' '),
            verifier: createCodeVerifier(),
        });
        expect(decodeJwt(ticketFrom(wide)).scope).toBe(
            [...DEFAULT_SCOPES_SUPPORTED].sort().join(' ')
        );

        const bad = await authorize({
            clientId,
            redirectUri: 'http://127.0.0.1/cb-default',
            scope: 'hcp:health_context:write',
            verifier: createCodeVerifier(),
        });
        // Client and redirect_uri are validated, so the client hears it (no stranded browser).
        expectErrorRedirect(bad.res, 'http://127.0.0.1/cb-default', 'invalid_scope');

        // An unregistered redirect_uri is never redirected to, even with a bad scope.
        const unregistered = await authorize({
            clientId,
            redirectUri: 'http://evil.test/cb',
            scope: 'hcp:health_context:write',
            verifier: createCodeVerifier(),
        });
        expect(unregistered.res.status).toBe(400);
        expect(unregistered.res.headers.get('location')).toBeNull();
    });

    it('happy path: approve issues a grant to the derived DID; the token binds to it', async () => {
        const redirectUri = 'http://127.0.0.1/cb-happy';
        const scope = 'hcp:general_preferences:read hcp:general_preferences:write';
        const { clientId, verifier, approval, assertion } = await approved({ redirectUri, scope });
        const clientDid = deriveOAuthClientDid(baseUrl, clientId);

        const grant = (await harness.store.getGrant(approval.grantId))!;
        expect(grant).toMatchObject({
            subjectDid: SUBJECT_DID,
            client: { id: clientDid, name: 'Claude Code (test)' },
            grantType: 'temporary',
            // OAUTH_DEFAULT_GRANT_DURATION: 4h when the person does not pick one.
            expiresAt: new Date(harness.deps.now().getTime() + 4 * 60 * 60 * 1000).toISOString(),
            canWrite: false,
            status: 'active',
        });
        expect(grant.access).toEqual([
            expect.objectContaining({
                actions: ['read', 'write'],
                categories: ['general_preferences'],
                purposes: [expect.objectContaining({ code: OAUTH_GRANT_PURPOSE_CODE })],
            }),
        ]);
        // Recorded like grants.create: a grant.issued event by the subject.
        const audit = await listAudit(harness.deps, subject, {
            grantId: approval.grantId,
            limit: 50,
        });
        expect(
            audit.events.some(e => e.eventType === 'grant.issued' && e.grantId === approval.grantId)
        ).toBe(true);

        const verified = await verifyConsentAssertion(
            { signer: SIGNER, issuerUrl: baseUrl },
            assertion
        );
        expect(verified).toEqual({
            ok: true,
            claims: {
                requestId: expect.any(String),
                grantId: approval.grantId,
                subjectDid: SUBJECT_DID,
            },
        });
        const decoded = decodeJwt(assertion);
        expect(decoded).toMatchObject({ typ: CONSENT_ASSERTION_TYP, aud: baseUrl });
        expect(decoded.exp! - decoded.iat!).toBe(120);
        expect(decoded.jti).toBeTruthy();

        const done = await complete(assertion);
        expect(done.status).toBe(302);
        const location = done.headers.get('location')!;
        expect(new URL(location).searchParams.get('state')).toBe('st');
        const token = await exchange({ location, clientId, redirectUri, verifier });
        expect(token.scope).toBe(scope);
        expect(decodeJwt(token.access_token)).toMatchObject({
            sub: clientDid,
            grant_id: approval.grantId,
            client_id: clientId,
        });

        const resolved = await resolveBearerToGrant(harness.deps, tokenConfig, token.access_token);
        expect(resolved.ok).toBe(true);
        if (resolved.ok) {
            expect(resolved.auth.clientDid).toBe(clientDid);
            expect(resolved.auth.grant.grantId).toBe(approval.grantId);
            expect(resolved.auth.grant.subjectDid).toBe(SUBJECT_DID);
        }
    });

    it('revoking the grant through the normal service stops the token (401 revoked_grant)', async () => {
        const redirectUri = 'http://127.0.0.1/cb-revoke';
        const { clientId, verifier, approval, assertion } = await approved({
            redirectUri,
            scope: 'hcp:education_learner_profile:read',
        });
        const done = await complete(assertion);
        const token = await exchange({
            location: done.headers.get('location')!,
            clientId,
            redirectUri,
            verifier,
        });

        await revokeGrant(harness.deps, subject, approval.grantId);

        const resolved = await resolveBearerToGrant(harness.deps, tokenConfig, token.access_token);
        expect(resolved).toEqual({ ok: false, status: 401, error: 'revoked_grant' });
        const mcp = await fetch(`${baseUrl}${HCP_MCP_PATH}`, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                accept: 'application/json, text/event-stream',
                authorization: `Bearer ${token.access_token}`,
            },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
        });
        expect(mcp.status).toBe(401);
    });

    it('the grant subject is always the authenticated caller', async () => {
        const other: HcpV1Caller = {
            did: 'did:key:z6MkOtherPerson',
            subjectDid: 'did:key:z6MkOtherPerson',
        };
        const { approval, assertion } = await approved({
            redirectUri: 'http://127.0.0.1/cb-caller',
            scope: 'hcp:general_preferences:read',
            caller: other,
        });
        expect((await harness.store.getGrant(approval.grantId))!.subjectDid).toBe(
            'did:key:z6MkOtherPerson'
        );
        expect(decodeJwt(assertion).sub).toBe('did:key:z6MkOtherPerson');

        // A profile-less caller (an agent) cannot allow anything.
        const clientId = await register('http://127.0.0.1/cb-agent');
        const { location } = await authorize({
            clientId,
            redirectUri: 'http://127.0.0.1/cb-agent',
            verifier: createCodeVerifier(),
        });
        await expect(
            approveOAuthRequest(
                harness.deps,
                { did: 'did:key:z6MkAgent', subjectDid: null },
                { ticket: ticketFrom(location) },
                config
            )
        ).rejects.toMatchObject({ type: 'scope-denied' });
    });

    it('approve rejects a tampered, wrong-key, expired, wrong-typ or wrong-issuer ticket', async () => {
        const clientId = await register('http://127.0.0.1/cb-badticket');
        const { location } = await authorize({
            clientId,
            redirectUri: 'http://127.0.0.1/cb-badticket',
            verifier: createCodeVerifier(),
        });
        const ticket = ticketFrom(location);
        const claims = decodeJwt(ticket);
        const sign = (payload: Record<string, unknown>, signer: HcpTokenSigner = SIGNER) =>
            signer.signJwt(payload, 'JWT');
        const now = Math.floor(Date.now() / 1000);

        const [head, , sig] = ticket.split('.');
        const tamperedBody = Buffer.from(
            JSON.stringify({ ...claims, client_did: 'did:key:z6MkAttacker' })
        ).toString('base64url');
        const bad = [
            `${head}.${tamperedBody}.${sig}`,
            await sign(claims, OTHER_SIGNER),
            await sign({ ...claims, iat: now - 1200, exp: now - 600 }),
            await sign({ ...claims, typ: CONSENT_ASSERTION_TYP }),
            await sign({ ...claims, iss: 'http://127.0.0.1:1' }),
            await sign({ ...claims, aud: baseUrl }),
            'not-a-jwt',
        ];
        for (const candidate of bad) {
            await expect(
                approveOAuthRequest(harness.deps, subject, { ticket: candidate }, config)
            ).rejects.toMatchObject({ type: 'malformed-request' });
        }
        // The real one still works: nothing above consumed anything.
        await expect(
            approveOAuthRequest(harness.deps, subject, { ticket }, config)
        ).resolves.toMatchObject({ grantId: expect.any(String) });
    });

    it('complete fails without, or with a bad, expired, wrong-aud or wrong-typ assertion', async () => {
        const redirectUri = 'http://127.0.0.1/cb-badassert';
        const { assertion, clientId, verifier } = await approved({
            redirectUri,
            scope: 'hcp:general_preferences:read',
        });
        const claims = decodeJwt(assertion);
        const sign = (payload: Record<string, unknown>, signer: HcpTokenSigner = SIGNER) =>
            signer.signJwt(payload, 'JWT');
        const now = Math.floor(Date.now() / 1000);

        const missing = await complete(null);
        expect(missing.status).toBe(400);
        expect(((await missing.json()) as { error: string }).error).toBe('invalid_request');

        const bad = [
            await sign(claims, OTHER_SIGNER),
            await sign({ ...claims, iat: now - 600, exp: now - 300 }),
            await sign({ ...claims, aud: 'http://127.0.0.1:1' }),
            await sign({ ...claims, typ: 'hcp-oauth-request' }),
            'not-a-jwt',
        ];
        for (const candidate of bad) {
            const res = await complete(candidate);
            expect(res.status).toBe(400);
            expect(((await res.json()) as { error: string }).error).toBe('access_denied');
        }

        // Bad assertions consume nothing: the real one still completes.
        const done = await complete(assertion);
        expect(done.status).toBe(302);
        await exchange({
            location: done.headers.get('location')!,
            clientId,
            redirectUri,
            verifier,
        });
    });

    it('complete refuses an assertion whose subject does not own the grant', async () => {
        const redirectUri = 'http://127.0.0.1/cb-sub';
        const { assertion } = await approved({
            redirectUri,
            scope: 'hcp:general_preferences:read',
        });
        const claims = decodeJwt(assertion);
        const forged = await signConsentAssertion(
            { signer: SIGNER, issuerUrl: baseUrl },
            {
                requestId: claims.request_id as string,
                grantId: claims.grant_id as string,
                subjectDid: 'did:key:z6MkSomeoneElse',
            }
        );
        const res = await complete(forged);
        expectErrorRedirect(res, redirectUri, 'access_denied', 'grant not found for subject');
        // The request is used up: the real assertion cannot complete it afterwards.
        const after = await complete(assertion);
        expect(after.status).toBe(400);
        expect(after.headers.get('location')).toBeNull();
    });

    it('complete refuses a replayed assertion (the pending request is single-use)', async () => {
        const { assertion } = await approved({
            redirectUri: 'http://127.0.0.1/cb-replay',
            scope: 'hcp:general_preferences:read',
        });
        expect((await complete(assertion)).status).toBe(302);
        const again = await complete(assertion);
        expect(again.status).toBe(400);
        expect(((await again.json()) as { error: string }).error).toBe('invalid_request');
    });

    it("complete refuses a grant issued to a different OAuth client's DID", async () => {
        const a = await approved({
            redirectUri: 'http://127.0.0.1/cb-client-a',
            scope: 'hcp:general_preferences:read',
        });
        const clientB = await register('http://127.0.0.1/cb-client-b');
        const { location } = await authorize({
            clientId: clientB,
            redirectUri: 'http://127.0.0.1/cb-client-b',
            scope: 'hcp:general_preferences:read',
            verifier: createCodeVerifier(),
        });
        const requestB = decodeJwt(ticketFrom(location)).request_id as string;
        // B's pending request, A's grant, the right subject, a valid signature.
        const crossed = await signConsentAssertion(
            { signer: SIGNER, issuerUrl: baseUrl },
            {
                requestId: requestB,
                grantId: a.approval.grantId,
                subjectDid: SUBJECT_DID,
            }
        );
        const res = await complete(crossed);
        // B's own registered redirect_uri (the pending request's), never A's.
        expectErrorRedirect(
            res,
            'http://127.0.0.1/cb-client-b',
            'access_denied',
            'grant was not issued to this client'
        );
    });

    it("Don't allow answers the client access_denied on its redirect_uri, with state", async () => {
        const redirectUri = 'http://127.0.0.1/cb-deny';
        const clientId = await register(redirectUri);
        const { location } = await authorize({
            clientId,
            redirectUri,
            scope: 'hcp:general_preferences:read',
            verifier: createCodeVerifier(),
        });
        const before = await harness.snapshot();
        const denial = await denyOAuthRequest(subject, { ticket: ticketFrom(location) }, config);
        const completeUrl = new URL(denial.completeUrl);
        expect(`${completeUrl.origin}${completeUrl.pathname}`).toBe(
            `${baseUrl}/oauth/consent/complete`
        );
        // Nothing is issued or recorded.
        expect(await harness.snapshot()).toEqual(before);

        const res = await complete(completeUrl.searchParams.get('assertion'));
        expectErrorRedirect(res, redirectUri, 'access_denied', 'the person did not allow access');
        // Single-use like Allow.
        expect((await complete(completeUrl.searchParams.get('assertion'))).status).toBe(400);
    });

    it("Don't allow refuses a bad ticket, and a forged denial redirects nowhere", async () => {
        await expect(denyOAuthRequest(subject, { ticket: 'not-a-jwt' }, config)).rejects.toThrow(
            /invalid or expired/
        );
        const forged = await OTHER_SIGNER.signJwt(
            {
                typ: CONSENT_ASSERTION_TYP,
                request_id: 'whatever',
                error: 'access_denied',
                sub: SUBJECT_DID,
                aud: baseUrl,
                jti: 'j',
                exp: Math.floor(Date.now() / 1000) + 60,
            },
            'JWT'
        );
        const res = await complete(forged);
        expect(res.status).toBe(400);
        expect(res.headers.get('location')).toBeNull();
    });

    it('a failure after the request is known (server error) still redirects with state', async () => {
        const redirectUri = 'http://127.0.0.1/cb-boom';
        const { assertion } = await approved({
            redirectUri,
            scope: 'hcp:general_preferences:read',
        });
        const spy = vi.spyOn(harness.store, 'getGrant').mockRejectedValueOnce(new Error('boom'));
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            expectErrorRedirect(await complete(assertion), redirectUri, 'server_error');
        } finally {
            spy.mockRestore();
            quiet.mockRestore();
        }
    });

    /** POST /oauth/token for a completed sign-in; returns the raw response. */
    const redeem = (opts: {
        location: string;
        clientId: string;
        redirectUri: string;
        verifier: string;
    }) =>
        fetch(`${baseUrl}/oauth/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: formBody({
                grant_type: 'authorization_code',
                code: new URL(opts.location).searchParams.get('code')!,
                redirect_uri: opts.redirectUri,
                client_id: opts.clientId,
                code_verifier: opts.verifier,
                resource: baseUrl,
            }),
        });

    it('re-consent gets a fresh full term and supersedes the old grant; other scopes are left alone', async () => {
        const redirectUri = 'http://127.0.0.1/cb-reconsent';
        const clientId = await register(redirectUri);
        const approve = async (scope: string) => {
            const verifier = createCodeVerifier();
            const { location } = await authorize({ clientId, redirectUri, scope, verifier });
            const approval = await approveOAuthRequest(
                harness.deps,
                subject,
                { ticket: ticketFrom(location) },
                config
            );
            const done = await complete(
                new URL(approval.completeUrl).searchParams.get('assertion')
            );
            expect(done.status).toBe(302);
            // Superseding happens at the successful token exchange.
            await exchange({
                location: done.headers.get('location')!,
                clientId,
                redirectUri,
                verifier,
            });
            return approval;
        };
        const expiresInMs = async (grantId: string) =>
            new Date((await harness.store.getGrant(grantId))!.expiresAt!).getTime() -
            harness.deps.now().getTime();

        const first = await approve('hcp:health_context:read');
        expect(await expiresInMs(first.grantId)).toBe(DEFAULT_MS);

        // 3h55m later the person signs in again: they get a full term, not 5 minutes.
        harness.advance(DEFAULT_MS - 5 * 60 * 1000);
        expect(await expiresInMs(first.grantId)).toBe(5 * 60 * 1000);
        const second = await approve('hcp:health_context:read');
        expect(second.grantId).not.toBe(first.grantId);
        expect(await expiresInMs(second.grantId)).toBe(DEFAULT_MS);

        // The old grant is revoked as superseded (audited), so its tokens stop.
        expect((await harness.store.getGrant(first.grantId))!.status).toBe('revoked');
        const audit = await listAudit(harness.deps, subject, { grantId: first.grantId, limit: 50 });
        expect(audit.events.map(e => [e.eventType, e.data])).toContainEqual([
            'grant.revoked',
            { reason: 'superseded', supersededBy: second.grantId },
        ]);
        const active = (await harness.store.listGrants(SUBJECT_DID, 'active')).filter(
            g => g.client.id === deriveOAuthClientDid(baseUrl, clientId)
        );
        expect(active.map(g => g.grantId)).toEqual([second.grantId]);

        const wider = await approve('hcp:health_context:read hcp:general_preferences:read');
        expect(wider.grantId).not.toBe(second.grantId);
        // A grant with different scopes is left alone, not revoked.
        expect((await harness.store.getGrant(second.grantId))!.status).toBe('active');
    });

    describe('replacement is retry-safe (supersede only at a successful token exchange)', () => {
        const SCOPE = 'hcp:general_preferences:read';
        const statusOf = async (grantId: string) => (await harness.store.getGrant(grantId))!.status;

        /** A started sign-in: registered client + pending request + signed ticket. */
        const start = async (clientId: string, redirectUri: string) => {
            const verifier = createCodeVerifier();
            const { location } = await authorize({ clientId, redirectUri, scope: SCOPE, verifier });
            return { ticket: ticketFrom(location), verifier };
        };
        const approve = (ticket: string) =>
            approveOAuthRequest(harness.deps, subject, { ticket }, config);
        const assertionOf = (approval: { completeUrl: string }) =>
            new URL(approval.completeUrl).searchParams.get('assertion');
        /** A sign-in that reached code issuance (callback received a code). */
        const withCode = async (clientId: string, redirectUri: string) => {
            const { ticket, verifier } = await start(clientId, redirectUri);
            const approval = await approve(ticket);
            const done = await complete(assertionOf(approval));
            expect(done.status).toBe(302);
            const location = done.headers.get('location')!;
            expect(new URL(location).searchParams.get('code')).toBeTruthy();
            return { grantId: approval.grantId, location, verifier, approval };
        };
        /** A finished sign-in (code redeemed) that leaves a working grant. */
        const working = async (clientId: string, redirectUri: string) => {
            const signIn = await withCode(clientId, redirectUri);
            await exchange({ ...signIn, clientId, redirectUri });
            return signIn.grantId;
        };

        it('approving revokes nothing: a ticket that is never completed leaves the working grant alone', async () => {
            const redirectUri = 'http://127.0.0.1/cb-approve-only';
            const clientId = await register(redirectUri);
            const first = await working(clientId, redirectUri);
            harness.advance(1000);

            const { ticket } = await start(clientId, redirectUri);
            const abandoned = await approve(ticket);

            expect(abandoned.grantId).not.toBe(first);
            expect(await statusOf(first)).toBe('active');
        });

        it('an abandoned code (issued, never redeemed) leaves the working grant alone', async () => {
            const redirectUri = 'http://127.0.0.1/cb-abandoned-code';
            const clientId = await register(redirectUri);
            const older = await working(clientId, redirectUri);
            harness.advance(1000);

            const abandoned = await withCode(clientId, redirectUri);

            expect(await statusOf(older)).toBe('active');
            expect(await statusOf(abandoned.grantId)).toBe('active');
        });

        it('a failed exchange leaves the working grant alone', async () => {
            const redirectUri = 'http://127.0.0.1/cb-failed-exchange';
            const clientId = await register(redirectUri);
            const older = await working(clientId, redirectUri);
            harness.advance(1000);

            const signIn = await withCode(clientId, redirectUri);
            const failed = await redeem({
                ...signIn,
                clientId,
                redirectUri,
                verifier: createCodeVerifier(), // wrong PKCE verifier
            });
            expect(failed.status).toBe(400);
            expect(await failed.json()).toMatchObject({ error: 'invalid_grant' });
            expect(await statusOf(older)).toBe('active');

            // The code was single-use: a retry with the right verifier also fails, and
            // still costs nothing.
            expect((await redeem({ ...signIn, clientId, redirectUri })).status).toBe(400);
            expect(await statusOf(older)).toBe('active');
        });

        it('a failed completion leaves the working grant intact', async () => {
            const redirectUri = 'http://127.0.0.1/cb-failed';
            const clientId = await register(redirectUri);
            const older = await working(clientId, redirectUri);
            harness.advance(1000);

            const { ticket } = await start(clientId, redirectUri);
            const approval = await approve(ticket);
            const spy = vi
                .spyOn(harness.store, 'getGrant')
                .mockRejectedValueOnce(new Error('boom'));
            const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            try {
                expectErrorRedirect(
                    await complete(assertionOf(approval)),
                    redirectUri,
                    'server_error'
                );
            } finally {
                spy.mockRestore();
                quiet.mockRestore();
            }
            expect(await statusOf(older)).toBe('active');
        });

        it('a reused ticket or replayed assertion cannot cost the person a working grant', async () => {
            const redirectUri = 'http://127.0.0.1/cb-reuse';
            const clientId = await register(redirectUri);
            const older = await working(clientId, redirectUri);
            harness.advance(1000);

            const { ticket, verifier } = await start(clientId, redirectUri);
            const first = await approve(ticket);
            harness.advance(1000);
            const replay = await approve(ticket); // same ticket, second Allow

            const done = await complete(assertionOf(first));
            expect(done.status).toBe(302);
            await exchange({
                location: done.headers.get('location')!,
                clientId,
                redirectUri,
                verifier,
            });
            expect(await statusOf(older)).toBe('revoked');
            expect(await statusOf(first.grantId)).toBe('active');

            // The replay's request was already used: it fails and revokes nothing.
            expect((await complete(assertionOf(replay))).status).toBe(400);
            expect((await complete(assertionOf(first))).status).toBe(400);
            expect(await statusOf(first.grantId)).toBe('active');
        });

        it('overlapping exchanges for one client converge on the newest grant', async () => {
            const redirectUri = 'http://127.0.0.1/cb-overlap';
            const clientId = await register(redirectUri);
            const base = await working(clientId, redirectUri);
            harness.advance(1000);

            const a = await withCode(clientId, redirectUri);
            harness.advance(1000);
            const b = await withCode(clientId, redirectUri);
            // Codes alone revoke nothing.
            expect(await statusOf(base)).toBe('active');

            const [resB, resA] = await Promise.all([
                redeem({ ...b, clientId, redirectUri }),
                redeem({ ...a, clientId, redirectUri }),
            ]);
            expect(resB.status).toBe(200);
            // A may win or lose its own race with B's supersede; either way B survives.
            expect([200, 400]).toContain(resA.status);
            expect(await statusOf(b.grantId)).toBe('active');
            expect(await statusOf(a.grantId)).toBe('revoked');
            expect(await statusOf(base)).toBe('revoked');
            // Each older grant was revoked exactly once.
            for (const grantId of [a.grantId, base]) {
                const audit = await listAudit(harness.deps, subject, { grantId, limit: 50 });
                expect(audit.events.filter(e => e.eventType === 'grant.revoked')).toHaveLength(1);
            }
        });

        it('the older sign-in redeeming last cannot revive itself or revoke the newer grant', async () => {
            const redirectUri = 'http://127.0.0.1/cb-older-last';
            const clientId = await register(redirectUri);
            const a = await withCode(clientId, redirectUri);
            harness.advance(1000);
            const b = await withCode(clientId, redirectUri);

            expect((await redeem({ ...b, clientId, redirectUri })).status).toBe(200);
            expect(await statusOf(a.grantId)).toBe('revoked');

            const late = await redeem({ ...a, clientId, redirectUri });
            expect(late.status).toBe(400);
            expect(await late.json()).toMatchObject({ error: 'invalid_grant' });
            expect(await statusOf(b.grantId)).toBe('active');
        });

        it('supersede is idempotent: running it again revokes nothing more', async () => {
            const redirectUri = 'http://127.0.0.1/cb-idempotent';
            const clientId = await register(redirectUri);
            const older = await working(clientId, redirectUri);
            harness.advance(1000);
            const newer = await working(clientId, redirectUri);
            expect(await statusOf(older)).toBe('revoked');

            const accepted = (await harness.store.getGrant(newer))!;
            expect(await supersedeEarlierOAuthGrants(harness.deps, accepted, SUBJECT_DID)).toEqual(
                []
            );
            const audit = await listAudit(harness.deps, subject, { grantId: older, limit: 50 });
            expect(audit.events.filter(e => e.eventType === 'grant.revoked')).toHaveLength(1);
        });

        it('sign-ins issued in the same instant never revoke each other', async () => {
            const redirectUri = 'http://127.0.0.1/cb-same-instant';
            const clientId = await register(redirectUri);
            harness.advance(1000);
            const a = await withCode(clientId, redirectUri);
            const b = await withCode(clientId, redirectUri);
            await Promise.all([
                exchange({ ...a, clientId, redirectUri }),
                exchange({ ...b, clientId, redirectUri }),
            ]);
            expect(await statusOf(a.grantId)).toBe('active');
            expect(await statusOf(b.grantId)).toBe('active');
        });
    });

    it("re-consent cuts off the old grant's token, and revoking the new grant cuts off its own", async () => {
        const redirectUri = 'http://127.0.0.1/cb-relogin-token';
        const clientId = await register(redirectUri);
        const login = async () => {
            const verifier = createCodeVerifier();
            const { location } = await authorize({
                clientId,
                redirectUri,
                scope: 'hcp:general_preferences:read',
                verifier,
            });
            const approval = await approveOAuthRequest(
                harness.deps,
                subject,
                { ticket: ticketFrom(location) },
                config
            );
            const done = await complete(
                new URL(approval.completeUrl).searchParams.get('assertion')
            );
            const token = await exchange({
                location: done.headers.get('location')!,
                clientId,
                redirectUri,
                verifier,
            });
            return { approval, token: token.access_token };
        };
        const resolve = (token: string) => resolveBearerToGrant(harness.deps, tokenConfig, token);

        const old = await login();
        expect((await resolve(old.token)).ok).toBe(true);
        harness.advance(1000);
        const fresh = await login();
        expect(await resolve(old.token)).toEqual({
            ok: false,
            status: 401,
            error: 'revoked_grant',
        });
        expect((await resolve(fresh.token)).ok).toBe(true);

        await revokeGrant(harness.deps, subject, fresh.approval.grantId);
        expect(await resolve(fresh.token)).toEqual({
            ok: false,
            status: 401,
            error: 'revoked_grant',
        });
    });
});

describe('HCP OAuth dev typed consent form', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    const base = () => {
        const harness = makeHarness();
        return {
            store: harness.store,
            hcp: harness.deps,
            issuerUrl: 'http://127.0.0.1:1',
            signer: SIGNER,
            consentAppUrl: APP_URL,
        };
    };

    it('is not served unless devTypedConsent is set (404)', async () => {
        const port = await freePort();
        const server = createServer(createHcpOAuthApp(base()));
        await new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve));
        try {
            const url = `http://127.0.0.1:${port}/oauth/consent`;
            expect((await fetch(`${url}?request_id=x`)).status).toBe(404);
            const post = await fetch(url, {
                method: 'POST',
                headers: { 'content-type': 'application/x-www-form-urlencoded' },
                body: formBody({ request_id: 'x', subject_did: SUBJECT_DID, grant_id: 'g' }),
            });
            expect(post.status).toBe(404);
        } finally {
            await close(server);
        }
    });

    it('refuses to construct with devTypedConsent when NODE_ENV is production', () => {
        vi.stubEnv('NODE_ENV', 'production');
        expect(() => createHcpOAuthApp({ ...base(), devTypedConsent: true })).toThrow(
            /devTypedConsent is not allowed/
        );
        expect(() => createHcpOAuthApp(base())).not.toThrow();
    });
});
