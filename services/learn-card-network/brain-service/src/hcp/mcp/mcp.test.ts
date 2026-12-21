import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';

import { createGrant, revokeGrant } from '../v1/service/grants';
import { acceptSuggestion, createEntry, withdrawEntry } from '../v1/service/entries';
import { categoryAccess, grantResourceBody } from './grant-resource';
import {
    CLIENT_DID,
    OTHER_CLIENT_DID,
    PURPOSE,
    SUBJECT_DID,
    entryInput,
    grantInput,
    makeHarness,
    subject,
} from '../v1/service/test-harness';
import { createCodeChallenge, createCodeVerifier } from '../oauth/pkce';
import { createHcpMcpApp, HCP_MCP_PATH } from './app';
import { authInfoFromResolved, narrowAccessToScopes } from './auth-bridge';
import { HCP_MCP_TOOL_NAMES, createHcpMcpTools } from './tools';
import { CONTEXT_ACCESS_DETAIL_TYPE, type AccessDetail } from '../v1/schemas';
import { scopesForAccess } from '../v1/scopes';
import { resolveBearerToGrant } from '../oauth/rs';
import type { TokenSignerConfig } from '../oauth/tokens';
import { generateLocalSigner } from '../oauth/signer';

const SIGNER = generateLocalSigner();
const formBody = (fields: Record<string, string>) => new URLSearchParams(fields).toString();

const listenWithMatchingIssuer = async (
    harness: ReturnType<typeof makeHarness>
): Promise<{ server: Server; baseUrl: string; tokenConfig: TokenSignerConfig }> => {
    const probe = createServer();
    await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
    const address = probe.address();
    if (!address || typeof address === 'string') throw new Error('expected TCP port');
    const port = address.port;
    await new Promise<void>((resolve, reject) =>
        probe.close(error => (error ? reject(error) : resolve()))
    );
    const baseUrl = `http://127.0.0.1:${port}`;
    const app = createHcpMcpApp({
        store: harness.store,
        hcp: harness.deps,
        issuerUrl: baseUrl,
        resourceUrl: baseUrl,
        signer: SIGNER,
        now: harness.deps.now,
        consentAppUrl: 'http://app.test',
        // Pre-issued grants via the dev typed form; consent.test.ts covers the app path.
        devTypedConsent: true,
    });
    const server = createServer(app);
    await new Promise<void>((resolve, reject) => {
        server.listen(port, '127.0.0.1', resolve);
        server.on('error', reject);
    });
    return {
        server,
        baseUrl,
        tokenConfig: { signer: SIGNER, issuerUrl: baseUrl, resourceUrl: baseUrl },
    };
};

const runCodeFlow = async (opts: {
    baseUrl: string;
    redirectUri: string;
    grantId: string;
    subjectDid: string;
    scope?: string;
}) => {
    const reg = await fetch(`${opts.baseUrl}/oauth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
            client_name: 'mcp-test',
            redirect_uris: [opts.redirectUri],
            grant_types: ['authorization_code'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
        }),
    });
    expect(reg.status).toBe(201);
    const client = (await reg.json()) as { client_id: string };

    const verifier = createCodeVerifier();
    const authorizeUrl = new URL(`${opts.baseUrl}/oauth/authorize`);
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('client_id', client.client_id);
    authorizeUrl.searchParams.set('redirect_uri', opts.redirectUri);
    authorizeUrl.searchParams.set('code_challenge', createCodeChallenge(verifier));
    authorizeUrl.searchParams.set('code_challenge_method', 'S256');
    authorizeUrl.searchParams.set('resource', opts.baseUrl);
    authorizeUrl.searchParams.set('state', 'mcp');
    if (opts.scope) authorizeUrl.searchParams.set('scope', opts.scope);

    const authRes = await fetch(authorizeUrl, { redirect: 'manual' });
    expect(authRes.status).toBe(302);
    const consentLocation = authRes.headers.get('location');
    const requestId = new URL(consentLocation!, opts.baseUrl).searchParams.get('request_id');

    const consentRes = await fetch(`${opts.baseUrl}/oauth/consent`, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: formBody({
            request_id: requestId!,
            subject_did: opts.subjectDid,
            grant_id: opts.grantId,
        }),
    });
    expect(consentRes.status).toBe(302);
    const code = new URL(consentRes.headers.get('location')!).searchParams.get('code');

    const tokenRes = await fetch(`${opts.baseUrl}/oauth/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: formBody({
            grant_type: 'authorization_code',
            code: code!,
            redirect_uri: opts.redirectUri,
            client_id: client.client_id,
            code_verifier: verifier,
            resource: opts.baseUrl,
        }),
    });
    expect(tokenRes.status).toBe(200);
    const tokenBody = (await tokenRes.json()) as { access_token: string; scope: string };
    return { client, tokenBody };
};

const mcpCall = async (
    baseUrl: string,
    token: string | null,
    body: Record<string, unknown>
): Promise<Response> =>
    fetch(`${baseUrl}${HCP_MCP_PATH}`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
    });

describe('narrowAccessToScopes', () => {
    const access: AccessDetail[] = [
        {
            type: CONTEXT_ACCESS_DETAIL_TYPE,
            actions: ['read', 'write'],
            categories: ['general_preferences'],
            purposes: [{ code: PURPOSE, description: 'Help' }],
        },
    ];

    it('drops write when the token only has read', () => {
        const narrowed = narrowAccessToScopes(access, ['hcp:general_preferences:read']);
        expect(narrowed).toHaveLength(1);
        expect(narrowed[0]!.actions).toEqual(['read']);
        expect(scopesForAccess(narrowed)).toEqual(['hcp:general_preferences:read']);
    });

    it('does not rebuild a category/action cross product wider than the token', () => {
        const mixed: AccessDetail[] = [
            {
                type: CONTEXT_ACCESS_DETAIL_TYPE,
                actions: ['read', 'write'],
                categories: ['general_preferences', 'health_context'],
                purposes: [{ code: PURPOSE, description: 'Help' }],
            },
        ];
        const scopes = ['hcp:general_preferences:write', 'hcp:health_context:read'];
        const narrowed = narrowAccessToScopes(mixed, scopes);
        expect(scopesForAccess(narrowed).sort()).toEqual([...scopes].sort());
        expect(scopesForAccess(narrowed)).not.toContain('hcp:general_preferences:read');
        expect(scopesForAccess(narrowed)).not.toContain('hcp:health_context:write');
        const prefs = narrowed.find(d => d.categories.includes('general_preferences'));
        const health = narrowed.find(d => d.categories.includes('health_context'));
        expect(prefs?.actions).toEqual(['write']);
        expect(health?.actions).toEqual(['read']);
    });

    it('does not leak write onto a registered category in a mixed custom detail', () => {
        const mixed: AccessDetail[] = [
            {
                type: CONTEXT_ACCESS_DETAIL_TYPE,
                actions: ['read', 'write'],
                categories: ['general_preferences', 'https://school.example/custom'],
                purposes: [{ code: PURPOSE, description: 'Help' }],
            },
        ];
        const narrowed = narrowAccessToScopes(mixed, ['hcp:general_preferences:read']);
        expect(scopesForAccess(narrowed)).toEqual(['hcp:general_preferences:read']);
        const prefs = narrowed.find(d => d.categories.includes('general_preferences'));
        expect(prefs?.actions).toEqual(['read']);
        expect(prefs?.categories).toEqual(['general_preferences']);
        const customCategory = 'https://school.example/custom';
        const custom = narrowed.find(d =>
            d.categories.some(category => category === customCategory)
        );
        expect(custom?.actions).toEqual(['read', 'write']);
        expect(custom?.categories).toEqual(['https://school.example/custom']);
    });
});

describe('HCP MCP Unit 2 tools (handlers)', () => {
    const harness = makeHarness();
    let grantId = '';
    let authInfo: AuthInfo;

    beforeAll(async () => {
        const grant = await createGrant(
            harness.deps,
            subject,
            grantInput({ actions: ['read', 'write'] })
        );
        grantId = grant.grantId;
        // Seed a subject-owned active entry the client can read.
        await createEntry(harness.deps, subject, entryInput({ value: 'Prefers short answers' }));

        authInfo = {
            token: 'handler-test',
            clientId: 'test-client',
            scopes: ['hcp:general_preferences:read', 'hcp:general_preferences:write'],
            extra: { did: CLIENT_DID, grantId, subjectDid: SUBJECT_DID },
        };
    });

    it('registers all six §10.3 tool names', () => {
        const tools = createHcpMcpTools({ hcp: harness.deps });
        expect(tools.map(t => t.name).sort()).toEqual([...HCP_MCP_TOOL_NAMES].sort());
    });

    it('hcp_queryContext happy path returns disclosures (no grantId in args)', async () => {
        const tools = createHcpMcpTools({ hcp: harness.deps });
        const query = tools.find(t => t.name === 'hcp_queryContext')!;
        const result = await query.handler(
            { query: 'preferences', purpose: PURPOSE },
            { authInfo }
        );
        expect(result.isError).toBeFalsy();
        const body = result.structuredContent as {
            entries: { ref?: string; content?: { value?: string } }[];
        };
        expect(body.entries.length).toBeGreaterThan(0);
        expect(body.entries[0]?.ref).toBeTruthy();
        expect(JSON.stringify(result)).not.toContain('grantId');
    });

    it('hcp_createEntry uses LC WritePolicy (suggested without canWrite)', async () => {
        const tools = createHcpMcpTools({ hcp: harness.deps });
        const create = tools.find(t => t.name === 'hcp_createEntry')!;
        const result = await create.handler(
            {
                categories: ['general_preferences'],
                content: 'Likes dark mode',
                declarationType: 'person-declared',
                sourceContext: 'mcp-test',
            },
            { authInfo }
        );
        expect(result.isError).toBeFalsy();
        const body = result.structuredContent as { suggested?: boolean; ref?: string };
        // Default grantWritePolicy: client without canWrite → suggested (LC extension).
        expect(body.suggested).toBe(true);
        expect(body.ref).toBeTruthy();
    });

    it('hcp_reportSharing returns not-implemented Core error shape', async () => {
        const tools = createHcpMcpTools({ hcp: harness.deps });
        const report = tools.find(t => t.name === 'hcp_reportSharing')!;
        const result = await report.handler(
            {
                recipient: { domain: 'school.example', name: 'School' },
                refs: ['urn:uuid:fake'],
                purpose: PURPOSE,
                sharedAt: '2026-11-19T20:00:00.000Z',
            },
            { authInfo }
        );
        expect(result.isError).toBe(true);
        expect(result.structuredContent).toMatchObject({ type: 'not-implemented' });
    });

    it('scope-denied when token scopes omit write (P1 intersection honored)', async () => {
        const tools = createHcpMcpTools({ hcp: harness.deps });
        const create = tools.find(t => t.name === 'hcp_createEntry')!;
        const readOnlyAuth: AuthInfo = {
            ...authInfo,
            scopes: ['hcp:general_preferences:read'],
        };
        const result = await create.handler(
            {
                categories: ['general_preferences'],
                content: 'Should fail',
                declarationType: 'person-declared',
                sourceContext: 'mcp-test',
            },
            { authInfo: readOnlyAuth }
        );
        expect(result.isError).toBe(true);
        expect(result.structuredContent).toMatchObject({ type: 'scope-denied' });
    });
});

describe('HCP MCP Unit 2 HTTP (bearer)', () => {
    const harness = makeHarness();
    let baseUrl = '';
    let server: Server;
    let tokenConfig: TokenSignerConfig;
    let grantId = '';

    beforeAll(async () => {
        const grant = await createGrant(
            harness.deps,
            subject,
            grantInput({ actions: ['read', 'write'] })
        );
        grantId = grant.grantId;
        await createEntry(harness.deps, subject, entryInput({ value: 'HTTP fixture entry' }));
        const listening = await listenWithMatchingIssuer(harness);
        server = listening.server;
        baseUrl = listening.baseUrl;
        tokenConfig = listening.tokenConfig;
    });

    afterAll(async () => {
        await new Promise<void>((resolve, reject) =>
            server.close(error => (error ? reject(error) : resolve()))
        );
    });

    it('rejects missing bearer with 401', async () => {
        const res = await mcpCall(baseUrl, null, {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/list',
            params: {},
        });
        expect(res.status).toBe(401);
        const challenge = res.headers.get('www-authenticate') ?? '';
        expect(challenge).toMatch(/^Bearer /);
        expect(challenge).toContain('error="invalid_token"');
        // Only the minimal read set: SDKs request exactly what the challenge names.
        expect(challenge).toContain('scope="hcp:general_preferences:read"');
        expect(challenge).toContain(
            `resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`
        );
    });

    it('lists the six tools when authorized', async () => {
        const { tokenBody } = await runCodeFlow({
            baseUrl,
            redirectUri: 'http://127.0.0.1/cb-mcp-list',
            grantId,
            subjectDid: SUBJECT_DID,
        });
        const res = await mcpCall(baseUrl, tokenBody.access_token, {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/list',
            params: {},
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as {
            result?: { tools?: { name: string }[] };
        };
        const names = (body.result?.tools ?? []).map(t => t.name).sort();
        expect(names).toEqual([...HCP_MCP_TOOL_NAMES].sort());
    });

    it('tools/call hcp_queryContext over Streamable HTTP', async () => {
        const { tokenBody } = await runCodeFlow({
            baseUrl,
            redirectUri: 'http://127.0.0.1/cb-mcp-query',
            grantId,
            subjectDid: SUBJECT_DID,
        });
        const res = await mcpCall(baseUrl, tokenBody.access_token, {
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: {
                name: 'hcp_queryContext',
                arguments: { query: 'preferences', purpose: PURPOSE },
            },
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as {
            result?: { isError?: boolean; structuredContent?: { entries?: unknown[] } };
        };
        expect(body.result?.isError).toBeFalsy();
        expect((body.result?.structuredContent?.entries ?? []).length).toBeGreaterThan(0);
    });

    it('rejects a token after the bound grant is revoked', async () => {
        const other = await createGrant(
            harness.deps,
            subject,
            grantInput({ clientDid: 'did:key:z6MkMcpRevokeClient', actions: ['read', 'write'] })
        );
        const { tokenBody } = await runCodeFlow({
            baseUrl,
            redirectUri: 'http://127.0.0.1/cb-mcp-revoke',
            grantId: other.grantId,
            subjectDid: SUBJECT_DID,
        });
        await revokeGrant(harness.deps, subject, other.grantId);

        const res = await mcpCall(baseUrl, tokenBody.access_token, {
            jsonrpc: '2.0',
            id: 4,
            method: 'tools/list',
            params: {},
        });
        expect(res.status).toBe(401);
        expect(res.headers.get('www-authenticate')).toContain(
            'scope="hcp:general_preferences:read"'
        );

        const resolved = await resolveBearerToGrant(
            harness.deps,
            tokenConfig,
            tokenBody.access_token
        );
        expect(resolved.ok).toBe(false);
        if (!resolved.ok) expect(resolved.error).toBe('revoked_grant');
    });

    it('authInfoFromResolved carries expiresAt for MCP requireBearerAuth', () => {
        const info = authInfoFromResolved('t', {
            grant: { grantId: 'urn:uuid:g' } as never,
            clientDid: CLIENT_DID,
            oauthClientId: 'c',
            scopes: ['hcp:general_preferences:read'],
            tokenJti: 'j',
            expiresAt: 1_800_000_000,
        });
        expect(info.extra?.grantId).toBe('urn:uuid:g');
        expect(info.expiresAt).toBe(1_800_000_000);
        expect(info.scopes).toEqual(['hcp:general_preferences:read']);
    });
});

describe('HCP MCP suggest-only is plain to an agent (LC-2461)', () => {
    const harness = makeHarness();
    const tools = createHcpMcpTools({ hcp: harness.deps });
    const tool = (name: string) => tools.find(t => t.name === name)!;
    const authFor = (did: string, grantId: string, scopes: string[]): AuthInfo => ({
        token: 't',
        clientId: 'c',
        scopes,
        extra: { did, grantId, subjectDid: SUBJECT_DID },
    });
    const BOTH = ['hcp:general_preferences:read', 'hcp:general_preferences:write'];
    let suggester: AuthInfo;
    let other: AuthInfo;
    let writer: AuthInfo;

    beforeAll(async () => {
        const grant = await createGrant(
            harness.deps,
            subject,
            grantInput({ actions: ['read', 'write'] })
        );
        suggester = authFor(CLIENT_DID, grant.grantId, BOTH);
        const otherGrant = await createGrant(
            harness.deps,
            subject,
            grantInput({ actions: ['read', 'write'], clientDid: OTHER_CLIENT_DID })
        );
        other = authFor(OTHER_CLIENT_DID, otherGrant.grantId, BOTH);
        const direct = await createGrant(
            harness.deps,
            subject,
            grantInput({
                actions: ['read', 'write'],
                canWrite: true,
                clientDid: 'did:key:z6MkWriter',
            })
        );
        writer = authFor('did:key:z6MkWriter', direct.grantId, BOTH);
    });

    const write = (auth: AuthInfo, extra: Record<string, unknown> = {}) =>
        tool('hcp_createEntry').handler(
            {
                categories: ['general_preferences'],
                content: 'Likes dark mode',
                declarationType: 'person-declared',
                sourceContext: 'mcp-test',
                ...extra,
            },
            { authInfo: auth }
        );

    it('hcp://grant gives each category one plain access, next to the raw fields', async () => {
        const body = await grantResourceBody(harness.deps, suggester);
        expect(body.categories).toEqual([
            { category: 'general_preferences', access: 'read' },
            { category: 'general_preferences', access: 'suggest' },
        ]);
        // The raw fields are still there.
        expect(body.canWrite).toBe(false);
        expect(body.access[0]?.actions).toEqual(['read', 'write']);
        expect((await grantResourceBody(harness.deps, writer)).categories).toEqual([
            { category: 'general_preferences', access: 'read' },
            { category: 'general_preferences', access: 'write' },
        ]);
        expect(
            categoryAccess({
                canWrite: false,
                access: [
                    {
                        type: CONTEXT_ACCESS_DETAIL_TYPE,
                        actions: ['read'],
                        categories: ['health_context'],
                        purposes: [{ code: PURPOSE, description: 'x' }],
                    },
                ],
            })
        ).toEqual([{ category: 'health_context', access: 'read' }]);
    });

    it('a write to a suggest-only category says it is a pending suggestion', async () => {
        const body = (await write(suggester)).structuredContent as Record<string, unknown>;
        expect(body).toMatchObject({ suggested: true, status: 'pending_suggestion' });
        expect(String(body.note)).toMatch(/review/);
        expect(String(body.note)).toMatch(/until they accept/);
        // A grant that may write directly gets no pending status.
        const direct = (await write(writer)).structuredContent as Record<string, unknown>;
        expect(direct.status).toBeUndefined();
        expect(direct.suggested).toBeUndefined();
    });

    it('the write tool says upfront what suggest-only means and how assertedBy is set', () => {
        const description = tool('hcp_createEntry').description ?? '';
        expect(description).toMatch(/suggestion/);
        expect(description).toMatch(/reviews it in LearnCard/);
        expect(description).toMatch(/won't show up in reads until they accept/);
        expect(description).toMatch(/assertedBy defaults to this client's DID/);
    });

    it('a model-inferred write with no assertedBy defaults it to the client', async () => {
        const result = await write(suggester, {
            declarationType: 'model-inferred',
            confidence: 'medium',
        });
        expect(result.isError).toBeFalsy();
        const ref = (result.structuredContent as { ref: string }).ref;
        const read = await tool('hcp_getEntry').handler(
            { ref, purpose: PURPOSE },
            { authInfo: suggester }
        );
        expect(read.structuredContent).toMatchObject({ status: 'pending_suggestion', ref });
    });

    it('reading its own pending suggestion by ref is a pending result with nothing else', async () => {
        const created = (await write(suggester, { content: 'Secret-ish note' }))
            .structuredContent as {
            ref: string;
        };
        const read = await tool('hcp_getEntry').handler(
            { ref: created.ref, purpose: PURPOSE },
            { authInfo: suggester }
        );
        expect(read.isError).toBeFalsy();
        expect(read.structuredContent).toEqual({
            ref: created.ref,
            status: 'pending_suggestion',
            note: expect.stringMatching(/review/),
        });
    });

    it('answers a ref that is not its own exactly like one that does not exist', async () => {
        const theirs = (await write(other, { content: 'Other client note' })).structuredContent as {
            ref: string;
        };
        const unknown = await tool('hcp_getEntry').handler(
            { ref: 'urn:uuid:00000000-0000-4000-8000-00000000dead', purpose: PURPOSE },
            { authInfo: suggester }
        );
        const notOwn = await tool('hcp_getEntry').handler(
            { ref: theirs.ref, purpose: PURPOSE },
            { authInfo: suggester }
        );
        expect(unknown.isError).toBe(true);
        expect(notOwn).toEqual(unknown);
        expect(notOwn.structuredContent).toMatchObject({ type: 'scope-denied' });
    });

    it('once the person accepts it, it reads as an entry; once dismissed, it is denied again', async () => {
        const accepted = (await write(suggester, { content: 'Accept me' })).structuredContent as {
            ref: string;
        };
        const dismissed = (await write(suggester, { content: 'Dismiss me' })).structuredContent as {
            ref: string;
        };
        const suggestions = await harness.store.listEntries(SUBJECT_DID, { limit: 100 });
        const entryIdOf = (text: string) =>
            suggestions.find(r => r.current.content.value === text)!.header.id;
        await acceptSuggestion(harness.deps, subject, {
            entryId: entryIdOf('Accept me'),
            version: 1,
        });
        const read = await tool('hcp_getEntry').handler(
            { ref: accepted.ref, purpose: PURPOSE },
            { authInfo: suggester }
        );
        expect(read.structuredContent).toMatchObject({
            entry: { content: { value: 'Accept me' } },
        });
        expect(read.structuredContent).not.toHaveProperty('status');
        await withdrawEntry(harness.deps, subject, {
            entryId: entryIdOf('Dismiss me'),
            reason: 'No thanks',
        } as never);
        const gone = await tool('hcp_getEntry').handler(
            { ref: dismissed.ref, purpose: PURPOSE },
            { authInfo: suggester }
        );
        expect(gone.structuredContent).toMatchObject({ type: 'scope-denied' });
    });
});
