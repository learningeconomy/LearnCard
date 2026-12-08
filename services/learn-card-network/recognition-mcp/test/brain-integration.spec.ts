import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { fastifyTRPCPlugin } from '@trpc/server/adapters/fastify';
import { initLearnCard } from '@learncard/init';
import { getApiTokenClient } from '@learncard/network-brain-client';
import { RecognitionDraftReceiptValidator, type RecognitionDraftReceipt } from '@learncard/types';
import Redis from 'ioredis';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';

import { appRouter, createContext } from '../../brain-service/src/app';
import cache from '../../brain-service/src/cache';
import { environment } from '../../brain-service/src/config/environment';
import { app as brain } from '../../brain-service/src/dids';
import { getRecognitionDraft } from '../../brain-service/src/recognition/drafts';
import { testUnsignedBoost } from '../../brain-service/test/helpers/send';
import { createRecognitionBrain, createRecognitionMcpApp, RECOGNITION_DRAFT_SCOPE } from '../src';
import { runCodexRecognitionDemo } from './codex-demo';

const codexDemo = process.env.LEARNCARD_RECOGNITION_CODEX_DEMO === '1';
const mcpServer = createServer();
const configDomain = environment.DOMAIN_NAME;
let redis: Redis | undefined;
let redisContainer: StartedTestContainer | undefined;
let brainUrl: string;
let mcpUrl: URL;

beforeAll(async () => {
    redisContainer = await new GenericContainer('redis:7-alpine').withExposedPorts(6379).start();
    redis = new Redis(redisContainer.getHost(), redisContainer.getMappedPort(6379));
    await redis.ping();
    cache.redis = redis;

    await brain.register(fastifyTRPCPlugin, {
        prefix: '/trpc',
        trpcOptions: { router: appRouter, createContext, allowMethodOverride: true },
    });
    await brain.listen({ host: '127.0.0.1', port: 0 });
    const brainPort = (brain.server.address() as AddressInfo).port;
    environment.DOMAIN_NAME = `localhost%3A${brainPort}`;
    brainUrl = `http://localhost:${brainPort}/trpc`;

    await new Promise<void>(resolve => mcpServer.listen(0, '127.0.0.1', resolve));
    mcpUrl = new URL(`http://127.0.0.1:${(mcpServer.address() as AddressInfo).port}/`);
}, 60_000);

afterAll(async () => {
    await Promise.all([
        brain.close(),
        new Promise<void>(resolve => mcpServer.close(() => resolve())),
    ]);
    delete cache.redis;
    await redis?.quit();
    await redisContainer?.stop();
    environment.DOMAIN_NAME = configDomain;
}, 30_000);

it('lists and stores a nomination through MCP and Brain until the grant is revoked', async () => {
    const didkit = await readFile(
        new URL(
            '../../../../packages/plugins/didkit/src/didkit/pkg/didkit_wasm_bg.wasm',
            import.meta.url
        )
    );
    const issuer = await initLearnCard({
        seed: randomBytes(32).toString('hex'),
        didkit,
        network: brainUrl,
    });
    const recipient = await initLearnCard({
        seed: randomBytes(32).toString('hex'),
        didkit,
        network: brainUrl,
    });
    const issuerProfileId = `recognition-issuer-${randomUUID().slice(0, 8)}`;
    const recipientProfileId = `recognition-recipient-${randomUUID().slice(0, 8)}`;
    const issuerDid = await issuer.invoke.createServiceProfile({
        profileId: issuerProfileId,
        displayName: 'Recognition Test Issuer',
    });
    expect(issuer.id.did()).toBe(`did:web:${environment.DOMAIN_NAME}:users:${issuerProfileId}`);
    await recipient.invoke.createProfile({ profileId: recipientProfileId });
    const name = 'Reliability Improvement';
    const evidenceUrl = 'https://example.com/recognition-demo/pull/42';
    const uri = await issuer.invoke.createBoost(
        { ...testUnsignedBoost, issuer: issuerDid },
        { name, status: 'LIVE' }
    );
    const boostId = uri.split(':').at(-1)!;
    const unscopedUri = await issuer.invoke.createBoost(
        { ...testUnsignedBoost, issuer: issuerDid },
        { name: 'Unscoped test badge', status: 'LIVE' }
    );
    const grantId = await issuer.invoke.addAuthGrant({
        name: 'Recognition test grant',
        scope: `recognition:draft:${boostId}`,
    });
    const brainToken = await issuer.invoke.getAPITokenForAuthGrant(grantId);
    const directBrain = await getApiTokenClient(brainUrl, brainToken);
    const templatesForGrant = { records: [{ boostId, name, status: 'LIVE' }] };
    expect(await directBrain.recognition.listRecognitionTemplates.query()).toEqual(
        templatesForGrant
    );

    // The external OAuth exchange is a fixture. The app still verifies the exact
    // resource and binding and checks the real Brain grant on every tool request.
    const issuerUrl = 'https://recognition-issuer.example.test';
    const resourceUrl = mcpUrl.href;
    const clientId = 'recognition-test-client';
    const subject = 'recognition-test-user';
    const oauthToken = randomUUID();
    const expiresAt = Math.floor(Date.now() / 1000) + 300;
    const secondGrantId = await issuer.invoke.addAuthGrant({
        name: 'Second test grant for the same badge',
        scope: `recognition:draft:${boostId}`,
    });
    const secondBrainToken = await issuer.invoke.getAPITokenForAuthGrant(secondGrantId);
    let brokerToken = brainToken;
    const brokerAdapter = createRecognitionBrain({
        brainUrl,
        getBrainCredential: async () => brokerToken,
    });
    const binding = { grantId, clientId };
    await expect(brokerAdapter.resolveGrant(binding)).resolves.toBe(grantId);
    brokerToken = secondBrainToken;
    await expect(brokerAdapter.resolveGrant({ grantId: secondGrantId, clientId })).resolves.toBe(
        secondGrantId
    );
    await expect(
        brokerAdapter.listRecognitionTemplates(binding, { limit: 20 })
    ).rejects.toMatchObject({
        code: 'unauthorized',
    });
    await expect(
        brokerAdapter.draftRecognition(binding, {
            boostId,
            recipientProfileId,
            evidenceRefs: [evidenceUrl],
        })
    ).rejects.toMatchObject({ code: 'unauthorized' });

    const brainAdapter = createRecognitionBrain({
        brainUrl,
        getBrainCredential: async binding =>
            binding.clientId === clientId && binding.grantId === grantId ? brainToken : null,
    });
    const createdDrafts: RecognitionDraftReceipt[] = [];
    const app = createRecognitionMcpApp({
        auth: {
            issuerUrl,
            resourceUrl,
            getClient: async () => undefined,
            verifyOAuthAccessToken: async token =>
                token === oauthToken
                    ? {
                          issuer: issuerUrl,
                          audience: resourceUrl,
                          subject,
                          clientId,
                          grantId,
                          scopes: [RECOGNITION_DRAFT_SCOPE],
                          expiresAt,
                      }
                    : null,
            resolveGrant: async binding => {
                if (
                    binding.subject !== subject ||
                    binding.clientId !== clientId ||
                    binding.grantId !== grantId
                ) {
                    return null;
                }

                return brainAdapter.resolveGrant(binding);
            },
        },
        brain: {
            ...brainAdapter,
            draftRecognition: async (...args) => {
                const receipt = await brainAdapter.draftRecognition(...args);
                createdDrafts.push(receipt);
                return receipt;
            },
        },
    });
    mcpServer.on('request', app);

    const headers = { Authorization: `Bearer ${oauthToken}` };
    const client = new Client({ name: 'recognition-integration', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(mcpUrl, { requestInit: { headers } }));

    try {
        const templates = await client.callTool({ name: 'list_recognition_templates' });
        expect(templates).toMatchObject({ structuredContent: templatesForGrant });
        const missingFields = await client.callTool({ name: 'draft_recognition' });
        expect(missingFields).toMatchObject({ isError: true });

        const input = { boostId, recipientProfileId, evidenceRefs: [evidenceUrl] };
        const unscoped = await client.callTool({
            name: 'draft_recognition',
            arguments: { ...input, boostId: unscopedUri.split(':').at(-1)! },
        });
        expect(unscoped).toMatchObject({
            isError: true,
            structuredContent: { error: { code: 'forbidden' } },
        });

        if (codexDemo) {
            process.stdout.write(
                'Local Recognition MCP is ready. Starting Codex with synthetic PR evidence and one eligible badge.\n'
            );
            const result = await runCodexRecognitionDemo({
                endpoint: mcpUrl,
                token: oauthToken,
                badge: name,
                recipientProfileId,
                evidenceUrl,
            });
            expect(result.skillRead).toBe(true);
            expect(result.calls).toEqual([
                { name: 'list_recognition_templates', succeeded: true },
                { name: 'draft_recognition', succeeded: true },
            ]);
            process.stdout.write(
                'Codex read the skill and called list_recognition_templates → draft_recognition.\n'
            );
            expect(createdDrafts).toHaveLength(1);
            expect(result.digest).toContain(createdDrafts[0]!.draftId);
            process.stdout.write(`\n${result.digest}\n\n`);
        } else {
            const result = await client.callTool({
                name: 'draft_recognition',
                arguments: input,
            });
            expect(result.structuredContent).toEqual(createdDrafts[0]);
        }

        expect(createdDrafts).toHaveLength(1);
        const { draftId } = RecognitionDraftReceiptValidator.parse(createdDrafts[0]);
        expect(await getRecognitionDraft({ issuerProfileId, grantId }, draftId)).toMatchObject(
            input
        );
        const ttl = await redis!.ttl(`recognitionDraft|${draftId}`);
        expect(ttl).toBeGreaterThan(0);
        expect(ttl).toBeLessThanOrEqual(3600);
        expect(await recipient.invoke.getReceivedCredentials()).toEqual([]);

        await issuer.invoke.revokeAuthGrant(grantId);
        await expect(brainAdapter.resolveGrant({ grantId, clientId })).resolves.toBeNull();
        const denied = await fetch(mcpUrl, {
            method: 'POST',
            headers: {
                ...headers,
                'Content-Type': 'application/json',
                Accept: 'application/json, text/event-stream',
            },
            body: JSON.stringify({
                jsonrpc: '2.0',
                id: 1,
                method: 'tools/call',
                params: { name: 'list_recognition_templates' },
            }),
        });
        expect(denied.status).toBe(401);
        expect(await denied.json()).toMatchObject({ error: 'invalid_token' });
        await expect(
            directBrain.recognition.listRecognitionTemplates.query()
        ).rejects.toMatchObject({
            data: { code: 'UNAUTHORIZED' },
        });
        if (codexDemo) {
            process.stdout.write(
                'Brain stored one expiring draft. The recipient received no badge. Revocation denied further access.\n'
            );
        }
    } finally {
        await client.close();
    }
});
