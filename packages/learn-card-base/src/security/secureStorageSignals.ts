import { isPublicComputerMode } from '@learncard/sss-key-manager';

import { getLogger } from '../logging/logger';

const log = getLogger('secure-storage-signals');

/*
 Tells the other tabs of this browser that something in secure storage changed:
 - 'cleared': sign-out wiped secure storage, so other tabs drop anything they hold in memory
 - 'lca-key-replaced': LCA API gave a different encryption key than the cached one

 The signal never carries a key, a DID or an entry ID. It goes over BroadcastChannel, and falls
 back to a `storage` event on localStorage (the same pairing pendingContractSyncStore uses) when
 BroadcastChannel is missing. Shared Computer mode never writes to localStorage, so there the
 fallback is off and a browser without BroadcastChannel just doesn't get the signal.
*/

export type SecureStorageSignal = 'cleared' | 'lca-key-replaced';

const CHANNEL_NAME = 'lcb-secure-web:signals';
const STORAGE_KEY = 'lcb-secure-web:signal';
const SIGNALS: readonly string[] = ['cleared', 'lca-key-replaced'];

const isSignal = (value: unknown): value is SecureStorageSignal =>
    typeof value === 'string' && SIGNALS.includes(value);

type Listener = (signal: SecureStorageSignal) => void;

// Signals other tabs send. This tab handles its own changes directly.
const listeners = new Set<Listener>();
let channel: BroadcastChannel | undefined;
let started = false;

const dispatch = (value: unknown) => {
    if (!isSignal(value)) return;
    listeners.forEach(listener => {
        try {
            listener(value);
        } catch (error) {
            log.warn('Secure storage signal listener failed', error);
        }
    });
};

const start = () => {
    if (started) return;
    started = true;

    if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(CHANNEL_NAME);
        channel.addEventListener('message', event => dispatch(event.data));
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('storage', event => {
            if (event.key !== STORAGE_KEY || !event.newValue) return;
            try {
                dispatch((JSON.parse(event.newValue) as { signal?: unknown }).signal);
            } catch {
                // Not ours.
            }
        });
    }
};

/** Runs for signals from other tabs. Returns the unsubscribe function. */
export const subscribeSecureStorageSignals = (listener: Listener): (() => void) => {
    start();
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

/** Sends a signal to the other tabs. Never throws: the change it reports is already done. */
export const publishSecureStorageSignal = (signal: SecureStorageSignal): void => {
    start();
    try {
        if (channel) {
            channel.postMessage(signal);
            return;
        }

        if (isPublicComputerMode() || typeof localStorage === 'undefined') return;

        // A `storage` event only reaches other tabs, and only when the value changes: a fresh
        // nonce makes each one count, and the key is removed right away so nothing lingers.
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ signal, nonce: Math.random() }));
        localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
        log.warn('Could not tell other tabs about a secure storage change', error);
    }
};
