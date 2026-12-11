// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { UnifiedAuthState } from 'learn-card-base';
import { switchedProfileStore } from 'learn-card-base/stores/walletStore';
import { clearSwitchedProfileSelection, isWalletReadyForAccount } from './authCoordinator.helpers';

const ready = (did: string): UnifiedAuthState => ({
    status: 'ready',
    did,
    privateKey: 'test-only',
    authSessionValid: true,
});

describe('ClassLink wallet presentation readiness', () => {
    afterEach(clearSwitchedProfileSelection);

    it('waits for the initialized destination account rather than the selected profile identity', () => {
        const destination = ready('did:example:school-account');
        expect(isWalletReadyForAccount(destination, undefined)).toBe(false);
        expect(isWalletReadyForAccount(destination, 'did:example:previous-account')).toBe(false);
        expect(isWalletReadyForAccount(destination, 'did:example:school-account')).toBe(true);
        expect(
            isWalletReadyForAccount({ status: 'deriving_key' }, 'did:example:school-account')
        ).toBe(false);
    });

    it('clears the selected profile and profile type on session cleanup', () => {
        switchedProfileStore.set.switchedDid('did:example:managed-profile');
        switchedProfileStore.set.profileType('child');
        clearSwitchedProfileSelection();
        expect(switchedProfileStore.get.switchedDid()).toBeUndefined();
        expect(switchedProfileStore.get.profileType()).toBeNull();
    });
});
