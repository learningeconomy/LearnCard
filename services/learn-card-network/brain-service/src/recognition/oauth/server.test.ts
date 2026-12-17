import { createHash, generateKeyPairSync } from 'node:crypto';
import { createServer, type Server } from 'node:http';

import { createLocalJWKSet, jwtVerify } from 'jose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CimdError, validateCimdDocument } from '../../oauth/cimd';
import { createMemoryKv, type OAuthKv } from '../../oauth/kv';
import { createCodeChallenge, createCodeVerifier } from '../../oauth/pkce';
import {
    RECOGNITION_OAUTH_AUTHORIZE_PATH,
    RECOGNITION_OAUTH_JWKS_PATH,
    RECOGNITION_OAUTH_METADATA_PATH,
    RECOGNITION_OAUTH_REVOCATION_PATH,
    RECOGNITION_OAUTH_SCOPE,
    RECOGNITION_OAUTH_TOKEN_PATH,
} from './config';
import { createPersonalSendGrant, readPersonalSendGrant } from './personalSendGrant';
import {
    createRecognitionOAuthServer,
    type RecognitionOAuthServer,
    type RecognitionOAuthServerOptions,
} from './server';
import { createRecognitionSigner } from './signer';

const issuerUrl = 'https://brain.example/recognition/oauth';
const resourceUrl = 'https://recognition.example/';
const consentUrl = 'https://learncard.example/recognition/connect';
const clientId = 'https://chatgpt.com/oauth/client.json';
const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
const approval = { subject: 'did:example:org-controller', grantId: 'org-badge-grant' };

const fixtureClient = validateCimdDocument(
    clientId,
    JSON.stringify({
        client_id: clientId,
        client_name: 'ChatGPT fixture',
        redirect_uris: [redirectUri],
        token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
        token_endpoint_auth_method: 'private_key_jwt',
        grant_types: ['authorization_code', 'refresh_token'],
    })
);

describe('Recognition CIMD OAuth server', () => {
    let http: Server;
    let origin: string;
    let issuer: RecognitionOAuthServer;
    let kv: OAuthKv;
    let signer: ReturnType<typeof createRecognitionSigner>;
    let now: number;
    const privateKey = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
        format: 'pem',
        type: 'pkcs8',
    });
    const resolve = vi.fn(async () => fixtureClient);
    const prepareApproval = async () => ({
        approve: async () => approval,
        revoke: vi.fn(async () => {}),
    });

    const startIssuer = async (
        allowPersonalSendInChat?: RecognitionOAuthServerOptions['allowPersonalSendInChat']
    ) => {
        signer = createRecognitionSigner(privateKey.toString());
        issuer = createRecognitionOAuthServer({
            issuerUrl,
            resourceUrl,
            consentUrl,
            signer,
            kv,
            cimd: { resolve },
            now: () => new Date(now),
            allowPersonalSendInChat,
        });
        http = createServer(issuer.app);
        await new Promise<void>(resolveServer => http.listen(0, '127.0.0.1', resolveServer));
        const address = http.address();
        if (!address || typeof address === 'string') throw new Error('Expected a listening port');
        origin = 'http://127.0.0.1:' + address.port;
    };
    const closeIssuer = async () =>
        new Promise<void>((resolveClose, reject) =>
            http.close(error => (error ? reject(error) : resolveClose()))
        );

    beforeEach(async () => {
        resolve.mockReset().mockResolvedValue(fixtureClient);
        now = Date.now();
        kv = createMemoryKv(() => now);
        await startIssuer();
    });

    afterEach(closeIssuer);

    const authorize = (verifier: string, overrides: Record<string, string> = {}) => {
        const url = new URL(RECOGNITION_OAUTH_AUTHORIZE_PATH, origin);
        url.search = new URLSearchParams({
            response_type: 'code',
            client_id: clientId,
            redirect_uri: redirectUri,
            state: 'opaque-state',
            resource: resourceUrl,
            scope: RECOGNITION_OAUTH_SCOPE,
            code_challenge: createCodeChallenge(verifier),
            code_challenge_method: 'S256',
            ...overrides,
        }).toString();
        return fetch(url, { redirect: 'manual' });
    };

    const exchange = (code: string, verifier: string, overrides: Record<string, string> = {}) =>
        fetch(new URL(RECOGNITION_OAUTH_TOKEN_PATH, origin), {
            method: 'POST',
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                client_id: clientId,
                redirect_uri: redirectUri,
                resource: resourceUrl,
                code,
                code_verifier: verifier,
                ...overrides,
            }),
        });

    const startConsent = async (verifier: string): Promise<string> => {
        const response = await authorize(verifier);
        expect(response.status).toBe(303);
        const location = new URL(response.headers.get('location')!);
        expect(location.origin + location.pathname).toBe(consentUrl);
        expect(response.headers.get('referrer-policy')).toBe('no-referrer');
        return location.searchParams.get('request')!;
    };

    const refreshAccess = (refreshToken: string, overrides: Record<string, string> = {}) =>
        fetch(new URL(RECOGNITION_OAUTH_TOKEN_PATH, origin), {
            method: 'POST',
            body: new URLSearchParams({
                grant_type: 'refresh_token',
                client_id: clientId,
                refresh_token: refreshToken,
                ...overrides,
            }),
        });

    const chatBinding = {
        clientId,
        subject: 'did:key:z6MkAbc123',
        profileId: 'learner',
    };

    const openChatGrant = async (templatesEnabled?: true) => {
        const allow = vi.fn(
            (client: string, subject: string, profileId: string) =>
                client === clientId &&
                subject === chatBinding.subject &&
                profileId === chatBinding.profileId
        );
        await closeIssuer();
        await startIssuer(allow);
        const grantId = await createPersonalSendGrant(
            kv,
            { ...chatBinding, templatesEnabled },
            Math.floor(now / 1000)
        );
        const verifier = createCodeVerifier();
        const ticket = await startConsent(verifier);
        const decision = await issuer.completeConsent(ticket, async () => ({
            approve: async () => ({
                subject: chatBinding.subject,
                personalProfileId: chatBinding.profileId,
                grantId,
                personalSendInChat: true,
            }),
        }));
        const code = new URL(decision!.redirectUrl).searchParams.get('code')!;
        const response = await exchange(code, verifier);
        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('no-store');
        const tokens = (await response.json()) as {
            access_token: string;
            refresh_token: string;
            expires_in: number;
        };
        expect(tokens.refresh_token).toMatch(/^[A-Za-z0-9_-]{43}$/u);
        return { allow, grantId, ...tokens };
    };

    it('binds rotating refresh to chat consent, the exact client and the original resource', async () => {
        const initial = await openChatGrant();
        const discovery = await fetch(new URL(RECOGNITION_OAUTH_METADATA_PATH, origin));
        expect(await discovery.json()).toMatchObject({
            grant_types_supported: ['authorization_code', 'refresh_token'],
            revocation_endpoint: issuerUrl + '/revoke',
        });

        const hash = createHash('sha256')
            .update(JSON.stringify([clientId, resourceUrl, initial.refresh_token]))
            .digest('hex');
        await expect(kv.get('recognition-oauth:' + issuerUrl + ':refresh:' + hash)).resolves.toBe(
            initial.grantId
        );
        await expect(
            kv.get('recognition-oauth:' + issuerUrl + ':refresh:' + initial.refresh_token)
        ).resolves.toBeNull();

        const wrongClient = await refreshAccess(initial.refresh_token, {
            client_id: 'https://chatgpt.com/oauth/other-client.json',
        });
        expect(await wrongClient.json()).toEqual({ error: 'invalid_grant' });
        const wrongResource = await refreshAccess(initial.refresh_token, {
            resource: 'https://another.example/',
        });
        expect(await wrongResource.json()).toEqual({ error: 'invalid_target' });
        const wrongScope = await refreshAccess(initial.refresh_token, {
            scope: 'recognition:author',
        });
        expect(await wrongScope.json()).toEqual({ error: 'invalid_scope' });

        now += 16 * 60 * 1000;
        const rotated = await refreshAccess(initial.refresh_token);
        expect(rotated.status).toBe(200);
        const tokens = (await rotated.json()) as { access_token: string; refresh_token: string };
        expect(tokens.refresh_token).not.toBe(initial.refresh_token);
        const keys = createLocalJWKSet(await createRecognitionSigner(privateKey.toString()).jwks());
        const { payload } = await jwtVerify(tokens.access_token, keys, {
            algorithms: ['ES256'],
            issuer: issuerUrl,
            audience: resourceUrl,
            typ: 'at+jwt',
            currentDate: new Date(now),
        });
        expect(payload).toMatchObject({
            aud: resourceUrl,
            sub: chatBinding.subject,
            grant_id: initial.grantId,
            client_id: clientId,
            personal_profile_id: chatBinding.profileId,
            personal_send_in_chat: true,
            scope: RECOGNITION_OAUTH_SCOPE,
        });

        expect(payload).not.toHaveProperty('personal_templates_enabled');
        const replay = await refreshAccess(initial.refresh_token);
        expect(await replay.json()).toEqual({ error: 'invalid_grant' });
        await expect(readPersonalSendGrant(kv, initial.grantId)).resolves.toBeUndefined();
        const afterReplay = await refreshAccess(tokens.refresh_token);
        expect(await afterReplay.json()).toEqual({ error: 'invalid_grant' });
    });

    it.each(['signing', 'replacement storage'] as const)(
        'keeps the current refresh token usable after %s fails',
        async failure => {
            const initial = await openChatGrant();
            if (failure === 'signing') {
                vi.spyOn(signer, 'signJwt').mockRejectedValueOnce(new Error('Signing unavailable'));
            } else {
                const setIfAbsent = kv.setIfAbsent.bind(kv);
                let failReplacement = true;
                vi.spyOn(kv, 'setIfAbsent').mockImplementation(async (key, value, ttl) => {
                    if (
                        failReplacement &&
                        key.startsWith('recognition-oauth:' + issuerUrl + ':refresh:')
                    ) {
                        failReplacement = false;
                        throw new Error('Replacement storage unavailable');
                    }
                    return setIfAbsent(key, value, ttl);
                });
            }

            const unavailable = await refreshAccess(initial.refresh_token);
            expect(unavailable.status).toBe(503);
            await expect(readPersonalSendGrant(kv, initial.grantId)).resolves.toBeDefined();
            const retry = await refreshAccess(initial.refresh_token);
            expect(retry.status).toBe(200);
            expect(await retry.json()).toMatchObject({ refresh_token: expect.any(String) });
        }
    );

    it('commits at most one rotation when refreshes overlap', async () => {
        const initial = await openChatGrant();
        const responses = await Promise.all([
            refreshAccess(initial.refresh_token),
            refreshAccess(initial.refresh_token),
        ]);
        expect(responses.map(response => response.status).sort()).toEqual([200, 400]);
        await expect(readPersonalSendGrant(kv, initial.grantId)).resolves.toBeUndefined();
    });

    it('preserves opted-in template permission across token refresh', async () => {
        const initial = await openChatGrant(true);
        const rotated = await refreshAccess(initial.refresh_token);
        expect(rotated.status).toBe(200);
        const refreshed = (await rotated.json()) as { access_token: string };
        const keys = createLocalJWKSet(await createRecognitionSigner(privateKey.toString()).jwks());

        for (const token of [initial.access_token, refreshed.access_token]) {
            const { payload } = await jwtVerify(token, keys, {
                issuer: issuerUrl,
                audience: resourceUrl,
                currentDate: new Date(now),
            });
            expect(payload).toMatchObject({
                personal_send_in_chat: true,
                personal_templates_enabled: true,
                scope: RECOGNITION_OAUTH_SCOPE,
            });
        }
    });

    it('caps access and refresh at the consent expiry', async () => {
        const initial = await openChatGrant();
        const grant = await readPersonalSendGrant(kv, initial.grantId);
        now = (grant!.expiresAt - 60) * 1000;
        const rotated = await refreshAccess(initial.refresh_token, { resource: resourceUrl });
        expect(rotated.status).toBe(200);
        const tokens = (await rotated.json()) as { refresh_token: string; expires_in: number };
        expect(tokens.expires_in).toBe(60);
        now += 60 * 1000;
        const expired = await refreshAccess(tokens.refresh_token);
        expect(await expired.json()).toEqual({ error: 'invalid_grant' });
    });

    it('requires the same personal wallet and profile in the stored chat grant and approval', async () => {
        await closeIssuer();
        await startIssuer(() => true);
        const grantId = await createPersonalSendGrant(kv, chatBinding, Math.floor(now / 1000));
        const ticket = await startConsent(createCodeVerifier());
        const rollback = vi.fn(async () => {});
        await expect(
            issuer.completeConsent(ticket, async () => ({
                approve: async () => ({
                    subject: chatBinding.subject,
                    personalProfileId: 'another-learner',
                    grantId,
                    personalSendInChat: true,
                }),
                revoke: rollback,
            }))
        ).rejects.toThrow('code_storage_failed');
        expect(rollback).toHaveBeenCalledExactlyOnceWith(grantId);
    });

    it('rejects refresh when the operator removes the pilot eligibility', async () => {
        const initial = await openChatGrant();
        initial.allow.mockReturnValue(false);
        expect(await (await refreshAccess(initial.refresh_token)).json()).toEqual({
            error: 'invalid_grant',
        });
    });

    it('revokes a connection with its own client refresh token', async () => {
        const initial = await openChatGrant();
        const revoke = (client: string) =>
            fetch(new URL(RECOGNITION_OAUTH_REVOCATION_PATH, origin), {
                method: 'POST',
                body: new URLSearchParams({
                    client_id: client,
                    token: initial.refresh_token,
                    token_type_hint: 'refresh_token',
                }),
            });
        expect((await revoke('https://chatgpt.com/oauth/other-client.json')).status).toBe(200);
        await expect(readPersonalSendGrant(kv, initial.grantId)).resolves.toBeDefined();
        expect((await revoke(clientId)).status).toBe(200);
        await expect(readPersonalSendGrant(kv, initial.grantId)).resolves.toBeUndefined();
        const revoked = await refreshAccess(initial.refresh_token);
        expect(await revoked.json()).toEqual({ error: 'invalid_grant' });
    });

    it('signs the session design opt-in only for the specific learner consent', async () => {
        const tokenFor = async (sessionDesignOptIn?: true) => {
            const verifier = createCodeVerifier();
            const ticket = await startConsent(verifier);
            const decision = await issuer.completeConsent(ticket, async () => ({
                approve: async () => ({ ...approval, sessionDesignOptIn }),
            }));
            const code = new URL(decision!.redirectUrl).searchParams.get('code')!;
            const response = await exchange(code, verifier);
            expect(response.status).toBe(200);
            const { access_token: token } = (await response.json()) as { access_token: string };
            return token;
        };

        const ordinary = await tokenFor();
        const optedIn = await tokenFor(true);
        const keys = createLocalJWKSet(await createRecognitionSigner(privateKey.toString()).jwks());
        const verify = (token: string) =>
            jwtVerify(token, keys, {
                algorithms: ['ES256'],
                issuer: issuerUrl,
                audience: resourceUrl,
                typ: 'at+jwt',
            });

        expect((await verify(ordinary)).payload).not.toHaveProperty('session_design_opt_in');
        expect((await verify(optedIn)).payload).toMatchObject({
            sub: approval.subject,
            client_id: clientId,
            grant_id: approval.grantId,
            session_design_opt_in: true,
        });
    });

    it('discovers a public-client PKCE issuer with published keys and no registration endpoint', async () => {
        const discovery = await fetch(new URL(RECOGNITION_OAUTH_METADATA_PATH, origin));
        const metadata = await discovery.json();
        expect(metadata).toMatchObject({
            issuer: issuerUrl,
            authorization_endpoint: issuerUrl + '/authorize',
            token_endpoint: issuerUrl + '/token',
            jwks_uri: issuerUrl + '/jwks.json',
            scopes_supported: [RECOGNITION_OAUTH_SCOPE],
            code_challenge_methods_supported: ['S256'],
            token_endpoint_auth_methods_supported: ['none'],
            grant_types_supported: ['authorization_code'],
            authorization_response_iss_parameter_supported: true,
            client_id_metadata_document_supported: true,
        });
        expect(metadata).not.toHaveProperty('registration_endpoint');
        const jwks = await fetch(new URL(RECOGNITION_OAUTH_JWKS_PATH, origin));
        expect(await jwks.json()).toMatchObject({ keys: [{ alg: 'ES256', use: 'sig' }] });
    });

    it('resolves only trusted client metadata origins and redirects only to a registered URI', async () => {
        const verifier = createCodeVerifier();
        const untrusted = await authorize(verifier, {
            client_id: 'https://assistant.example/oauth/client.json',
        });
        expect(untrusted.status).toBe(400);
        expect(await untrusted.json()).toEqual({ error: 'invalid_client' });
        expect(untrusted.headers.has('location')).toBe(false);
        expect(resolve).not.toHaveBeenCalled();

        const mismatch = await authorize(verifier, {
            redirect_uri: 'https://chatgpt.com/different-path',
        });
        expect(mismatch.status).toBe(400);
        expect(mismatch.headers.has('location')).toBe(false);
        expect(resolve).toHaveBeenCalledExactlyOnceWith(clientId);
    });

    it('accepts the client metadata Claude publishes for its connectors', async () => {
        const claudeId = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
        const claudeCallback = 'https://claude.ai/api/mcp/auth_callback';
        // Mirrors the document served at claudeId.
        resolve.mockResolvedValue(
            validateCimdDocument(
                claudeId,
                JSON.stringify({
                    client_id: claudeId,
                    client_name: 'Claude',
                    client_uri: 'https://claude.ai',
                    redirect_uris: [claudeCallback],
                    grant_types: [
                        'authorization_code',
                        'refresh_token',
                        'urn:ietf:params:oauth:grant-type:jwt-bearer',
                    ],
                    response_types: ['code'],
                    token_endpoint_auth_method: 'none',
                })
            )
        );
        const claude = { client_id: claudeId, redirect_uri: claudeCallback };
        const verifier = createCodeVerifier();
        const started = await authorize(verifier, claude);
        const ticket = new URL(started.headers.get('location')!).searchParams.get('request')!;
        expect(await issuer.getPendingRequest(ticket)).toMatchObject({ clientName: 'Claude' });

        const decision = await issuer.completeConsent(ticket, prepareApproval);
        const redirect = new URL(decision!.redirectUrl);
        expect(redirect.origin + redirect.pathname).toBe(claudeCallback);
        const token = await exchange(redirect.searchParams.get('code')!, verifier, claude);
        expect(await token.json()).toMatchObject({ token_type: 'Bearer' });
    });

    it.each([
        ['transient', 503, 'temporarily_unavailable'],
        ['terminal', 400, 'invalid_client'],
    ] as const)(
        'handles a %s client metadata failure without redirecting to an unverified callback',
        async (kind, status, error) => {
            resolve.mockRejectedValueOnce(new CimdError(kind, 'Private fetch diagnostic'));
            const response = await authorize(createCodeVerifier());
            expect(response.status).toBe(status);
            expect(response.headers.has('location')).toBe(false);
            expect(await response.json()).toEqual({ error });
        }
    );

    it.each([
        [{ resource: 'https://recognition.example' }, 'invalid_target'],
        [{ scope: 'recognition:author' }, 'invalid_scope'],
        [{ code_challenge_method: 'plain' }, 'invalid_request'],
    ])('returns %s to the validated client with its issuer and state', async (overrides, error) => {
        const response = await authorize(createCodeVerifier(), overrides);
        expect(response.status).toBe(303);
        const location = new URL(response.headers.get('location')!);
        expect(location.origin + location.pathname).toBe(redirectUri);
        expect(Object.fromEntries(location.searchParams)).toEqual({
            error,
            iss: issuerUrl,
            state: 'opaque-state',
        });
    });

    it('mints one short-lived, exact-resource token for one approved consent request', async () => {
        const verifier = createCodeVerifier();
        const ticket = await startConsent(verifier);
        expect(await issuer.getPendingRequest(ticket)).toMatchObject({
            clientId,
            clientName: 'ChatGPT fixture',
            redirectUri,
            resource: resourceUrl,
            scope: RECOGNITION_OAUTH_SCOPE,
        });
        const approve = vi.fn(async () => approval);
        const prepare = async () => ({ approve, revoke: vi.fn(async () => {}) });
        const decisions = await Promise.all([
            issuer.completeConsent(ticket, prepare),
            issuer.completeConsent(ticket, prepare),
        ]);
        expect(decisions.filter(Boolean)).toHaveLength(1);
        expect(approve).toHaveBeenCalledTimes(1);
        expect(await issuer.getPendingRequest(ticket)).toBeNull();
        const redirect = new URL(decisions.find(Boolean)!.redirectUrl);
        expect(redirect.searchParams.get('iss')).toBe(issuerUrl);
        expect(redirect.searchParams.get('state')).toBe('opaque-state');
        const code = redirect.searchParams.get('code')!;

        const exchanges = await Promise.all([exchange(code, verifier), exchange(code, verifier)]);
        expect(exchanges.map(response => response.status).sort()).toEqual([200, 400]);
        const response = exchanges.find(item => item.ok)!;
        expect(response.headers.get('cache-control')).toBe('no-store');
        const token = await response.json();
        expect(token).toMatchObject({
            token_type: 'Bearer',
            scope: RECOGNITION_OAUTH_SCOPE,
            expires_in: 900,
        });
        expect(token).not.toHaveProperty('refresh_token');
        const jwks = await (await fetch(new URL(RECOGNITION_OAUTH_JWKS_PATH, origin))).json();
        const { payload } = await jwtVerify(token.access_token, createLocalJWKSet(jwks), {
            typ: 'at+jwt',
            issuer: issuerUrl,
            audience: resourceUrl,
            algorithms: ['ES256'],
        });
        const issuedAt = Math.floor(now / 1000);
        expect(payload).toEqual({
            iss: issuerUrl,
            aud: resourceUrl,
            sub: approval.subject,
            client_id: clientId,
            grant_id: approval.grantId,
            scope: RECOGNITION_OAUTH_SCOPE,
            iat: issuedAt,
            exp: issuedAt + 900,
            jti: expect.any(String),
        });
    });

    it('binds exchange to the original resource, client, redirect, and verifier', async () => {
        const verifier = createCodeVerifier();
        const ticket = await startConsent(verifier);
        const result = await issuer.completeConsent(ticket, prepareApproval);
        const code = new URL(result!.redirectUrl).searchParams.get('code')!;

        const wrongResource = await exchange(code, verifier, {
            resource: 'https://passport.example/',
        });
        expect(await wrongResource.json()).toEqual({ error: 'invalid_target' });
        const wrongClient = await exchange(code, verifier, {
            client_id: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
        });
        expect(await wrongClient.json()).toEqual({ error: 'invalid_grant' });
        expect(await (await exchange(code, verifier)).json()).toEqual({ error: 'invalid_grant' });

        const otherTicket = await startConsent(verifier);
        const otherResult = await issuer.completeConsent(otherTicket, prepareApproval);
        const otherCode = new URL(otherResult!.redirectUrl).searchParams.get('code')!;
        const wrongVerifier = await exchange(otherCode, createCodeVerifier());
        expect(await wrongVerifier.json()).toEqual({ error: 'invalid_grant' });

        const redirectTicket = await startConsent(verifier);
        const redirectResult = await issuer.completeConsent(redirectTicket, prepareApproval);
        const redirectCode = new URL(redirectResult!.redirectUrl).searchParams.get('code')!;
        const wrongRedirect = await exchange(redirectCode, verifier, {
            redirect_uri: redirectUri + '?different=1',
        });
        expect(await wrongRedirect.json()).toEqual({ error: 'invalid_grant' });
    });

    it('signs the personal profile on a short-lived token only for personal consent', async () => {
        const verifier = createCodeVerifier();
        const ticket = await startConsent(verifier);
        const personalApproval = {
            subject: 'did:key:z6MkAbc123',
            grantId: '29121600-a23f-40d9-b250-46afa0043760',
            personalProfileId: 'learner',
        };
        const decision = await issuer.completeConsent(ticket, async () => ({
            approve: async () => personalApproval,
            revoke: vi.fn(async () => {}),
        }));
        const code = new URL(decision!.redirectUrl).searchParams.get('code')!;
        const response = await exchange(code, verifier);
        expect(response.status).toBe(200);
        const token = await response.json();
        expect(token).not.toHaveProperty('refresh_token');
        const jwks = await (await fetch(new URL(RECOGNITION_OAUTH_JWKS_PATH, origin))).json();
        const { payload } = await jwtVerify(token.access_token, createLocalJWKSet(jwks), {
            typ: 'at+jwt',
            issuer: issuerUrl,
            audience: resourceUrl,
            algorithms: ['ES256'],
        });
        expect(payload).toMatchObject({
            sub: personalApproval.subject,
            grant_id: personalApproval.grantId,
            personal_profile_id: personalApproval.personalProfileId,
            scope: RECOGNITION_OAUTH_SCOPE,
            exp: Math.floor(now / 1000) + 900,
        });
    });

    it('settles denied and expired requests without issuing redeemable codes', async () => {
        const verifier = createCodeVerifier();
        const ticket = await startConsent(verifier);
        const denied = await issuer.completeConsent(ticket, async () => null);
        expect(Object.fromEntries(new URL(denied!.redirectUrl).searchParams)).toEqual({
            error: 'access_denied',
            iss: issuerUrl,
            state: 'opaque-state',
        });
        expect(await issuer.completeConsent(ticket, prepareApproval)).toBeNull();

        const expiringTicket = await startConsent(verifier);
        const approved = await issuer.completeConsent(expiringTicket, prepareApproval);
        const expiringCode = new URL(approved!.redirectUrl).searchParams.get('code')!;
        now += 2 * 60 * 1000;
        expect(await (await exchange(expiringCode, verifier)).json()).toEqual({
            error: 'invalid_grant',
        });
        const abandoned = await startConsent(verifier);
        now += 10 * 60 * 1000;
        expect(await issuer.getPendingRequest(abandoned)).toBeNull();
        expect(await issuer.completeConsent(abandoned, prepareApproval)).toBeNull();
    });

    it('leaves consent pending when a read-only selection check fails', async () => {
        const ticket = await startConsent(createCodeVerifier());
        await expect(
            issuer.completeConsent(ticket, async () => {
                throw new Error('Temporarily cannot read the selected badge');
            })
        ).rejects.toThrow('Temporarily cannot read the selected badge');
        expect(await issuer.getPendingRequest(ticket)).not.toBeNull();
        expect(await issuer.completeConsent(ticket, prepareApproval)).toHaveProperty('redirectUrl');
    });

    it('allows retry after a failed take when the ticket is confirmed still pending', async () => {
        const ticket = await startConsent(createCodeVerifier());
        vi.spyOn(kv, 'take').mockRejectedValueOnce(new Error('Temporarily cannot consume ticket'));

        await expect(issuer.completeConsent(ticket, prepareApproval)).rejects.toThrow(
            'Temporarily cannot consume ticket'
        );
        expect(await issuer.getPendingRequest(ticket)).not.toBeNull();
        expect(await issuer.completeConsent(ticket, prepareApproval)).toHaveProperty('redirectUrl');
    });

    it('requires restarting when the ticket was consumed before the Redis reply was lost', async () => {
        const ticket = await startConsent(createCodeVerifier());
        const take = kv.take;
        vi.spyOn(kv, 'take').mockImplementationOnce(async key => {
            await take(key);
            throw new Error('Redis reply lost');
        });
        const approve = vi.fn(async () => approval);
        await expect(
            issuer.completeConsent(ticket, async () => ({ approve, revoke: vi.fn() }))
        ).rejects.toMatchObject({
            name: 'RecognitionConsentRestartError',
            message: 'ticket_consumption_unconfirmed',
        });
        expect(approve).not.toHaveBeenCalled();
        expect(await issuer.completeConsent(ticket, prepareApproval)).toBeNull();
    });

    it('requires restarting after grant creation fails following consumption', async () => {
        const ticket = await startConsent(createCodeVerifier());
        const revoke = vi.fn();
        await expect(
            issuer.completeConsent(ticket, async () => ({
                approve: async () => {
                    throw new Error('Cannot create grant');
                },
                revoke,
            }))
        ).rejects.toMatchObject({
            name: 'RecognitionConsentRestartError',
            message: 'grant_creation_failed',
        });
        expect(revoke).not.toHaveBeenCalled();
        expect(await issuer.completeConsent(ticket, prepareApproval)).toBeNull();
    });

    it('revokes the grant and removes the persisted code if Redis loses the code write reply', async () => {
        const verifier = createCodeVerifier();
        const ticket = await startConsent(verifier);
        const store = kv.setIfAbsent;
        const codeWrite = vi.spyOn(kv, 'setIfAbsent').mockImplementationOnce(async (...args) => {
            await store(...args);
            throw new Error('Redis reply lost');
        });
        const revoke = vi.fn();
        await expect(
            issuer.completeConsent(ticket, async () => ({ approve: async () => approval, revoke }))
        ).rejects.toMatchObject({
            name: 'RecognitionConsentRestartError',
            message: 'code_storage_failed',
        });
        expect(revoke).toHaveBeenCalledExactlyOnceWith(approval.grantId);
        const codeKey = codeWrite.mock.calls[0]![0];
        const code = codeKey.split(':').at(-1)!;
        expect(await kv.get(codeKey)).toBeNull();
        expect(await (await exchange(code, verifier)).json()).toEqual({ error: 'invalid_grant' });
        expect(await issuer.completeConsent(ticket, prepareApproval)).toBeNull();
    });
});
