import { generateLearnCard } from '@learncard/core';
import { DynamicLoaderPlugin } from '@learncard/dynamic-loader-plugin';
import { CryptoPlugin } from '@learncard/crypto-plugin';
import { type DidMethod, getDidKitPlugin } from '@learncard/didkit-plugin';
import { getDidKeyPlugin } from '@learncard/didkey-plugin';
import { getEncryptionPlugin } from '@learncard/encryption-plugin';
import { getVCPlugin } from '@learncard/vc-plugin';
import { getVCTemplatesPlugin } from '@learncard/vc-templates-plugin';
import { getLearnCloudPlugin } from '@learncard/learn-cloud-plugin';
import { expirationPlugin } from '@learncard/expiration-plugin';

import { getVpqrPlugin } from '@learncard/vpqr-plugin';
import { getCHAPIPlugin } from '@learncard/chapi-plugin';
import { getVerifyBoostPlugin, getLearnCardNetworkPlugin } from '@learncard/network-plugin';
import { getLearnCardPlugin } from '@learncard/learn-card-plugin';
import { getDidWebPlugin } from '@learncard/did-web-plugin';
import { getOpenID4VCPlugin } from '@learncard/openid4vc-plugin';
import { getSdJwtVcPlugin } from '@learncard/sd-jwt-vc-plugin';

import type {
    DidWebNetworkLearnCardFromSeed,
    DidWebNetworkLearnCardFromSeedArgs,
    DidWebNetworkLearnCardFromSeedWithEthereum,
} from '../types/LearnCard';
import { defaultEthereumArgs } from '../defaults';

/**
 * Generates a Network LearnCard Wallet with a custom did:web did from a 64 character seed string
 * (with Ethereum plugin enabled)
 *
 * @group Init Functions
 */
export function didWebNetworkLearnCardFromSeed(
    config: DidWebNetworkLearnCardFromSeedWithEthereum['args']
): Promise<DidWebNetworkLearnCardFromSeedWithEthereum['returnValue']>;

/**
 * Generates a Network LearnCard Wallet with a custom did:web did from a 64 character seed string
 *
 * @group Init Functions
 */
export function didWebNetworkLearnCardFromSeed(
    config: DidWebNetworkLearnCardFromSeed['args']
): Promise<DidWebNetworkLearnCardFromSeed['returnValue']>;

/**
 * Generates a Network LearnCard Wallet with a custom did:web did from a 64 character seed string
 *
 * @group Init Functions
 */
export function didWebNetworkLearnCardFromSeed(
    config: DidWebNetworkLearnCardFromSeedArgs
): Promise<
    | DidWebNetworkLearnCardFromSeed['returnValue']
    | DidWebNetworkLearnCardFromSeedWithEthereum['returnValue']
>;

export async function didWebNetworkLearnCardFromSeed({
    seed,
    didWeb,
    network: _network,
    trustedBoostRegistry = 'https://raw.githubusercontent.com/learningeconomy/registries/main/learncard/trusted-app-registry.json',
    guardianApprovalGetter,
    extraHeaders,
    actAs,

    cloud: {
        url = 'https://cloud.learncard.com/trpc',
        unencryptedFields = [],
        unencryptedCustomFields = [],
        automaticallyAssociateDids = true,
    } = {},
    didkit,
    allowRemoteContexts = false,
    ethereumConfig,
    openid4vc,
    debug,
}: DidWebNetworkLearnCardFromSeedArgs): Promise<
    | DidWebNetworkLearnCardFromSeed['returnValue']
    | DidWebNetworkLearnCardFromSeedWithEthereum['returnValue']
> {
    const network = typeof _network === 'boolean' ? 'https://network.learncard.com/trpc' : _network;

    const dynamicLc = await (await generateLearnCard({ debug })).addPlugin(DynamicLoaderPlugin);

    const cryptoLc = await dynamicLc.addPlugin(CryptoPlugin);

    const getDidkit = async (): Promise<typeof getDidKitPlugin> => {
        if (didkit === 'node') {
            const mod = await import('@learncard/didkit-plugin-node');

            return mod.getDidKitPlugin as typeof getDidKitPlugin;
        }

        return getDidKitPlugin;
    };

    const didkitLc = await cryptoLc.addPlugin(
        await (
            await getDidkit()
        )(didkit === 'node' ? undefined : didkit, allowRemoteContexts)
    );

    const didkeyLc = await didkitLc.addPlugin(
        await getDidKeyPlugin<DidMethod>(didkitLc, seed, 'key')
    );

    const encryptionLc = await didkeyLc.addPlugin(await getEncryptionPlugin(didkeyLc));

    const vcLc = await encryptionLc.addPlugin(getVCPlugin(encryptionLc));

    const templateLc = await vcLc.addPlugin(getVCTemplatesPlugin());

    const cloudLc = await templateLc.addPlugin(
        await getLearnCloudPlugin(
            templateLc,
            url,
            unencryptedFields,
            unencryptedCustomFields,
            automaticallyAssociateDids
        )
    );

    const expirationLc = await cloudLc.addPlugin(expirationPlugin(cloudLc));

    const vpqrLc = await expirationLc.addPlugin(getVpqrPlugin(expirationLc));

    const chapiLc = await vpqrLc.addPlugin(await getCHAPIPlugin());

    const boostVerificationLc = await chapiLc.addPlugin(
        await getVerifyBoostPlugin(chapiLc, trustedBoostRegistry)
    );

    const sdJwtVcLc = await boostVerificationLc.addPlugin(getSdJwtVcPlugin(boostVerificationLc));

    const lcLc = await sdJwtVcLc.addPlugin(getLearnCardPlugin(sdJwtVcLc));

    const didWebLc = await lcLc.addPlugin(await getDidWebPlugin(lcLc, didWeb));

    const networkLc = await didWebLc.addPlugin(
        await getLearnCardNetworkPlugin(didWebLc, network, {
            guardianApprovalGetter,
            extraHeaders,
            actAs,
        })
    );

    const openidLc = await networkLc.addPlugin(getOpenID4VCPlugin(networkLc, openid4vc));

    if (!ethereumConfig) return openidLc;

    const { getEthereumPlugin } = await import('@learncard/ethereum-plugin');

    return openidLc.addPlugin(
        getEthereumPlugin(openidLc, { ...defaultEthereumArgs, ...ethereumConfig })
    );
}
