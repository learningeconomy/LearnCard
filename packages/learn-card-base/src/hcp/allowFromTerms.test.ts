import { describe, expect, it, vi } from 'vitest';

import { allowHcpFromTerms, findLiveTerms } from './allowFromTerms';

const CONTRACT = 'lc:contract:tutor';
const AGENT_A = 'did:key:z6MkAgentA';
const AGENT_B = 'did:key:z6MkAgentB';

type Hcp = ReturnType<typeof makeHcp>;
const makeHcp = (agents = [AGENT_A, AGENT_B]) => ({
    grants: {
        offer: { query: vi.fn().mockResolvedValue({ contractUri: CONTRACT, version: 4, agents }) },
        create: { mutate: vi.fn().mockResolvedValue({ grantId: 'g' }) },
    },
});

const record = (status: string, hcp?: { categories: string[] }, uri = 'lc:terms:1') => ({
    uri,
    status,
    contract: { uri: CONTRACT },
    terms: { hcp },
});

const wallet = (pages: unknown[], hcp: Hcp = makeHcp()) => {
    const getConsentedContracts = vi.fn();
    pages.forEach(page => getConsentedContracts.mockResolvedValueOnce(page));
    return {
        hcp,
        getConsentedContracts,
        wallet: {
            invoke: { getConsentedContracts, getHcpClient: vi.fn().mockResolvedValue(hcp) },
        } as never,
    };
};

describe('findLiveTerms', () => {
    it('follows the cursor to the live terms for the contract', async () => {
        const { wallet: w, getConsentedContracts } = wallet([
            { records: [record('withdrawn')], hasMore: true, cursor: 'next' },
            { records: [record('live', { categories: ['a'] }, 'lc:terms:2')], hasMore: false },
        ]);
        const found = await findLiveTerms(w, CONTRACT);
        expect(found?.uri).toBe('lc:terms:2');
        expect(getConsentedContracts).toHaveBeenLastCalledWith({ cursor: 'next' });
    });

    it('is undefined when there are no live terms', async () => {
        const { wallet: w } = wallet([{ records: [record('withdrawn')], hasMore: false }]);
        expect(await findLiveTerms(w, CONTRACT)).toBeUndefined();
    });
});

describe('allowHcpFromTerms', () => {
    const live = (hcp?: { categories: string[] }) => ({
        records: [record('live', hcp)],
        hasMore: false,
    });

    it('creates a ConsentFlow grant, pinned to the terms and version, for each agent', async () => {
        const { wallet: w, hcp } = wallet([live({ categories: ['health_context'] })]);
        expect(await allowHcpFromTerms(w, { contractUri: CONTRACT })).toEqual({ granted: 2 });
        const sources = hcp.grants.create.mutate.mock.calls.map(([input]) => input);
        expect(sources).toEqual(
            [AGENT_A, AGENT_B].map(id => ({
                client: { id },
                source: {
                    type: 'consentflow',
                    contractUri: CONTRACT,
                    contractVersion: 4,
                    termsUri: 'lc:terms:1',
                },
            }))
        );
    });

    it('grants only the agent a link picked', async () => {
        const { wallet: w, hcp } = wallet([live({ categories: ['health_context'] })]);
        expect(await allowHcpFromTerms(w, { contractUri: CONTRACT, client: AGENT_B })).toEqual({
            granted: 1,
        });
        expect(hcp.grants.create.mutate).toHaveBeenCalledOnce();
        expect(hcp.grants.create.mutate.mock.calls[0][0].client.id).toBe(AGENT_B);
    });

    it('refuses an agent the contract does not name', async () => {
        const { wallet: w, hcp } = wallet([live({ categories: ['health_context'] })]);
        await expect(
            allowHcpFromTerms(w, { contractUri: CONTRACT, client: 'did:key:z6MkStranger' })
        ).rejects.toThrow(/does not name/);
        expect(hcp.grants.create.mutate).not.toHaveBeenCalled();
    });

    it('grants nothing when the person turned every category off', async () => {
        const { wallet: w, hcp } = wallet([live({ categories: [] })]);
        expect(await allowHcpFromTerms(w, { contractUri: CONTRACT })).toEqual({ granted: 0 });
        expect(hcp.grants.offer.query).not.toHaveBeenCalled();
        expect(hcp.grants.create.mutate).not.toHaveBeenCalled();
    });

    it('treats terms with no hcp as the contract-wide access they stand for', async () => {
        const { wallet: w, hcp } = wallet([live(undefined)]);
        expect(await allowHcpFromTerms(w, { contractUri: CONTRACT })).toEqual({ granted: 2 });
        expect(hcp.grants.create.mutate).toHaveBeenCalledTimes(2);
    });

    it('fails when the person has no live terms', async () => {
        const { wallet: w } = wallet([{ records: [], hasMore: false }]);
        await expect(allowHcpFromTerms(w, { contractUri: CONTRACT })).rejects.toThrow(
            /No live ConsentFlow terms/
        );
    });
});
