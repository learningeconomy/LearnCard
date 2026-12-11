import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppRoot } from 'learn-card-base/ui/app-shell/AppRoot';
import { initAppPlatform } from 'learn-card-base/ui/app-shell/appPlatform';
import {
    DEFAULT_LEARNCARD_TENANT_CONFIG,
    TenantConfigProvider,
    type UnifiedAuthState,
} from 'learn-card-base';
import { switchedProfileStore } from 'learn-card-base/stores/walletStore';
import type { ClassLinkPage } from '../../src/auth/classlink/classlinkPkce';
import { ClassLinkRouteGate } from '../../src/pages/auth/ClassLinkHandoff';
import { useClassLinkDestinationProgress } from '../../src/pages/auth/useClassLinkDestinationProgress';
import {
    clearSwitchedProfileSelection,
    isWalletReadyForAccount,
} from '../../src/providers/authCoordinator.helpers';
import { LocaleProvider } from '../../src/i18n';
import '../../src/tailwind.css';
import '../../src/index.scss';

/** Browser presentation fixture only: the callback/adapter boundary is covered
 * by ClassLinkCallback.test.tsx. This fixture controls synthetic lifecycle events
 * and exercises the same route gate, timed copy and wallet-readiness helpers as
 * AppRouter; it never signs in, calls a backend or provides an auth override. */
initAppPlatform();
const previousDid = 'did:example:previous-account';
const schoolDid = 'did:example:school-account';
const ready = (did: string): UnifiedAuthState => ({
    status: 'ready',
    did,
    privateKey: 'unused-fixture-value',
    authSessionValid: true,
});
const Harness: React.FC = () => {
    const [page, setPage] = useState<ClassLinkPage | null>(null);
    const [state, setState] = useState<UnifiedAuthState>(ready(previousDid));
    const [owner, setOwner] = useState<string | undefined>(previousDid);
    const selected = switchedProfileStore.use.switchedDid();
    const walletReady = isWalletReadyForAccount(state, owner);
    const progress = useClassLinkDestinationProgress(
        page,
        !walletReady && state.status !== 'idle',
        state.status === 'idle'
    );
    const completeCallback = () => {
        clearSwitchedProfileSelection();
        setOwner(undefined);
        setState(ready(schoolDid));
        progress.onSignInComplete();
        setPage(null);
    };
    return (
        <AppRoot>
            <ClassLinkRouteGate
                page={page}
                initializing
                showDestinationProgress={progress.showDestinationProgress}
            >
                <nav aria-label="Fixture wallet navigation">
                    <span>{owner === schoolDid ? 'School wallet' : 'Previous wallet'}</span>
                    <span>
                        {selected ? 'Managed profile selected' : 'Primary profile selected'}
                    </span>
                    {owner === previousDid && (
                        <>
                            <button
                                type="button"
                                onClick={() => {
                                    switchedProfileStore.set.switchedDid(
                                        'did:example:managed-profile'
                                    );
                                    switchedProfileStore.set.profileType('child');
                                }}
                            >
                                Select managed profile
                            </button>
                            <button type="button" onClick={() => setPage('signIn')}>
                                Begin test account switch
                            </button>
                        </>
                    )}
                </nav>
            </ClassLinkRouteGate>
            {page === 'signIn' && (
                <button className="fixed bottom-2 right-2 z-[100]" onClick={completeCallback}>
                    Complete synthetic callback
                </button>
            )}
            {state.status === 'ready' && state.did === schoolDid && !walletReady && (
                <button
                    type="button"
                    className="fixed bottom-2 right-2 z-[100]"
                    onClick={() => setOwner(schoolDid)}
                >
                    Complete synthetic wallet boot
                </button>
            )}
        </AppRoot>
    );
};
const root = document.getElementById('root');
if (!root) throw new Error('Missing harness root');
createRoot(root).render(
    <LocaleProvider>
        <TenantConfigProvider config={DEFAULT_LEARNCARD_TENANT_CONFIG}>
            <Harness />
        </TenantConfigProvider>
    </LocaleProvider>
);
