/** LC-2419 helpers with no React, for the credential delete flow. */
import type { LCNClient } from '@learncard/network-brain-client';

import { switchedProfileStore } from '../stores/walletStore';
import {
    enqueuePendingHcpForget,
    getPendingHcpForget,
    isPendingHcpForgetDue,
    recordPendingHcpForgetFailure,
    resolvePendingHcpForget,
    type PendingHcpForget,
} from './pendingHcpForgetStore';

type HcpClient = LCNClient['hcp']['v1'];

export type HcpForgetWallet =
    | {
          id?: { did?: () => string };
          invoke?: { getHcpClient?: () => Promise<HcpClient> };
      }
    | undefined;

/** Splits `items` into runs of at most `size`. */
export const chunk = <T>(items: readonly T[], size: number): T[][] =>
    Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
        items.slice(i * size, i * size + size)
    );

/** Same key the retry hook uses for the active profile. */
const profileDidOf = (wallet: HcpForgetWallet): string | undefined => {
    try {
        return switchedProfileStore.get.switchedDid() ?? wallet?.id?.did?.();
    } catch {
        return undefined;
    }
};

const inFlight = new Map<string, Promise<boolean>>();

/**
 * Sends the profile's queued withdrawals. Resolves true when the brain confirmed all of
 * them, false when an attempt failed (they stay queued for a later retry). One run per
 * profile at a time; URIs queued while a run is in flight get their own follow-up run.
 */
export const flushPendingHcpForget = async (
    wallet: HcpForgetWallet,
    profileDid: string
): Promise<boolean> => {
    const running = inFlight.get(profileDid);
    if (running) return running;

    const run = (async () => {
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
    const profileDid = profileDidOf(wallet);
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
