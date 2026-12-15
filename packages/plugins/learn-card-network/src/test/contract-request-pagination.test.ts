import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getClient } from '@learncard/network-brain-client';
import { createTRPCUntypedClient, httpBatchLink } from '@trpc/client';
import { initTRPC, TRPCError } from '@trpc/server';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import { z } from 'zod';
import {
    type PaginatedContractSentRequests,
    PaginatedContractSentRequestsValidator,
} from '@learncard/types';
import { getLearnCardNetworkPlugin } from '../plugin';
import type { LearnCardNetworkPlugin } from '../types';

vi.mock('@learncard/network-brain-client', () => ({
    getClient: vi.fn(),
    getApiTokenClient: vi.fn(),
}));

const profile = { profileId: 'page-reader', did: 'did:key:page-reader' };
const wallet = {
    id: { did: () => profile.did },
    invoke: { getDidAuthVp: vi.fn() },
} as unknown as Parameters<LearnCardNetworkPlugin['methods']['getContractSentRequests']>[0];
const uri = 'lc:network:example.test/trpc:contract:page-contract';
const rows = Array.from({ length: 251 }, (_, index) => ({
    requestId: `request-${index}`,
    status: 'pending' as const,
    target: { email: `synthetic-${index}@example.test` },
}));
const query = vi.fn<() => Promise<PaginatedContractSentRequests>>();
const legacyQuery = vi.fn();
const path = 'contracts.getPaginatedContractSentRequests';
const unavailable = () => ({
    message: `No procedure found on path "${path}"`,
    data: { code: 'NOT_FOUND', httpStatus: 404, path },
});
const plugin = async () => {
    vi.mocked(getClient).mockResolvedValue({
        profile: { getProfile: { query: vi.fn().mockResolvedValue(profile) } },
        contracts: {
            getPaginatedContractSentRequests: { query },
            getContractSentRequests: { query: legacyQuery },
        },
    } as never);
    return getLearnCardNetworkPlugin(wallet, 'https://example.test/trpc');
};
beforeEach(() => {
    vi.clearAllMocks();
    query.mockReset();
    legacyQuery.mockReset();
});

describe('sent-request SDK pagination', () => {
    it('works against an older router using actual tRPC HTTP error and array serialization', async () => {
        const t = initTRPC.create();
        const oldRouter = t.router({
            contracts: t.router({
                getContractSentRequests: t.procedure
                    .input(z.object({ contractUri: z.string() }))
                    .query(() => rows),
            }),
        });
        const transport = createTRPCUntypedClient({
            links: [
                httpBatchLink({
                    url: 'http://older-server.test/trpc',
                    fetch: (url, options) =>
                        fetchRequestHandler({
                            endpoint: '/trpc',
                            req: new Request(url, options),
                            router: oldRouter,
                            createContext: () => ({}),
                        }),
                }),
            ],
        });
        query.mockImplementationOnce(async () =>
            PaginatedContractSentRequestsValidator.parse(
                await transport.query(path, { contractUri: uri })
            )
        );
        legacyQuery.mockImplementationOnce(input =>
            transport.query('contracts.getContractSentRequests', input)
        );
        const network = await plugin();
        expect(await network.methods.getContractSentRequests(wallet, uri)).toEqual(rows);
        expect(query).toHaveBeenCalledTimes(1);
        expect(legacyQuery).toHaveBeenCalledExactlyOnceWith({ contractUri: uri });
    });
    it('does not fall back on a real missing-contract error even though its path is the page procedure', async () => {
        const t = initTRPC.create();
        const router = t.router({
            contracts: t.router({
                getPaginatedContractSentRequests: t.procedure
                    .input(z.object({ contractUri: z.string() }))
                    .query(() => {
                        throw new TRPCError({ code: 'NOT_FOUND', message: 'Contract not found' });
                    }),
            }),
        });
        const transport = createTRPCUntypedClient({
            links: [
                httpBatchLink({
                    url: 'http://older-server.test/trpc',
                    fetch: (url, options) =>
                        fetchRequestHandler({
                            endpoint: '/trpc',
                            req: new Request(url, options),
                            router,
                            createContext: () => ({}),
                        }),
                }),
            ],
        });
        query.mockImplementationOnce(async () =>
            PaginatedContractSentRequestsValidator.parse(
                await transport.query(path, { contractUri: uri })
            )
        );
        const network = await plugin();
        await expect(network.methods.getContractSentRequests(wallet, uri)).rejects.toMatchObject({
            message: 'Contract not found',
            data: { code: 'NOT_FOUND', httpStatus: 404, path },
        });
        expect(legacyQuery).not.toHaveBeenCalled();
    });
    it('falls back only on the first definitive missing-procedure response', async () => {
        query.mockRejectedValueOnce(unavailable());
        legacyQuery.mockResolvedValueOnce(rows);
        const network = await plugin();
        expect(await network.methods.getContractSentRequests(wallet, uri)).toBe(rows);
        expect(query).toHaveBeenCalledTimes(1);
        expect(legacyQuery).toHaveBeenCalledExactlyOnceWith({ contractUri: uri });
    });
    it.each([
        { message: 'Contract not found', data: { code: 'NOT_FOUND', path, httpStatus: 404 } },
        { message: 'Unauthorized', data: { code: 'UNAUTHORIZED', path, httpStatus: 401 } },
        { message: 'Forbidden', data: { code: 'FORBIDDEN', path, httpStatus: 403 } },
        { message: 'Invalid cursor', data: { code: 'BAD_REQUEST', path, httpStatus: 400 } },
        { message: 'Timeout', data: { code: 'TIMEOUT', path, httpStatus: 408 } },
        {
            message: 'Server failure',
            data: { code: 'INTERNAL_SERVER_ERROR', path, httpStatus: 500 },
        },
        {
            message: unavailable().message,
            data: { code: 'NOT_FOUND', path: 'other.path', httpStatus: 404 },
        },
        { message: unavailable().message, data: { code: 'NOT_FOUND', path } },
        new Error('Network failure'),
    ])('does not mask unrelated or ambiguous failures: $message', async failure => {
        query.mockRejectedValueOnce(failure);
        const network = await plugin();
        await expect(network.methods.getContractSentRequests(wallet, uri)).rejects.toBe(failure);
        expect(legacyQuery).not.toHaveBeenCalled();
    });
    it('propagates missing-procedure failures after a partial traversal', async () => {
        const failure = unavailable();
        query
            .mockResolvedValueOnce({ records: rows.slice(0, 200), hasMore: true, cursor: 'next' })
            .mockRejectedValueOnce(failure);
        const network = await plugin();
        await expect(network.methods.getContractSentRequests(wallet, uri)).rejects.toBe(failure);
        expect(legacyQuery).not.toHaveBeenCalled();
    });
    it('does not restart after an empty page with a continuation cursor', async () => {
        const failure = unavailable();
        query
            .mockResolvedValueOnce({ records: [], hasMore: true, cursor: 'next' })
            .mockRejectedValueOnce(failure);
        const network = await plugin();
        await expect(network.methods.getContractSentRequests(wallet, uri)).rejects.toBe(failure);
        expect(legacyQuery).not.toHaveBeenCalled();
    });
    it('propagates a failure of the legacy fallback unchanged', async () => {
        const failure = new Error('Legacy request failed');
        query.mockRejectedValueOnce(unavailable());
        legacyQuery.mockRejectedValueOnce(failure);
        const network = await plugin();
        await expect(network.methods.getContractSentRequests(wallet, uri)).rejects.toBe(failure);
    });
    it('keeps the explicit paginated method unavailable on older servers', async () => {
        const failure = unavailable();
        query.mockRejectedValueOnce(failure);
        const network = await plugin();
        await expect(network.methods.getPaginatedContractSentRequests(wallet, uri)).rejects.toBe(
            failure
        );
        expect(legacyQuery).not.toHaveBeenCalled();
    });
    it('forwards bounded-page options and returns the page unchanged', async () => {
        const page = { records: rows.slice(0, 2), hasMore: true, cursor: 'next' };
        query.mockResolvedValueOnce(page);
        const network = await plugin();
        expect(
            await network.methods.getPaginatedContractSentRequests(wallet, uri, {
                limit: 2,
                cursor: 'previous',
            })
        ).toBe(page);
        expect(query).toHaveBeenCalledExactlyOnceWith({
            contractUri: uri,
            limit: 2,
            cursor: 'previous',
        });
    });
    it.each([0, 1, 200])('preserves the array shape and terminates for %s rows', async count => {
        query.mockResolvedValueOnce({ records: rows.slice(0, count), hasMore: false });
        const network = await plugin();
        expect(await network.methods.getContractSentRequests(wallet, uri)).toEqual(
            rows.slice(0, count)
        );
        expect(query).toHaveBeenCalledExactlyOnceWith({
            contractUri: uri,
            limit: 200,
            cursor: undefined,
        });
        expect(legacyQuery).not.toHaveBeenCalled();
    });
    it('follows all pages without dropping rows beyond 200', async () => {
        query
            .mockResolvedValueOnce({ records: rows.slice(0, 200), hasMore: true, cursor: 'next' })
            .mockResolvedValueOnce({ records: rows.slice(200), hasMore: false });
        const network = await plugin();
        const result = await network.methods.getContractSentRequests(wallet, uri);
        expect(result).toEqual(rows);
        expect(new Set(result.map(row => row.requestId)).size).toBe(251);
        expect(query).toHaveBeenNthCalledWith(2, { contractUri: uri, limit: 200, cursor: 'next' });
        expect(query).toHaveBeenCalledTimes(2);
        expect(legacyQuery).not.toHaveBeenCalled();
    });
    it('returns an email invitation only once when it attaches between page requests', async () => {
        const invitation = rows[199]!;
        query
            .mockResolvedValueOnce({ records: rows.slice(0, 200), hasMore: true, cursor: 'invite' })
            // Attachment moves the same request from the invite node to a relationship,
            // whose sorting key follows the cursor even though its request ID is unchanged.
            .mockResolvedValueOnce({
                records: [{ ...invitation }, ...rows.slice(200)],
                hasMore: false,
            });
        const network = await plugin();
        const result = await network.methods.getContractSentRequests(wallet, uri);
        expect(result).toEqual(rows);
        expect(result.filter(row => row.requestId === invitation.requestId)).toHaveLength(1);
        expect(query).toHaveBeenNthCalledWith(2, {
            contractUri: uri,
            limit: 200,
            cursor: 'invite',
        });
        expect(legacyQuery).not.toHaveBeenCalled();
    });
    it('preserves first-seen order, distinct historical IDs and every legacy row without an ID', async () => {
        const legacy = { status: 'pending' as const, target: { email: 'legacy@example.test' } };
        const first = { ...rows[0]!, status: 'accepted' as const };
        const historical = { ...first, requestId: 'historical-request' };
        const later = { ...first, status: 'cancelled' as const };
        query
            .mockResolvedValueOnce({
                records: [legacy, first, historical],
                hasMore: true,
                cursor: 'next',
            })
            .mockResolvedValueOnce({ records: [later, { ...legacy }, rows[1]!], hasMore: false });
        const network = await plugin();
        expect(await network.methods.getContractSentRequests(wallet, uri)).toEqual([
            legacy,
            first,
            historical,
            legacy,
            rows[1],
        ]);
    });
    it('rejects an incomplete page instead of silently discarding remaining records', async () => {
        query.mockResolvedValueOnce({ records: rows.slice(0, 2), hasMore: true });
        const network = await plugin();
        await expect(network.methods.getContractSentRequests(wallet, uri)).rejects.toThrow(
            'pagination cursor'
        );
    });
    it('rejects cyclic cursors instead of looping forever', async () => {
        query
            .mockResolvedValueOnce({ records: [], hasMore: true, cursor: 'one' })
            .mockResolvedValueOnce({ records: [], hasMore: true, cursor: 'two' })
            .mockResolvedValueOnce({ records: [], hasMore: true, cursor: 'one' });
        const network = await plugin();
        await expect(network.methods.getContractSentRequests(wallet, uri)).rejects.toThrow(
            'pagination cursor'
        );
        expect(query).toHaveBeenCalledTimes(3);
    });
});
