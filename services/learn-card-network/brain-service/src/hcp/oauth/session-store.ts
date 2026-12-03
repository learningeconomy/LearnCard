import { randomBytes, randomUUID } from 'node:crypto';

import type { HcpV1Store } from '../v1/store/port';
import type { AuthorizationCodeRecord, HcpOAuthClient, PendingAuthorization } from './types';

const CODE_TTL_MS = 10 * 60 * 1000;
const PENDING_TTL_MS = 15 * 60 * 1000;

/**
 * AS state. Registered clients outlive the process when backed by the HCP store;
 * pending authorizations and codes are short-lived and stay in memory.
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

export { CODE_TTL_MS };
