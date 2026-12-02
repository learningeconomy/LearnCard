/**
 * LC-2421: the person's HCP choice lives in their ConsentFlow terms (`terms.hcp`), a
 * subset of the categories the contract's HCP section offers.
 */
import type { ConsentFlowContract, ConsentFlowTerms } from '@learncard/types';

export const contractHcpCategories = (contract: ConsentFlowContract | undefined): string[] =>
    contract?.hcp?.categories ?? [];

export const hasHcpSection = (contract: ConsentFlowContract | undefined): boolean =>
    contractHcpCategories(contract).length > 0;

/** Terms with every category the contract's HCP section offers switched on. */
export const withAllHcpCategories = (
    terms: ConsentFlowTerms,
    contract: ConsentFlowContract
): ConsentFlowTerms =>
    hasHcpSection(contract)
        ? { ...terms, hcp: { categories: [...contractHcpCategories(contract)] } }
        : terms;

/**
 * The categories chosen in the terms, in the contract's order, never beyond what it
 * offers. Terms with no `hcp` say nothing about HCP, so every offered category stands
 * (what the brain grants for them).
 */
export const chosenHcpCategories = (
    terms: ConsentFlowTerms | undefined,
    contract: ConsentFlowContract | undefined
): string[] => {
    if (!terms?.hcp) return contractHcpCategories(contract);
    const chosen = new Set(terms.hcp.categories);
    return contractHcpCategories(contract).filter(category => chosen.has(category));
};

/** The terms with `category` switched on or off, keeping the contract's order. */
export const toggleHcpCategory = (
    terms: ConsentFlowTerms,
    contract: ConsentFlowContract,
    category: string,
    on: boolean
): ConsentFlowTerms => {
    const chosen = new Set(chosenHcpCategories(terms, contract));
    if (on) chosen.add(category);
    else chosen.delete(category);
    return {
        ...terms,
        hcp: { categories: contractHcpCategories(contract).filter(id => chosen.has(id)) },
    };
};

/** A contract that asks for nothing but HCP access: no credential or personal-field sections. */
export const isHcpOnlyContract = (contract: ConsentFlowContract | undefined): boolean =>
    hasHcpSection(contract) &&
    Object.keys(contract?.read?.credentials?.categories ?? {}).length === 0 &&
    Object.keys(contract?.read?.personal ?? {}).length === 0 &&
    Object.keys(contract?.write?.credentials?.categories ?? {}).length === 0 &&
    Object.keys(contract?.write?.personal ?? {}).length === 0;

/** Accepting an HCP-only contract with no categories would share nothing. */
export const needsHcpChoice = (
    terms: ConsentFlowTerms | undefined,
    contract: ConsentFlowContract | undefined
): boolean => isHcpOnlyContract(contract) && chosenHcpCategories(terms, contract).length === 0;

export const sameHcpCategories = (
    a: ConsentFlowTerms | undefined,
    b: ConsentFlowTerms | undefined,
    contract: ConsentFlowContract | undefined
): boolean => {
    const left = chosenHcpCategories(a, contract);
    const right = chosenHcpCategories(b, contract);
    return (
        left.length === right.length && left.every((category, index) => category === right[index])
    );
};
