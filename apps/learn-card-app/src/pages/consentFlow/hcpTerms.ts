/**
 * LC-2421: the person's HCP choice lives in their ConsentFlow terms (`terms.hcp`), a
 * subset of the categories the contract's HCP section offers.
 */
import type {
    ConsentFlowContract,
    ConsentFlowContractDetails,
    ConsentFlowTerms,
} from '@learncard/types';

/**
 * LC-2461: the brain gives the contract of an HCP OAuth client's sign-in an id with this
 * prefix (the last segment of its URI, `...:contract:<id>`).
 */
const OAUTH_CLIENT_CONTRACT_PREFIX = 'hcp-oauth-';

/**
 * Whether this is the contract an OAuth client signs in through. The host holds a token
 * bound to the grant from its sign-in, so the grant is not re-issued from Privacy & data:
 * a new grant would supersede that one and disconnect the host.
 */
export const isOAuthClientContract = (details: Pick<ConsentFlowContractDetails, 'uri'>): boolean =>
    details.uri.split(':').pop()?.startsWith(OAUTH_CLIENT_CONTRACT_PREFIX) === true;

export const contractHcpCategories = (contract: ConsentFlowContract | undefined): string[] =>
    contract?.hcp?.categories ?? [];

/**
 * The HCP categories the contract lets the app read, and the ones it may suggest additions
 * to (LC-2423). A category with no listed actions gets the section's `actions`.
 */
export const contractHcpAccess = (
    contract: ConsentFlowContract | undefined
): { read: string[]; suggest: string[] } => {
    const hcp = contract?.hcp;
    const actionsOf = (category: string) => hcp?.categoryActions?.[category] ?? hcp?.actions ?? [];
    const categories = contractHcpCategories(contract);
    return {
        read: categories.filter(category => actionsOf(category).includes('read')),
        suggest: categories.filter(category => actionsOf(category).includes('write')),
    };
};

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
