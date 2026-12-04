import { isPublicComputerMode } from '@learncard/sss-key-manager';

import { getLogger } from '../logging/logger';
import { publishSecureStorageSignal, subscribeSecureStorageSignals } from './secureStorageSignals';

const log = getLogger('web-secure-storage');
/*
 Web secure storage for sensitive secrets (e.g., Web3Auth private key)
 - AES-GCM 256 encryption with a non-extractable CryptoKey stored in IndexedDB
 - Stores ciphertext in IndexedDB 'secrets' store
 - Provides set/get/clear helpers specific to the Web3Auth private key and the LCA API key

 Notes:
 - CryptoKey objects are structured-cloneable and can be stored in IndexedDB in modern browsers.
 - No JWK fallback is used. Browsers that cannot persist CryptoKey objects are not supported for secure storage.
 - Ciphertexts are bound to their logical ID via AES-GCM AAD (additional authenticated data) to detect swaps.
 - This protects at-rest only; any script running in-origin can still use the key (XSS, malicious extensions).
 - Clearing the database removes both the key and ciphertext.
*/

const DB_NAME = 'lcb-secure-web';
const DB_VERSION = 2;
const KEYS_STORE = 'keys';
const SECRETS_STORE = 'secrets';
const KEY_VERSION = 1;
const PK_SECRET_ID = 'web3authPK';

const keyIdForVersion = (v: number) => `key-v${v}`;

export type EncryptedPayloadV2 = {
    version: 2;
    iv: string; // base64
    cipher: string; // base64
    keyVersion: number;
};

type EncryptedPayload = EncryptedPayloadV2;

function openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(KEYS_STORE)) db.createObjectStore(KEYS_STORE);
            if (!db.objectStoreNames.contains(SECRETS_STORE)) db.createObjectStore(SECRETS_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function tx<T = unknown>(
    db: IDBDatabase,
    store: string,
    mode: IDBTransactionMode,
    op: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
    return new Promise((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        const request = op(s);
        request.onsuccess = () => resolve(request.result as T);
        request.onerror = () => reject(request.error);
    });
}

async function getStoredCryptoKey(db: IDBDatabase, id: string): Promise<CryptoKey | null> {
    try {
        const key = await tx<CryptoKey | undefined>(db, KEYS_STORE, 'readonly', s => s.get(id));
        return key ?? null;
    } catch {
        return null;
    }
}

/**
 * Saves `candidate` as the master key unless one is already stored, and returns whichever key is
 * stored. The read and the write share one readwrite transaction, and IndexedDB runs readwrite
 * transactions on a store one at a time across every tab and connection. So callers that all
 * found no key still end up with the same one: first writer wins, the rest adopt its key.
 */
function putStoredCryptoKeyIfAbsent(
    db: IDBDatabase,
    candidate: CryptoKey,
    id: string
): Promise<CryptoKey> {
    return new Promise((resolve, reject) => {
        const t = db.transaction(KEYS_STORE, 'readwrite');
        const s = t.objectStore(KEYS_STORE);
        let winner = candidate;
        const read = s.get(id);
        read.onsuccess = () => {
            if (read.result) {
                winner = read.result as CryptoKey;
            } else {
                s.put(candidate, id);
            }
        };
        t.oncomplete = () => resolve(winner);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
    });
}

async function getOrCreateMasterKey(version = KEY_VERSION): Promise<CryptoKey> {
    const db = await openDB();

    try {
        // Attempt to load a stored CryptoKey for the requested version
        const keyId = keyIdForVersion(version);
        const existing = await getStoredCryptoKey(db, keyId);
        if (existing) return existing;

        // Generate a new non-extractable key. Another caller (a second tab, or the private key
        // and the LCA key written together) may be doing the same, so this one is only a
        // candidate until the transaction below says it won.
        const candidate = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
            'encrypt',
            'decrypt',
        ]);

        // Persist CryptoKey directly. If this fails, the browser is unsupported for secure storage.
        try {
            return await putStoredCryptoKeyIfAbsent(db, candidate, keyId);
        } catch (e) {
            log.warn('WebSecureStorage: CryptoKey persistence failed', e);
            throw new Error(
                'Secure key persistence unsupported in this browser (CryptoKey not storable).',
                { cause: e }
            );
        }
    } finally {
        db.close();
    }
}

function bufferToBase64(buf: ArrayBuffer): string {
    const bytes = new Uint8Array(buf);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
}

function base64ToBuffer(b64: string): ArrayBuffer {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
}

async function encryptString(plain: string, id: string): Promise<EncryptedPayloadV2> {
    const key = await getOrCreateMasterKey(KEY_VERSION);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const enc = new TextEncoder();
    const ad = new TextEncoder().encode(id);
    const cipherBuf = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: ad },
        key,
        enc.encode(plain)
    );
    return {
        version: 2,
        iv: bufferToBase64(iv.buffer),
        cipher: bufferToBase64(cipherBuf),
        keyVersion: KEY_VERSION,
    };
}

async function decryptString(payload: EncryptedPayload, id: string): Promise<string> {
    const iv = new Uint8Array(base64ToBuffer(payload.iv));
    const cipher = base64ToBuffer(payload.cipher);
    const key = await getOrCreateMasterKey(payload.keyVersion);
    const ad = new TextEncoder().encode(id);
    const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: ad },
        key,
        cipher
    );
    const dec = new TextDecoder();
    return dec.decode(plainBuf);
}

/*
 Sign-out generation. clearAll() (sign-out) deletes the database, and a session that started before
 it can still have a LCA API answer in flight. In another tab that answer would find the database
 gone and recreate it with the account's key, so the count of sign-outs lives in its own small
 database that clearAll() never deletes, and every tab reads the same number. A session notes the
 number when it starts and its writes check it again, inside the same Web Lock clearAll() holds
 while it bumps the number and deletes the database. Without Web Locks the check is still shared
 but not atomic with the write.

 Shared Computer mode (sessionStorage 'lc-session-mode') keeps the LCA key in memory only, so its
 generation is a per-tab counter that clearAll() bumps here and other tabs bump on their
 'cleared' signal.
*/
const GENERATION_DB_NAME = 'lcb-secure-web-generation';
const GENERATION_STORE = 'meta';
const GENERATION_ID = 'generation';
const STORAGE_LOCK = 'lcb-secure-web';

/** The sign-out generation a session started in. Compare with ===, never order them. */
export type SecureStorageGeneration = string;

function openGenerationDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(GENERATION_DB_NAME, 1);
        req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains(GENERATION_STORE)) {
                req.result.createObjectStore(GENERATION_STORE);
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function readPersistedGeneration(): Promise<number> {
    const db = await openGenerationDB();
    try {
        const value = await tx<number | undefined>(db, GENERATION_STORE, 'readonly', s =>
            s.get(GENERATION_ID)
        );
        return typeof value === 'number' ? value : 0;
    } finally {
        db.close();
    }
}

async function bumpPersistedGeneration(): Promise<void> {
    const db = await openGenerationDB();
    try {
        await new Promise<void>((resolve, reject) => {
            const t = db.transaction(GENERATION_STORE, 'readwrite');
            const s = t.objectStore(GENERATION_STORE);
            const read = s.get(GENERATION_ID);
            read.onsuccess = () =>
                s.put((typeof read.result === 'number' ? read.result : 0) + 1, GENERATION_ID);
            t.oncomplete = () => resolve();
            t.onerror = () => reject(t.error);
            t.onabort = () => reject(t.error);
        });
    } finally {
        db.close();
    }
}

/** Runs `fn` while holding the secure storage lock, which every tab of the origin shares. */
async function withStorageLock<T>(fn: () => Promise<T>): Promise<T> {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    return locks ? locks.request(STORAGE_LOCK, fn) : fn();
}

/** Memory-only entries for Shared Computer mode: nothing here touches any web storage. */
const memoryLcaKeys = new Map<string, LcaEncryptionKeyEntry>();
let memoryGeneration = 0;

const dropMemoryLcaKeys = () => {
    memoryLcaKeys.clear();
    memoryGeneration += 1;
};

// Another tab signed out: whatever this tab holds in memory goes too, and so does any write
// from a session that started before it.
subscribeSecureStorageSignals(signal => {
    if (signal === 'cleared') dropMemoryLcaKeys();
});

/**
 * The generation a session starts in. Call it when the session starts and pass the result to the
 * writes it makes later (setLcaEncryptionKey).
 */
export async function getSecureStorageGeneration(): Promise<SecureStorageGeneration> {
    if (isPublicComputerMode()) return `memory:${memoryGeneration}`;
    return `stored:${await readPersistedGeneration()}`;
}

async function setSecret(id: string, value: string): Promise<void> {
    const db = await openDB();
    try {
        const payload = await encryptString(value, id);
        await tx(db, SECRETS_STORE, 'readwrite', s => s.put(payload, id));
    } finally {
        db.close();
    }
}

async function getSecret(id: string): Promise<string | null> {
    const db = await openDB();
    try {
        const payload = await tx<EncryptedPayload | undefined>(db, SECRETS_STORE, 'readonly', s =>
            s.get(id)
        );
        if (!payload) return null;
        try {
            return await decryptString(payload, id);
        } catch (e) {
            log.warn('WebSecureStorage: decryption failed (tampered or wrong key)', e);
            return null;
        }
    } finally {
        db.close();
    }
}

async function deleteSecret(id: string): Promise<void> {
    const db = await openDB();
    try {
        await tx(db, SECRETS_STORE, 'readwrite', s => s.delete(id));
    } finally {
        db.close();
    }
}

export async function setPrivateKey(pk: string): Promise<void> {
    if (!pk) throw new Error('No private key provided');
    await setSecret(PK_SECRET_ID, pk);
}

export async function getPrivateKey(): Promise<string | null> {
    return getSecret(PK_SECRET_ID);
}

export async function clearPrivateKey(): Promise<void> {
    await deleteSecret(PK_SECRET_ID);
}

/**
 * The LCA API encryption key for one account, so the app can hash and decrypt before LCA API
 * answers. Encrypted like the private key above (non-extractable master key, entry ID as AAD),
 * and wiped with it by clearAll() on sign-out.
 */
export type LcaEncryptionKeyEntry = { didWeb: string; key: string };

export const getLcaEncryptionKeyId = (lcaUrl: string, didKey: string) =>
    `lcaKey:v1:${lcaUrl}:${didKey}`;

const isLcaEncryptionKeyEntry = (value: unknown): value is LcaEncryptionKeyEntry =>
    typeof value === 'object' &&
    value !== null &&
    typeof (value as LcaEncryptionKeyEntry).didWeb === 'string' &&
    (value as LcaEncryptionKeyEntry).didWeb.startsWith('did:web:') &&
    typeof (value as LcaEncryptionKeyEntry).key === 'string' &&
    /^[0-9a-f]{64}$/i.test((value as LcaEncryptionKeyEntry).key);

/**
 * Saves the entry unless sign-out has cleared storage since `generation` (from
 * getSecureStorageGeneration() when the session started). In Shared Computer mode the entry stays
 * in memory and never reaches IndexedDB, localStorage or sessionStorage.
 */
export async function setLcaEncryptionKey(
    lcaUrl: string,
    didKey: string,
    entry: LcaEncryptionKeyEntry,
    generation?: SecureStorageGeneration
): Promise<void> {
    if (!isLcaEncryptionKeyEntry(entry)) throw new Error('Invalid LCA encryption key entry');
    const id = getLcaEncryptionKeyId(lcaUrl, didKey);
    const clean = { didWeb: entry.didWeb, key: entry.key };
    const started = generation ?? (await getSecureStorageGeneration());

    if (isPublicComputerMode()) {
        if ((await getSecureStorageGeneration()) === started) memoryLcaKeys.set(id, clean);
        return;
    }

    await withStorageLock(async () => {
        // openDB() would recreate a database clearAll() just deleted, so check first.
        if ((await getSecureStorageGeneration()) !== started) return;
        await setSecret(id, JSON.stringify(clean));
    });
}

export async function getLcaEncryptionKey(
    lcaUrl: string,
    didKey: string,
    generation?: SecureStorageGeneration
): Promise<LcaEncryptionKeyEntry | null> {
    const id = getLcaEncryptionKeyId(lcaUrl, didKey);

    if (generation !== undefined && (await getSecureStorageGeneration()) !== generation) {
        return null;
    }

    if (isPublicComputerMode()) {
        const entry = memoryLcaKeys.get(id);
        return entry ? { ...entry } : null;
    }

    const value = await getSecret(id);
    if (!value) return null;
    try {
        const entry: unknown = JSON.parse(value);
        return isLcaEncryptionKeyEntry(entry) ? { didWeb: entry.didWeb, key: entry.key } : null;
    } catch {
        return null;
    }
}

export async function clearLcaEncryptionKey(
    lcaUrl: string,
    didKey: string,
    generation?: SecureStorageGeneration
): Promise<void> {
    const id = getLcaEncryptionKeyId(lcaUrl, didKey);

    if (generation !== undefined && (await getSecureStorageGeneration()) !== generation) return;

    if (isPublicComputerMode()) {
        memoryLcaKeys.delete(id);
        return;
    }

    await deleteSecret(id);
}

/** Drops this tab's memory-only entries (Shared Computer mode). Stored entries are untouched. */
export function clearMemoryLcaEncryptionKeys(): void {
    memoryLcaKeys.clear();
}

export async function clearAll(): Promise<void> {
    dropMemoryLcaKeys();

    // Bump the shared sign-out generation and delete the database as one step, so a write in
    // another tab either finished before this or sees the new generation and is dropped.
    await withStorageLock(async () => {
        try {
            await bumpPersistedGeneration();
        } catch (e) {
            // Still wipe the secrets: a stale write is better than a key that stays.
            log.warn('WebSecureStorage: could not bump the sign-out generation', e);
        }

        // Delete entire database (removes both keys and secrets)
        await new Promise<void>((resolve, reject) => {
            const req = indexedDB.deleteDatabase(DB_NAME);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
            req.onblocked = () => resolve();
        });
    });

    publishSecureStorageSignal('cleared');
}
