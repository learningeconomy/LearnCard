import localforage from 'localforage';
import { requireCurrentUserPrivateKey } from 'learn-card-base/helpers/privateKeyHelpers';
import { getSigningLearnCard } from 'learn-card-base/helpers/walletHelpers';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import { switchedProfileStore } from 'learn-card-base/stores/walletStore';

import type { AccountDeletionJournal, PendingDeletion } from './deleteAccount';

const storage = localforage.createInstance({ name: 'learncard-account-deletion' });

/** A recreated account can have the same ClassLink UID but has a new enrolled DID. */
export const getAccountDeletionJournal = async (): Promise<AccountDeletionJournal> => {
    if (switchedProfileStore.get.isSwitchedProfile()) {
        throw new Error('Account deletion requires the primary profile');
    }
    const signer = await getSigningLearnCard(await requireCurrentUserPrivateKey());
    const key = JSON.stringify([
        networkStore.get.apiEndpoint(),
        networkStore.get.tenantId(),
        signer.id.did(),
    ]);
    return {
        read: () => storage.getItem<PendingDeletion>(key),
        write: pending => storage.setItem(key, pending).then(() => undefined),
        clear: () => storage.removeItem(key),
    };
};
