import type {
    JWE,
    JweRecipientKey,
    JWKWithPrivateKey,
    UnsignedVC,
    UnsignedVP,
    VC,
    VP,
    VerificationCheck,
    DidDocument,
} from '@learncard/types';
import type { DIDResolutionResult } from 'dids';
import type { Plugin } from '@learncard/core';

/** @group DIDKit Plugin */
export type DidMethod =
    | 'key'
    | 'jwk'
    | 'tz'
    | 'ethr'
    | `pkh:${
          | 'tz'
          | 'tezos'
          | 'sol'
          | 'solana'
          | 'eth'
          | 'celo'
          | 'poly'
          | 'btc'
          | 'doge'
          | 'eip155'
          | 'bip122'}`
    | `pkh:eip155:${string}`
    | `pkh:bip122:${string}`;

/** @group DIDKit Plugin */
export type DataIntegrityCryptosuite =
    | 'eddsa-rdfc-2022'
    | 'eddsa-2022'
    | 'json-eddsa-2022'
    | 'ecdsa-2019'
    | 'ecdsa-rdfc-2019'
    | 'jcs-ecdsa-2019';

/** @group DIDKit Plugin */
export type ProofOptions = {
    type?: string;
    verificationMethod?: string;
    proofPurpose?: string;
    proofFormat?: string;
    created?: string;
    challenge?: string;
    domain?: string;
    checks?: ('proof' | 'JWS' | 'credentialStatus' | 'credentialSchema')[];
    cryptosuite?: DataIntegrityCryptosuite;
};

/** @group DIDKit Plugin */
export type InputMetadata = {
    accept?: string;
    versionId?: string;
    versionTime?: string;
    noCache?: boolean;
};

/** @group DIDKit Plugin */
export type DidkitPluginMethods = {
    generateEd25519KeyFromBytes: (bytes: Uint8Array) => JWKWithPrivateKey;
    /**
     * Hazmat: builds a secp256k1 JWK using `bytes` directly as the raw private scalar.
     * Do not pass a LearnCard seed — compromising the secp256k1 key would reveal the seed and
     * every key derived from it. Use `learnCard.id.keypair('secp256k1')` (or
     * `deriveSecp256k1KeyBytesFromSeed` from `@learncard/didkey-plugin`) instead.
     */
    generateSecp256k1KeyFromBytes: (bytes: Uint8Array) => JWKWithPrivateKey;
    deriveXWingKeyFromBytes: (bytes: Uint8Array) => JWKWithPrivateKey;
    deriveXWingKeyFromJwk: (keypair: JWKWithPrivateKey) => JWKWithPrivateKey;
    keyToDid: (type: DidMethod, keypair: JWKWithPrivateKey) => string;
    keyToVerificationMethod: (type: string, keypair: JWKWithPrivateKey) => Promise<string>;
    didToVerificationMethod: (did: string) => Promise<string>;
    issueCredential: (
        credential: UnsignedVC,
        options: ProofOptions,
        keypair: JWKWithPrivateKey
    ) => Promise<VC>;
    verifyCredential: (credential: VC, options?: ProofOptions) => Promise<VerificationCheck>;
    issuePresentation: (
        presentation: UnsignedVP,
        options: ProofOptions,
        keypair: JWKWithPrivateKey
    ) => Promise<VP>;
    verifyPresentation: (
        presentation: VP | string,
        options?: ProofOptions
    ) => Promise<VerificationCheck>;
    contextLoader: (url: string) => Promise<Record<string, any>>;
    resolveDid: (did: string, inputMetadata?: InputMetadata) => Promise<DidDocument>;
    didResolver: (did: string, inputMetadata?: InputMetadata) => Promise<DIDResolutionResult>;
    createJwe: (cleartext: string, recipients: string[]) => Promise<JWE>;
    createJweExact: (cleartext: string, recipients: string[]) => Promise<JWE>;
    createJweForKeys: (
        cleartext: string,
        recipientKeys: JweRecipientKey[],
        recipientDids?: string[],
        exact?: boolean
    ) => Promise<JWE>;
    decryptJwe: (jwe: JWE, jwks: JWKWithPrivateKey[]) => Promise<string>;
    createDagJwe: <T>(cleartext: T, recipients: string[]) => Promise<JWE>;
    createDagJweExact: <T>(cleartext: T, recipients: string[]) => Promise<JWE>;
    createDagJweForKeys: <T>(
        cleartext: T,
        recipientKeys: JweRecipientKey[],
        recipientDids?: string[],
        exact?: boolean
    ) => Promise<JWE>;
    decryptDagJwe: <T>(jwe: JWE, jwks: JWKWithPrivateKey[]) => Promise<T>;
    clearDidWebCache: () => Promise<void>;
};

/** @group DIDKit Plugin */
export type DIDKitPlugin = Plugin<'DIDKit', 'context', DidkitPluginMethods>;
