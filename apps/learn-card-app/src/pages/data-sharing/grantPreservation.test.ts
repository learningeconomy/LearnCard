import { describe, expect, it, vi } from 'vitest';
import type { HcpGrant } from 'learn-card-base/hcp/useHcp';

import { AREA_CATEGORY } from '../hcp/your-info/areas';
import { toggleHcpCategory } from '../consentFlow/hcpTerms';
import type { ConnectedApp, ConsentedContractRecord } from './dataSharingModel';
import { addReadCategoryPreservingAccess } from './useAppPermissionsMutations';
import { nextDirectMemoryAccess, syncContractHcpGrants } from './useAreaSharingMutations';

const PURPOSES = [{ code: 'https://learncard.com/hcp/purposes/app-access', description: 'Assist' }];

const access = (categories: string[], actions: ('read' | 'write')[]): HcpGrant['access'] =>
    [{ categories, actions, purposes: PURPOSES }] as HcpGrant['access'];

describe('addReadCategoryPreservingAccess (grantMissingCategory, direct grants)', () => {
    it('adds the missing read category and keeps combined read+write actions', () => {
        const next = addReadCategoryPreservingAccess(
            access(['general_preferences'], ['read', 'write']),
            'work_context'
        );
        expect(next).toEqual([
            { categories: ['general_preferences'], actions: ['read', 'write'], purposes: PURPOSES },
            { categories: ['work_context'], actions: ['read'], purposes: PURPOSES },
        ]);
    });

    it('appends to an existing read-only detail and keeps separate write-only details', () => {
        const existing = [
            { categories: ['general_preferences'], actions: ['read'], purposes: PURPOSES },
            { categories: ['work_context'], actions: ['write'], purposes: PURPOSES },
        ] as HcpGrant['access'];
        expect(addReadCategoryPreservingAccess(existing, 'coordination_context')).toEqual([
            {
                categories: ['general_preferences', 'coordination_context'],
                actions: ['read'],
                purposes: PURPOSES,
            },
            { categories: ['work_context'], actions: ['write'], purposes: PURPOSES },
        ]);
    });

    it('keeps a write-only grant write-only and adds a read detail for the new category', () => {
        expect(
            addReadCategoryPreservingAccess(
                access(['general_preferences'], ['write']),
                'work_context'
            )
        ).toEqual([
            { categories: ['general_preferences'], actions: ['write'], purposes: PURPOSES },
            { categories: ['work_context'], actions: ['read'], purposes: PURPOSES },
        ]);
    });

    it('does not duplicate a category that is already readable', () => {
        expect(
            addReadCategoryPreservingAccess(access(['work_context'], ['read']), 'work_context')
        ).toEqual([{ categories: ['work_context'], actions: ['read'], purposes: PURPOSES }]);
    });
});

describe('grantMissingCategory (contract-backed grants)', () => {
    it('widens the contract terms HCP categories instead of issuing a direct grant', () => {
        const contract = {
            hcp: {
                categories: ['general_preferences', 'work_context'],
                agents: ['did:key:app'],
            },
        } as unknown as ConsentedContractRecord['contract']['contract'];
        const terms = {
            read: { credentials: { categories: {} }, personal: {} },
            write: { credentials: { categories: {} }, personal: {} },
            hcp: { categories: ['general_preferences'] },
        } as unknown as ConsentedContractRecord['terms'];
        const next = toggleHcpCategory(terms, contract, 'work_context', true);
        expect(next.hcp?.categories).toEqual(['general_preferences', 'work_context']);
        expect(next.read).toEqual(terms.read);
        expect(next.write).toEqual(terms.write);
    });
});

describe('nextDirectMemoryAccess (Finding 1: preserve write access per category)', () => {
    it('keeps write access on its original categories when every read area is turned off', () => {
        expect(
            nextDirectMemoryAccess({
                existingAccess: access(['general_preferences', 'work_context'], ['read', 'write']),
                nextReadCategories: [],
                hasWrite: true,
            })
        ).toEqual([
            {
                categories: ['general_preferences', 'work_context'],
                actions: ['write'],
                purposes: PURPOSES,
            },
        ]);
    });

    it('preserves different read and write categories and keeps newly readable areas read-only', () => {
        const existing = [
            { categories: ['general_preferences'], actions: ['read'], purposes: PURPOSES },
            { categories: ['coordination_context'], actions: ['write'], purposes: PURPOSES },
        ] as HcpGrant['access'];
        expect(
            nextDirectMemoryAccess({
                existingAccess: existing,
                nextReadCategories: ['general_preferences', 'work_context'],
                hasWrite: true,
            })
        ).toEqual([
            {
                categories: ['general_preferences', 'work_context'],
                actions: ['read'],
                purposes: PURPOSES,
            },
            { categories: ['coordination_context'], actions: ['write'], purposes: PURPOSES },
        ]);
    });

    it('does not promote a newly readable category to write when another category is read+write', () => {
        expect(
            nextDirectMemoryAccess({
                existingAccess: access(['general_preferences'], ['read', 'write']),
                nextReadCategories: ['general_preferences', 'work_context'],
                hasWrite: true,
            })
        ).toEqual([
            { categories: ['general_preferences'], actions: ['read', 'write'], purposes: PURPOSES },
            { categories: ['work_context'], actions: ['read'], purposes: PURPOSES },
        ]);
    });

    it('keeps write-only access on a category whose read access was turned off', () => {
        expect(
            nextDirectMemoryAccess({
                existingAccess: access(['general_preferences', 'work_context'], ['read', 'write']),
                nextReadCategories: ['work_context'],
                hasWrite: true,
            })
        ).toEqual([
            { categories: ['work_context'], actions: ['read', 'write'], purposes: PURPOSES },
            { categories: ['general_preferences'], actions: ['write'], purposes: PURPOSES },
        ]);
    });

    it('keeps an existing write-only detail when every read area is turned off', () => {
        const existing = [
            { categories: ['general_preferences'], actions: ['read'], purposes: PURPOSES },
            { categories: ['coordination_context'], actions: ['write'], purposes: PURPOSES },
        ] as HcpGrant['access'];
        expect(
            nextDirectMemoryAccess({
                existingAccess: existing,
                nextReadCategories: [],
                hasWrite: true,
            })
        ).toEqual([
            { categories: ['coordination_context'], actions: ['write'], purposes: PURPOSES },
        ]);
    });

    it('grants write across selected read areas when enabling write from off', () => {
        expect(
            nextDirectMemoryAccess({
                existingAccess: access(['general_preferences'], ['read']),
                nextReadCategories: ['general_preferences', 'work_context'],
                hasWrite: true,
            })
        ).toEqual([
            {
                categories: ['general_preferences', 'work_context'],
                actions: ['read', 'write'],
                purposes: PURPOSES,
            },
        ]);
    });

    it('falls back to howITalk write-only only when enabling write from off with no read areas', () => {
        expect(
            nextDirectMemoryAccess({
                existingAccess: access(['general_preferences'], ['read']),
                nextReadCategories: [],
                hasWrite: true,
            })
        ).toEqual([
            { categories: [AREA_CATEGORY.howITalk], actions: ['write'], purposes: PURPOSES },
        ]);
    });

    it('drops everything when reads are off and the app has no write access', () => {
        expect(
            nextDirectMemoryAccess({
                existingAccess: access(['general_preferences'], ['read']),
                nextReadCategories: [],
                hasWrite: false,
            })
        ).toEqual([]);
    });
});

describe('syncContractHcpGrants (Finding 5: restore access after last contract area disabled)', () => {
    const makeRecord = () =>
        ({
            uri: 'lc:terms:1',
            status: 'live',
            contract: { uri: 'lc:contract:1', name: 'Study Coach' },
            terms: {},
        }) as unknown as NonNullable<ConnectedApp['contract']>;

    it('revokes active grants when all contract areas are disabled', async () => {
        const revoke = vi.fn().mockResolvedValue({});
        const create = vi.fn().mockResolvedValue({});
        const wallet = {
            invoke: {
                getHcpClient: vi.fn().mockResolvedValue({
                    grants: { revoke: { mutate: revoke }, create: { mutate: create } },
                }),
            },
        } as unknown as Parameters<typeof syncContractHcpGrants>[0]['wallet'];
        const app = {
            isOAuthClient: false,
            hcpGrants: [{ grantId: 'g-1', status: 'active', client: { id: 'did:key:agent' } }],
        } as unknown as ConnectedApp;

        await syncContractHcpGrants({ wallet, app, record: makeRecord(), chosenCats: [] });
        expect(revoke).toHaveBeenCalledWith({ grantId: 'g-1' });
        expect(create).not.toHaveBeenCalled();
    });

    it('re-issues active contract grants without passing duration when areas remain', async () => {
        const create = vi.fn().mockResolvedValue({});
        const wallet = {
            invoke: {
                getHcpClient: vi.fn().mockResolvedValue({ grants: { create: { mutate: create } } }),
            },
        } as unknown as Parameters<typeof syncContractHcpGrants>[0]['wallet'];
        const app = {
            isOAuthClient: false,
            hcpGrants: [
                {
                    grantId: 'g-1',
                    status: 'active',
                    client: { id: 'did:key:agent', name: 'Study Coach' },
                    source: {
                        type: 'consentflow',
                        contractUri: 'lc:contract:1',
                        contractVersion: 3,
                    },
                },
            ],
        } as unknown as ConnectedApp;

        await syncContractHcpGrants({
            wallet,
            app,
            record: makeRecord(),
            chosenCats: ['work_context'],
        });
        expect(create).toHaveBeenCalledWith({
            client: { id: 'did:key:agent', name: 'Study Coach' },
            reissue: true,
            source: {
                type: 'consentflow',
                contractUri: 'lc:contract:1',
                contractVersion: 3,
                termsUri: 'lc:terms:1',
            },
        });
        expect(create.mock.calls[0][0]).not.toHaveProperty('duration');
    });

    it('recreates a fresh contract grant from the live offer after all areas were disabled', async () => {
        const create = vi.fn().mockResolvedValue({});
        const offerQuery = vi.fn().mockResolvedValue({
            version: 4,
            agents: ['did:key:agent'],
        });
        const wallet = {
            invoke: {
                getHcpClient: vi.fn().mockResolvedValue({
                    grants: { create: { mutate: create }, offer: { query: offerQuery } },
                }),
            },
        } as unknown as Parameters<typeof syncContractHcpGrants>[0]['wallet'];
        const app = {
            isOAuthClient: false,
            hcpGrants: [
                {
                    grantId: 'g-old',
                    status: 'expired',
                    client: { id: 'did:key:agent', name: 'Study Coach' },
                    source: {
                        type: 'consentflow',
                        contractUri: 'lc:contract:1',
                        contractVersion: 3,
                    },
                },
            ],
        } as unknown as ConnectedApp;

        await syncContractHcpGrants({
            wallet,
            app,
            record: makeRecord(),
            chosenCats: ['work_context'],
        });
        expect(offerQuery).toHaveBeenCalledWith({ contractUri: 'lc:contract:1' });
        expect(create).toHaveBeenCalledWith({
            client: { id: 'did:key:agent', name: 'Study Coach' },
            source: {
                type: 'consentflow',
                contractUri: 'lc:contract:1',
                contractVersion: 4,
                termsUri: 'lc:terms:1',
            },
        });
        expect(create.mock.calls[0][0]).not.toHaveProperty('reissue');
    });
});
