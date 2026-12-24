import type { InitInput } from '@learncard/types';
import type { DIDKitPlugin, DidMethod } from '@learncard/didkit-plugin';
import type { JWKWithPrivateKey } from '@learncard/types';

// Native addon interface
interface NativeAddon {
    // Sync functions (pure CPU-bound operations - no network)
    generateEd25519KeyFromBytes(bytes: Buffer): string;
    /** Hazmat: raw secp256k1 scalar input — do not pass a LearnCard seed. */
    generateSecp256K1KeyFromBytes(bytes: Buffer): string;
    deriveXWingKeyFromBytes(bytes: Buffer): string;
    deriveXWingKeyFromJwk(jwkJson: string): string;
    keyToDid(methodPattern: string, jwkJson: string): string;
    contextLoader(url: string): string;
    createJwe(cleartext: string, recipients: string[]): string;
    createJweExact(cleartext: string, recipients: string[]): string;
    createJweForKeys(
        cleartext: string,
        recipientKeysJson: string,
        recipientDids: string[],
        exact: boolean
    ): string;
    decryptJwe(jwe: string, jwks: string[]): string;
    createDagJwe(cleartext: string, recipients: string[]): string;
    createDagJweExact(cleartext: string, recipients: string[]): string;
    createDagJweForKeys(
        cleartext: string,
        recipientKeysJson: string,
        recipientDids: string[],
        exact: boolean
    ): string;
    decryptDagJwe(jwe: string, jwks: string[]): string;

    // Async functions (may involve DID resolution which can make HTTP requests)
    keyToVerificationMethod(methodPattern: string, jwkJson: string): Promise<string>;
    didToVerificationMethod(did: string): Promise<string>;
    resolveDid(did: string, inputMetadata: string): Promise<string>;
    didResolver(did: string, inputMetadata: string): Promise<string>;
    issueCredential(
        credential: string,
        proofOptions: string,
        key: string,
        contextMap: string
    ): Promise<string>;
    verifyCredential(credential: string, proofOptions: string, contextMap: string): Promise<string>;
    issuePresentation(
        presentation: string,
        proofOptions: string,
        key: string,
        contextMap: string
    ): Promise<string>;
    verifyPresentation(
        presentation: string,
        proofOptions: string,
        contextMap: string
    ): Promise<string>;
    clearCache(): Promise<string>;
}

let nativeAddon: NativeAddon | null = null;

function isMusl(): boolean {
    if (process.platform !== 'linux') return false;

    if (!process.report || typeof process.report.getReport !== 'function') {
        try {
            const lddPath = require('child_process').execSync('which ldd').toString().trim();
            return require('fs').readFileSync(lddPath, 'utf8').includes('musl');
        } catch {
            return true;
        }
    }

    const report = process.report.getReport() as { header?: { glibcVersionRuntime?: string } };
    const { glibcVersionRuntime } = report.header ?? {};
    return !glibcVersionRuntime;
}

function getNativePackageName(): string | undefined {
    const packagePrefix = '@learncard/didkit-plugin-node';

    switch (process.platform) {
        case 'darwin':
            if (process.arch === 'x64') return `${packagePrefix}-darwin-x64`;
            if (process.arch === 'arm64') return `${packagePrefix}-darwin-arm64`;
            return undefined;

        case 'linux':
            if (isMusl()) return undefined;
            if (process.arch === 'x64') return `${packagePrefix}-linux-x64-gnu`;
            if (process.arch === 'arm64') return `${packagePrefix}-linux-arm64-gnu`;
            return undefined;

        default:
            return undefined;
    }
}

function loadNativeAddon(): NativeAddon {
    if (nativeAddon) return nativeAddon;

    try {
        // Load the platform-specific native addon
        // napi-rs generates files like index.linux-x64-gnu.node
        const path = require('path');
        const fs = require('fs');

        // Use require.resolve to find package location (works from any context)
        const packageJson = require.resolve('@learncard/didkit-plugin-node/package.json');
        const packageRoot = path.dirname(packageJson);

        // Local CI and service deploys place the compiled binding in this package root.
        const files = fs.readdirSync(packageRoot);
        const nodeFile = files.find((f: string) => f.startsWith('index.') && f.endsWith('.node'));

        if (nodeFile) {
            nativeAddon = require(path.join(packageRoot, nodeFile)) as NativeAddon;
            return nativeAddon;
        }

        const nativePackageName = getNativePackageName();

        if (!nativePackageName) {
            throw new Error(
                `No prebuilt binary is available for ${process.platform}/${process.arch}.`
            );
        }

        nativeAddon = require(nativePackageName) as NativeAddon;
        return nativeAddon;
    } catch (error) {
        throw new Error(
            `@learncard/didkit-plugin-node: Failed to load native module. ` +
                `Ensure the addon is built for your platform. Original error: ${error}`
        );
    }
}

export const getDidKitPlugin = async (
    _input?: InitInput | Promise<InitInput>,
    _allowRemoteContexts = false
): Promise<DIDKitPlugin> => {
    const native = loadNativeAddon();

    return {
        name: 'DIDKit',
        displayName: 'DIDKit (Native)',
        description:
            'Node-native N-API DIDKit plugin for LearnCard. Provides cryptographic operations without WASM overhead.',
        context: {
            resolveStaticDocument: async (_learnCard, url) => {
                // Uses SSI's embedded static contexts from Rust (no HTTP)
                // Returns undefined for unknown contexts - DynamicLoaderPlugin can handle HTTP if needed
                try {
                    const result = native.contextLoader(url);
                    return JSON.parse(result) || undefined;
                } catch (error) {
                    // Context not found in static contexts - this is expected for unknown URLs
                    _learnCard.debug?.('Context not in static loader:', url);
                    return undefined;
                }
            },
        },
        methods: {
            generateEd25519KeyFromBytes: (_learnCard, bytes) => {
                const jwkJson = native.generateEd25519KeyFromBytes(Buffer.from(bytes));
                return JSON.parse(jwkJson) as JWKWithPrivateKey;
            },

            /**
             * Hazmat: uses `bytes` directly as the raw secp256k1 scalar. Do not pass a LearnCard
             * seed; use `learnCard.id.keypair('secp256k1')` or `deriveSecp256k1KeyBytesFromSeed`.
             */
            generateSecp256k1KeyFromBytes: (_learnCard, bytes) => {
                const jwkJson = native.generateSecp256K1KeyFromBytes(Buffer.from(bytes));
                return JSON.parse(jwkJson) as JWKWithPrivateKey;
            },

            deriveXWingKeyFromBytes: (_learnCard, bytes) => {
                const jwkJson = native.deriveXWingKeyFromBytes(Buffer.from(bytes));
                return JSON.parse(jwkJson) as JWKWithPrivateKey;
            },

            deriveXWingKeyFromJwk: (_learnCard, keypair) => {
                const jwkJson = native.deriveXWingKeyFromJwk(JSON.stringify(keypair));
                return JSON.parse(jwkJson) as JWKWithPrivateKey;
            },

            keyToDid: (_learnCard, type: DidMethod, keypair) => {
                return native.keyToDid(type, JSON.stringify(keypair));
            },

            keyToVerificationMethod: async (_learnCard, type, keypair) => {
                return await native.keyToVerificationMethod(type, JSON.stringify(keypair));
            },

            didToVerificationMethod: async (_learnCard, did) => {
                return await native.didToVerificationMethod(did);
            },

            issueCredential: async (_learnCard, credential, options, keypair) => {
                const { getDocumentMap } = await import('@learncard/didkit-plugin');
                const contextMap = await getDocumentMap(
                    _learnCard,
                    credential,
                    _allowRemoteContexts
                );
                const result = await native.issueCredential(
                    JSON.stringify(credential),
                    JSON.stringify(options),
                    JSON.stringify(keypair),
                    JSON.stringify(contextMap)
                );
                return JSON.parse(result);
            },

            verifyCredential: async (_learnCard, credential, options = {}) => {
                const { getDocumentMap } = await import('@learncard/didkit-plugin');
                const contextMap = await getDocumentMap(
                    _learnCard,
                    credential,
                    _allowRemoteContexts
                );
                const result = await native.verifyCredential(
                    JSON.stringify(credential),
                    JSON.stringify(options),
                    JSON.stringify(contextMap)
                );
                return JSON.parse(result);
            },

            issuePresentation: async (_learnCard, presentation, options, keypair) => {
                const { getDocumentMap } = await import('@learncard/didkit-plugin');
                const isJwt = options.proofFormat === 'jwt';
                const contextMap = await getDocumentMap(
                    _learnCard,
                    presentation,
                    _allowRemoteContexts
                );
                const result = await native.issuePresentation(
                    JSON.stringify(presentation),
                    JSON.stringify(options),
                    JSON.stringify(keypair),
                    JSON.stringify(contextMap)
                );
                return isJwt ? result : JSON.parse(result);
            },

            verifyPresentation: async (_learnCard, presentation, options = {}) => {
                const { getDocumentMap } = await import('@learncard/didkit-plugin');
                const isJwt = typeof presentation === 'string';
                const contextMap = isJwt
                    ? {}
                    : await getDocumentMap(_learnCard, presentation, _allowRemoteContexts);
                // Filter out proofFormat as it's not part of LinkedDataProofOptions in Rust
                const { proofFormat, ...nativeOptions } = options as any;
                const result = await native.verifyPresentation(
                    isJwt ? presentation : JSON.stringify(presentation),
                    JSON.stringify(nativeOptions),
                    JSON.stringify(contextMap)
                );
                return JSON.parse(result);
            },

            contextLoader: async (_learnCard, url) => {
                try {
                    const result = native.contextLoader(url);
                    return JSON.parse(result);
                } catch (e) {
                    // Context loading failed, return undefined to allow fallback
                    return undefined;
                }
            },

            resolveDid: async (_learnCard, did, inputMetadata = {}) => {
                const result = await native.resolveDid(did, JSON.stringify(inputMetadata));
                return JSON.parse(result);
            },

            didResolver: async (_learnCard, did, inputMetadata = {}) => {
                const result = await native.didResolver(did, JSON.stringify(inputMetadata));
                return JSON.parse(result);
            },

            createJwe: async (_learnCard, cleartext, recipients) => {
                const result = native.createJwe(cleartext, recipients);
                return JSON.parse(result);
            },

            createJweExact: async (_learnCard, cleartext, recipients) => {
                const result = native.createJweExact(cleartext, recipients);
                return JSON.parse(result);
            },

            createJweForKeys: async (
                _learnCard,
                cleartext,
                recipientKeys,
                recipientDids = [],
                exact = true
            ) => {
                const result = native.createJweForKeys(
                    cleartext,
                    JSON.stringify(recipientKeys),
                    recipientDids,
                    exact
                );
                return JSON.parse(result);
            },

            decryptJwe: async (_learnCard, jwe, jwks) => {
                return native.decryptJwe(
                    JSON.stringify(jwe),
                    jwks.map((jwk: JWKWithPrivateKey) => JSON.stringify(jwk))
                );
            },

            createDagJwe: async (_learnCard, cleartext, recipients) => {
                const result = native.createDagJwe(JSON.stringify(cleartext), recipients);
                return JSON.parse(result);
            },

            createDagJweExact: async (_learnCard, cleartext, recipients) => {
                const result = native.createDagJweExact(JSON.stringify(cleartext), recipients);
                return JSON.parse(result);
            },

            createDagJweForKeys: async (
                _learnCard,
                cleartext,
                recipientKeys,
                recipientDids = [],
                exact = true
            ) => {
                const result = native.createDagJweForKeys(
                    JSON.stringify(cleartext),
                    JSON.stringify(recipientKeys),
                    recipientDids,
                    exact
                );
                return JSON.parse(result);
            },

            decryptDagJwe: async (_learnCard, jwe, jwks) => {
                const result = native.decryptDagJwe(
                    JSON.stringify(jwe),
                    jwks.map((jwk: JWKWithPrivateKey) => JSON.stringify(jwk))
                );

                return JSON.parse(result);
            },

            clearDidWebCache: async () => {
                await native.clearCache();
            },
        },
    };
};
