/** LC-2419 helpers with no React, for the credential delete flow. */

import { switchedProfileStore, walletStore } from '../stores/walletStore';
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
                  // A method signature, so wallets typed for other queries still fit.
                  getPage?(
                      query?: unknown,
                      pagination?: { cursor?: string; limit?: number },
                      options?: FreshReadOptions
                  ): Promise<{ records?: unknown; hasMore?: boolean; cursor?: string }>;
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

/**
 * The profile acting now, read without a wallet: what `hcpProfileDidOf` returns for the active
 * wallet. Actions that outlive a screen capture it when they start and compare it before sending.
 */
export const activeHcpProfileDid = (): string | undefined => {
    try {
        return switchedProfileStore.get.switchedDid() ?? walletStore.get.wallet()?.id?.did?.();
    } catch {
        return undefined;
    }
};

const inFlight = new Map<string, Promise<boolean>>();

let intentCounter = 0;
/** Unique per delete operation and per tab, so intents from different tabs never collide. */
const newIntentId = (): string => {
    intentCounter += 1;
    const random =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : Math.random().toString(36).slice(2);
    return `${Date.now().toString(36)}-${intentCounter}-${random}`;
};

type WalletPresence = 'present' | 'gone' | 'unknown';

/**
 * Asks the remote wallet index, bypassing both SDK index caches. `LearnCloud.get` builds its
 * answer from `getPage` calls without forwarding cache options, so `get(..., 'skip-cache')`
 * can still return a cached page: a cached empty page would read as "gone" and withdraw a
 * credential that was never deleted. So this walks `getPage` with `skip-cache` on every page
 * (same as the native account reader). A throw, a missing or repeated cursor, or a page
 * without a records array is `unknown`, never `gone`.
 */
const walletPresence = async (wallet: HcpForgetWallet, uri: string): Promise<WalletPresence> => {
    const index = wallet?.index?.LearnCloud;
    if (!index) return 'unknown';
    const fresh: FreshReadOptions = { cache: 'skip-cache' };
    try {
        if (!index.getPage) {
            // No paged reader to bypass the page cache with: use the full read.
            if (!index.get) return 'unknown';
            const records = await index.get({ uri }, fresh);
            if (!Array.isArray(records)) return 'unknown';
            return records.length > 0 ? 'present' : 'gone';
        }
        const cursors = new Set<string>();
        let cursor: string | undefined;
        while (true) {
            const page = await index.getPage({ uri }, { cursor, limit: 100 }, fresh);
            if (!page || !Array.isArray(page.records)) return 'unknown';
            if (page.records.length > 0) return 'present';
            if (!page.hasMore) return 'gone';
            if (!page.cursor || cursors.has(page.cursor)) return 'unknown';
            cursors.add(page.cursor);
            cursor = page.cursor;
        }
    } catch {
        return 'unknown';
    }
};

/**
 * Checks saved intents against the wallet and promotes the ones whose record is gone.
 * Never drops an intent: a read that still shows the record may race a delete running in
 * another tab, or a delete the server is still finishing. Only the owning delete drops its
 * intent, and only when it knows the delete didn't run. An intent left by a delete that
 * ended unknown stays saved but inert, since it's only promoted when the record is gone.
 */
const reconcileHcpForgetIntents = async (
    wallet: HcpForgetWallet,
    profileDid: string
): Promise<void> => {
    const intents = [...(getPendingHcpForget(profileDid)?.intents ?? [])];
    for (const intent of intents) {
        const presence = await walletPresence(wallet, intent.recordUri);
        if (presence === 'gone') confirmHcpForgetIntent(profileDid, intent);
    }
};

/**
 * How the wallet's remote delete ended:
 * - `deleted`: it returned.
 * - `rejected`: the server answered with an error that says it didn't delete.
 * - `not-sent`: no request was made.
 * - `unknown`: it may or may not have committed (timeout, connection error, 5xx, anything
 *   else we can't classify).
 */
export type HcpDeleteOutcome = 'deleted' | 'rejected' | 'not-sent' | 'unknown';

/**
 * Sorts a thrown `LearnCloud.remove` error into `rejected` or `unknown`.
 *
 * `remove` is a tRPC mutation (`@trpc/client` httpBatchLink). A server answer arrives as a
 * `TRPCClientError` whose `data.httpStatus` is the status of that procedure; a request that
 * got no answer (timeout, connection error, aborted, bad response body) has no `data`. Only
 * a 4xx answer proves the delete didn't run: auth, validation, not-found and the like are
 * refused before the handler. Not counted as a rejection:
 * - 408 and 499 (timeout, client closed): the handler may still be running.
 * - 5xx: the handler can fail after `deleteOne` committed (its cache flush throws), and
 *   `Could not delete record` is a 500 for both "no such record" and a database error.
 * - Plain errors: the client can't tell whether they came before or after the request went
 *   out, so they count as unknown.
 */
export const classifyHcpDeleteError = (error: unknown): 'rejected' | 'unknown' => {
    const data = (error as { data?: { httpStatus?: unknown } } | null | undefined)?.data;
    const status = typeof data?.httpStatus === 'number' ? data.httpStatus : undefined;
    if (status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 499)
        return 'rejected';
    return 'unknown';
};

export type HcpDeleteIntent = {
    /**
     * The profile that owns this delete's withdrawal, captured when the delete started.
     * Flush with it, not the active profile: the person may switch profiles mid-delete, and
     * the wallet only speaks for this profile.
     */
    profileDid: string | undefined;
    /** Call once the remote delete has returned, thrown, or was never sent. */
    settle: (outcome: HcpDeleteOutcome) => Promise<void>;
};

/**
 * Saves a withdrawal intent before the wallet's remote delete is sent, so an app that stops
 * between the delete committing and the cleanup can still withdraw on restart.
 *
 * When the intent can't be saved to disk, this device has no durable record and can't tell
 * whether a linked entry exists (it may have been added on another device or before storage
 * was cleared). So the withdrawal is sent now, before the delete, and only the brain's
 * account-wide answer lets the delete go ahead: it withdrew the entry, or there was none.
 * If the brain can't be reached, the delete is refused.
 */
export const beginHcpDeleteIntent = async (
    wallet: HcpForgetWallet,
    recordUri: string | undefined,
    withdrawUris: readonly (string | undefined)[],
    profileDid: string | undefined = hcpProfileDidOf(wallet)
): Promise<HcpDeleteIntent> => {
    const unique = [...new Set(withdrawUris.filter((uri): uri is string => Boolean(uri)))];
    if (!recordUri || unique.length === 0 || !wallet?.invoke?.getHcpClient || !profileDid) {
        // Nothing HCP could withdraw for this delete: don't hold it up.
        return { profileDid, settle: async () => undefined };
    }
    const intent: HcpForgetIntent = { id: newIntentId(), recordUri, withdrawUris: unique };
    // Withdrawal doesn't depend on the feature flag or on what this device remembers: an entry
    // may have been added on another device or before storage was cleared, and the brain
    // matches the URIs against the account's links (a no-op when there are none).
    const refuse = () =>
        new Error("Couldn't save a record of this deletion, so nothing was deleted. Try again.");
    if (!addHcpForgetIntent(profileDid, intent)) {
        // No durable intent. Settle the withdrawal with the account before anything is deleted.
        try {
            const hcp = await wallet.invoke!.getHcpClient!();
            await hcp.credentials.forget.mutate({ uris: unique });
        } catch {
            throw refuse();
        }
        // Nothing is owed any more, and nothing was saved, so there is nothing to settle.
        return { profileDid, settle: async () => undefined };
    }
    return {
        profileDid,
        settle: async outcome => {
            if (outcome === 'deleted') {
                confirmHcpForgetIntent(profileDid, intent);
                return;
            }
            if (outcome === 'rejected' || outcome === 'not-sent') {
                // This delete definitely didn't run, so it has nothing to withdraw.
                dropHcpForgetIntent(profileDid, intent);
                return;
            }
            // Unknown: the server may still be finishing the delete, so a read that still
            // shows the record proves nothing. Keep the intent; reconcile promotes it once
            // the record is gone. Promote now if it already is.
            if ((await walletPresence(wallet, recordUri)) === 'gone')
                confirmHcpForgetIntent(profileDid, intent);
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
