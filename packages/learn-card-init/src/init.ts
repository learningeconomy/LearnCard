import { customLearnCard } from './initializers/customLearnCard';
import { emptyLearnCard } from './initializers/emptyLearnCard';
import { learnCardFromSeed } from './initializers/learnCardFromSeed';
import { networkLearnCardFromSeed } from './initializers/networkLearnCardFromSeed';
import { didWebLearnCardFromSeed } from './initializers/didWebLearnCardFromSeed';
import { didWebNetworkLearnCardFromSeed } from './initializers/didWebNetworkLearnCardFromSeed';
import { networkLearnCardFromApiKey } from './initializers/networkLearnCardFromApiKey';
import { learnCardFromApiUrl } from './initializers/apiLearnCard';

import {
    InitLearnCard,
    EmptyLearnCard,
    LearnCardFromSeed,
    LearnCardFromSeedArgs,
    LearnCardFromSeedWithEthereum,
    LearnCardFromVcApi,
    CustomLearnCard,
    NetworkLearnCardFromSeed,
    NetworkLearnCardFromSeedArgs,
    NetworkLearnCardFromSeedWithEthereum,
    DidWebLearnCardFromSeed,
    DidWebLearnCardFromSeedArgs,
    DidWebLearnCardFromSeedWithEthereum,
    DidWebNetworkLearnCardFromSeed,
    DidWebNetworkLearnCardFromSeedArgs,
    DidWebNetworkLearnCardFromSeedWithEthereum,
    NetworkLearnCardFromApiKey,
} from './types/LearnCard';

export * from './initializers/customLearnCard';
export * from './initializers/emptyLearnCard';
export * from './initializers/learnCardFromSeed';
export * from './initializers/networkLearnCardFromSeed';
export * from './initializers/didWebLearnCardFromSeed';
export * from './initializers/didWebNetworkLearnCardFromSeed';
export * from './initializers/apiLearnCard';
export * from './initializers/networkLearnCardFromApiKey';

// Overloads (Unfortunately necessary boilerplate 😢)
// Ordered from most-specific to least-specific so variable configs resolve to the tightest shape.

/**
 * Generates a full wallet with access to LearnCard Network from a 32 byte seed using a different
 * did:web, with the optional Ethereum plugin enabled
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: DidWebNetworkLearnCardFromSeedWithEthereum['args']
): Promise<DidWebNetworkLearnCardFromSeedWithEthereum['returnValue']>;

/**
 * Generates a full wallet with access to LearnCard Network from a 32 byte seed using a different did:web
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: DidWebNetworkLearnCardFromSeed['args']
): Promise<DidWebNetworkLearnCardFromSeed['returnValue']>;

/**
 * Generates a full wallet with access to LearnCard Network from a 32 byte seed using a different did:web
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: DidWebNetworkLearnCardFromSeedArgs
): Promise<
    | DidWebNetworkLearnCardFromSeed['returnValue']
    | DidWebNetworkLearnCardFromSeedWithEthereum['returnValue']
>;

/**
 * Generates a full wallet with access to LearnCard Network from a 32 byte seed, with the optional
 * Ethereum plugin enabled
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: NetworkLearnCardFromSeedWithEthereum['args']
): Promise<NetworkLearnCardFromSeedWithEthereum['returnValue']>;

/**
 * Generates a full wallet with access to LearnCard Network from a 32 byte seed
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: NetworkLearnCardFromSeed['args']
): Promise<NetworkLearnCardFromSeed['returnValue']>;

/**
 * Generates a full wallet with access to LearnCard Network from a 32 byte seed
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: NetworkLearnCardFromSeedArgs
): Promise<
    NetworkLearnCardFromSeed['returnValue'] | NetworkLearnCardFromSeedWithEthereum['returnValue']
>;

/**
 * Generates a full wallet from a 32 byte seed using a different did:web, with the optional
 * Ethereum plugin enabled
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: DidWebLearnCardFromSeedWithEthereum['args']
): Promise<DidWebLearnCardFromSeedWithEthereum['returnValue']>;

/**
 * Generates a full wallet from a 32 byte seed
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: DidWebLearnCardFromSeed['args']
): Promise<DidWebLearnCardFromSeed['returnValue']>;

/**
 * Generates a full wallet from a 32 byte seed
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: DidWebLearnCardFromSeedArgs
): Promise<
    DidWebLearnCardFromSeed['returnValue'] | DidWebLearnCardFromSeedWithEthereum['returnValue']
>;

/**
 * Generates a full wallet from a 32 byte seed, with the optional Ethereum plugin enabled
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: LearnCardFromSeedWithEthereum['args']
): Promise<LearnCardFromSeedWithEthereum['returnValue']>;

/**
 * Generates a full wallet from a 32 byte seed
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: LearnCardFromSeed['args']
): Promise<LearnCardFromSeed['returnValue']>;

/**
 * Generates a full wallet from a 32 byte seed
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: LearnCardFromSeedArgs
): Promise<LearnCardFromSeed['returnValue'] | LearnCardFromSeedWithEthereum['returnValue']>;

/**
 * Generates a wallet with access to LearnCard Network using an API key (no local seed)
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: NetworkLearnCardFromApiKey['args']
): Promise<NetworkLearnCardFromApiKey['returnValue']>;

/**
 * Generates a wallet that can sign VCs/VPs from a VC API
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: LearnCardFromVcApi['args']
): Promise<LearnCardFromVcApi['returnValue']>;

/**
 * Generates a custom wallet with no plugins added
 *
 * @group Init Functions
 */
export function initLearnCard(
    config: CustomLearnCard['args']
): Promise<CustomLearnCard['returnValue']>;

/**
 * Generates an Empty Wallet
 *
 * @group Init Functions
 */
export function initLearnCard(
    config?: EmptyLearnCard['args']
): Promise<EmptyLearnCard['returnValue']>;

// Implementation

/**
 * Generates a new LearnCard wallet
 *
 * @group Init Functions
 */
export async function initLearnCard(
    config:
        | InitLearnCard['args']
        | LearnCardFromSeedArgs
        | NetworkLearnCardFromSeedArgs
        | DidWebLearnCardFromSeedArgs
        | DidWebNetworkLearnCardFromSeedArgs = {}
): InitLearnCard['returnValue'] {
    if ('custom' in config) return customLearnCard({ debug: config.debug });

    if ('vcApi' in config) {
        const { vcApi, did, debug } = config;

        return learnCardFromApiUrl({
            url: typeof vcApi === 'string' ? vcApi : 'https://bridge.learncard.com',
            did: vcApi === true ? 'did:key:z6MkjSz4mYqcn7dePGuktJ5PxecMkXQQHWRg8Lm6okATyFVh' : did,
            debug,
        });
    }

    if ('apiKey' in config) {
        return networkLearnCardFromApiKey(config as NetworkLearnCardFromApiKey['args']);
    }

    if ('seed' in config) {
        if ('network' in config && config.network !== undefined) {
            if ('didWeb' in config && config.didWeb !== undefined) {
                return didWebNetworkLearnCardFromSeed(config as DidWebNetworkLearnCardFromSeedArgs);
            }

            return networkLearnCardFromSeed(config as NetworkLearnCardFromSeedArgs);
        }

        if ('didWeb' in config && config.didWeb !== undefined) {
            return didWebLearnCardFromSeed(config as DidWebLearnCardFromSeedArgs);
        }

        return learnCardFromSeed(config as LearnCardFromSeedArgs);
    }

    return emptyLearnCard(config);
}
