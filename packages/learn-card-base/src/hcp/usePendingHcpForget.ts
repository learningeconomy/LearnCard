import { useEffect, useRef, useSyncExternalStore } from 'react';

import { useWallet } from '../hooks/useWallet';
import { switchedProfileStore, walletStore } from '../stores/walletStore';
import { flushPendingHcpForget, hcpProfileDidOf } from './forgetHcpCredentials';
import {
    getPendingHcpForget,
    makePendingHcpForgetDue,
    shouldShowForgetNotice,
    subscribePendingHcpForget,
} from './pendingHcpForgetStore';

/** How often to look for a queued withdrawal whose backoff has passed. */
const TICK_MS = 15_000;

export const useActiveProfileDid = (): string | undefined => {
    const switchedDid = switchedProfileStore.use.switchedDid();
    const wallet = walletStore.use.wallet();
    return switchedDid ?? wallet?.id.did();
};

/**
 * Retries queued My info withdrawals for the active profile: on mount (app start or reload),
 * when the browser comes back online, and on a timer once a backoff has passed. Mount once,
 * next to `usePendingContractSync`.
 */
export const usePendingHcpForgetRetry = (enabled = true): void => {
    const { initWallet } = useWallet();
    const initWalletRef = useRef(initWallet);
    useEffect(() => {
        initWalletRef.current = initWallet;
    }, [initWallet]);
    const profileDid = useActiveProfileDid();

    useEffect(() => {
        if (!enabled || !profileDid) return;
        let cancelled = false;

        const retry = async (ignoreBackoff: boolean) => {
            const pending = getPendingHcpForget(profileDid);
            if (!pending || cancelled) return;
            if (ignoreBackoff) makePendingHcpForgetDue(profileDid);
            else if (pending.nextAttemptAt > Date.now()) return;
            try {
                const wallet = await initWalletRef.current();
                // Only this profile's own wallet may send or clear its queue.
                if (!cancelled && hcpProfileDidOf(wallet) === profileDid)
                    await flushPendingHcpForget(wallet, profileDid);
            } catch {
                // Wallet not ready yet (signed out, restoring): try again on the next tick.
            }
        };

        void retry(true);
        const onOnline = () => void retry(true);
        const timer = setInterval(() => void retry(false), TICK_MS);
        window.addEventListener('online', onOnline);
        return () => {
            cancelled = true;
            clearInterval(timer);
            window.removeEventListener('online', onOnline);
        };
    }, [enabled, profileDid]);
};

/**
 * True when withdrawals for the active profile kept failing, so My info entries drawn from
 * deleted credentials may still be shared.
 */
export const useHcpForgetNotice = (): boolean => {
    const profileDid = useActiveProfileDid();
    return useSyncExternalStore(
        subscribePendingHcpForget,
        () => shouldShowForgetNotice(profileDid ? getPendingHcpForget(profileDid) : undefined),
        () => false
    );
};
