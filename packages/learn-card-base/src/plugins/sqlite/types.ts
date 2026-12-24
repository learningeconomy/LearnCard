import { Plugin } from '@learncard/core';
import { JWE, JweRecipientKey, JWKWithPrivateKey } from '@learncard/types';

export type SQLitePluginDependentMethods = {
    createDagJwe: <T>(cleartext: T, recipients?: string[]) => Promise<JWE>;
    createDagJweForKeys?: <T>(
        cleartext: T,
        recipientKeys: JweRecipientKey[],
        recipientDids?: string[],
        exact?: boolean
    ) => Promise<JWE>;
    decryptDagJwe: <T>(jwe: JWE, jwks?: JWKWithPrivateKey[]) => Promise<T>;
    deriveXWingKeyFromJwk?: (keypair: JWKWithPrivateKey) => JWKWithPrivateKey;
};

export type SQLitePluginOptions = {
    enableXWingLazyReencryption?: boolean;
};

export type SQLitePlugin = Plugin<
    'SQLite',
    'read' | 'store' | 'index' | 'cache',
    Record<never, never>,
    'id',
    SQLitePluginDependentMethods
>;
