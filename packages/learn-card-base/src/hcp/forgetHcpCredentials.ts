/** LC-2419 helpers with no React, for the credential delete flow. */

import { switchedProfileStore } from '../stores/walletStore';
import {
    addHcpForgetIntent,
    confirmHcpForgetIntent,
    dropHcpForgetIntent,
    enqueuePendingHcpForget,
    getPendingHcpForget,
    isPendingHcpForgetDue,
    recordPendingHcpForgetFailure,
    resolvePendingHcpForget,
    type HcpForgetIntent,
    type PendingHcpForget,
} from './pendingHcpForgetStore';

/** The one HCP call this flow makes; a structural type so test doubles fit too. */
type HcpForgetClient = {
    credentials: { forget: { mutate: (input: { uris: string[] }) => Promise<unknown> } };
};

type FreshReadOptions = { cache: 'skip-cache' };

export type HcpForgetWallet =
    | {
          id?: { did?: () => string };
          invoke?: { getHcpClient?: () => Promise<HcpForgetClient> };
          index?: {
              LearnCloud?: {
                  get?: (
                      query?: { uri?: string },
                      options?: FreshReadOptions
                  ) => Promise<unknown[]>;
              };
          };
      }
    | undefined;

/** Splits `items` into runs of at most `size`. */
export const chunk = <T>(items: readonly T[], size: number): T[][] =>
    Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
        items.slice(i * size, i * size + size)
    );

/** Same key the retry hook uses for the active profile. */
export const hcpProfileDidOf = (wallet: HcpForgetWallet): string | undefined => {
    try {
        return switchedProfileStore.get.switchedDid() ?? wallet?.id?.did?.();
    } catch {
        return undefined;
    }
};

const inFlight = new Map<string, Promise<boolean>>();

/**
 * Intents whose delete is still running in this session. Retry must not reconcile them: the
 * record may still be in the wallet only because the delete hasn't come back yet. A restart
 * clears this set, and then the saved intent is reconciled against the wallet.
 */
const deletesInFlight = new Set<string>();
const inFlightKey = (profileDid: string, intent: HcpForgetIntent): string =>
    JSON.stringify([profileDid, intent.recordUri, [...intent.withdrawUris].sort()]);

type WalletPresence = 'present' | 'gone' | 'unknown';

/**
 * Asks the remote wallet index, skipping the local SQLite cache (which can still list a
 * record deleted remotely if the app stopped before the cache was cleared).
 */
const walletPresence = async (wallet: HcpForgetWallet, uri: string): Promise<WalletPresence> => {
    const get = wallet?.index?.LearnCloud?.get;
    if (!get) return 'unknown';
    try {
        const records = await get({ uri }, { cache: 'skip-cache' });
        if (!Array.isArray(records)) return 'unknown';
        return records.length > 0 ? 'present' : 'gone';
    } catch {
        return 'unknown';
    }
};

/** Checks saved intents against the wallet. Unknown (offline) leaves the intent for later. */
const reconcileHcpForgetIntents = async (
    wallet: HcpForgetWallet,
    profileDid: string
): Promise<void> => {
    const intents = [...(getPendingHcpForget(profileDid)?.intents ?? [])];
    for (const intent of intents) {
        if (deletesInFlight.has(inFlightKey(profileDid, intent))) continue;
        const presence = await walletPresence(wallet, intent.recordUri);
        if (presence === 'gone') confirmHcpForgetIntent(profileDid, intent);
        else if (presence === 'present') dropHcpForgetIntent(profileDid, intent);
    }
};

export type HcpDeleteIntent = {
    /** Call once the remote delete has returned or thrown. */
    settle: (outcome: 'deleted' | 'failed') => Promise<void>;
};

/**
 * Saves a withdrawal intent before the wallet's remote delete is sent, so an app that stops
 * between the delete committing and the cleanup can still withdraw on restart.
 *
 * When the intent can't be saved to disk, the delete is refused (throws) rather than run
 * without a durable record: proceeding would reopen the same gap, and a notice shown from
 * memory would be lost on the restart that loses the intent.
 */
export const beginHcpDeleteIntent = (
    wallet: HcpForgetWallet,
    recordUri: string | undefined,
    withdrawUris: readonly (string | undefined)[]
): HcpDeleteIntent => {
    const unique = [...new Set(withdrawUris.filter((uri): uri is string => Boolean(uri)))];
    const profileDid = hcpProfileDidOf(wallet);
    if (!recordUri || unique.length === 0 || !wallet?.invoke?.getHcpClient || !profileDid) {
        // Nothing HCP could withdraw for this delete: don't hold it up.
        return { settle: async () => undefined };
    }
    const intent: HcpForgetIntent = { recordUri, withdrawUris: unique };
    if (!addHcpForgetIntent(profileDid, intent)) {
        throw new Error(
            "Couldn't save a record of this deletion, so nothing was deleted. Try again."
        );
    }
    const key = inFlightKey(profileDid, intent);
    deletesInFlight.add(key);

    return {
        settle: async outcome => {
            try {
                if (outcome === 'deleted') {
                    confirmHcpForgetIntent(profileDid, intent);
                    return;
                }
                // The request failed, but the server may still have deleted the record.
                const presence = await walletPresence(wallet, recordUri);
                if (presence === 'gone') confirmHcpForgetIntent(profileDid, intent);
                else if (presence === 'present') dropHcpForgetIntent(profileDid, intent);
            } finally {
                deletesInFlight.delete(key);
            }
        },
    };
};

/**
 * Sends the profile's queued withdrawals. Resolves true when the brain confirmed all of
 * them, false when an attempt failed (they stay queued for a later retry). One run per
 * profile at a time; URIs queued while a run is in flight get their own follow-up run.
 */
export const flushPendingHcpForget = async (
    wallet: HcpForgetWallet,
    profileDid: string | undefined
): Promise<boolean> => {
    if (!profileDid) return false;
    const running = inFlight.get(profileDid);
    if (running) return running;

    const run = (async () => {
        await reconcileHcpForgetIntents(wallet, profileDid);
        const pending: PendingHcpForget | undefined = getPendingHcpForget(profileDid);
        const invoke = wallet?.invoke;
        if (!pending || pending.uris.length === 0) return true;
        if (!invoke?.getHcpClient) return false;
        const sent = pending.uris;
        try {
            const hcp = await invoke.getHcpClient();
            for (const batch of chunk(sent, 100))
                await hcp.credentials.forget.mutate({ uris: batch });
            resolvePendingHcpForget(profileDid, sent);
            return true;
        } catch {
            // Offline, or the service is unavailable: keep them queued and back off.
            recordPendingHcpForgetFailure(profileDid);
            return false;
        }
    })().finally(() => inFlight.delete(profileDid));

    inFlight.set(profileDid, run);
    const ok = await run;
    // Something was queued during this run: try it now if this run succeeded.
    const left = getPendingHcpForget(profileDid);
    if (ok && left && left.uris.length > 0 && left.nextAttemptAt === 0)
        return flushPendingHcpForget(wallet, profileDid);
    return ok;
};

/**
 * The holder deleted credentials from their wallet: withdraw entries drawn from them.
 * The URIs are saved to a durable queue before the first request, so a failure or a
 * closed app doesn't lose the withdrawal; `usePendingHcpForget` retries later.
 * Best effort; deleting a credential never waits on or fails because of HCP.
 */
export const forgetHcpCredentials = async (
    wallet: HcpForgetWallet,
    uris: readonly (string | undefined)[]
): Promise<void> => {
    const unique = [...new Set(uris.filter((uri): uri is string => Boolean(uri)))];
    const invoke = wallet?.invoke;
    if (unique.length === 0 || !invoke?.getHcpClient) return;
    const profileDid = hcpProfileDidOf(wallet);
    if (!profileDid) {
        // No profile to key the queue by: one attempt, as before.
        try {
            const hcp = await invoke.getHcpClient();
            for (const batch of chunk(unique, 100))
                await hcp.credentials.forget.mutate({ uris: batch });
        } catch {
            // ignore
        }
        return;
    }
    enqueuePendingHcpForget(profileDid, unique);
    const pending = getPendingHcpForget(profileDid);
    if (pending && isPendingHcpForgetDue(pending)) await flushPendingHcpForget(wallet, profileDid);
};

/** Test helper: forget which deletes were running, like an app restart. */
export const forgetInFlightHcpDeletesForTests = (): void => {
    deletesInFlight.clear();
};
