import { describe, expect, it } from 'vitest';
import type { ConsentFlowContract, ConsentFlowTerms } from '@learncard/types';

import {
    chosenHcpCategories,
    isHcpOnlyContract,
    needsHcpChoice,
    sameHcpCategories,
    toggleHcpCategory,
    withAllHcpCategories,
} from './hcpTerms';

const hcp = {
    agents: ['did:key:z6MkAgent'],
    categories: ['goals_and_constraints', 'health_context', 'work_context'],
    actions: ['read' as const],
    purposes: [{ code: 'https://purpose.example/x', description: 'Tutoring' }],
    duration: 'ongoing' as const,
};
const hcpOnly = { read: { personal: {} }, write: { personal: {} }, hcp } as ConsentFlowContract;
const withCredentials = {
    ...hcpOnly,
    read: { credentials: { categories: { Achievement: { required: false } } }, personal: {} },
} as unknown as ConsentFlowContract;
const noHcp = { read: { personal: {} }, write: { personal: {} } } as ConsentFlowContract;

const terms = (categories?: string[]): ConsentFlowTerms => ({
    read: { credentials: { categories: {} }, personal: {} },
    write: { credentials: { categories: {} }, personal: {} },
    ...(categories ? { hcp: { categories } } : {}),
});

describe('HCP choice in ConsentFlow terms (LC-2421)', () => {
    it('starts with every offered category on', () => {
        expect(withAllHcpCategories(terms(), hcpOnly).hcp?.categories).toEqual(hcp.categories);
        expect(withAllHcpCategories(terms(), noHcp).hcp).toBeUndefined();
    });

    it('reads the choice in the contract order and never beyond what it offers', () => {
        expect(
            chosenHcpCategories(terms(['work_context', 'goals_and_constraints', 'stray']), hcpOnly)
        ).toEqual(['goals_and_constraints', 'work_context']);
    });

    it('reads terms with no hcp as everything on, as the brain grants for them', () => {
        expect(chosenHcpCategories(terms(), hcpOnly)).toEqual(hcp.categories);
    });

    it('switches a category off and on, keeping the contract order', () => {
        const off = toggleHcpCategory(terms([...hcp.categories]), hcpOnly, 'health_context', false);
        expect(off.hcp?.categories).toEqual(['goals_and_constraints', 'work_context']);
        const on = toggleHcpCategory(off, hcpOnly, 'health_context', true);
        expect(on.hcp?.categories).toEqual(hcp.categories);
    });

    it('switching one off from terms with no hcp makes the choice explicit', () => {
        const off = toggleHcpCategory(terms(), hcpOnly, 'work_context', false);
        expect(off.hcp?.categories).toEqual(['goals_and_constraints', 'health_context']);
    });

    it('does not mutate the terms it is given', () => {
        const before = terms(['health_context']);
        toggleHcpCategory(before, hcpOnly, 'work_context', true);
        expect(before.hcp?.categories).toEqual(['health_context']);
    });

    it('only blocks Accept on a contract that asks for nothing but HCP access', () => {
        expect(isHcpOnlyContract(hcpOnly)).toBe(true);
        expect(isHcpOnlyContract(withCredentials)).toBe(false);
        expect(isHcpOnlyContract(noHcp)).toBe(false);

        expect(needsHcpChoice(terms([]), hcpOnly)).toBe(true);
        expect(needsHcpChoice(terms(['health_context']), hcpOnly)).toBe(false);
        expect(needsHcpChoice(terms([]), withCredentials)).toBe(false);
        expect(needsHcpChoice(terms([]), noHcp)).toBe(false);
    });

    it('compares choices ignoring order and stray ids', () => {
        expect(
            sameHcpCategories(
                terms(['work_context', 'health_context']),
                terms(['health_context', 'work_context', 'stray']),
                hcpOnly
            )
        ).toBe(true);
        expect(sameHcpCategories(terms(['work_context']), terms(['health_context']), hcpOnly)).toBe(
            false
        );
    });
});
