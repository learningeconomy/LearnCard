/**
 * LC-2464 refresh tokens, durations and the production AS surface, end to end over HTTP
 * against the memory store: issuance follows grant_types, rotation, the 30 s grace
 * window, reuse revoking the family (not the grant), grant-bounded lifetimes, and the
 * consent durations (default 4h, ongoing only as a separate opt-in, HCP Draft 3 §6.1.4).
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { decodeProtectedHeader } from 'jose';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { revokeGrant } from '../v1/service/grants';
import {
    OAUTH_DEFAULT_GRANT_DURATION,
    approveOAuthRequest,
    type OAuthGrantDuration,
} from '../v1/service/oauth-consent';
import { OAuthApproveInputSchema } from '../v1/schemas';
import { SUBJECT_DID, makeHarness, subject, type Harness } from '../v1/service/test-harness';
import { createHcpMcpApp } from '../mcp/app';
import { createMemoryKv } from './kv';
import { createCodeChallenge, createCodeVerifier } from './pkce';
import {
    REFRESH_ABSOLUTE_MS,
    REFRESH_GRACE_SECONDS,
    REFRESH_IDLE_MS,
    REFRESH_REUSE_EVENT,
    hashRefreshToken,
} from './refresh';
import { generateLocalSigner } from './signer';
import { ACCESS_TOKEN_TYP, verifyAccessToken } from './tokens';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const SIGNER = generateLocalSigner();
const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();

type TokenBody = {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
};

const startAs = async (harness: Harness, options: { dcrEnabled?: boolean } = {}) => {
    const probe = createServer();
    await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
    const port = (probe.address() as AddressInfo).port;
    await new Promise<void>(resolve => probe.close(() => resolve()));
    const issuer = `http://127.0.0.1:${port}`;
    const server = createServer(
        createHcpMcpApp({
            store: harness.store,
            hcp: harness.deps,
            issuerUrl: issuer,
            resourceUrl: `${issuer}/mcp`,
            signer: SIGNER,
            now: harness.deps.now,
            consentAppUrl: 'http://app.test',
            kv: createMemoryKv(() => harness.deps.now().getTime()),
            dcrEnabled: options.dcrEnabled,
        })
    );
    await new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve));
    return { issuer, resource: `${issuer}/mcp`, server };
};

describe('HCP OAuth refresh tokens and durations (LC-2464)', () => {
    let harness: Harness;
    let server: Server;
    let issuer = '';
    let resource = '';

    beforeEach(async () => {
        harness = makeHarness();
        ({ server, issuer, resource } = await startAs(harness));
    });
    const stop = () => new Promise<void>(resolve => server.close(() => resolve()));
    afterEach(stop);

    const register = async (grantTypes?: string[]) => {
        const res = await fetch(`${issuer}/oauth/register`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                redirect_uris: ['http://127.0.0.1/callback'],
                client_name: 'Refresh test',
                ...(grantTypes ? { grant_types: grantTypes } : {}),
            }),
        });
        expect(res.status).toBe(201);
        return (await res.json()) as { client_id: string; grant_types: string[] };
    };

    /** Full sign-in: authorize, the person allows with `duration`, complete, exchange. */
    const signIn = async (
        clientId: string,
        approve: { duration?: OAuthGrantDuration; confirmOngoing?: boolean } = {},
        scope = 'hcp:general_preferences:read'
    ) => {
        const verifier = createCodeVerifier();
        const url = new URL(`${issuer}/oauth/authorize`);
        url.search = new URLSearchParams({
            response_type: 'code',
            client_id: clientId,
            redirect_uri: 'http://127.0.0.1:5555/callback',
            code_challenge: createCodeChallenge(verifier),
            code_challenge_method: 'S256',
            resource,
            state: 'st',
            scope,
        }).toString();
        const authorized = await fetch(url, { redirect: 'manual' });
        expect(authorized.status).toBe(302);
        const ticket = new URL(authorized.headers.get('location')!).searchParams.get(
            'oauth_request'
        )!;
        const approval = await approveOAuthRequest(
            harness.deps,
            subject,
            { ticket, ...approve },
            { signer: SIGNER, issuers: [issuer] }
        );
        const done = await fetch(approval.completeUrl, { redirect: 'manual' });
        const code = new URL(done.headers.get('location')!).searchParams.get('code')!;
        const res = await fetch(`${issuer}/oauth/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: form({
                grant_type: 'authorization_code',
                code,
                redirect_uri: 'http://127.0.0.1:5555/callback',
                client_id: clientId,
                code_verifier: verifier,
                resource,
            }),
        });
        expect(res.status).toBe(200);
        return { grantId: approval.grantId, tokens: (await res.json()) as TokenBody };
    };

    const refresh = async (
        clientId: string,
        refreshToken: string,
        extra: Record<string, string> = {}
    ) => {
        const res = await fetch(`${issuer}/oauth/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: form({
                grant_type: 'refresh_token',
                refresh_token: refreshToken,
                client_id: clientId,
                ...extra,
            }),
        });
        return { status: res.status, body: (await res.json()) as TokenBody };
    };

    it('issues a refresh token only to clients whose grant_types include refresh_token', async () => {
        const plain = await register();
        expect(plain.grant_types).toEqual(['authorization_code']);
        expect((await signIn(plain.client_id)).tokens.refresh_token).toBeUndefined();

        const refreshing = await register(['authorization_code', 'refresh_token', 'implicit']);
        expect(refreshing.grant_types).toEqual(['authorization_code', 'refresh_token']);
        const { tokens } = await signIn(refreshing.client_id);
        expect(tokens.refresh_token).toMatch(/^hcp_rt_/);
        // Only the hash is stored.
        const stored = await harness.store.getRefreshToken(hashRefreshToken(tokens.refresh_token!));
        expect(stored).toMatchObject({
            status: 'active',
            resource,
            clientId: refreshing.client_id,
        });
        expect(JSON.stringify(stored)).not.toContain(tokens.refresh_token!);
    });

    it('accepts offline_access as a scope and ignores it', async () => {
        const client = await register(['authorization_code', 'refresh_token']);
        const { tokens } = await signIn(
            client.client_id,
            {},
            'hcp:general_preferences:read offline_access'
        );
        expect(tokens.scope).toBe('hcp:general_preferences:read');
        expect(tokens.refresh_token).toBeDefined();
    });

    it('access tokens are ES384 at+jwt (RFC 9068), 15 minutes, and the verifier requires the typ', async () => {
        const client = await register(['authorization_code', 'refresh_token']);
        const { tokens } = await signIn(client.client_id);
        expect(decodeProtectedHeader(tokens.access_token!)).toMatchObject({
            alg: 'ES384',
            typ: ACCESS_TOKEN_TYP,
        });
        expect(tokens.expires_in).toBe(900);
        const config = { signer: SIGNER, issuerUrl: issuer, resourceUrl: resource };
        expect((await verifyAccessToken(config, tokens.access_token!)).ok).toBe(true);
        // Same claims, signed by the same key, but typ JWT: refused.
        const [, body] = tokens.access_token!.split('.');
        const retyped = await SIGNER.signJwt(
            JSON.parse(Buffer.from(body!, 'base64url').toString()),
            'JWT'
        );
        expect(await verifyAccessToken(config, retyped)).toEqual({
            ok: false,
            error: 'invalid_token',
        });
    });

    it('rotates on every use; the new access token works and the old refresh token is spent', async () => {
        const client = await register(['authorization_code', 'refresh_token']);
        const { tokens } = await signIn(client.client_id);
        const first = await refresh(client.client_id, tokens.refresh_token!);
        expect(first.status).toBe(200);
        expect(first.body.refresh_token).not.toBe(tokens.refresh_token);
        const mcp = await fetch(`${resource}`, {
            method: 'POST',
            headers: {
                authorization: `Bearer ${first.body.access_token}`,
                'content-type': 'application/json',
                accept: 'application/json, text/event-stream',
            },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
        });
        expect(mcp.status).toBe(200);
        const old = await harness.store.getRefreshToken(hashRefreshToken(tokens.refresh_token!));
        expect(old).toMatchObject({
            status: 'rotated',
            replacedByHash: hashRefreshToken(first.body.refresh_token!),
        });
    });

    it('grace: the previous token again within 30 s gets the same new pair, idempotently', async () => {
        const client = await register(['authorization_code', 'refresh_token']);
        const { tokens, grantId } = await signIn(client.client_id);
        const first = await refresh(client.client_id, tokens.refresh_token!);
        harness.advance((REFRESH_GRACE_SECONDS - 5) * 1000);
        const again = await refresh(client.client_id, tokens.refresh_token!);
        const third = await refresh(client.client_id, tokens.refresh_token!);
        expect(again).toEqual(first);
        expect(third).toEqual(first);
        // Nothing was revoked and the successor still works.
        expect((await harness.store.getGrant(grantId))!.status).toBe('active');
        expect((await refresh(client.client_id, first.body.refresh_token!)).status).toBe(200);
    });

    it('grace: two concurrent refreshes of one token both get the same pair', async () => {
        const client = await register(['authorization_code', 'refresh_token']);
        const { tokens } = await signIn(client.client_id);
        const [a, b, c] = await Promise.all([
            refresh(client.client_id, tokens.refresh_token!),
            refresh(client.client_id, tokens.refresh_token!),
            refresh(client.client_id, tokens.refresh_token!),
        ]);
        expect(a.status).toBe(200);
        expect(b).toEqual(a);
        expect(c).toEqual(a);
    });

    it('reuse after the grace window revokes the family, records it, and leaves the grant alone', async () => {
        const client = await register(['authorization_code', 'refresh_token']);
        const { tokens, grantId } = await signIn(client.client_id);
        const first = await refresh(client.client_id, tokens.refresh_token!);
        harness.advance((REFRESH_GRACE_SECONDS + 1) * 1000);

        const replay = await refresh(client.client_id, tokens.refresh_token!);
        expect(replay).toEqual({
            status: 400,
            body: { error: 'invalid_grant', error_description: 'refresh token was already used' },
        });
        // The successor dies with the family; the HCP grant survives.
        expect((await refresh(client.client_id, first.body.refresh_token!)).body.error).toBe(
            'invalid_grant'
        );
        expect((await harness.store.getGrant(grantId))!.status).toBe('active');
        const events = await harness.store.listEvents(
            SUBJECT_DID,
            { eventTypes: [REFRESH_REUSE_EVENT] },
            { limit: 10 }
        );
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({ grantId, initiator: { role: 'hcp-provider' } });
        // A fresh sign-in still works: the person's consent was not what leaked.
        expect((await signIn(client.client_id)).tokens.refresh_token).toBeDefined();
    });

    it('grace covers only the immediately previous token: an older one is reuse', async () => {
        const client = await register(['authorization_code', 'refresh_token']);
        const { tokens } = await signIn(client.client_id);
        const first = await refresh(client.client_id, tokens.refresh_token!);
        const second = await refresh(client.client_id, first.body.refresh_token!);
        expect(second.status).toBe(200);
        // Within 30 s, but RT0's successor RT1 is already spent: revoke.
        const replay = await refresh(client.client_id, tokens.refresh_token!);
        expect(replay.body.error).toBe('invalid_grant');
        expect((await refresh(client.client_id, second.body.refresh_token!)).body.error).toBe(
            'invalid_grant'
        );
    });

    /** Makes the store's next rotation throw, as a failed Neo4j write would. */
    const failNextRotation = () => {
        const rotate = harness.store.rotateRefreshToken.bind(harness.store);
        let failed = false;
        harness.store.rotateRefreshToken = async (...args) => {
            if (failed) return rotate(...args);
            failed = true;
            throw new Error('injected rotation failure');
        };
    };

    /** A refresh whose response may not be JSON (a store failure is a bare 500). */
    const refreshRaw = async (clientId: string, refreshToken: string) => {
        const res = await fetch(`${issuer}/oauth/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: form({
                grant_type: 'refresh_token',
                refresh_token: refreshToken,
                client_id: clientId,
            }),
        });
        const text = await res.text();
        let body: TokenBody = {};
        try {
            body = JSON.parse(text) as TokenBody;
        } catch {
            // not JSON
        }
        return { status: res.status, body };
    };

    /** Every refresh token a 200 hands out must be a committed, active store record. */
    const expectCommitted = async (oldToken: string, issued: string) => {
        expect(await harness.store.getRefreshToken(hashRefreshToken(issued))).toMatchObject({
            status: 'active',
        });
        expect(await harness.store.getRefreshToken(hashRefreshToken(oldToken))).toMatchObject({
            status: 'rotated',
            replacedByHash: hashRefreshToken(issued),
        });
    };

    describe('rotation commits before any successor is handed out (review of 39de914b7)', () => {
        it('a failed rotation leaves the old token active and no successor anywhere', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens } = await signIn(client.client_id);
            failNextRotation();
            const failed = await refreshRaw(client.client_id, tokens.refresh_token!);
            expect(failed.status).toBe(500);
            expect(failed.body.refresh_token).toBeUndefined();
            expect(
                await harness.store.getRefreshToken(hashRefreshToken(tokens.refresh_token!))
            ).toMatchObject({ status: 'active', replacedByHash: null });
        });

        it('the retry after a failed rotation gets a successor that is stored and active', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens } = await signIn(client.client_id);
            failNextRotation();
            expect((await refreshRaw(client.client_id, tokens.refresh_token!)).status).toBe(500);

            const retry = await refresh(client.client_id, tokens.refresh_token!);
            expect(retry.status).toBe(200);
            await expectCommitted(tokens.refresh_token!, retry.body.refresh_token!);
            // And the successor really works.
            expect((await refresh(client.client_id, retry.body.refresh_token!)).status).toBe(200);
        });

        it('a request racing a failed rotation never gets the uncommitted pair', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens } = await signIn(client.client_id);
            failNextRotation();
            const results = await Promise.all([
                refreshRaw(client.client_id, tokens.refresh_token!),
                refreshRaw(client.client_id, tokens.refresh_token!),
            ]);
            for (const result of results.filter(r => r.status === 200))
                await expectCommitted(tokens.refresh_token!, result.body.refresh_token!);
        });
    });

    describe('the grace window re-reads the grant live (review of 39de914b7)', () => {
        it('a grace retry after the grant is revoked gets invalid_grant, not the cached pair', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens, grantId } = await signIn(client.client_id);
            const first = await refresh(client.client_id, tokens.refresh_token!);
            expect(first.status).toBe(200);
            await revokeGrant(harness.deps, subject, grantId);
            expect((await harness.store.getGrant(grantId))!.status).toBe('revoked');

            harness.advance(5 * 1000); // well inside the grace window
            expect(await refresh(client.client_id, tokens.refresh_token!)).toEqual({
                status: 400,
                body: { error: 'invalid_grant', error_description: 'grant no longer active' },
            });
            // The family is dead too, as on the active-token path.
            expect(
                await harness.store.getRefreshToken(hashRefreshToken(first.body.refresh_token!))
            ).toMatchObject({ status: 'revoked', revokedReason: 'grant_inactive' });
        });

        it('a grace retry after a temporary grant expires gets invalid_grant', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens } = await signIn(client.client_id, { duration: '1h' });
            harness.advance(HOUR - 10 * 1000); // 10 s before the grant ends
            const first = await refresh(client.client_id, tokens.refresh_token!);
            expect(first.status).toBe(200);

            harness.advance(15 * 1000); // still inside the 30 s grace, but past the grant
            expect((await refresh(client.client_id, tokens.refresh_token!)).body.error).toBe(
                'invalid_grant'
            );
        });

        it('a grace retry against a live grant still gets the same pair and revokes nothing', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens, grantId } = await signIn(client.client_id);
            const first = await refresh(client.client_id, tokens.refresh_token!);
            harness.advance(5 * 1000);
            expect(await refresh(client.client_id, tokens.refresh_token!)).toEqual(first);
            expect((await harness.store.getGrant(grantId))!.status).toBe('active');
            await expectCommitted(tokens.refresh_token!, first.body.refresh_token!);
        });
    });

    describe('grace responses are bound to the effective scope (review of a86d3cc9a)', () => {
        const PREFS = 'hcp:general_preferences:read';
        const HEALTH = 'hcp:health_context:read';

        it('rotated-token grace: a retry with a scope outside the grant is invalid_scope', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens } = await signIn(client.client_id, {}, PREFS);
            const first = await refresh(client.client_id, tokens.refresh_token!);
            expect(first.status).toBe(200);

            harness.advance(5 * 1000);
            const retry = await refresh(client.client_id, tokens.refresh_token!, {
                scope: HEALTH,
            });
            expect(retry.status).toBe(400);
            expect(retry.body.error).toBe('invalid_scope');
            expect(retry.body.access_token).toBeUndefined();
        });

        it('rotated-token grace: a retry with the same effective scope still gets the same pair', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens } = await signIn(client.client_id, {}, `${PREFS} ${HEALTH}`);
            const first = await refresh(client.client_id, tokens.refresh_token!, { scope: PREFS });
            expect(first.status).toBe(200);
            expect(first.body.scope).toBe(PREFS);

            harness.advance(5 * 1000);
            expect(
                await refresh(client.client_id, tokens.refresh_token!, { scope: PREFS })
            ).toEqual(first);
        });

        it('rotated-token grace: a retry asking for a different valid scope is invalid_scope, and nothing is revoked', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens, grantId } = await signIn(client.client_id, {}, `${PREFS} ${HEALTH}`);
            const first = await refresh(client.client_id, tokens.refresh_token!);
            expect(first.status).toBe(200);

            harness.advance(5 * 1000);
            const retry = await refresh(client.client_id, tokens.refresh_token!, { scope: PREFS });
            expect(retry.status).toBe(400);
            expect(retry.body.error).toBe('invalid_scope');
            expect(retry.body.access_token).toBeUndefined();
            // Not reuse: the successor still works, and the grant is untouched.
            expect((await refresh(client.client_id, first.body.refresh_token!)).status).toBe(200);
            expect((await harness.store.getGrant(grantId))!.status).toBe('active');
        });

        /**
         * Holds every refresh at the rotation call until `count` requests are there, so
         * all of them read the token as active and all but one lose the rotation.
         */
        const gateRotations = (count: number) => {
            const rotate = harness.store.rotateRefreshToken.bind(harness.store);
            let arrived = 0;
            let release = () => {};
            const gate = new Promise<void>(resolve => (release = resolve));
            harness.store.rotateRefreshToken = async (...args) => {
                arrived += 1;
                if (arrived >= count) release();
                await gate;
                return rotate(...args);
            };
        };

        it('concurrent loser: gets the winner’s pair only when its effective scope is the same', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens } = await signIn(client.client_id, {}, `${PREFS} ${HEALTH}`);
            gateRotations(2);
            const [a, b] = await Promise.all([
                refresh(client.client_id, tokens.refresh_token!, { scope: `${HEALTH} ${PREFS}` }),
                refresh(client.client_id, tokens.refresh_token!, { scope: `${PREFS} ${HEALTH}` }),
            ]);
            expect(a.status).toBe(200);
            expect(b).toEqual(a);
        });

        it('concurrent loser: a narrower valid scope than the winner’s is invalid_scope', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens, grantId } = await signIn(client.client_id, {}, `${PREFS} ${HEALTH}`);
            gateRotations(2);
            const results = await Promise.all([
                refresh(client.client_id, tokens.refresh_token!),
                refresh(client.client_id, tokens.refresh_token!, { scope: PREFS }),
            ]);
            const [full, narrow] = results;
            const winner = [full, narrow].find(r => r.status === 200)!;
            expect(winner).toBeDefined();
            if (winner === full) {
                // The loser asked for PREFS only; it must not receive the broader pair.
                expect(narrow.status).toBe(400);
                expect(narrow.body.error).toBe('invalid_scope');
            } else {
                // The narrower request won: the full-scope loser must not get a narrower pair.
                expect(full.status).toBe(400);
                expect(full.body.error).toBe('invalid_scope');
            }
            expect((await harness.store.getGrant(grantId))!.status).toBe('active');
        });

        it('concurrent: a request with a scope outside the grant is invalid_scope', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens } = await signIn(client.client_id, {}, PREFS);
            gateRotations(1);
            const [ok, bad] = await Promise.all([
                refresh(client.client_id, tokens.refresh_token!),
                refresh(client.client_id, tokens.refresh_token!, { scope: HEALTH }),
            ]);
            expect(ok.status).toBe(200);
            expect(bad.status).toBe(400);
            expect(bad.body.error).toBe('invalid_scope');
        });
    });

    it('is bound to its client, resource and scope', async () => {
        const client = await register(['authorization_code', 'refresh_token']);
        const other = await register(['authorization_code', 'refresh_token']);
        const { tokens } = await signIn(client.client_id);
        expect((await refresh(other.client_id, tokens.refresh_token!)).body.error).toBe(
            'invalid_grant'
        );
        expect(
            (
                await refresh(client.client_id, tokens.refresh_token!, {
                    resource: 'http://elsewhere.test/mcp',
                })
            ).body.error
        ).toBe('invalid_target');
        expect(
            (
                await refresh(client.client_id, tokens.refresh_token!, {
                    scope: 'hcp:health_context:read',
                })
            ).body.error
        ).toBe('invalid_scope');
        // None of those spent it.
        expect((await refresh(client.client_id, tokens.refresh_token!)).status).toBe(200);
    });

    it('stops the moment the grant is revoked (§6.2.2)', async () => {
        const client = await register(['authorization_code', 'refresh_token']);
        const { tokens, grantId } = await signIn(client.client_id);
        await revokeGrant(harness.deps, subject, grantId);
        expect((await refresh(client.client_id, tokens.refresh_token!)).body).toMatchObject({
            error: 'invalid_grant',
        });
    });

    it('a client that authenticates is invalid_client (public clients only)', async () => {
        const client = await register(['authorization_code', 'refresh_token']);
        const { tokens } = await signIn(client.client_id);
        expect(
            (await refresh(client.client_id, tokens.refresh_token!, { client_secret: 'x' })).status
        ).toBe(401);
    });

    describe('durations (Taylor, 2 Dec 2026; HCP Draft 3 §6.1.4)', () => {
        it('defaults to 4h when the person picks nothing', async () => {
            expect(OAUTH_DEFAULT_GRANT_DURATION).toBe('4h');
            const client = await register(['authorization_code', 'refresh_token']);
            const { grantId } = await signIn(client.client_id);
            const grant = (await harness.store.getGrant(grantId))!;
            expect(grant.grantType).toBe('temporary');
            expect(Date.parse(grant.expiresAt!) - harness.deps.now().getTime()).toBe(4 * HOUR);
        });

        it.each([
            ['1h', 1],
            ['4h', 4],
            ['24h', 24],
        ] as const)('%s makes a temporary grant of that length', async (duration, hours) => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { grantId } = await signIn(client.client_id, { duration });
            const grant = (await harness.store.getGrant(grantId))!;
            expect(Date.parse(grant.expiresAt!) - harness.deps.now().getTime()).toBe(hours * HOUR);
        });

        it('only offers 1h, 4h, 24h and ongoing: anything longer is refused at the API', () => {
            for (const duration of ['48h', '7d', '1y', ''])
                expect(OAuthApproveInputSchema.safeParse({ ticket: 't', duration }).success).toBe(
                    false
                );
            for (const duration of ['1h', '4h', '24h', 'ongoing'])
                expect(OAuthApproveInputSchema.safeParse({ ticket: 't', duration }).success).toBe(
                    true
                );
        });

        it('ongoing needs its own confirmation, never implied by the choice alone', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            await expect(signIn(client.client_id, { duration: 'ongoing' })).rejects.toMatchObject({
                type: 'malformed-request',
            });
            const { grantId } = await signIn(client.client_id, {
                duration: 'ongoing',
                confirmOngoing: true,
            });
            const grant = (await harness.store.getGrant(grantId))!;
            expect(grant.grantType).toBe('persistent');
            expect(grant.expiresAt).toBeNull();
        });

        it('a temporary grant’s refresh token never outlives the grant, and refresh after it is refused', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens, grantId } = await signIn(client.client_id, { duration: '1h' });
            const grant = (await harness.store.getGrant(grantId))!;
            const stored = (await harness.store.getRefreshToken(
                hashRefreshToken(tokens.refresh_token!)
            ))!;
            expect(stored.absoluteExpiresAt).toBe(grant.expiresAt);
            expect(Date.parse(stored.idleExpiresAt)).toBeLessThanOrEqual(
                Date.parse(grant.expiresAt!)
            );

            // Rotation keeps the clamp.
            harness.advance(30 * 60 * 1000);
            const rotated = await refresh(client.client_id, tokens.refresh_token!);
            expect(rotated.status).toBe(200);
            const next = (await harness.store.getRefreshToken(
                hashRefreshToken(rotated.body.refresh_token!)
            ))!;
            expect(next.absoluteExpiresAt).toBe(grant.expiresAt);

            harness.advance(31 * 60 * 1000); // past the grant's expiry
            expect((await refresh(client.client_id, rotated.body.refresh_token!)).body.error).toBe(
                'invalid_grant'
            );
        });

        it('an ongoing grant’s refresh tokens die after 14 idle days', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens } = await signIn(client.client_id, {
                duration: 'ongoing',
                confirmOngoing: true,
            });
            harness.advance(REFRESH_IDLE_MS - HOUR);
            const used = await refresh(client.client_id, tokens.refresh_token!);
            expect(used.status).toBe(200); // used within 14 days: the idle clock restarts
            harness.advance(REFRESH_IDLE_MS + HOUR);
            expect((await refresh(client.client_id, used.body.refresh_token!)).body).toMatchObject({
                error: 'invalid_grant',
                error_description: 'refresh token expired',
            });
        });

        it('an ongoing grant’s refresh family ends 90 days after sign-in, however often it is used', async () => {
            const client = await register(['authorization_code', 'refresh_token']);
            const { tokens } = await signIn(client.client_id, {
                duration: 'ongoing',
                confirmOngoing: true,
            });
            let token = tokens.refresh_token!;
            const first = (await harness.store.getRefreshToken(hashRefreshToken(token)))!;
            expect(Date.parse(first.absoluteExpiresAt) - harness.deps.now().getTime()).toBe(
                REFRESH_ABSOLUTE_MS
            );
            for (let day = 0; day < 89; day += 10) {
                harness.advance(10 * DAY);
                const next = await refresh(client.client_id, token);
                if (next.status !== 200) break;
                token = next.body.refresh_token!;
                const stored = (await harness.store.getRefreshToken(hashRefreshToken(token)))!;
                expect(stored.absoluteExpiresAt).toBe(first.absoluteExpiresAt);
            }
            harness.advance(DAY);
            expect((await refresh(client.client_id, token)).body.error).toBe('invalid_grant');
        });
    });

    describe('metadata and discovery', () => {
        it('PRM lives at the path-inserted URL and names the resource exactly (RFC 9728 §3)', async () => {
            for (const path of [
                '/.well-known/oauth-protected-resource/mcp',
                '/.well-known/oauth-protected-resource',
            ]) {
                const prm = (await (await fetch(`${issuer}${path}`)).json()) as Record<
                    string,
                    unknown
                >;
                expect(prm.resource).toBe(resource);
                expect(prm.authorization_servers).toEqual([issuer]);
            }
            const challenge = (
                await fetch(resource, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: '{}',
                })
            ).headers.get('www-authenticate');
            expect(challenge).toContain(
                `resource_metadata="${issuer}/.well-known/oauth-protected-resource/mcp"`
            );
            expect(challenge).toContain('scope="hcp:general_preferences:read"');
        });

        it('AS metadata advertises jwks_uri, refresh_token and, here, DCR; the JWKS has the public key only', async () => {
            const meta = (await (
                await fetch(`${issuer}/.well-known/oauth-authorization-server`)
            ).json()) as Record<string, unknown>;
            expect(meta).toMatchObject({
                issuer,
                jwks_uri: `${issuer}/.well-known/jwks.json`,
                grant_types_supported: ['authorization_code', 'refresh_token'],
                token_endpoint_auth_methods_supported: ['none'],
                authorization_response_iss_parameter_supported: true,
                registration_endpoint: `${issuer}/oauth/register`,
            });
            expect(meta.scopes_supported).not.toContain('offline_access');
            const jwks = (await (await fetch(`${issuer}/.well-known/jwks.json`)).json()) as {
                keys: Record<string, unknown>[];
            };
            expect(jwks.keys).toEqual((await SIGNER.jwks()).keys);
            expect(jwks.keys[0]).not.toHaveProperty('d');
        });

        it('with DCR off, registration is gone from metadata and the route', async () => {
            await stop();
            harness = makeHarness();
            ({ server, issuer, resource } = await startAs(harness, { dcrEnabled: false }));
            const meta = (await (
                await fetch(`${issuer}/.well-known/oauth-authorization-server`)
            ).json()) as Record<string, unknown>;
            expect(meta).not.toHaveProperty('registration_endpoint');
            const res = await fetch(`${issuer}/oauth/register`, { method: 'POST', body: '{}' });
            expect(res.status).toBe(404);
        });
    });
});
