import { describe, expect, it } from 'vitest';
import {
    ConsentFlowContractValidator,
    ConsentFlowTermsValidator,
    type ConsentFlowContractInput,
} from '@learncard/types';

import { areTermsValid } from './contract.helpers';

const hcp = {
    agents: ['did:key:z6MkAgent'],
    categories: ['goals_and_constraints', 'education_learner_profile'],
    actions: ['read' as const],
    purposes: [{ code: 'https://purpose.example/tutoring', description: 'Tutoring' }],
    duration: '4h' as const,
};

const contract = (withHcp: boolean): ConsentFlowContractInput => ({
    read: { personal: {}, credentials: { categories: {} } },
    write: { personal: {}, credentials: { categories: {} } },
    ...(withHcp ? { hcp } : {}),
});

describe('areTermsValid with terms.hcp (LC-2421)', () => {
    it('accepts terms that say nothing about HCP, on any contract', () => {
        expect(areTermsValid({}, contract(true))).toBe(true);
        expect(areTermsValid({}, contract(false))).toBe(true);
    });

    it('accepts a subset of the contract categories, including none', () => {
        expect(
            areTermsValid({ hcp: { categories: ['goals_and_constraints'] } }, contract(true))
        ).toBe(true);
        expect(areTermsValid({ hcp: { categories: hcp.categories } }, contract(true))).toBe(true);
        expect(areTermsValid({ hcp: { categories: [] } }, contract(true))).toBe(true);
        expect(areTermsValid({ hcp: { categories: [] } }, contract(false))).toBe(true);
    });

    it('rejects a category the contract does not offer', () => {
        expect(areTermsValid({ hcp: { categories: ['health_context'] } }, contract(true))).toBe(
            false
        );
        expect(
            areTermsValid(
                { hcp: { categories: ['goals_and_constraints', 'health_context'] } },
                contract(true)
            )
        ).toBe(false);
    });

    it('rejects HCP categories on a contract with no HCP section', () => {
        expect(
            areTermsValid({ hcp: { categories: ['goals_and_constraints'] } }, contract(false))
        ).toBe(false);
    });
});

describe('terms.hcp in the validators', () => {
    it('is optional, and keeps the categories when present', () => {
        expect(ConsentFlowTermsValidator.parse({}).hcp).toBeUndefined();
        expect(
            ConsentFlowTermsValidator.parse({ hcp: { categories: ['goals_and_constraints'] } }).hcp
        ).toEqual({ categories: ['goals_and_constraints'] });
    });

    it('limits the list and the length of each id', () => {
        expect(() =>
            ConsentFlowTermsValidator.parse({ hcp: { categories: Array(21).fill('a') } })
        ).toThrow();
        expect(() => ConsentFlowTermsValidator.parse({ hcp: { categories: [''] } })).toThrow();
        expect(() => ConsentFlowTermsValidator.parse({ hcp: {} })).toThrow();
    });

    it('is separate from the contract section', () => {
        expect(ConsentFlowContractValidator.parse(contract(true)).hcp?.categories).toEqual(
            hcp.categories
        );
    });
});
