import { describe, expect, it, vi } from 'vitest';

import { allowHcpFromTerms, categoriesTheAppCannotUse, findLiveTerms } from './allowFromTerms';

const CONTRACT = 'lc:contract:tutor';
const AGENT_A = 'did:key:z6MkAgentA';
const AGENT_B = 'did:key:z6MkAgentB';

type Hcp = ReturnType<typeof makeHcp>;
const makeHcp = (agents = [AGENT_A, AGENT_B]) => ({
    grants: {
        list: { query: vi.fn().mockResolvedValue([]) },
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

    it('sends the length the person picked with each grant (LC-2462)', async () => {
        const { wallet: w, hcp } = wallet([live({ categories: ['health_context'] })]);
        await allowHcpFromTerms(w, { contractUri: CONTRACT, client: AGENT_A, duration: 'ongoing' });
        expect(hcp.grants.create.mutate).toHaveBeenCalledWith(
            expect.objectContaining({ client: { id: AGENT_A }, duration: 'ongoing' })
        );
    });

    it('names the grant a pick replaces, so the brain can refuse a stopped one (LC-2462)', async () => {
        const { wallet: w, hcp } = wallet([live({ categories: ['health_context'] })]);
        await allowHcpFromTerms(w, {
            contractUri: CONTRACT,
            client: AGENT_A,
            duration: '24h',
            replaces: 'g1',
        });
        expect(hcp.grants.create.mutate).toHaveBeenCalledOnce();
        expect(hcp.grants.create.mutate).toHaveBeenCalledWith(
            expect.objectContaining({ client: { id: AGENT_A }, duration: '24h', replaces: 'g1' })
        );
        await expect(
            allowHcpFromTerms(w, { contractUri: CONTRACT, duration: '24h', replaces: 'g1' })
        ).rejects.toThrow(/needs the app/);
        expect(hcp.grants.create.mutate).toHaveBeenCalledOnce();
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

describe('allowHcpFromTerms existingOnly', () => {
    const live = () => ({
        records: [record('live', { categories: ['health_context'] })],
        hasMore: false,
    });
    const grant = (id: string, source: object, client = id) => ({
        grantId: `g-${id}`,
        client: { id: client, name: client },
        source,
    });
    const consentflow = { type: 'consentflow', contractUri: CONTRACT, contractVersion: 3 };

    it('re-issues only for agents that already hold a grant under this contract', async () => {
        const hcp = makeHcp([AGENT_A, AGENT_B]);
        hcp.grants.list.query.mockResolvedValue([
            grant(AGENT_A, consentflow),
            grant(AGENT_B, { type: 'direct' }),
        ]);
        const { wallet: w } = wallet([live()], hcp);
        expect(await allowHcpFromTerms(w, { contractUri: CONTRACT, existingOnly: true })).toEqual({
            granted: 1,
        });
        expect(hcp.grants.list.query).toHaveBeenCalledWith({ status: 'active' });
        expect(hcp.grants.create.mutate.mock.calls.map(([i]) => i.client.id)).toEqual([AGENT_A]);
    });

    it('ignores grants under another contract', async () => {
        const hcp = makeHcp([AGENT_A]);
        hcp.grants.list.query.mockResolvedValue([
            grant(AGENT_A, { ...consentflow, contractUri: 'lc:contract:other' }),
        ]);
        const { wallet: w } = wallet([live()], hcp);
        expect(await allowHcpFromTerms(w, { contractUri: CONTRACT, existingOnly: true })).toEqual({
            granted: 0,
        });
        expect(hcp.grants.create.mutate).not.toHaveBeenCalled();
    });

    it('connecting as one agent, then re-enabling a category, grants only that agent', async () => {
        // A contract that names two agents; the person connects through a link for AGENT_A.
        const hcp = makeHcp([AGENT_A, AGENT_B]);
        const held: ReturnType<typeof grant>[] = [];
        hcp.grants.create.mutate.mockImplementation(async (input: { client: { id: string } }) => {
            held.push(grant(input.client.id, consentflow));
            return { grantId: `g-${input.client.id}` };
        });
        hcp.grants.list.query.mockImplementation(async () => held);
        const { wallet: w } = wallet([live(), live()], hcp);

        await allowHcpFromTerms(w, { contractUri: CONTRACT, client: AGENT_A });
        expect(held.map(g => g.client.id)).toEqual([AGENT_A]);

        // Privacy & data: a category switched back on.
        await allowHcpFromTerms(w, { contractUri: CONTRACT, existingOnly: true });
        const created = hcp.grants.create.mutate.mock.calls.map(([i]) => i.client.id);
        expect(created).toEqual([AGENT_A, AGENT_A]);
        expect(created).not.toContain(AGENT_B);
    });
});

describe('categoriesTheAppCannotUse (LC-2461)', () => {
    const grant = (categories: string[], contractUri = CONTRACT) => ({
        source: { type: 'consentflow', contractUri },
        access: [{ categories }],
    });

    it('names the categories the connected app' + "'" + 's live grant does not cover', async () => {
        const hcp = makeHcp();
        hcp.grants.list.query.mockResolvedValue([
            grant(['health_context']),
            grant(['education_learner_profile'], 'lc:contract:other'),
        ]);
        const { wallet: w } = wallet([], hcp);
        expect(
            await categoriesTheAppCannotUse(w, {
                contractUri: CONTRACT,
                categories: ['health_context', 'general_preferences'],
            })
        ).toEqual(['general_preferences']);
    });

    it('is empty when no app is connected under the contract', async () => {
        const { wallet: w } = wallet([], makeHcp());
        expect(
            await categoriesTheAppCannotUse(w, { contractUri: CONTRACT, categories: ['a'] })
        ).toEqual([]);
    });
});
