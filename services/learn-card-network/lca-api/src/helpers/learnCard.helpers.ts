import { environment } from '@environment';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { initLearnCard } from '@learncard/init';
import type { EmptyLearnCard, LearnCardFromSeed, DidWebLearnCardFromSeed } from '@learncard/init';

import { getSigningAuthorityForDid } from '@accesslayer/signing-authority/read';
import { getLRUCache } from '@cache/in-memory-lru';
import {
    decryptSigningAuthoritySeed,
    getSeedCacheFingerprint,
    logSeedEncryptionFailure,
} from '@helpers/seedEncryption.helpers';

const cloud = environment.LEARN_CLOUD_URL
    ? { url: environment.LEARN_CLOUD_URL }
    : { url: 'https://cloud.learncard.com/trpc' };

let emptyLearnCard: Promise<EmptyLearnCard['returnValue']> | undefined;
let learnCard: LearnCardFromSeed['returnValue'];

const saCardsCache = getLRUCache<{
    fingerprint: string;
    card: LearnCardFromSeed['returnValue'] | DidWebLearnCardFromSeed['returnValue'];
}>();
const didWebCardsCache = getLRUCache<DidWebLearnCardFromSeed['returnValue']>();

// The DIDKit WASM is copied next to the compiled handler at build time (see
// esbuildPlugins.cjs). The Lambda bundle's node_modules layout doesn't match what
// require.resolve expects (the package is a hoisted workspace symlink), so prefer the
// co-located copy and fall back to package resolution for local dev / Docker.
const DIDKIT_WASM_SPECIFIER = '@learncard/didkit-plugin/dist/didkit_wasm_bg.wasm';

const resolveDidkitWasmPath = (): string => {
    const colocated = join(__dirname, 'didkit_wasm_bg.wasm');
    if (existsSync(colocated)) return colocated;

    return require.resolve(DIDKIT_WASM_SPECIFIER);
};

// Which DIDKit engine actually loaded — exposed via the deep health check so
// native-vs-wasm is observable from an HTTP probe instead of CloudWatch spelunking.
let didKitEngine: 'native' | 'wasm' | 'unloaded' = 'unloaded';
export const getDidKitEngine = (): 'native' | 'wasm' | 'unloaded' => didKitEngine;

// Try native plugin first, fall back to WASM
let didKitInitPromise: Promise<'node' | Buffer> | null = null;

const resolveDidKitPluginFactory = (module: Record<string, unknown>): (() => Promise<unknown>) => {
    const factory =
        (module as { getDidKitPlugin?: unknown }).getDidKitPlugin ??
        (module as { default?: { getDidKitPlugin?: unknown } }).default?.getDidKitPlugin;

    if (typeof factory !== 'function') {
        throw new Error('DIDKit plugin factory not found in module exports');
    }

    return factory as () => Promise<unknown>;
};

const getDidKitInit = async (): Promise<'node' | Buffer> => {
    if (didKitInitPromise) return didKitInitPromise;

    didKitInitPromise = (async () => {
        if (environment.SKIP_DIDKIT_NAPI) {
            const wasmBuffer = await readFile(resolveDidkitWasmPath());
            didKitEngine = 'wasm';
            return wasmBuffer;
        }

        try {
            const didkitModule = await import('@learncard/didkit-plugin-node');
            const getNativePlugin = resolveDidKitPluginFactory(didkitModule);
            await getNativePlugin();
            didKitEngine = 'native';
            return 'node' as const;
        } catch (error) {
            // Surface the fallback — a silent catch here hid a months-long "native never
            // actually loads in Lambda" gap (see PR #1341 investigation).
            console.warn('[didkit] native plugin unavailable, falling back to WASM:', error);
            const wasmBuffer = await readFile(resolveDidkitWasmPath());
            didKitEngine = 'wasm';
            return wasmBuffer;
        }
    })();

    return didKitInitPromise;
};

// Share one build between the cold-start prewarm and the first request's createContext,
// so they never build the wallet twice. A failed build is retried on the next call.
export const getEmptyLearnCard = (): Promise<EmptyLearnCard['returnValue']> => {
    emptyLearnCard ??= (async () => initLearnCard({ didkit: await getDidKitInit() }))().catch(
        (error: unknown) => {
            emptyLearnCard = undefined;
            throw error;
        }
    );

    return emptyLearnCard;
};

export const getLearnCard = async (): Promise<LearnCardFromSeed['returnValue']> => {
    const seed = environment.SEED;

    if (!seed) throw new Error('No seed set!');

    if (!learnCard)
        learnCard = await initLearnCard({
            didkit: await getDidKitInit(),
            seed,
            cloud,
        });

    return learnCard;
};

export const getSigningAuthorityLearnCard = async (
    ownerDID: string,
    name: string
): Promise<DidWebLearnCardFromSeed['returnValue'] | LearnCardFromSeed['returnValue']> => {
    console.log('[LCA getSigningAuthorityLearnCard] Looking up SA:', { ownerDID, name });

    const sa = await getSigningAuthorityForDid(ownerDID, name);

    if (!sa) {
        throw new Error(`No signing authority found for ownerDID="${ownerDID}" name="${name}"`);
    }
    const cacheKey = `${ownerDID}|${name}`;
    let fingerprint: string;
    try {
        // Validate the envelope before accepting a cache hit. The database lookup remains
        // on the warm path so deletion/recreation or modification cannot reuse an old key.
        fingerprint = getSeedCacheFingerprint(sa);
        const cachedValue = saCardsCache.get(cacheKey);
        if (cachedValue?.fingerprint === fingerprint) return cachedValue.card;
    } catch (error) {
        logSeedEncryptionFailure(error, 'decrypt', sa);
        throw error;
    }

    console.log('[LCA getSigningAuthorityLearnCard] Initializing SA LearnCard:', {
        isDidWeb: ownerDID.startsWith('did:web:'),
        ownerDID,
    });

    // Finish engine setup before decrypting so the seed is only materialized when
    // the signer is ready to initialize.
    const options: LearnCardFromSeed['args'] | DidWebLearnCardFromSeed['args'] = {
        didkit: await getDidKitInit(),
        seed: '',
        cloud,
        allowRemoteContexts: true,
        ...(ownerDID.startsWith('did:web:') ? { didWeb: ownerDID } : {}),
    };

    try {
        try {
            options.seed = await decryptSigningAuthoritySeed(sa);
        } catch (error) {
            logSeedEncryptionFailure(error, 'decrypt', sa);
            throw error;
        }

        // Select the seed initializer overload without copying the seed-bearing options.
        const initialize: (
            config: LearnCardFromSeed['args'] | DidWebLearnCardFromSeed['args']
        ) => Promise<LearnCardFromSeed['returnValue'] | DidWebLearnCardFromSeed['returnValue']> =
            initLearnCard;
        const saLearnCard = await initialize(options);
        saCardsCache.add(cacheKey, { fingerprint, card: saLearnCard });

        return saLearnCard;
    } finally {
        // Release this transient reference on both success and failure. This is
        // not zeroization: initLearnCard requires an immutable string, and its
        // DID Key plugin retains the seed/private keys for the cached signer's
        // lifetime. Envelope encryption protects storage, not process memory.
        options.seed = '';
    }
};

export const getServerDidWebDID = (): string => {
    const domainName = environment.DOMAIN_NAME;
    const domain =
        !domainName || environment.IS_OFFLINE
            ? `localhost%3A${environment.PORT || 3000}`
            : domainName;
    return `did:web:${domain}`;
};

export const getDidWebLearnCard = async (
    seed?: string,
    didWeb?: string
): Promise<DidWebLearnCardFromSeed['returnValue']> => {
    const _seed = seed || environment.SEED;
    const _didWeb = didWeb || getServerDidWebDID();
    if (!_seed) throw new Error('No seed set!');
    if (!_didWeb) throw new Error('No didWeb set!');

    const cachedValue = didWebCardsCache.get(`${_seed}|${_didWeb}`);

    if (cachedValue) return cachedValue;

    const didWebLearnCard = await initLearnCard({
        didkit: await getDidKitInit(),
        seed: _seed,
        didWeb: _didWeb,
        cloud,
    });

    didWebCardsCache.add(`${_seed}|${_didWeb}`, didWebLearnCard);

    return didWebLearnCard;
};

export const getEphemeralLearnCard = async (
    seed: string
): Promise<LearnCardFromSeed['returnValue']> => {
    // Creation is a one-shot operation; do not retain its seed in a cache key.
    return initLearnCard({
        didkit: await getDidKitInit(),
        seed,
        cloud,
    });
};
