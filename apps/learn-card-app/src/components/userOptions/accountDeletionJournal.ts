import { getClient } from '@learncard/network-brain-client';
import localforage from 'localforage';
import { requireCurrentUserPrivateKey } from 'learn-card-base/helpers/privateKeyHelpers';
import { getSigningLearnCard } from 'learn-card-base/helpers/walletHelpers';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import { switchedProfileStore } from 'learn-card-base/stores/walletStore';

import type { AccountDeletionJournal, PendingDeletion } from './deleteAccount';

const storage = localforage.createInstance({ name: 'learncard-account-deletion' });

/** A recreated account can have the same ClassLink UID but has a new enrolled DID. */
export const getAccountDeletionSession = async () => {
    if (switchedProfileStore.get.isSwitchedProfile()) {
        throw new Error('Account deletion requires the primary profile');
    }
    const seed = await requireCurrentUserPrivateKey();
    const signer = await getSigningLearnCard(seed);
    const endpoint = networkStore.get.apiEndpoint();
    const tenantId = networkStore.get.tenantId();
    const networkUrl = networkStore.get.networkUrl();
    const key = JSON.stringify([endpoint, tenantId, signer.id.did()]);
    const journal: AccountDeletionJournal = {
        read: () => storage.getItem<PendingDeletion>(key),
        write: pending => storage.setItem(key, pending).then(() => undefined),
        clear: () => storage.removeItem(key),
    };
    const assertCurrent = async () => {
        const current = await getSigningLearnCard(await requireCurrentUserPrivateKey());
        if (
            switchedProfileStore.get.isSwitchedProfile() ||
            current.id.did() !== signer.id.did() ||
            networkStore.get.apiEndpoint() !== endpoint ||
            networkStore.get.tenantId() !== tenantId ||
            networkStore.get.networkUrl() !== networkUrl
        )
            throw new Error('Account changed during deletion');
    };
    return {
        journal,
        seed,
        assertCurrent,
        deleteNetworkProfile: async (): Promise<boolean> => {
            await assertCurrent();
            // The wallet's cached getProfile intentionally hides transport failures.
            // Query directly so only a successful missing-profile response is treated as done.
            const client = await getClient(
                networkUrl,
                async challenge => {
                    const jwt = await signer.invoke.getDidAuthVp({ proofFormat: 'jwt', challenge });
                    if (typeof jwt !== 'string') throw new Error('Failed to sign profile cleanup');
                    return jwt;
                },
                undefined,
                tenantId ? { 'X-Tenant-Id': tenantId } : undefined
            );
            const profile = await client.profile.getProfile.query();
            if (!profile) return true;
            await assertCurrent();
            return client.profile.deleteProfile.mutate();
        },
    };
};

export const getAccountDeletionJournal = async (): Promise<AccountDeletionJournal> =>
    (await getAccountDeletionSession()).journal;
