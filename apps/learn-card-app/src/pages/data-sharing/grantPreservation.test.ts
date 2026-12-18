import { describe, expect, it } from 'vitest';
import type { HcpGrant } from 'learn-card-base/hcp/useHcp';

import { AREA_CATEGORY } from '../hcp/your-info/areas';
import { toggleHcpCategory } from '../consentFlow/hcpTerms';
import type { ConsentedContractRecord } from './dataSharingModel';
import { addReadCategoryPreservingAccess } from './useAppPermissionsMutations';
import { nextDirectMemoryAccess } from './useAreaSharingMutations';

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

describe('nextDirectMemoryAccess (applyMemoryReadChange)', () => {
    it('keeps write access when every read area is turned off for a read+write grant', () => {
        expect(
            nextDirectMemoryAccess({
                existingAccess: access(['general_preferences', 'work_context'], ['read', 'write']),
                nextReadCategories: [],
                hasWrite: true,
            })
        ).toEqual([
            { categories: [AREA_CATEGORY.howITalk], actions: ['write'], purposes: PURPOSES },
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

    it('drops everything when reads are off and the app has no write access', () => {
        expect(
            nextDirectMemoryAccess({
                existingAccess: access(['general_preferences'], ['read']),
                nextReadCategories: [],
                hasWrite: false,
            })
        ).toEqual([]);
    });

    it('keeps read+write on the remaining read areas', () => {
        expect(
            nextDirectMemoryAccess({
                existingAccess: access(['general_preferences', 'work_context'], ['read', 'write']),
                nextReadCategories: ['work_context'],
                hasWrite: true,
            })
        ).toEqual([
            { categories: ['work_context'], actions: ['read', 'write'], purposes: PURPOSES },
        ]);
    });
});
