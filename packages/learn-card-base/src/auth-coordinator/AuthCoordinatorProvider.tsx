/**
 * AuthCoordinatorProvider
 *
 * Shared React provider for the unified auth + key derivation orchestration layer.
 * Can be used by any app (LearnCard, Scouts, etc.) with minimal configuration.
 */

import React, {
    createContext,
    useContext,
    useState,
    useEffect,
    useRef,
    useCallback,
    useMemo,
} from 'react';

import { AuthCoordinator, createAuthCoordinator } from './AuthCoordinator';
import { createRecoverySetupRunner, type RecoverySetupRunner } from './recoverySetup';
import { getAuthConfig } from '../config/authConfig';
import { isEscrowRolloutEnabledFor } from '../config/escrowRollout';
import { getLogger } from '../logging/logger';

const log = getLogger('auth-coordinator-provider');

import type {
    AuthCoordinatorConfig,
    AuthProvider,
    AuthProviderType,
    KeyDerivationCapabilities,
    KeyDerivationStrategy,
    UnifiedAuthState,
} from './types';

export type DebugEventLevel = 'info' | 'success' | 'warning' | 'error';

export interface AuthCoordinatorContextValue {
    state: UnifiedAuthState;
    isReady: boolean;
    isLoading: boolean;
    needsSetup: boolean;
    needsMigration: boolean;
    needsActivation: boolean;
    needsRecovery: boolean;
    hasError: boolean;
    error: string | null;

    /** The current private key (null if not ready) */
    privateKey: string | null;

    /** The current DID (null if not ready) */
    did: string | null;

    /** Whether the auth provider session (e.g. Firebase JWT) is currently valid */
    authSessionValid: boolean;

    /** A previously confirmed session ended in this mounted tab (not anonymous startup). */
    hasEndedAuthSession?: boolean;

    /** Declarative feature flags from the active key derivation strategy */
    capabilities: KeyDerivationCapabilities;

    /** The key derivation strategy (for app-level recovery setup / method queries) */
    keyDerivation: KeyDerivationStrategy;

    initialize: () => Promise<void>;
    setupNewKey: (privateKey: string, did: string) => Promise<void>;
    migrate: (privateKey: string, did: string) => Promise<void>;
    activate: () => Promise<void>;
    /** Terminal recovery setup/confirmation plus activation, with activation-only retries. */
    runRecoverySetup: RecoverySetupRunner['run'];
    /** Call before generating replacement phrase, backup, or email recovery material. */
    resetRecoverySetup: RecoverySetupRunner['reset'];
    /** Changes only after setup AND activation succeed; consumers refresh method counts. */
    recoverySetupRevision: number;
    setMigrationData: (data: Record<string, unknown>) => void;
    handleMigrationKeyError: AuthCoordinator['handleMigrationKeyError'];
    /** Leave a provisional re-derive for recovery (see AuthCoordinator.fallBackToRecovery). */
    fallBackToRecovery: () => void;
    recover: (input: unknown) => Promise<void>;
    startEscrowRecovery: AuthCoordinator['startEscrowRecovery'];
    getEscrowRecoveryStatus: AuthCoordinator['getEscrowRecoveryStatus'];
    confirmEscrowRecovery: AuthCoordinator['confirmEscrowRecovery'];
    resendEscrowRecoveryCode: AuthCoordinator['resendEscrowRecoveryCode'];
    cancelEscrowRecovery: AuthCoordinator['cancelEscrowRecovery'];
    disableEscrowRecovery: AuthCoordinator['disableEscrowRecovery'];
    enableEscrowRecovery: AuthCoordinator['enableEscrowRecovery'];
    setEscrowPin: AuthCoordinator['setEscrowPin'];
    clearEscrowPin: AuthCoordinator['clearEscrowPin'];
    acknowledgeEscrowPinAutoClear: AuthCoordinator['acknowledgeEscrowPinAutoClear'];
    /** Dismiss the one-time review shown after a PIN sign-in. */
    acknowledgePinSignIn: AuthCoordinator['acknowledgePinSignIn'];
    /** Hide the "choose a new PIN" prompt (`ready.escrowPinChangeRequired`) for this session. */
    dismissEscrowPinChange: AuthCoordinator['dismissEscrowPinChange'];
    /** "Secure my account" / "Sign out of all other devices"; see AuthCoordinator. */
    secureAccount: AuthCoordinator['secureAccount'];
    /** LC-2409: pick up a sign-in email change before any escrow call; see AuthCoordinator. */
    refreshAccountContact: AuthCoordinator['refreshAccountContact'];
    /** LC-2409: re-seal the escrow contact by entering the current PIN. */
    confirmEscrowPin: AuthCoordinator['confirmEscrowPin'];
    /** LC-2409: re-seal the escrow contact of an account with no PIN. */
    resealEscrowContact: AuthCoordinator['resealEscrowContact'];
    /** LC-2409: remember an address the user typed or proved on this device. */
    rememberConfirmedContact: AuthCoordinator['rememberConfirmedContact'];
    /** LC-2409: the device-confirmed sign-in address for the ready account, if any. */
    getConfirmedContact: AuthCoordinator['getConfirmedContact'];
    /** LC-2409: a sign-in email change whose custom token this device has not applied. */
    getPendingAccountContact: AuthCoordinator['getPendingAccountContact'];
    getEscrowEnrollmentState: AuthCoordinator['getEscrowEnrollmentState'];
    beginIdentityRecovery: () => void;
    sendIdentityRecoveryCode: (email: string) => Promise<void>;
    verifyIdentityRecoveryCode: (code: string) => Promise<void>;
    prepareIdentityRecovery: (input: unknown) => Promise<void>;
    continueIdentityRecoveryLogin: () => void;
    finishIdentityRecovery: () => void;
    cancelIdentityRecovery: () => void;
    logout: () => Promise<void>;
    forgetDevice: () => Promise<void>;
    retry: () => Promise<void>;
    verifyKeyIntegrity: () => Promise<boolean>;

    /**
     * Attempt to silently refresh the auth session (e.g., refresh an expired JWT).
     * Returns true if the session was refreshed, false if full re-auth is needed.
     */
    refreshAuthSession: () => Promise<boolean>;
}

const AuthCoordinatorContext = createContext<AuthCoordinatorContextValue | null>(null);

/**
 * Hook to access the AuthCoordinator context.
 * Must be used within an AuthCoordinatorProvider.
 */
export const useAuthCoordinator = (): AuthCoordinatorContextValue => {
    const context = useContext(AuthCoordinatorContext);

    if (!context) {
        throw new Error('useAuthCoordinator must be used within AuthCoordinatorProvider');
    }

    return context;
};

/** @deprecated Use `useAuthCoordinator` instead. */
export const useAuthCoordinatorContext = useAuthCoordinator;

/**
 * Null-safe variant: returns the coordinator context, or `null` when rendered
 * outside an `AuthCoordinatorProvider`. Use this when a hook must degrade
 * gracefully rather than throw (e.g. shared selectors, tests).
 */
export const useOptionalAuthCoordinator = (): AuthCoordinatorContextValue | null =>
    useContext(AuthCoordinatorContext);

export interface AuthCoordinatorProviderProps {
    children: React.ReactNode;

    /** Key derivation strategy (e.g., SSS). The strategy owns server communication. */
    keyDerivation: KeyDerivationStrategy;

    /** Auth provider (e.g., Firebase) - if null, coordinator stays idle */
    authProvider: AuthProvider | null;

    /** Function to derive DID from private key */
    didFromPrivateKey?: (privateKey: string) => Promise<string>;

    /** Function to sign a DID-Auth VP JWT proving private key ownership for server write ops */
    signDidAuthVp?: (privateKey: string, challenge?: string) => Promise<string>;

    /** Optional: retrieve a cached private key for private-key-first init */
    getCachedPrivateKey?: () => Promise<string | null>;

    /** App locale for vault-sent recovery emails (`en`/`es`/`fr`/`ar`); required for Nitro enrollment. */
    getRecoveryLanguage?: () => string | undefined;

    /** Called after the coordinator finishes its own logout cleanup. Use for app-specific store/DB clearing. */
    onLogout?: () => Promise<void>;

    /** Wipes pending escrow recovery requests on `forgetDevice()`; defaults to the web storage copy. */
    clearPendingEscrowRecovery?: () => Promise<void>;

    /** Debug event callback for logging/debugging */
    onDebugEvent?: (
        type: string,
        message: string,
        level: DebugEventLevel,
        data?: Record<string, unknown>
    ) => void;

    /**
     * Kill-switch: when false the coordinator stays in `idle` and never initializes.
     * Defaults to `true`.
     */
    enabled?: boolean;

    /**
     * Threshold (in ms) for detecting legacy accounts that need migration.
     * See AuthCoordinatorConfig.legacyAccountThresholdMs for details.
     */
    legacyAccountThresholdMs?: number;

    /**
     * Deadline for the server key-status fetch.
     * See AuthCoordinatorConfig.serverStatusTimeoutMs for details.
     */
    serverStatusTimeoutMs?: number;

    /**
     * Confirms a legacy key belongs to the signed-in account before migration
     * writes it. See AuthCoordinatorConfig.verifyMigrationIdentity.
     */
    verifyMigrationIdentity?: AuthCoordinatorConfig['verifyMigrationIdentity'];
}

/**
 * Shared AuthCoordinatorProvider.
 *
 * @example
 * ```tsx
 * import { createSSSStrategy } from '@learncard/sss-key-manager';
 * import { createFirebaseAuthProvider } from 'learn-card-base';
 *
 * const sssStrategy = createSSSStrategy({ serverUrl: 'https://api.learncard.com' });
 * const authProvider = createFirebaseAuthProvider({
 *     getAuth: () => auth(),
 *     user: firebaseUser,
 * });
 *
 * <AuthCoordinatorProvider
 *     keyDerivation={sssStrategy}
 *     authProvider={authProvider}
 *     didFromPrivateKey={deriveDidFromKey}
 * >
 *     <App />
 * </AuthCoordinatorProvider>
 * ```
 */
export const AuthCoordinatorProvider: React.FC<AuthCoordinatorProviderProps> = ({
    children,
    keyDerivation,
    authProvider,
    didFromPrivateKey,
    signDidAuthVp,
    getCachedPrivateKey,
    getRecoveryLanguage,
    onLogout,
    clearPendingEscrowRecovery,
    onDebugEvent,
    enabled = true,
    legacyAccountThresholdMs,
    serverStatusTimeoutMs,
    verifyMigrationIdentity,
}) => {
    // `idle` means storage/session restoration has finished without an account.
    // On the first render, even the no-op auth provider must await the native
    // cached-key read. Publishing idle here briefly exposes persisted account
    // UI before deriving_key brings the startup loader back.
    const [state, setState] = useState<UnifiedAuthState>(() => ({
        status: enabled ? 'authenticating' : 'idle',
    }));
    const coordinatorRef = useRef<AuthCoordinator | null>(null);
    // Read through a ref so a new callback identity never recreates the coordinator.
    const verifyMigrationIdentityRef = useRef(verifyMigrationIdentity);
    useEffect(() => {
        verifyMigrationIdentityRef.current = verifyMigrationIdentity;
    }, [verifyMigrationIdentity]);
    // Cold cached-key startup is deliberate. Once this mounted tab has seen a
    // live account, losing the provider must instead end that account session.
    const observedAuthSessionRef = useRef(false);
    const sessionEndedRef = useRef(false);
    const [hasEndedAuthSession, setHasEndedAuthSession] = useState(false);
    const [recoverySetupIdentity, setRecoverySetupIdentity] = useState<object>({});
    const recoverySetupIdentityRef = useRef(recoverySetupIdentity);
    const recoverySetupAccountRef = useRef<{
        did: string;
        userId?: string;
        strategy: KeyDerivationStrategy;
    } | null>(null);
    const [recoverySetupRevision, setRecoverySetupRevision] = useState(0);
    const recoverySetupRef = useRef<RecoverySetupRunner | null>(null);
    const invalidateRecoverySetup = useCallback(() => {
        const identity = {};
        recoverySetupIdentityRef.current = identity;
        setRecoverySetupIdentity(identity);
    }, []);
    useEffect(() => {
        recoverySetupRef.current = createRecoverySetupRunner(
            () => {
                const coordinator = coordinatorRef.current;
                const current = coordinator?.getState();
                if (!coordinator || current?.status !== 'ready') return null;
                return {
                    identity: recoverySetupIdentityRef.current,
                    needsActivation: current.sssActivationState === 'provisional',
                    activate: () => coordinator.activate(),
                };
            },
            () => setRecoverySetupRevision(revision => revision + 1)
        );
        return () => {
            recoverySetupRef.current = null;
        };
    }, []);

    // Mirror of `state` readable inside the (re)creation effect without adding
    // `state` to its deps (which would recreate the coordinator on every
    // state transition).
    const stateRef = useRef(state);

    // Helper to determine event level from state
    const getStateEventLevel = useCallback((newState: UnifiedAuthState): DebugEventLevel => {
        if (newState.status === 'error') return 'error';
        if (newState.status === 'ready') return 'success';
        if (newState.status === 'needs_recovery') return 'warning';
        return 'info';
    }, []);

    // Helper to extract state details for debug
    const extractStateDetails = useCallback(
        (newState: UnifiedAuthState): Record<string, unknown> => {
            const details: Record<string, unknown> = { status: newState.status };

            if (newState.status === 'error') {
                details.error = newState.error;
                details.canRetry = newState.canRetry;
            } else if (newState.status === 'ready') {
                details.did = newState.did;
            } else if (newState.status === 'needs_recovery') {
                details.recoveryMethods = newState.recoveryMethods.map(m => m.type);
            }

            return details;
        },
        []
    );

    // No-op auth provider stub — used when no real auth provider is available yet.
    // Allows the coordinator to run the private-key-first path on page reload
    // before Firebase restores the session.
    const noOpAuthProvider = useMemo<AuthProvider>(
        () => ({
            async getIdToken() {
                throw new Error('No auth provider available');
            },
            async getCurrentUser() {
                return null;
            },
            getProviderType(): AuthProviderType {
                return 'firebase';
            },
            async signOut() {},
        }),
        []
    );

    // Use the real auth provider if available, otherwise the no-op stub
    const effectiveAuthProvider = authProvider ?? noOpAuthProvider;

    // Create coordinator and initialize on every authProvider change.
    // When authProvider transitions null → valid (login), a new coordinator
    // is created and initialized with the real provider.
    // When `enabled` is false (kill-switch), the coordinator stays idle.
    useEffect(() => {
        if (!enabled) {
            coordinatorRef.current = null;
            stateRef.current = { status: 'idle' };
            // Synchronize React with the disabled external coordinator lifecycle.
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setState({ status: 'idle' });
            return;
        }

        let stale = false;
        if (authProvider) {
            sessionEndedRef.current = false;
        } else if (observedAuthSessionRef.current) {
            sessionEndedRef.current = true;
        }

        const handleStateChange = (newState: UnifiedAuthState) => {
            if (stale) return;
            setHasEndedAuthSession(sessionEndedRef.current);
            if ('authUser' in newState && newState.authUser?.id) {
                observedAuthSessionRef.current = true;
            }

            if (newState.status === 'ready') {
                const previous = recoverySetupAccountRef.current;
                if (
                    !previous ||
                    previous.did !== newState.did ||
                    previous.strategy !== keyDerivation ||
                    (previous.userId &&
                        newState.authUser?.id &&
                        previous.userId !== newState.authUser.id)
                ) {
                    invalidateRecoverySetup();
                }
                recoverySetupAccountRef.current = {
                    did: newState.did,
                    userId: newState.authUser?.id ?? previous?.userId,
                    strategy: keyDerivation,
                };
            } else if (
                ['idle', 'needs_setup', 'needs_migration', 'needs_recovery', 'error'].includes(
                    newState.status
                )
            ) {
                invalidateRecoverySetup();
                recoverySetupAccountRef.current = null;
            }

            stateRef.current = newState;
            setState(newState);

            onDebugEvent?.(
                'auth:state_transition',
                `State → ${newState.status}`,
                getStateEventLevel(newState),
                extractStateDetails(newState)
            );
        };

        const coordinator = createAuthCoordinator({
            authProvider: effectiveAuthProvider,
            keyDerivation,
            onStateChange: handleStateChange,
            didFromPrivateKey,
            signDidAuthVp,
            getCachedPrivateKey,
            getRecoveryLanguage,
            onLogout,
            clearPendingEscrowRecovery,
            legacyAccountThresholdMs,
            serverStatusTimeoutMs,
            verifyMigrationIdentity: verifyMigrationIdentityRef.current
                ? check => verifyMigrationIdentityRef.current?.(check) ?? Promise.resolve('unknown')
                : undefined,
            isEscrowEnrollmentAllowed: userKey =>
                isEscrowRolloutEnabledFor({ tenantId: getAuthConfig().tenantId, userKey }),
        });

        coordinatorRef.current = coordinator;

        // Bridge the async gap until initialize() emits its first state. When
        // a real auth provider arrives while the previous coordinator instance
        // had settled in 'idle' (interactive login, or Firebase restoring the
        // session), initialize() awaits the cached-key read before any
        // setState — leaving consumers on the stale 'idle' long enough to
        // paint the logged-out UI between two loading screens.
        //
        // The condition is intentionally broad: ANY recreation of the
        // coordinator from 'idle' with a real provider (not just the
        // noOp→real swap) is about to re-run initialize(), and a loader is
        // always a better paint for that window than the logged-out UI.
        if (authProvider && stateRef.current.status === 'idle') {
            handleStateChange({ status: 'authenticating' });
        }

        if (!authProvider && sessionEndedRef.current) {
            // Firebase can clear auth in this tab after another tab signs out.
            // Re-running cached-key initialization would recreate `ready` from
            // this tab's in-memory key even though the account signed out.
            handleStateChange({ status: 'idle' });
            log.info('Auth session ended; cached account resume skipped');
        } else {
            coordinator.initialize();
        }

        return () => {
            stale = true;
            coordinator.destroy();
            coordinatorRef.current = null;
        };
    }, [
        enabled,
        effectiveAuthProvider,
        authProvider,
        keyDerivation,
        didFromPrivateKey,
        signDidAuthVp,
        getCachedPrivateKey,
        getRecoveryLanguage,
        onLogout,
        clearPendingEscrowRecovery,
        onDebugEvent,
        getStateEventLevel,
        extractStateDetails,
        invalidateRecoverySetup,
    ]);

    const initialize = useCallback(async () => {
        if (sessionEndedRef.current) return;
        if (coordinatorRef.current) {
            await coordinatorRef.current.initialize();
        }
    }, []);

    const setupNewKey = useCallback(async (privateKey: string, did: string) => {
        if (!coordinatorRef.current) {
            throw new Error('Coordinator not initialized');
        }
        await coordinatorRef.current.setupNewKey(privateKey, did);
    }, []);

    const migrate = useCallback(async (privateKey: string, did: string) => {
        if (!coordinatorRef.current) {
            throw new Error('Coordinator not initialized');
        }
        await coordinatorRef.current.migrate(privateKey, did);
    }, []);

    const activate = useCallback(async () => {
        if (!coordinatorRef.current) {
            throw new Error('Coordinator not initialized');
        }
        await coordinatorRef.current.activate();
    }, []);

    const setMigrationData = useCallback((data: Record<string, unknown>) => {
        if (!coordinatorRef.current) {
            throw new Error('Coordinator not initialized');
        }
        coordinatorRef.current.setMigrationData(data);
    }, []);

    const fallBackToRecovery = useCallback(() => {
        coordinatorRef.current?.fallBackToRecovery();
    }, []);

    const handleMigrationKeyError = useCallback<AuthCoordinator['handleMigrationKeyError']>(
        (error, archivedKey) => {
            coordinatorRef.current?.handleMigrationKeyError(error, archivedKey);
        },
        []
    );

    const recover = useCallback(async (input: unknown) => {
        if (!coordinatorRef.current) {
            throw new Error('Coordinator not initialized');
        }
        const result = await coordinatorRef.current.recover(input);
        if (result.status === 'error') throw new Error(result.error);
    }, []);

    const beginIdentityRecovery = useCallback(() => {
        if (!coordinatorRef.current) throw new Error('Coordinator not initialized');
        coordinatorRef.current.beginIdentityRecovery();
    }, []);

    const startEscrowRecovery = useCallback(async (options?: { restart?: boolean }) => {
        if (!coordinatorRef.current) throw new Error('Coordinator not initialized');
        return coordinatorRef.current.startEscrowRecovery(options);
    }, []);
    const getEscrowRecoveryStatus = useCallback(
        async (proof?: { holdId: string; resumeToken: string }) => {
            if (!coordinatorRef.current) throw new Error('Coordinator not initialized');
            return coordinatorRef.current.getEscrowRecoveryStatus(proof);
        },
        []
    );
    const confirmEscrowRecovery = useCallback(
        async (params: { holdId: string; resumeToken: string; code: string }) => {
            if (!coordinatorRef.current) throw new Error('Coordinator not initialized');
            return coordinatorRef.current.confirmEscrowRecovery(params);
        },
        []
    );
    const resendEscrowRecoveryCode = useCallback(
        async (params: { holdId: string; resumeToken: string }) => {
            if (!coordinatorRef.current) throw new Error('Coordinator not initialized');
            return coordinatorRef.current.resendEscrowRecoveryCode(params);
        },
        []
    );
    const cancelEscrowRecovery = useCallback(async () => {
        if (!coordinatorRef.current) throw new Error('Coordinator not initialized');
        return coordinatorRef.current.cancelEscrowRecovery();
    }, []);

    const disableEscrowRecovery = useCallback(async () => {
        if (!coordinatorRef.current) throw new Error('Auth coordinator is not initialized');
        return coordinatorRef.current.disableEscrowRecovery();
    }, []);
    const enableEscrowRecovery = useCallback(async () => {
        if (!coordinatorRef.current) throw new Error('Auth coordinator is not initialized');
        return coordinatorRef.current.enableEscrowRecovery();
    }, []);
    const setEscrowPin = useCallback(
        async (pin: string, contact?: Parameters<AuthCoordinator['setEscrowPin']>[1]) => {
            if (!coordinatorRef.current) throw new Error('Auth coordinator is not initialized');
            return contact
                ? coordinatorRef.current.setEscrowPin(pin, contact)
                : coordinatorRef.current.setEscrowPin(pin);
        },
        []
    );
    const clearEscrowPin = useCallback(async () => {
        if (!coordinatorRef.current) throw new Error('Auth coordinator is not initialized');
        return coordinatorRef.current.clearEscrowPin();
    }, []);
    const acknowledgeEscrowPinAutoClear = useCallback(() => {
        coordinatorRef.current?.acknowledgeEscrowPinAutoClear();
    }, []);
    const acknowledgePinSignIn = useCallback(() => {
        coordinatorRef.current?.acknowledgePinSignIn();
    }, []);
    const dismissEscrowPinChange = useCallback(() => {
        coordinatorRef.current?.dismissEscrowPinChange();
    }, []);
    const secureAccount = useCallback(async (params: { pin: string | null }) => {
        if (!coordinatorRef.current) throw new Error('Auth coordinator is not initialized');
        return coordinatorRef.current.secureAccount(params);
    }, []);
    const refreshAccountContact = useCallback(
        async (params: Parameters<AuthCoordinator['refreshAccountContact']>[0]) => {
            if (!coordinatorRef.current) throw new Error('Auth coordinator is not initialized');
            return coordinatorRef.current.refreshAccountContact(params);
        },
        []
    );
    const confirmEscrowPin = useCallback(
        async (params: Parameters<AuthCoordinator['confirmEscrowPin']>[0]) => {
            if (!coordinatorRef.current) throw new Error('Auth coordinator is not initialized');
            return coordinatorRef.current.confirmEscrowPin(params);
        },
        []
    );
    const resealEscrowContact = useCallback(
        async (params: Parameters<AuthCoordinator['resealEscrowContact']>[0]) => {
            if (!coordinatorRef.current) throw new Error('Auth coordinator is not initialized');
            return coordinatorRef.current.resealEscrowContact(params);
        },
        []
    );
    const rememberConfirmedContact = useCallback((email: string, did?: string) => {
        coordinatorRef.current?.rememberConfirmedContact(email, did);
    }, []);
    const getConfirmedContact = useCallback(
        (did?: string) => coordinatorRef.current?.getConfirmedContact(did),
        []
    );
    const getPendingAccountContact = useCallback(
        () => coordinatorRef.current?.getPendingAccountContact(),
        []
    );
    const getEscrowEnrollmentState = useCallback(async () => {
        if (!coordinatorRef.current) throw new Error('Auth coordinator is not initialized');
        return coordinatorRef.current.getEscrowEnrollmentState();
    }, []);

    const sendIdentityRecoveryCode = useCallback(async (email: string) => {
        if (!coordinatorRef.current) throw new Error('Coordinator not initialized');
        await coordinatorRef.current.sendIdentityRecoveryCode(email);
    }, []);

    const verifyIdentityRecoveryCode = useCallback(async (code: string) => {
        if (!coordinatorRef.current) throw new Error('Coordinator not initialized');
        await coordinatorRef.current.verifyIdentityRecoveryCode(code);
    }, []);

    const prepareIdentityRecovery = useCallback(async (input: unknown) => {
        if (!coordinatorRef.current) throw new Error('Coordinator not initialized');
        await coordinatorRef.current.prepareIdentityRecovery(input);
    }, []);

    const continueIdentityRecoveryLogin = useCallback(() => {
        if (!coordinatorRef.current) throw new Error('Coordinator not initialized');
        coordinatorRef.current.continueIdentityRecoveryLogin();
    }, []);

    const finishIdentityRecovery = useCallback(() => {
        if (!coordinatorRef.current) throw new Error('Coordinator not initialized');
        coordinatorRef.current.finishIdentityRecovery();
    }, []);

    const cancelIdentityRecovery = useCallback(() => {
        if (!coordinatorRef.current) throw new Error('Coordinator not initialized');
        coordinatorRef.current.cancelIdentityRecovery();
    }, []);

    const logout = useCallback(async () => {
        invalidateRecoverySetup();
        recoverySetupAccountRef.current = null;
        if (coordinatorRef.current) {
            await coordinatorRef.current.logout();
        }
    }, [invalidateRecoverySetup]);

    const forgetDevice = useCallback(async () => {
        if (coordinatorRef.current) {
            await coordinatorRef.current.forgetDevice();
        }
    }, []);

    const retry = useCallback(async () => {
        if (sessionEndedRef.current) return;
        if (coordinatorRef.current) {
            await coordinatorRef.current.retry();
        }
    }, []);

    const verifyKeyIntegrity = useCallback(async () => {
        if (!coordinatorRef.current) {
            return false;
        }
        return coordinatorRef.current.verifyKeyIntegrity();
    }, []);

    const refreshAuthSession = useCallback(async () => {
        if (!coordinatorRef.current) {
            return false;
        }
        return coordinatorRef.current.refreshAuthSession();
    }, []);

    // When disabled, expose idle immediately rather than synchronously resetting
    // state from the effect that tears down the coordinator.
    const renderedState: UnifiedAuthState = enabled ? state : { status: 'idle' };

    // Derived state
    const isReady = renderedState.status === 'ready';
    const isLoading = ['authenticating', 'checking_key_status', 'deriving_key'].includes(
        renderedState.status
    );
    const needsSetup = renderedState.status === 'needs_setup';
    const needsMigration = renderedState.status === 'needs_migration';
    const needsActivation =
        renderedState.status === 'ready' && renderedState.sssActivationState === 'provisional';
    const needsRecovery = renderedState.status === 'needs_recovery';
    const hasError = renderedState.status === 'error';
    const error = renderedState.status === 'error' ? renderedState.error : null;

    const privateKey = renderedState.status === 'ready' ? renderedState.privateKey : null;
    const did = renderedState.status === 'ready' ? renderedState.did : null;
    const authSessionValid =
        renderedState.status === 'ready' ? renderedState.authSessionValid : false;

    // Modal callbacks may outlive their render (or await token acquisition before
    // entering the runner). Bind them to the initiating session, not the account
    // that happens to be current when that await finishes.
    const runRecoverySetup = useCallback(
        async <T,>(method: string, action: () => Promise<T>): Promise<T> => {
            if (
                !recoverySetupRef.current ||
                recoverySetupIdentityRef.current !== recoverySetupIdentity
            ) {
                throw new Error('Please sign in again to set up account recovery.');
            }
            return recoverySetupRef.current.run(method, action);
        },
        [recoverySetupIdentity]
    );
    const resetRecoverySetup = useCallback(
        (method: string): void => {
            if (
                !recoverySetupRef.current ||
                recoverySetupIdentityRef.current !== recoverySetupIdentity
            ) {
                throw new Error('Please sign in again to set up account recovery.');
            }
            recoverySetupRef.current.reset(method);
        },
        [recoverySetupIdentity]
    );

    const value: AuthCoordinatorContextValue = useMemo(
        () => ({
            state: renderedState,
            isReady,
            isLoading,
            needsSetup,
            needsMigration,
            needsActivation,
            needsRecovery,
            hasError,
            error,
            privateKey,
            did,
            authSessionValid,
            hasEndedAuthSession,
            capabilities: keyDerivation.capabilities,
            keyDerivation,
            initialize,
            setupNewKey,
            migrate,
            activate,
            runRecoverySetup,
            resetRecoverySetup,
            recoverySetupRevision,
            setMigrationData,
            handleMigrationKeyError,
            fallBackToRecovery,
            recover,
            startEscrowRecovery,
            getEscrowRecoveryStatus,
            confirmEscrowRecovery,
            resendEscrowRecoveryCode,
            cancelEscrowRecovery,
            disableEscrowRecovery,
            enableEscrowRecovery,
            setEscrowPin,
            clearEscrowPin,
            acknowledgeEscrowPinAutoClear,
            acknowledgePinSignIn,
            dismissEscrowPinChange,
            secureAccount,
            refreshAccountContact,
            confirmEscrowPin,
            resealEscrowContact,
            rememberConfirmedContact,
            getConfirmedContact,
            getPendingAccountContact,
            getEscrowEnrollmentState,
            beginIdentityRecovery,
            sendIdentityRecoveryCode,
            verifyIdentityRecoveryCode,
            prepareIdentityRecovery,
            continueIdentityRecoveryLogin,
            finishIdentityRecovery,
            cancelIdentityRecovery,
            logout,
            forgetDevice,
            retry,
            verifyKeyIntegrity,
            refreshAuthSession,
        }),
        [
            renderedState,
            isReady,
            isLoading,
            needsSetup,
            needsMigration,
            needsActivation,
            needsRecovery,
            hasError,
            error,
            privateKey,
            did,
            authSessionValid,
            hasEndedAuthSession,
            keyDerivation,
            initialize,
            setupNewKey,
            migrate,
            activate,
            runRecoverySetup,
            resetRecoverySetup,
            recoverySetupRevision,
            setMigrationData,
            handleMigrationKeyError,
            fallBackToRecovery,
            recover,
            startEscrowRecovery,
            getEscrowRecoveryStatus,
            confirmEscrowRecovery,
            resendEscrowRecoveryCode,
            cancelEscrowRecovery,
            disableEscrowRecovery,
            enableEscrowRecovery,
            setEscrowPin,
            clearEscrowPin,
            acknowledgeEscrowPinAutoClear,
            acknowledgePinSignIn,
            dismissEscrowPinChange,
            secureAccount,
            refreshAccountContact,
            confirmEscrowPin,
            resealEscrowContact,
            rememberConfirmedContact,
            getConfirmedContact,
            getPendingAccountContact,
            getEscrowEnrollmentState,
            beginIdentityRecovery,
            sendIdentityRecoveryCode,
            verifyIdentityRecoveryCode,
            prepareIdentityRecovery,
            continueIdentityRecoveryLogin,
            finishIdentityRecovery,
            cancelIdentityRecovery,
            logout,
            forgetDevice,
            retry,
            verifyKeyIntegrity,
            refreshAuthSession,
        ]
    );

    return (
        <AuthCoordinatorContext.Provider value={value}>{children}</AuthCoordinatorContext.Provider>
    );
};

export default AuthCoordinatorProvider;
