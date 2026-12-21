import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import { fastifyTRPCOpenApiPlugin } from 'trpc-to-openapi';
import { getDidWebPlugin } from '@learncard/did-web-plugin';
import { setValidChallengeForDid } from '@cache/challenges';
import { appRouter, createContext } from '../src/app';
import { didFastifyPlugin } from '../src/dids';
import { getUser } from './helpers/getClient';
import { normalContract, normalFullTerms } from './helpers/contract';

vi.setConfig({ hookTimeout: 60_000, testTimeout: 30_000 });

const actor = async (role: string) => {
    const user = await getUser(randomBytes(32).toString('hex'));
    const profileId = `scope-${role}-${randomBytes(4).toString('hex')}`;
    await user.clients.fullAuth.profile.createProfile({ profileId });
    const did = `did:web:localhost%3A3000:users:${profileId}`;
    const signer = await user.learnCard.addPlugin(await getDidWebPlugin(user.learnCard, did));
    return { ...user, profileId, did, signer };
};
type Actor = Awaited<ReturnType<typeof actor>>;

describe('contract request HTTP bearer scopes', () => {
    // The integration configuration pins local did:web identities to port 3000.
    // Fail on a port conflict rather than adopting or stopping another listener.
    const server = Fastify();
    let owner: Actor;
    let referrer: Actor;
    let otherRecipient: Actor;
    let target: Actor;
    let outsider: Actor;
    let contractUri: string;
    let requestId: string;

    beforeAll(async () => {
        await server.register(didFastifyPlugin);
        await server.register(fastifyTRPCOpenApiPlugin, {
            prefix: '/api',
            router: appRouter,
            createContext,
        });
        await server.listen({ host: '127.0.0.1', port: 3000 });
        [owner, referrer, otherRecipient, target, outsider] = await Promise.all([
            actor('owner'),
            actor('referrer'),
            actor('recipient'),
            actor('target'),
            actor('outsider'),
        ]);
    });
    afterAll(async () => {
        await server.close();
    });
    beforeEach(async () => {
        contractUri = await owner.clients.fullAuth.contracts.createConsentFlowContract({
            name: 'Scope regression',
            contract: normalContract,
            recipients: [referrer.profileId, otherRecipient.profileId],
        });
        const result = await referrer.clients.fullAuth.contracts.sendContractRequest({
            contractUri,
            targetProfileId: target.profileId,
            externalReferenceId: 'synthetic-scope-reference',
        });
        requestId = result.requestId;
    });

    const apiToken = async (user: Actor, scope: string): Promise<string> => {
        const id = await user.clients.fullAuth.authGrants.addAuthGrant({
            name: 'Synthetic scope test',
            scope,
        });
        const grant = await user.clients.fullAuth.authGrants.getAuthGrant({ id });
        return (await user.signer.invoke.getDidAuthVp({
            challenge: grant!.challenge!,
            proofFormat: 'jwt',
            verificationMethod: `${user.did}#owner`,
        })) as string;
    };
    const call = async (
        path: string,
        token: string,
        input: Record<string, unknown>,
        method = 'GET'
    ) => {
        const query = new URLSearchParams(
            Object.entries(input).map(([key, value]) => [key, String(value)])
        );
        return server.inject({
            method: method as 'GET' | 'POST',
            url: `/api${path}${method === 'GET' ? `?${query}` : ''}`,
            headers: { authorization: `Bearer ${token}` },
            ...(method === 'POST' ? { payload: input } : {}),
        });
    };
    const readRoutes = ['sent-requests', 'sent-requests/page', 'request-status'] as const;
    const read = (route: (typeof readRoutes)[number], token: string) =>
        call(
            `/consent-flow-contracts/${route}`,
            token,
            route === 'request-status'
                ? { contractUri, targetProfileId: target.profileId }
                : { contractUri }
        );

    describe.each(readRoutes)('%s', route => {
        it.each(['contracts:read', 'contracts:write contracts-data:read', '*:*', 'contracts:*'])(
            'accepts authorized callers with %s',
            async scope => {
                const response = await read(route, await apiToken(referrer, scope));
                expect(response.statusCode, response.body).toBe(200);
                const grant = await referrer.clients.fullAuth.authGrants.getAuthGrants({
                    query: { name: 'Synthetic scope test' },
                });
                expect(grant.some(record => record.scope === scope)).toBe(true);
            }
        );
        it.each(['contracts:write', 'contracts-data:read', 'credentials:read', ''])(
            'rejects %j without the required read authorization',
            async scope => {
                const response = await read(route, await apiToken(referrer, scope));
                expect(response.statusCode, response.body).toBe(401);
                expect(response.json().message).toContain('contracts:read');
            }
        );
        it.each(['contracts:read', 'contracts:write contracts-data:read'])(
            'does not bypass contract access with %s',
            async scope => {
                expect((await read(route, await apiToken(outsider, scope))).statusCode).toBe(401);
            }
        );
        it('preserves recipient-specific request visibility', async () => {
            const response = await read(route, await apiToken(otherRecipient, 'contracts:read'));
            expect(response.statusCode, response.body).toBe(200);
            expect(response.json()).toEqual(
                route === 'sent-requests'
                    ? []
                    : route === 'request-status'
                      ? null
                      : { records: [], hasMore: false }
            );
        });
    });

    describe.each(['attributed', 'legacy'] as const)('%s mutation scopes', kind => {
        beforeEach(async () => {
            if (kind === 'legacy') {
                // Use another target so the generic request above remains untouched.
                target = await actor('legacy-target');
                await owner.clients.fullAuth.contracts.sendAiInsightsContractRequest({
                    contractUri,
                    targetProfileId: target.profileId,
                    shareLink: 'https://example.test/legacy',
                });
            }
        });
        it.each(['cancel-request', 'mark-request-as-seen'] as const)(
            '%s accepts write scope',
            async route => {
                const user = route === 'cancel-request' ? owner : target;
                const response = await call(
                    `/consent-flow-contracts/${route}`,
                    await apiToken(user, 'contracts:write'),
                    { contractUri, targetProfileId: target.profileId },
                    'POST'
                );
                expect(response.statusCode, response.body).toBe(200);
                expect(response.json()).toBe(true);
            }
        );
        it.each(['cancel-request', 'mark-request-as-seen'] as const)(
            '%s rejects missing write scope',
            async route => {
                const user = route === 'cancel-request' ? owner : target;
                for (const scope of ['contracts:read', 'contracts-data:read', '']) {
                    const response = await call(
                        `/consent-flow-contracts/${route}`,
                        await apiToken(user, scope),
                        { contractUri, targetProfileId: target.profileId },
                        'POST'
                    );
                    expect(response.statusCode, response.body).toBe(401);
                }
            }
        );
    });

    describe.each(['cancel-request', 'mark-request-as-seen'] as const)(
        '%s with an explicit requestId',
        route => {
            const input = () => ({
                contractUri,
                requestId,
                ...(route === 'mark-request-as-seen' ? { targetProfileId: target.profileId } : {}),
            });
            it('accepts an authorized caller with write scope', async () => {
                const user = route === 'cancel-request' ? referrer : target;
                const response = await call(
                    `/consent-flow-contracts/${route}`,
                    await apiToken(user, 'contracts:write'),
                    input(),
                    'POST'
                );
                expect(response.statusCode, response.body).toBe(200);
                expect(response.json()).toBe(true);
            });
            it.each(['contracts:read', 'contracts-data:read', ''])(
                'rejects %j without write scope',
                async scope => {
                    const user = route === 'cancel-request' ? referrer : target;
                    const response = await call(
                        `/consent-flow-contracts/${route}`,
                        await apiToken(user, scope),
                        input(),
                        'POST'
                    );
                    expect(response.statusCode, response.body).toBe(401);
                    expect(response.json().message).toContain('contracts:write');
                }
            );
        }
    );

    it('keeps actor/request restrictions with correct write scope', async () => {
        const token = await apiToken(otherRecipient, 'contracts:write');
        const cancel = await call(
            '/consent-flow-contracts/cancel-request',
            token,
            { contractUri, requestId },
            'POST'
        );
        expect([401, 404]).toContain(cancel.statusCode);
        const seen = await call(
            '/consent-flow-contracts/mark-request-as-seen',
            token,
            { contractUri, targetProfileId: target.profileId, requestId },
            'POST'
        );
        expect(seen.statusCode).toBe(401);
    });

    it('does not extend legacy read compatibility to other endpoints or outcomes', async () => {
        const details = await owner.clients.fullAuth.contracts.getConsentFlowContract({
            uri: contractUri,
        });
        await target.clients.fullAuth.contracts.consentToContract({
            contractUri,
            terms: normalFullTerms,
            audienceVersion: details.audienceVersion,
        });
        const token = await apiToken(referrer, 'contracts:write contracts-data:read');
        expect(
            (await call('/consent-flow-contracts/consent', token, { limit: 25 }, 'POST')).statusCode
        ).toBe(401);
        const data = await call(
            '/consent-flow-contract/data-for-did',
            await apiToken(referrer, 'contracts:read'),
            { did: target.learnCard.id.did(), limit: 25 },
            'POST'
        );
        expect(data.statusCode).toBe(401);
        const allowed = await call(
            '/consent-flow-contract/data-for-did',
            token,
            { did: target.learnCard.id.did(), limit: 25 },
            'POST'
        );
        expect(allowed.statusCode, allowed.body).toBe(200);
    });

    it('preserves pending email redaction for a scoped referrer', async () => {
        await referrer.clients.fullAuth.contracts.sendContractRequest({
            contractUri,
            targetEmail: `scope-${randomUUID()}@example.test`,
        });
        const response = await read('sent-requests', await apiToken(referrer, 'contracts:read'));
        expect(response.statusCode, response.body).toBe(200);
        const email = response
            .json()
            .find((row: { target: { email?: string } }) => row.target.email);
        expect(email).toBeDefined();
        expect(email).not.toHaveProperty('profile');
        expect(email.target).not.toHaveProperty('profile');
        expect(email.readStatus).toBeNull();
    });

    it('preserves real wallet challenge authentication for reads and mutations', async () => {
        const walletToken = async (user: Actor): Promise<string> => {
            const challenge = randomUUID();
            await setValidChallengeForDid(user.learnCard.id.did(), challenge);
            return (await user.learnCard.invoke.getDidAuthVp({
                proofFormat: 'jwt',
                challenge,
            })) as string;
        };
        for (const route of readRoutes)
            expect((await read(route, await walletToken(referrer))).statusCode).toBe(200);
        const seen = await call(
            '/consent-flow-contracts/mark-request-as-seen',
            await walletToken(target),
            { contractUri, targetProfileId: target.profileId },
            'POST'
        );
        expect(seen.statusCode, seen.body).toBe(200);
        const cancel = await call(
            '/consent-flow-contracts/cancel-request',
            await walletToken(owner),
            { contractUri, requestId },
            'POST'
        );
        expect(cancel.statusCode, cancel.body).toBe(200);
    });
});
