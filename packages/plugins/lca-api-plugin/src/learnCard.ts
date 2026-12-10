import { AddPlugin } from '@learncard/core';
import {
    initLearnCard,
    LearnCardFromSeed,
    LearnCardFromSeedWithEthereum,
    NetworkLearnCardFromSeed,
    NetworkLearnCardFromSeedWithEthereum,
} from '@learncard/init';

import { getLCAPlugin } from './plugin';
import { LCAPlugin } from './types';

export type LCALearnCard = AddPlugin<NetworkLearnCardFromSeed['returnValue'], LCAPlugin>;

export type LCALearnCardWithEthereum = AddPlugin<
    NetworkLearnCardFromSeedWithEthereum['returnValue'],
    LCAPlugin
>;

type LCAOptions = {
    lcaAPI?: string;
    seed: string;
    network?: string;
    trustedBoostRegistry?: string;
};

/** Config for an LCA wallet without the Ethereum plugin (the default). */
export type LCALearnCardArgs = LearnCardFromSeed['args'] & LCAOptions;

/** Config for an LCA wallet with the Ethereum plugin opted in via `ethereumConfig`. */
export type LCALearnCardWithEthereumArgs = LearnCardFromSeedWithEthereum['args'] & LCAOptions;

/** Generates an LCA wallet with the Ethereum plugin enabled. */
export function initLCALearnCard(
    config: LCALearnCardWithEthereumArgs
): Promise<LCALearnCardWithEthereum>;

/** Generates an LCA wallet. The Ethereum plugin is off unless `ethereumConfig` is passed. */
export function initLCALearnCard(config: LCALearnCardArgs): Promise<LCALearnCard>;

/** Generates an LCA wallet; `ethereumConfig` may or may not be set. */
export function initLCALearnCard(
    config: LCALearnCardArgs | LCALearnCardWithEthereumArgs
): Promise<LCALearnCard | LCALearnCardWithEthereum>;

export async function initLCALearnCard(
    _config: LCALearnCardArgs | LCALearnCardWithEthereumArgs
): Promise<LCALearnCard | LCALearnCardWithEthereum> {
    const { lcaAPI = 'https://api.learncard.app/trpc', network = true, ...config } = _config;

    const networkLearnCard = await initLearnCard({ ...config, network });

    // The below any is unnecessary in terms of type safety, but TS likes to throw an error about
    // type instantiation being too deep (or "possibly infinite") if we don't cast to any 🤦
    //
    // See https://github.com/microsoft/TypeScript/issues/34933
    return networkLearnCard.addPlugin(await getLCAPlugin(networkLearnCard, lcaAPI)) as any;
}
