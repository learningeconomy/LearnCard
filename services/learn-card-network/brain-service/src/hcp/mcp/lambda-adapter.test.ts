/**
 * The HCP MCP endpoint behind API Gateway HTTP API v2 + serverless-http, as the `hcpAuth`
 * Lambda runs it. mcp.test.ts uses a real Node HTTP server, which hides adapter gaps:
 * serverless-http's mock IncomingMessage has `headers` but an empty `rawHeaders`.
 *
 * Every request here is a v2 event through the Lambda handler, including the OAuth flow
 * that mints the token.
 */
import serverlessHttp from 'serverless-http';
import { describe, expect, it } from 'vitest';
import type {
    APIGatewayProxyEventV2,
    APIGatewayProxyStructuredResultV2,
    Context,
} from 'aws-lambda';

import { createCodeChallenge, createCodeVerifier } from '../oauth/pkce';
import { generateLocalSigner } from '../oauth/signer';
import { createGrant } from '../v1/service/grants';
import { grantInput, makeHarness, subject, SUBJECT_DID } from '../v1/service/test-harness';
import { createHcpMcpApp, HCP_MCP_PATH } from './app';
import { HCP_MCP_TOOL_NAMES } from './tools';
import { fillRawHeaders } from '../lambda';

const ISSUER = 'https://auth.stage.example';

type LambdaResult = Required<Pick<APIGatewayProxyStructuredResultV2, 'statusCode'>> &
    APIGatewayProxyStructuredResultV2;

const invokeV2 = async (
    handler: (event: APIGatewayProxyEventV2, context: Context) => Promise<unknown>,
    request: {
        method: string;
        path: string;
        query?: Record<string, string>;
        headers?: Record<string, string>;
        body?: string;
    }
): Promise<LambdaResult> => {
    const rawQueryString = new URLSearchParams(request.query ?? {}).toString();
    const event = {
        version: '2.0',
        routeKey: 'ANY /{proxy+}',
        rawPath: request.path,
        rawQueryString,
        headers: { host: new URL(ISSUER).host, ...request.headers },
        requestContext: {
            accountId: '000000000000',
            apiId: 'test',
            domainName: new URL(ISSUER).host,
            domainPrefix: 'auth',
            http: {
                method: request.method,
                path: request.path,
                protocol: 'HTTP/1.1',
                sourceIp: '203.0.113.9',
                userAgent: 'test',
            },
            requestId: 'req-1',
            routeKey: 'ANY /{proxy+}',
            stage: '$default',
            time: '10/Dec/2026:00:00:00 +0000',
            timeEpoch: 0,
        },
        body: request.body,
        isBase64Encoded: false,
    } as APIGatewayProxyEventV2;
    return (await handler(event, {} as Context)) as LambdaResult;
};

const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();

describe('HCP MCP through the Lambda adapter (API Gateway HTTP API v2)', () => {
    const harness = makeHarness();
    const app = createHcpMcpApp({
        store: harness.store,
        hcp: harness.deps,
        issuerUrl: ISSUER,
        resourceUrl: ISSUER,
        signer: generateLocalSigner(),
        now: harness.deps.now,
        consentAppUrl: 'http://app.test',
        devTypedConsent: true,
    });
    const handler = serverlessHttp(app, { request: fillRawHeaders });

    const mintToken = async (): Promise<string> => {
        const grant = await createGrant(harness.deps, subject, grantInput({ actions: ['read'] }));
        const redirectUri = 'http://127.0.0.1/cb-lambda';
        const registered = await invokeV2(handler, {
            method: 'POST',
            path: '/oauth/register',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                client_name: 'lambda-adapter-test',
                redirect_uris: [redirectUri],
                grant_types: ['authorization_code'],
                response_types: ['code'],
                token_endpoint_auth_method: 'none',
            }),
        });
        expect(registered.statusCode).toBe(201);
        const { client_id: clientId } = JSON.parse(registered.body!) as { client_id: string };

        const verifier = createCodeVerifier();
        const authorized = await invokeV2(handler, {
            method: 'GET',
            path: '/oauth/authorize',
            query: {
                response_type: 'code',
                client_id: clientId,
                redirect_uri: redirectUri,
                code_challenge: createCodeChallenge(verifier),
                code_challenge_method: 'S256',
                resource: ISSUER,
                state: 'lambda',
            },
        });
        expect(authorized.statusCode).toBe(302);
        const requestId = new URL(String(authorized.headers!.location), ISSUER).searchParams.get(
            'request_id'
        );

        const consented = await invokeV2(handler, {
            method: 'POST',
            path: '/oauth/consent',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: form({
                request_id: requestId!,
                subject_did: SUBJECT_DID,
                grant_id: grant.grantId,
            }),
        });
        expect(consented.statusCode).toBe(302);
        const code = new URL(String(consented.headers!.location)).searchParams.get('code');

        const token = await invokeV2(handler, {
            method: 'POST',
            path: '/oauth/token',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: form({
                grant_type: 'authorization_code',
                code: code!,
                redirect_uri: redirectUri,
                client_id: clientId,
                code_verifier: verifier,
                resource: ISSUER,
            }),
        });
        expect(token.statusCode).toBe(200);
        return (JSON.parse(token.body!) as { access_token: string }).access_token;
    };

    const mcp = (token: string | null, rpc: Record<string, unknown>) =>
        invokeV2(handler, {
            method: 'POST',
            path: HCP_MCP_PATH,
            headers: {
                'content-type': 'application/json',
                accept: 'application/json, text/event-stream',
                ...(token ? { authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify(rpc),
        });

    it('answers 401 without a token', async () => {
        const res = await mcp(null, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
        expect(res.statusCode).toBe(401);
    });

    it('initializes and lists tools with a real token', async () => {
        const token = await mintToken();

        const init = await mcp(token, {
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
                protocolVersion: '2025-06-18',
                capabilities: {},
                clientInfo: { name: 'lambda-adapter-test', version: '0.0.0' },
            },
        });
        expect(init.statusCode).toBe(200);
        expect(JSON.parse(init.body!)).toMatchObject({
            jsonrpc: '2.0',
            id: 1,
            result: { serverInfo: { name: 'learncard-hcp' } },
        });

        const list = await mcp(token, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
        expect(list.statusCode).toBe(200);
        const body = JSON.parse(list.body!) as { result: { tools: { name: string }[] } };
        expect(body.result.tools.map(tool => tool.name).sort()).toEqual(
            [...HCP_MCP_TOOL_NAMES].sort()
        );
    });
});
