import { Capacitor } from '@capacitor/core';
import {
    setPrivateKey as setWebSecurePrivateKey,
    getPrivateKey as getWebSecurePrivateKey,
    clearPrivateKey as clearWebSecurePrivateKey,
} from 'learn-card-base/security/webSecureStorage';
import currentUserStore from 'learn-card-base/stores/currentUserStore';
import { sqliteStore } from 'learn-card-base/stores/sqliteStore';
import { waitForSQLiteReady } from 'learn-card-base/SQL/sqliteReady';
import { withSQLiteDatabase } from 'learn-card-base/SQL/connection';
import { getLogger } from '../logging/logger';

const log = getLogger('platform-private-key-storage');

const userFilter = (): { clause: string; values: string[]; strength: 0 | 1 | 2 | 3 } => {
    const user = currentUserStore.get.currentUser();
    if (user?.uid) return { clause: 'WHERE uid = ?', values: [user.uid], strength: 3 };
    const verifierId = user && 'verifierId' in user ? user.verifierId : undefined;
    if (typeof verifierId === 'string' && verifierId)
        return { clause: 'WHERE verifierId = ?', values: [verifierId], strength: 2 };
    if (user?.email) return { clause: 'WHERE email = ?', values: [user.email], strength: 1 };
    return { clause: '', values: [], strength: 0 };
};

export async function setPlatformPrivateKey(pk: string): Promise<void> {
    if (!pk) throw new Error('No private key provided');
    if (Capacitor.getPlatform() === 'web') {
        await setWebSecurePrivateKey(pk);
        return;
    }
    await waitForSQLiteReady();
    const db = sqliteStore.get.db();
    if (!db) {
        currentUserStore.set.currentUserPK(pk);
        return;
    }
    const user = currentUserStore.get.currentUser();
    const filter = userFilter();
    try {
        await withSQLiteDatabase(db, async connection => {
            await connection.run(`UPDATE users SET privateKey = ? ${filter.clause}`, [
                pk,
                ...filter.values,
            ]);
            const check = await connection.query(
                `SELECT privateKey FROM users ${filter.clause} LIMIT 1`,
                filter.values
            );
            // A keyed UPDATE can match no row during login hydration.
            if (check?.values?.[0]?.privateKey !== pk) {
                const verifierId =
                    user && 'verifierId' in user && typeof user.verifierId === 'string'
                        ? user.verifierId
                        : '';
                await connection.run(
                    `INSERT INTO users (
                    email, name, profileImage, aggregateVerifier, verifier, verifierId,
                    typeOfLogin, dappShare, privateKey, baseColor, uid, phoneNumber
                ) VALUES (?, '', '', '', '', ?, '', '', ?, '', ?, '')`,
                    [user?.email ?? '', verifierId, pk, user?.uid ?? '']
                );
            }
        });
    } catch (error) {
        log.warn('setPlatformPrivateKey: sqlite error; using in-memory fallback', error, {
            report: true,
        });
        currentUserStore.set.currentUserPK(pk);
    }
}

export async function getPlatformPrivateKey(): Promise<string | null> {
    if (Capacitor.getPlatform() === 'web') return getWebSecurePrivateKey();
    // Hydration may strengthen identity, but this lookup must never weaken a scope it observed.
    let minimumStrength = userFilter().strength;
    await waitForSQLiteReady();
    const db = sqliteStore.get.db();
    if (!db) return null;
    // A known account must never inherit another account's key after a miss.
    // Before identity hydration, restore only if exactly one distinct populated key exists.
    // Legacy rows may repeat the same key; LIMIT 2 detects conflicting key values.
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const result = await withSQLiteDatabase(db, async connection => {
                // Re-read identity after the asynchronous open/lease, on every attempt.
                const filter = userFilter();
                if (filter.strength < minimumStrength) return { filter, key: null };
                minimumStrength = filter.strength;
                const keyQuery = `SELECT DISTINCT privateKey FROM users ${filter.clause || 'WHERE 1 = 1'}
                    AND privateKey IS NOT NULL AND privateKey != '' LIMIT 2`;
                const result = await connection.query(keyQuery, filter.values);
                const stored = result.values?.length === 1 ? result.values[0]?.privateKey : null;
                return {
                    filter,
                    key: typeof stored === 'string' && stored.length > 0 ? stored : null,
                };
            });
            // A query or connection close may yield while the active identity changes.
            const current = userFilter();
            if (current.strength > minimumStrength) minimumStrength = current.strength;
            if (
                result.key &&
                current.clause === result.filter.clause &&
                current.values[0] === result.filter.values[0]
            )
                return result.key;
        } catch (error) {
            if (attempt === maxAttempts) {
                log.error('getPlatformPrivateKey: sqlite error after retries', error);
            } else {
                log.warn('getPlatformPrivateKey: retrying sqlite read', error, { attempt });
            }
        }
        if (attempt < maxAttempts) await new Promise(resolve => setTimeout(resolve, 150));
    }
    return null;
}

export async function clearPlatformPrivateKey(): Promise<void> {
    if (Capacitor.getPlatform() === 'web') {
        await clearWebSecurePrivateKey();
        return;
    }
    const db = sqliteStore.get.db();
    if (!db) return;
    const filter = userFilter();
    try {
        await withSQLiteDatabase(db, async connection => {
            await connection.run(
                `UPDATE users SET privateKey = NULL ${filter.clause}`,
                filter.values
            );
        });
    } catch (error) {
        // Logout may already have cleared or deleted the database.
        log.warn('clearPlatformPrivateKey: sqlite error', error);
    }
}
