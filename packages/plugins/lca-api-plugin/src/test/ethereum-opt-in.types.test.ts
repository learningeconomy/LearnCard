import { describe, expectTypeOf, it } from 'vitest';
import type { LearnCardFromSeedWithEthereum } from '@learncard/init';

import { initLCALearnCard, type LCALearnCard, type LCALearnCardWithEthereum } from '../learnCard';

type EthereumConfig = LearnCardFromSeedWithEthereum['args']['ethereumConfig'];

describe('initLCALearnCard Ethereum opt-in types', () => {
    it('mirrors initLearnCard: default wallet without ethereumConfig, Ethereum wallet with it', () => {
        const seed = 'a'.repeat(64);
        const ethereumConfig: EthereumConfig = { network: 'sepolia' };

        const defaultWallet = () => initLCALearnCard({ seed });
        const ethWallet = () => initLCALearnCard({ seed, ethereumConfig });
        const maybeEth = (cfg?: EthereumConfig) => initLCALearnCard({ seed, ethereumConfig: cfg });

        expectTypeOf(defaultWallet).returns.resolves.toEqualTypeOf<LCALearnCard>();
        expectTypeOf(ethWallet).returns.resolves.toEqualTypeOf<LCALearnCardWithEthereum>();
        expectTypeOf(maybeEth).returns.resolves.toEqualTypeOf<
            LCALearnCard | LCALearnCardWithEthereum
        >();

        expectTypeOf<'getEthereumAddress'>().not.toMatchTypeOf<keyof LCALearnCard['invoke']>();
        expectTypeOf<LCALearnCardWithEthereum['invoke']['getEthereumAddress']>().toEqualTypeOf<
            () => string
        >();
        expectTypeOf<
            LCALearnCardWithEthereum['invoke']['registerDeviceForPushNotifications']
        >().toEqualTypeOf<LCALearnCard['invoke']['registerDeviceForPushNotifications']>();
    });
});
