import { randomBytes, randomUUID } from 'node:crypto';

import type { HcpV1Store } from '../v1/store/port';
import type { HcpOAuthKv } from './kv';
import type { AuthorizationCodeRecord, HcpOAuthClient, PendingAuthorization } from './types';

const CODE_TTL_MS = 10 * 60 * 1000;
const PENDING_TTL_MS = 15 * 60 * 1000;

/**
 * AS state. Registered clients outlive the process when backed by the HCP store.
 * Pending authorizations and codes are short-lived: in production they live in Redis
 * (createKvOAuthSessionStore) so any instance can finish a flow another started; the
 * memory store is for unit tests and the local dev servers.
 */
export type HcpOAuthSessionStore = {
    saveClient(client: HcpOAuthClient): Promise<void>;
    getClient(clientId: string): Promise<HcpOAuthClient | null>;
    savePending(pending: PendingAuthorization): Promise<void>;
    takePending(requestId: string): Promise<PendingAuthorization | null>;
    getPending(requestId: string): Promise<PendingAuthorization | null>;
    saveCode(record: AuthorizationCodeRecord): Promise<void>;
    takeCode(code: string): Promise<AuthorizationCodeRecord | null>;
};

/** Where registered clients live: the HCP store the AS already uses. */
export type OAuthClientStore = Pick<HcpV1Store, 'saveOAuthClient' | 'getOAuthClient'>;

/**
 * Pending authorizations and codes in memory. Clients go to `clientStore` when given
 * (so a restart does not strand registered clients with `invalid_client`), else to
 * memory too (unit tests).
 */
export const createMemoryOAuthSessionStore = (
    clientStore?: OAuthClientStore
): HcpOAuthSessionStore => {
    const clients = new Map<string, HcpOAuthClient>();
    const pending = new Map<string, PendingAuthorization>();
    const codes = new Map<string, AuthorizationCodeRecord>();

    const purgePending = (now: number) => {
        for (const [id, value] of pending) {
            if (value.createdAt + PENDING_TTL_MS <= now) pending.delete(id);
        }
    };

    const purgeCodes = (now: number) => {
        for (const [id, value] of codes) {
            if (value.expiresAt <= now) codes.delete(id);
        }
    };

    return {
        async saveClient(client) {
            if (clientStore) await clientStore.saveOAuthClient(client);
            else clients.set(client.client_id, client);
        },
        async getClient(clientId) {
            if (clientStore) return clientStore.getOAuthClient(clientId);
            return clients.get(clientId) ?? null;
        },
        async savePending(record) {
            purgePending(Date.now());
            pending.set(record.requestId, record);
        },
        async getPending(requestId) {
            purgePending(Date.now());
            const record = pending.get(requestId);
            if (!record) return null;
            if (record.createdAt + PENDING_TTL_MS <= Date.now()) {
                pending.delete(requestId);
                return null;
            }
            return record;
        },
        async takePending(requestId) {
            // No await between lookup, expiry check and delete: concurrent takers cannot both win.
            const record = pending.get(requestId);
            if (!record) return null;
            pending.delete(requestId);
            if (record.createdAt + PENDING_TTL_MS <= Date.now()) return null;
            return record;
        },
        async saveCode(record) {
            purgeCodes(Date.now());
            codes.set(record.code, record);
        },
        async takeCode(code) {
            purgeCodes(Date.now());
            const record = codes.get(code) ?? null;
            if (record) codes.delete(code);
            if (record && record.expiresAt <= Date.now()) return null;
            return record;
        },
    };
};

export const newClientId = (): string => `hcp_oauth_${randomBytes(12).toString('hex')}`;
export const newRequestId = (): string => randomUUID();
export const newAuthorizationCode = (): string => randomBytes(24).toString('base64url');

/**
 * Pending authorizations and codes in a shared KV (Redis in production), each with its
 * TTL, so a Lambda cold start or a second instance does not lose a sign-in midway.
 * `take*` is an atomic get-and-delete: a code or request completes at most once.
 */
export const createKvOAuthSessionStore = (
    clientStore: OAuthClientStore,
    kv: HcpOAuthKv
): HcpOAuthSessionStore => {
    const pendingKey = (id: string) => `pending:${id}`;
    const codeKey = (code: string) => `code:${code}`;
    const parse = <T>(value: string | null): T | null => (value ? (JSON.parse(value) as T) : null);
    const livePending = (record: PendingAuthorization | null) =>
        record && record.createdAt + PENDING_TTL_MS > Date.now() ? record : null;
    return {
        saveClient: client => clientStore.saveOAuthClient(client),
        getClient: clientId => clientStore.getOAuthClient(clientId),
        async savePending(record) {
            await kv.set(
                pendingKey(record.requestId),
                JSON.stringify(record),
                PENDING_TTL_MS / 1000
            );
        },
        async getPending(requestId) {
            return livePending(parse(await kv.get(pendingKey(requestId))));
        },
        async takePending(requestId) {
            return livePending(parse(await kv.take(pendingKey(requestId))));
        },
        async saveCode(record) {
            const ttl = Math.max(1, Math.ceil((record.expiresAt - Date.now()) / 1000));
            await kv.set(codeKey(record.code), JSON.stringify(record), ttl);
        },
        async takeCode(code) {
            const record = parse<AuthorizationCodeRecord>(await kv.take(codeKey(code)));
            return record && record.expiresAt > Date.now() ? record : null;
        },
    };
};

export { CODE_TTL_MS, PENDING_TTL_MS };
