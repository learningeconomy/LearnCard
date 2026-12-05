import type { AddPlugin, LearnCard } from '@learncard/core';
import type { InitInput } from '@learncard/types';

import type { CryptoPluginType } from '@learncard/crypto-plugin';
import type { DIDKitPlugin, DidMethod } from '@learncard/didkit-plugin';
import type { DidKeyPlugin } from '@learncard/didkey-plugin';
import type { DynamicLoaderPluginType } from '@learncard/dynamic-loader-plugin';
import type { VCPlugin } from '@learncard/vc-plugin';
import type { VCTemplatePlugin } from '@learncard/vc-templates-plugin';
import type { LearnCloudPlugin } from '@learncard/learn-cloud-plugin';
import type { ExpirationPlugin } from '@learncard/expiration-plugin';
import type { EthereumPlugin, EthereumConfig } from '@learncard/ethereum-plugin';
import type { VpqrPlugin } from '@learncard/vpqr-plugin';
import type { CHAPIPlugin } from '@learncard/chapi-plugin';
import type { VCAPIPlugin } from '@learncard/vc-api-plugin';
import type { LearnCardPlugin } from '@learncard/learn-card-plugin';
import type { VerifyBoostPlugin, LearnCardNetworkPlugin } from '@learncard/network-plugin';
import type { DidWebPlugin } from '@learncard/did-web-plugin';
import type { EncryptionPluginType } from '@learncard/encryption-plugin';
import type { OpenID4VCPlugin, OpenID4VCPluginConfig } from '@learncard/openid4vc-plugin';
import type { SdJwtVcPlugin } from '@learncard/sd-jwt-vc-plugin';

import type { InitFunction, GenericInitFunction } from './helpers';

export type GuardianApprovalGetter = () => string | undefined | Promise<string | undefined>;

/** @group LearnCard */
export type LearnCardConfig = {
    cloud?: {
        url?: string;
        unencryptedFields?: string[];
        unencryptedCustomFields?: string[];
        automaticallyAssociateDids?: boolean;
    };
    didkit: InitInput | Promise<InitInput> | 'node';
    allowRemoteContexts?: boolean;
    /**
     * Optional configuration for the Ethereum/secp256k1 plugin.
     *
     * Off by default in seed-based initializers so wallets do not derive or expose
     * secp256k1 keys unless requested. Pass an `EthereumConfig` object (e.g. `{}` for
     * mainnet defaults or `{ network: 'sepolia' }`) to opt in.
     */
    ethereumConfig?: EthereumConfig | undefined;
    /**
     * Optional configuration for the OpenID4VC holder plugin
     * (OID4VCI + OID4VP + SIOPv2). The plugin is wired automatically
     * into seed-based wallet shapes; this hook lets hosts customise
     * the network policy (e.g., a trust-pinned fetch, a custom DID
     * resolver for verifying Request Objects, X.509 trust roots).
     * Omitting this works for the common case.
     */
    openid4vc?: OpenID4VCPluginConfig;
    debug?: typeof console.log;
};

type SeedConfigKeys = Exclude<keyof LearnCardConfig, 'ethereumConfig'>;

type NetworkSeedArgs = {
    seed: string;
    network: true | string;
    trustedBoostRegistry?: string;
    guardianApprovalGetter?: GuardianApprovalGetter;
    extraHeaders?: Record<string, string>;
    /** Profile ID (or managed `did:web`) to act as for every network request. See `LearnCardNetworkPluginOptions['actAs']`. */
    actAs?: string;
};

type DidWebSeedArgs = { seed: string; didWeb: string; trustedBoostRegistry?: string };

type DidWebNetworkSeedArgs = NetworkSeedArgs & { didWeb: string };

/** @group Init Functions */
export type EmptyLearnCard = InitFunction<
    {},
    'didkit' | 'debug' | 'allowRemoteContexts',
    LearnCard<
        [
            DynamicLoaderPluginType,
            CryptoPluginType,
            DIDKitPlugin,
            ExpirationPlugin,
            VCTemplatePlugin,
            CHAPIPlugin,
            LearnCardPlugin,
        ]
    >
>;

/** @group Init Functions */
export type LearnCardFromSeed = InitFunction<
    { seed: string; ethereumConfig?: undefined },
    SeedConfigKeys,
    LearnCard<
        [
            DynamicLoaderPluginType,
            CryptoPluginType,
            DIDKitPlugin,
            DidKeyPlugin<DidMethod>,
            EncryptionPluginType,
            VCPlugin,
            VCTemplatePlugin,
            LearnCloudPlugin,
            ExpirationPlugin,
            VpqrPlugin,
            CHAPIPlugin,
            SdJwtVcPlugin,
            LearnCardPlugin,
            OpenID4VCPlugin,
        ]
    >
>;

/** @group Init Functions */
export type LearnCardFromSeedWithEthereum = InitFunction<
    { seed: string; ethereumConfig: EthereumConfig },
    SeedConfigKeys,
    AddPlugin<LearnCardFromSeed['returnValue'], EthereumPlugin>
>;

/** @group Init Functions */
export type LearnCardFromSeedArgs = InitFunction<
    { seed: string },
    keyof LearnCardConfig,
    LearnCardFromSeed['returnValue'] | LearnCardFromSeedWithEthereum['returnValue']
>['args'];

/** @group Init Functions */
export type NetworkLearnCardFromSeed = InitFunction<
    NetworkSeedArgs & { ethereumConfig?: undefined },
    SeedConfigKeys,
    LearnCard<
        [
            DynamicLoaderPluginType,
            CryptoPluginType,
            DIDKitPlugin,
            DidKeyPlugin<DidMethod>,
            EncryptionPluginType,
            VCPlugin,
            VCTemplatePlugin,
            LearnCloudPlugin,
            ExpirationPlugin,
            VpqrPlugin,
            CHAPIPlugin,
            VerifyBoostPlugin,
            SdJwtVcPlugin,
            LearnCardPlugin,
            LearnCardNetworkPlugin,
            OpenID4VCPlugin,
        ]
    >
>;

/** @group Init Functions */
export type NetworkLearnCardFromSeedWithEthereum = InitFunction<
    NetworkSeedArgs & { ethereumConfig: EthereumConfig },
    SeedConfigKeys,
    AddPlugin<NetworkLearnCardFromSeed['returnValue'], EthereumPlugin>
>;

/** @group Init Functions */
export type NetworkLearnCardFromSeedArgs = InitFunction<
    NetworkSeedArgs,
    keyof LearnCardConfig,
    NetworkLearnCardFromSeed['returnValue'] | NetworkLearnCardFromSeedWithEthereum['returnValue']
>['args'];

/** @group Init Functions */
export type NetworkLearnCardFromApiKey = InitFunction<
    {
        apiKey: string;
        network: true | string;
        trustedBoostRegistry?: string;
        guardianApprovalGetter?: GuardianApprovalGetter;
        extraHeaders?: Record<string, string>;
        /** Profile ID (or managed `did:web`) to act as for every network request. See `LearnCardNetworkPluginOptions['actAs']`. */
        actAs?: string;
    },
    'didkit' | 'allowRemoteContexts' | 'debug',
    LearnCard<
        [
            DynamicLoaderPluginType,
            CryptoPluginType,
            DIDKitPlugin,
            VCPlugin,
            VCTemplatePlugin,
            ExpirationPlugin,
            VpqrPlugin,
            CHAPIPlugin,
            VerifyBoostPlugin,
            LearnCardPlugin,
            LearnCardNetworkPlugin,
        ]
    >
>;

/** @group Init Functions */
export type DidWebLearnCardFromSeed = InitFunction<
    DidWebSeedArgs & { ethereumConfig?: undefined },
    SeedConfigKeys,
    LearnCard<
        [
            DynamicLoaderPluginType,
            CryptoPluginType,
            DIDKitPlugin,
            DidKeyPlugin<DidMethod>,
            EncryptionPluginType,
            VCPlugin,
            VCTemplatePlugin,
            LearnCloudPlugin,
            ExpirationPlugin,
            VpqrPlugin,
            CHAPIPlugin,
            SdJwtVcPlugin,
            LearnCardPlugin,
            DidWebPlugin,
            OpenID4VCPlugin,
        ]
    >
>;

/** @group Init Functions */
export type DidWebLearnCardFromSeedWithEthereum = InitFunction<
    DidWebSeedArgs & { ethereumConfig: EthereumConfig },
    SeedConfigKeys,
    AddPlugin<DidWebLearnCardFromSeed['returnValue'], EthereumPlugin>
>;

/** @group Init Functions */
export type DidWebLearnCardFromSeedArgs = InitFunction<
    DidWebSeedArgs,
    keyof LearnCardConfig,
    DidWebLearnCardFromSeed['returnValue'] | DidWebLearnCardFromSeedWithEthereum['returnValue']
>['args'];

/** @group Init Functions */
export type DidWebNetworkLearnCardFromSeed = InitFunction<
    DidWebNetworkSeedArgs & { ethereumConfig?: undefined },
    SeedConfigKeys,
    LearnCard<
        [
            DynamicLoaderPluginType,
            CryptoPluginType,
            DIDKitPlugin,
            DidKeyPlugin<DidMethod>,
            EncryptionPluginType,
            VCPlugin,
            VCTemplatePlugin,
            LearnCloudPlugin,
            ExpirationPlugin,
            VpqrPlugin,
            CHAPIPlugin,
            VerifyBoostPlugin,
            SdJwtVcPlugin,
            LearnCardPlugin,
            DidWebPlugin,
            LearnCardNetworkPlugin,
            OpenID4VCPlugin,
        ]
    >
>;

/** @group Init Functions */
export type DidWebNetworkLearnCardFromSeedWithEthereum = InitFunction<
    DidWebNetworkSeedArgs & { ethereumConfig: EthereumConfig },
    SeedConfigKeys,
    AddPlugin<DidWebNetworkLearnCardFromSeed['returnValue'], EthereumPlugin>
>;

/** @group Init Functions */
export type DidWebNetworkLearnCardFromSeedArgs = InitFunction<
    DidWebNetworkSeedArgs,
    keyof LearnCardConfig,
    | DidWebNetworkLearnCardFromSeed['returnValue']
    | DidWebNetworkLearnCardFromSeedWithEthereum['returnValue']
>['args'];

/** @group Init Functions */
export type LearnCardFromVcApi = InitFunction<
    { vcApi: true | string; did?: string },
    'debug',
    LearnCard<
        [
            CryptoPluginType,
            VCAPIPlugin,
            ExpirationPlugin,
            VCTemplatePlugin,
            CHAPIPlugin,
            LearnCardPlugin,
        ]
    >
>;

/** @group Init Functions */
export type CustomLearnCard = InitFunction<{ custom: true }, 'debug', LearnCard<[]>>;

/** @group Init Functions */
export type InitLearnCard = GenericInitFunction<
    [
        EmptyLearnCard,
        LearnCardFromSeed,
        LearnCardFromSeedWithEthereum,
        NetworkLearnCardFromSeed,
        NetworkLearnCardFromSeedWithEthereum,
        DidWebLearnCardFromSeed,
        DidWebLearnCardFromSeedWithEthereum,
        DidWebNetworkLearnCardFromSeed,
        DidWebNetworkLearnCardFromSeedWithEthereum,
        LearnCardFromVcApi,
        CustomLearnCard,
        NetworkLearnCardFromApiKey,
    ]
>;
