import type { LearnCard, Plugin } from '@learncard/core';
import type { JWE, JweRecipientKey, JWKWithPrivateKey } from '@learncard/types';

export type EncryptionPluginOptions = {
    /**
     * Phase B write gate (defaults to false). When enabled, self-encryption for `did:key`
     * callers wraps to a locally derived X-Wing public JWK (using a compact RFC 7638 JWK
     * Thumbprint URN `kid`, never a `did:jwk`) instead of falling back to X25519 via `did:key`.
     */
    enableXWingSelfEncryption?: boolean;
};

export type EncryptionPluginMethods = {
    createJwe: (cleartext: string, recipients?: string[]) => Promise<JWE>;
    decryptJwe: (jwe: JWE, jwks?: JWKWithPrivateKey[]) => Promise<string>;
    createDagJwe: <T>(cleartext: T, recipients?: string[]) => Promise<JWE>;
    /** Encrypts only to explicit recipients, without adding the calling identity. */
    createDagJweExact: <T>(cleartext: T, recipients: string[]) => Promise<JWE>;
    decryptDagJwe: <T>(jwe: JWE, jwks?: JWKWithPrivateKey[]) => Promise<T>;
};

export type EncryptionPluginDependentMethods = {
    createJwe: (cleartext: string, recipients: string[]) => Promise<JWE>;
    createJweForKeys?: (
        cleartext: string,
        recipientKeys: JweRecipientKey[],
        recipientDids?: string[],
        exact?: boolean
    ) => Promise<JWE>;
    decryptJwe: (jwe: JWE, jwks: JWKWithPrivateKey[]) => Promise<string>;
    createDagJwe: <T>(cleartext: T, recipients: string[]) => Promise<JWE>;
    createDagJweExact?: <T>(cleartext: T, recipients: string[]) => Promise<JWE>;
    createDagJweForKeys?: <T>(
        cleartext: T,
        recipientKeys: JweRecipientKey[],
        recipientDids?: string[],
        exact?: boolean
    ) => Promise<JWE>;
    decryptDagJwe: <T>(jwe: JWE, jwks: JWKWithPrivateKey[]) => Promise<T>;
    deriveXWingKeyFromJwk?: (keypair: JWKWithPrivateKey) => JWKWithPrivateKey;
};

export type EncryptionPluginType = Plugin<
    'Encryption',
    any,
    EncryptionPluginMethods,
    'id',
    EncryptionPluginDependentMethods
>;

export type EncryptionDependentLearnCard = LearnCard<any, 'id', EncryptionPluginDependentMethods>;
