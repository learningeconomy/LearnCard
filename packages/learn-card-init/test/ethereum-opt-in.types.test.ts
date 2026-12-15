import { describe, expectTypeOf, it } from 'vitest';
import type { EthereumConfig } from '@learncard/ethereum-plugin';

import {
    didWebLearnCardFromSeed,
    didWebNetworkLearnCardFromSeed,
    initLearnCard,
    learnCardFromSeed,
    networkLearnCardFromSeed,
} from '../src';
import type {
    CustomLearnCard,
    DidWebLearnCardFromSeed,
    DidWebLearnCardFromSeedWithEthereum,
    DidWebNetworkLearnCardFromSeed,
    DidWebNetworkLearnCardFromSeedWithEthereum,
    EmptyLearnCard,
    LearnCardFromSeed,
    LearnCardFromSeedWithEthereum,
    NetworkLearnCardFromSeed,
    NetworkLearnCardFromSeedWithEthereum,
} from '../src/types/LearnCard';

describe('Ethereum plugin opt-in types', () => {
    it('omits Ethereum methods by default on all seed shapes', () => {
        expectTypeOf<'getEthereumAddress'>().not.toMatchTypeOf<
            keyof LearnCardFromSeed['returnValue']['invoke']
        >();
        expectTypeOf<'getEthereumAddress'>().not.toMatchTypeOf<
            keyof NetworkLearnCardFromSeed['returnValue']['invoke']
        >();
        expectTypeOf<'getEthereumAddress'>().not.toMatchTypeOf<
            keyof DidWebLearnCardFromSeed['returnValue']['invoke']
        >();
        expectTypeOf<'getEthereumAddress'>().not.toMatchTypeOf<
            keyof DidWebNetworkLearnCardFromSeed['returnValue']['invoke']
        >();
    });

    it('includes Ethereum methods on all WithEthereum seed shapes', () => {
        expectTypeOf<
            LearnCardFromSeedWithEthereum['returnValue']['invoke']['getEthereumAddress']
        >().toEqualTypeOf<() => string>();
        expectTypeOf<
            NetworkLearnCardFromSeedWithEthereum['returnValue']['invoke']['transferTokens']
        >().toEqualTypeOf<
            (tokenSymbolOrAddress: string, amount: number, toAddress: string) => Promise<string>
        >();
        expectTypeOf<
            DidWebLearnCardFromSeedWithEthereum['returnValue']['invoke']['getBalance']
        >().toEqualTypeOf<(symbolOrAddress?: string) => Promise<string>>();
        expectTypeOf<
            DidWebNetworkLearnCardFromSeedWithEthereum['returnValue']['invoke']['getEthereumAddress']
        >().toEqualTypeOf<() => string>();
    });

    it('infers default vs opted-in return types from initLearnCard and direct initializers', () => {
        const seed = 'a'.repeat(64);
        const didWeb = 'did:web:example.com';
        const network = 'http://localhost:4000/trpc';
        const ethereumConfig: EthereumConfig = { network: 'sepolia' };

        const defaultSeed = () => initLearnCard({ seed });
        const ethSeed = () => initLearnCard({ seed, ethereumConfig });
        const defaultNetwork = () => initLearnCard({ seed, network: true });
        const ethNetwork = () => initLearnCard({ seed, network: true, ethereumConfig });
        const defaultDidWeb = () => initLearnCard({ seed, didWeb });
        const ethDidWeb = () => initLearnCard({ seed, didWeb, ethereumConfig });
        const defaultDidWebNet = () => initLearnCard({ seed, didWeb, network });
        const ethDidWebNet = () => initLearnCard({ seed, didWeb, network, ethereumConfig });

        expectTypeOf(defaultSeed).returns.resolves.toEqualTypeOf<
            LearnCardFromSeed['returnValue']
        >();
        expectTypeOf(ethSeed).returns.resolves.toEqualTypeOf<
            LearnCardFromSeedWithEthereum['returnValue']
        >();
        expectTypeOf(defaultNetwork).returns.resolves.toEqualTypeOf<
            NetworkLearnCardFromSeed['returnValue']
        >();
        expectTypeOf(ethNetwork).returns.resolves.toEqualTypeOf<
            NetworkLearnCardFromSeedWithEthereum['returnValue']
        >();
        expectTypeOf(defaultDidWeb).returns.resolves.toEqualTypeOf<
            DidWebLearnCardFromSeed['returnValue']
        >();
        expectTypeOf(ethDidWeb).returns.resolves.toEqualTypeOf<
            DidWebLearnCardFromSeedWithEthereum['returnValue']
        >();
        expectTypeOf(defaultDidWebNet).returns.resolves.toEqualTypeOf<
            DidWebNetworkLearnCardFromSeed['returnValue']
        >();
        expectTypeOf(ethDidWebNet).returns.resolves.toEqualTypeOf<
            DidWebNetworkLearnCardFromSeedWithEthereum['returnValue']
        >();

        expectTypeOf(() => learnCardFromSeed({ seed })).returns.resolves.toEqualTypeOf<
            LearnCardFromSeed['returnValue']
        >();
        expectTypeOf(() =>
            learnCardFromSeed({ seed, ethereumConfig })
        ).returns.resolves.toEqualTypeOf<LearnCardFromSeedWithEthereum['returnValue']>();
        expectTypeOf(() =>
            networkLearnCardFromSeed({ seed, network: true })
        ).returns.resolves.toEqualTypeOf<NetworkLearnCardFromSeed['returnValue']>();
        expectTypeOf(() =>
            networkLearnCardFromSeed({ seed, network: true, ethereumConfig })
        ).returns.resolves.toEqualTypeOf<NetworkLearnCardFromSeedWithEthereum['returnValue']>();
        expectTypeOf(() =>
            didWebLearnCardFromSeed({ seed, didWeb })
        ).returns.resolves.toEqualTypeOf<DidWebLearnCardFromSeed['returnValue']>();
        expectTypeOf(() =>
            didWebLearnCardFromSeed({ seed, didWeb, ethereumConfig })
        ).returns.resolves.toEqualTypeOf<DidWebLearnCardFromSeedWithEthereum['returnValue']>();
        expectTypeOf(() =>
            didWebNetworkLearnCardFromSeed({ seed, didWeb, network })
        ).returns.resolves.toEqualTypeOf<DidWebNetworkLearnCardFromSeed['returnValue']>();
        expectTypeOf(() =>
            didWebNetworkLearnCardFromSeed({ seed, didWeb, network, ethereumConfig })
        ).returns.resolves.toEqualTypeOf<
            DidWebNetworkLearnCardFromSeedWithEthereum['returnValue']
        >();

        // Optional ethereumConfig resolves to the union of both wallet shapes.
        const maybeEth = (cfg?: EthereumConfig) => initLearnCard({ seed, ethereumConfig: cfg });
        expectTypeOf(maybeEth).returns.resolves.toEqualTypeOf<
            LearnCardFromSeed['returnValue'] | LearnCardFromSeedWithEthereum['returnValue']
        >();

        // EmptyLearnCard and CustomLearnCard keep their original overload resolution and order.
        const emptyDefault = () => initLearnCard();
        const emptyWithDebug = () => initLearnCard({ debug: console.log });
        const customCfg: { custom: true; debug?: typeof console.log } = { custom: true };
        const customWallet = () => initLearnCard(customCfg);

        expectTypeOf(emptyDefault).returns.resolves.toEqualTypeOf<EmptyLearnCard['returnValue']>();
        expectTypeOf(emptyWithDebug).returns.resolves.toEqualTypeOf<
            EmptyLearnCard['returnValue']
        >();
        expectTypeOf(customWallet).returns.resolves.toEqualTypeOf<CustomLearnCard['returnValue']>();
        expectTypeOf<ReturnType<typeof initLearnCard>>().toEqualTypeOf<
            Promise<CustomLearnCard['returnValue']>
        >();
    });
});
