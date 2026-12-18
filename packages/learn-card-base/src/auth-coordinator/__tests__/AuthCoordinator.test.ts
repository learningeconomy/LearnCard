/**
 * AuthCoordinator Unit Tests
 *
 * Tests the core state machine transitions for:
 * - initialize() — private-key-first path, auth-provider-first path, all branching cases
 * - setupNewKey() — new user key setup
 * - migrate() — legacy → new key derivation strategy migration
 * - recover() — strategy-delegated recovery
 * - logout() — cleanup and state reset
 * - retry() — error recovery
 * - verifyKeyIntegrity() — health check
 * - AuthSessionError — typed auth session errors go to idle
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import {
    AuthCoordinator,
    createAuthCoordinator,
    customTokenUid,
    RECOVERY_CONTACT_RETRY_DELAYS_MS,
} from '../AuthCoordinator';
import {
    createSSSStrategy,
    EscrowPinMismatchError,
    IdentityRecoverySessionConsumedError,
    DuplicateShareCoordinateError,
    reconstructFromShares,
    type SSSStorageFunctions,
} from '@learncard/sss-key-manager';
import { AuthSessionError } from '../types';
import { LegacyKeyUnassignedError, RecoveryInProgressError, SameEscrowPinError } from '../errors';
import pendingWriteSplits from './fixtures/pending-write-splits.json';

const logoutLogs = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock('../../logging/logger', () => ({ getLogger: () => logoutLogs }));

import type {
    AuthProvider,
    AuthUser,
    AuthCoordinatorConfig,
    KeyDerivationStrategy,
    ServerKeyStatus,
    UnifiedAuthState,
} from '../types';

// ---------------------------------------------------------------------------
// Mock factories
// ---------------------------------------------------------------------------

const mockUser: AuthUser = {
    id: 'user-1',
    email: 'test@example.com',
    providerType: 'firebase',
};

const defaultServerStatus: ServerKeyStatus = {
    exists: true,
    needsMigration: false,
    primaryDid: 'did:key:z123',
    recoveryMethods: [],
    authShare: 'server-auth-share',
    shareVersion: 1,
};

const createMockAuthProvider = (overrides?: Partial<AuthProvider>): AuthProvider => ({
    getIdToken: vi.fn().mockResolvedValue('mock-token'),
    getCurrentUser: vi.fn().mockResolvedValue(mockUser),
    getProviderType: vi.fn().mockReturnValue('firebase'),
    signOut: vi.fn().mockResolvedValue(undefined),
    ...overrides,
});

const createMockKeyDerivation = (
    overrides?: Partial<KeyDerivationStrategy>
): KeyDerivationStrategy => ({
    name: 'mock-sss',
    capabilities: {
        recovery: true,
        deviceLinking: true,
        localKeyPersistence: true,
        contactMethodUpgrade: false,
    },
    hasLocalKey: vi.fn().mockResolvedValue(true),
    getLocalKey: vi.fn().mockResolvedValue('local-key-abc'),
    storeLocalKey: vi.fn().mockResolvedValue(undefined),
    clearLocalKeys: vi.fn().mockResolvedValue(undefined),
    splitKey: vi.fn().mockResolvedValue({ localKey: 'local-split', remoteKey: 'remote-split' }),
    reconstructKey: vi.fn().mockResolvedValue('reconstructed-private-key'),
    fetchServerKeyStatus: vi.fn().mockResolvedValue(defaultServerStatus),
    storeAuthShare: vi.fn().mockResolvedValue(undefined),
    markMigrated: vi.fn().mockResolvedValue(undefined),
    activate: vi.fn().mockResolvedValue(undefined),
    executeRecovery: vi.fn().mockResolvedValue({ privateKey: 'recovered-pk', did: 'did:key:z123' }),
    getPreservedStorageKeys: vi.fn().mockReturnValue(['lcb-sss-keys']),
    cleanup: vi.fn().mockResolvedValue(undefined),
    ...overrides,
});

interface SetupOptions {
    authProvider?: Partial<AuthProvider>;
    keyDerivation?: Partial<KeyDerivationStrategy>;
    config?: Partial<Omit<AuthCoordinatorConfig, 'authProvider' | 'keyDerivation'>>;
}

const setup = (options: SetupOptions = {}) => {
    const stateChanges: UnifiedAuthState[] = [];

    const authProvider = createMockAuthProvider(options.authProvider);
    const keyDerivation = createMockKeyDerivation(options.keyDerivation);

    const onStateChange = vi.fn((state: UnifiedAuthState) => {
        stateChanges.push(state);
    });

    const coordinator = createAuthCoordinator({
        authProvider,
        keyDerivation,
        onStateChange,
        didFromPrivateKey: vi.fn().mockResolvedValue('did:key:z123'),
        ...options.config,
    });

    return { coordinator, authProvider, keyDerivation, onStateChange, stateChanges };
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('AuthCoordinator', () => {
    describe('legacy key lookup failures', () => {
        const oldUser = { ...mockUser, createdAt: new Date('2020-01-01') };
        const withoutRecord = {
            ...defaultServerStatus,
            exists: false,
            primaryDid: null,
            authShare: null,
        };

        const setupLegacy = (serverStatus = withoutRecord, hasLocalKey = false) =>
            setup({
                authProvider: { getCurrentUser: vi.fn().mockResolvedValue(oldUser) },
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(hasLocalKey),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue(serverStatus),
                },
                config: { legacyAccountThresholdMs: 5 * 60 * 1000 },
            });

        it('sets up an older account when the archive and the legacy provider both have no key', async () => {
            const { coordinator, keyDerivation } = setupLegacy();
            expect((await coordinator.initialize()).status).toBe('needs_migration');
            coordinator.handleMigrationKeyError(new LegacyKeyUnassignedError(), 'absent');
            expect(coordinator.getState().status).toBe('needs_setup');
            expect((await coordinator.setupNewKey('fresh-key', 'did:key:z123')).status).toBe(
                'ready'
            );
            expect(keyDerivation.splitKey).toHaveBeenCalledWith('fresh-key');
        });

        it('keeps an unassigned legacy key retryable when the archive lookup failed', async () => {
            const { coordinator, keyDerivation } = setupLegacy();
            expect((await coordinator.initialize()).status).toBe('needs_migration');
            coordinator.handleMigrationKeyError(new LegacyKeyUnassignedError(), 'failed');
            expect(coordinator.getState()).toMatchObject({ status: 'error', canRetry: true });
            expect(keyDerivation.splitKey).not.toHaveBeenCalled();
            expect(keyDerivation.storeAuthShare).not.toHaveBeenCalled();
            expect((await coordinator.retry()).status).toBe('needs_migration');
        });

        it.each(['network', '503', 'timeout', 'MFA required', 'no key'])(
            'keeps %s retryable without creating an identity',
            async message => {
                const { coordinator, keyDerivation } = setupLegacy();
                await coordinator.initialize();
                coordinator.handleMigrationKeyError(new Error(message), 'absent');
                expect(coordinator.getState()).toMatchObject({ status: 'error', canRetry: true });
                expect(keyDerivation.splitKey).not.toHaveBeenCalled();
                expect(keyDerivation.storeAuthShare).not.toHaveBeenCalled();
                expect((await coordinator.retry()).status).toBe('needs_migration');
            }
        );

        it('does not replace a locally stored key', async () => {
            const { coordinator } = setupLegacy(withoutRecord, true);
            await coordinator.initialize();
            coordinator.handleMigrationKeyError(new LegacyKeyUnassignedError(), 'absent');
            expect(coordinator.getState()).toMatchObject({ status: 'error', canRetry: true });
        });

        it('does not replace a server identity or a key already found', async () => {
            for (const data of [{ expectedDid: 'did:key:z123' }, { web3AuthKey: 'legacy-key' }]) {
                const { coordinator, keyDerivation } = setupLegacy();
                await coordinator.initialize();
                coordinator.setMigrationData(data);
                coordinator.handleMigrationKeyError(new LegacyKeyUnassignedError(), 'absent');
                expect(coordinator.getState().status).toBe('error');
                expect(keyDerivation.splitKey).not.toHaveBeenCalled();
            }
        });

        it('does not set up an account with an existing server record', async () => {
            const { coordinator, keyDerivation } = setup({
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        ...defaultServerStatus,
                        needsMigration: true,
                        primaryDid: null,
                    }),
                },
            });
            await coordinator.initialize();
            coordinator.handleMigrationKeyError(new LegacyKeyUnassignedError(), 'absent');
            expect(coordinator.getState().status).toBe('error');
            expect(keyDerivation.splitKey).not.toHaveBeenCalled();
        });

        it.each([new LegacyKeyUnassignedError(), new Error('MFA required')])(
            'preserves recovery for a provisional identity',
            async error => {
                const { coordinator, keyDerivation } = setup({
                    keyDerivation: {
                        hasLocalKey: vi.fn().mockResolvedValue(false),
                        fetchServerKeyStatus: vi.fn().mockResolvedValue({
                            ...defaultServerStatus,
                            needsMigration: true,
                            sssActivationState: 'provisional',
                        }),
                    },
                });
                expect((await coordinator.initialize()).status).toBe('needs_migration');
                coordinator.handleMigrationKeyError(error, 'absent');
                expect(coordinator.getState().status).toBe('needs_recovery');
                expect(keyDerivation.splitKey).not.toHaveBeenCalled();
                expect(keyDerivation.storeAuthShare).not.toHaveBeenCalled();
            }
        );
    });

    describe('escrow recovery', () => {
        it('waits for outstanding enrollment writes before forgetting the device', async () => {
            let finishEnrollment!: () => void;
            const ensureEscrowEnrollment = vi.fn().mockImplementation(
                () =>
                    new Promise<void>(resolve => {
                        finishEnrollment = resolve;
                    })
            );
            const { coordinator, keyDerivation } = setup({
                keyDerivation: { ensureEscrowEnrollment, cancelIdentityRecovery: vi.fn() },
                config: { signDidAuthVp: vi.fn() },
            });
            await coordinator.initialize();
            await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1));
            const forgetting = coordinator.forgetDevice();
            expect(keyDerivation.clearLocalKeys).not.toHaveBeenCalled();
            finishEnrollment();
            await forgetting;
            expect(keyDerivation.clearLocalKeys).toHaveBeenCalledTimes(1);
            expect(keyDerivation.cancelIdentityRecovery).toHaveBeenCalledTimes(1);
        });

        it('does not block logout forever when an enrollment write never settles', async () => {
            vi.useFakeTimers();
            try {
                const ensureEscrowEnrollment = vi.fn().mockReturnValue(new Promise(() => {}));
                const { coordinator, authProvider } = setup({
                    keyDerivation: { ensureEscrowEnrollment },
                    config: { signDidAuthVp: vi.fn() },
                });
                await coordinator.initialize();
                await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1));

                let loggedOut = false;
                const logout = coordinator.logout().then(() => {
                    loggedOut = true;
                });
                await vi.advanceTimersByTimeAsync(AuthCoordinator.ESCROW_DRAIN_TIMEOUT_MS - 1);
                expect(loggedOut).toBe(false);
                expect(authProvider.signOut).not.toHaveBeenCalled();

                await vi.advanceTimersByTimeAsync(1);
                await logout;
                expect(authProvider.signOut).toHaveBeenCalledTimes(1);
                expect(coordinator.getState()).toEqual({ status: 'idle' });
            } finally {
                vi.useRealTimers();
            }
        });

        it('uses the configured pending-recovery cleanup when forgetting the device', async () => {
            const clearPendingEscrowRecovery = vi.fn().mockResolvedValue(undefined);
            const { coordinator, keyDerivation } = setup({
                config: { clearPendingEscrowRecovery },
            });
            await coordinator.forgetDevice();
            expect(keyDerivation.clearLocalKeys).toHaveBeenCalledTimes(1);
            expect(clearPendingEscrowRecovery).toHaveBeenCalledTimes(1);
        });

        it('clears pending rebind authority on logout', async () => {
            const cancelIdentityRecovery = vi.fn();
            const { coordinator } = setup({ keyDerivation: { cancelIdentityRecovery } });
            await coordinator.logout();
            expect(cancelIdentityRecovery).toHaveBeenCalledTimes(1);
            expect(coordinator.getState()).toEqual({ status: 'idle' });
        });

        it.each(['setup', 'migration', 'recovery'] as const)(
            'enrolls after %s without waiting for enrollment',
            async flow => {
                const ensureEscrowEnrollment = vi.fn().mockReturnValue(new Promise(() => {}));
                const { coordinator } = setup({
                    keyDerivation: {
                        ensureEscrowEnrollment,
                        hasLocalKey: vi.fn().mockResolvedValue(flow !== 'recovery'),
                        fetchServerKeyStatus: vi.fn().mockResolvedValue({
                            ...defaultServerStatus,
                            exists: flow !== 'setup',
                            needsMigration: flow === 'migration',
                        }),
                    },
                    config: { signDidAuthVp: vi.fn() },
                });
                await coordinator.initialize();
                const result =
                    flow === 'setup'
                        ? await coordinator.setupNewKey('new-key', 'did:key:z123')
                        : flow === 'migration'
                          ? await coordinator.migrate('old-key', 'did:key:z123')
                          : await coordinator.recover({ method: 'phrase', phrase: 'example' });
                expect(result.status).toBe('ready');
                await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1));
            }
        );

        it('keeps escrow failures in recovery so the request panel can retry', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    executeRecovery: vi.fn().mockRejectedValue(new Error('network unavailable')),
                },
            });
            await coordinator.initialize();
            await expect(coordinator.recover({ method: 'escrow' })).rejects.toThrow(
                'network unavailable'
            );
            expect(coordinator.getState().status).toBe('needs_recovery');
        });

        it('does not publish a late status response after logout', async () => {
            let resolveStatus!: (hold: null) => void;
            const getEscrowRecoveryStatus = vi.fn().mockImplementation(
                () =>
                    new Promise<null>(resolve => {
                        resolveStatus = resolve;
                    })
            );
            const { coordinator } = setup({ keyDerivation: { getEscrowRecoveryStatus } });
            await coordinator.initialize();
            await vi.waitFor(() => expect(getEscrowRecoveryStatus).toHaveBeenCalledTimes(1));
            await coordinator.logout();
            resolveStatus(null);
            await Promise.resolve();
            expect(coordinator.getState()).toEqual({ status: 'idle' });
        });

        it('retains the active-device hold when cancellation fails', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    getEscrowRecoveryStatus: vi.fn().mockResolvedValue({
                        holdId: 'hold',
                        status: 'pending',
                        requestedAt: '2026-09-01',
                        releaseAfter: '2026-09-08',
                    }),
                    cancelEscrowRecovery: vi.fn().mockRejectedValue(new Error('offline')),
                },
                config: { signDidAuthVp: vi.fn() },
            });
            await coordinator.initialize();
            await vi.waitFor(() =>
                expect(coordinator.getState()).toMatchObject({
                    pendingEscrowHold: { holdId: 'hold' },
                })
            );
            await expect(coordinator.cancelEscrowRecovery()).rejects.toThrow('offline');
            expect(coordinator.getState()).toMatchObject({
                status: 'ready',
                pendingEscrowHold: { holdId: 'hold' },
            });
        });

        it('uses resume proof for status without requesting provider credentials', async () => {
            const getEscrowRecoveryStatus = vi.fn().mockResolvedValue(null);
            const { coordinator, authProvider } = setup({
                keyDerivation: { getEscrowRecoveryStatus },
            });
            const proof = { holdId: 'hold', resumeToken: 'resume' };
            await coordinator.getEscrowRecoveryStatus(proof);
            expect(getEscrowRecoveryStatus).toHaveBeenCalledWith(proof);
            expect(authProvider.getIdToken).not.toHaveBeenCalled();
        });

        it('does not revive identity recovery when completion arrives after cancellation', async () => {
            let resolveRecovery!: (value: { privateKey: string; did: string }) => void;
            const executeRecovery = vi.fn().mockImplementation(
                () =>
                    new Promise<{ privateKey: string; did: string }>(resolve => {
                        resolveRecovery = resolve;
                    })
            );
            const cancelIdentityRecovery = vi.fn();
            const { coordinator } = setup({
                keyDerivation: {
                    startIdentityRecovery: vi.fn(),
                    executeRecovery,
                    cancelIdentityRecovery,
                },
            });
            coordinator.beginIdentityRecovery();
            const recovery = coordinator.recover({
                method: 'escrow',
                holdId: 'hold',
                resumeToken: 'resume',
                clientEphemeralPrivateKey: 'ephemeral',
            });
            coordinator.cancelIdentityRecovery();
            resolveRecovery({ privateKey: 'recovered', did: 'did:key:z123' });
            await expect(recovery).rejects.toThrow('cancelled');
            expect(coordinator.getState()).toEqual({ status: 'idle' });
            expect(cancelIdentityRecovery).toHaveBeenCalledTimes(2);
        });

        it('retries pending rebind without consuming the escrow hold again', async () => {
            const completeIdentityRecovery = vi
                .fn()
                .mockResolvedValue({ privateKey: 'recovered', did: 'did:key:z123' });
            const { coordinator, keyDerivation } = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    hasPendingIdentityRecovery: vi.fn().mockReturnValue(false),
                    completeIdentityRecovery,
                },
                config: { getRecoveryLanguage: () => 'es' },
            });
            await coordinator.initialize();
            vi.mocked(keyDerivation.hasPendingIdentityRecovery!).mockReturnValue(true);
            await coordinator.recover({
                method: 'escrow',
                holdId: 'hold',
                resumeToken: 'resume',
                clientEphemeralPrivateKey: 'ephemeral',
            });
            expect(completeIdentityRecovery).toHaveBeenCalledTimes(1);
            expect(completeIdentityRecovery).toHaveBeenCalledWith(
                expect.objectContaining({
                    options: { recoveryEmail: mockUser.email, recoveryLanguage: 'es' },
                })
            );
            expect(keyDerivation.executeRecovery).not.toHaveBeenCalled();
            expect(coordinator.getState().status).toBe('ready');
        });
        it('repairs enrollment without allowing rejection to change ready state', async () => {
            const ensureEscrowEnrollment = vi.fn().mockRejectedValue(new Error('unavailable'));
            const getEscrowEnrollmentState = vi.fn().mockResolvedValue('enrolled');
            const getEscrowRecoveryStatus = vi.fn().mockResolvedValue(null);
            const signDidAuthVp = vi.fn().mockResolvedValue('proof');
            const { coordinator } = setup({
                keyDerivation: {
                    ensureEscrowEnrollment,
                    getEscrowEnrollmentState,
                    getEscrowRecoveryStatus,
                },
                config: { signDidAuthVp },
            });
            await coordinator.initialize();
            await vi.waitFor(() =>
                expect(ensureEscrowEnrollment).toHaveBeenCalledWith({
                    token: 'mock-token',
                    providerType: 'firebase',
                    privateKey: 'reconstructed-private-key',
                    signDidAuthVp,
                    options: { recoveryEmail: 'test@example.com', recoveryLanguage: undefined },
                })
            );
            expect(coordinator.getState().status).toBe('ready');
            await vi.waitFor(() => expect(getEscrowRecoveryStatus).toHaveBeenCalled());
            expect(getEscrowEnrollmentState).not.toHaveBeenCalled();
        });
        it('requires ready state and forwards automatic recovery controls with owner credentials', async () => {
            const disableEscrowRecovery = vi.fn().mockResolvedValue(undefined);
            const enableEscrowRecovery = vi
                .fn()
                .mockResolvedValue({ enrolled: true, changed: false });
            const getEscrowEnrollmentState = vi.fn().mockResolvedValue('opted-out');
            const signDidAuthVp = vi.fn();
            const { coordinator } = setup({
                keyDerivation: {
                    disableEscrowRecovery,
                    enableEscrowRecovery,
                    getEscrowEnrollmentState,
                },
                config: { signDidAuthVp },
            });
            await expect(coordinator.disableEscrowRecovery()).rejects.toThrow();
            await expect(coordinator.enableEscrowRecovery()).rejects.toThrow();
            await expect(coordinator.getEscrowEnrollmentState()).rejects.toThrow();
            expect(disableEscrowRecovery).not.toHaveBeenCalled();
            await coordinator.initialize();
            await coordinator.disableEscrowRecovery();
            await expect(coordinator.enableEscrowRecovery()).resolves.toEqual({
                enrolled: true,
                changed: false,
            });
            await expect(coordinator.getEscrowEnrollmentState()).resolves.toEqual({
                state: 'opted-out',
            });
            const credentials = { token: 'mock-token', providerType: 'firebase' };
            expect(disableEscrowRecovery).toHaveBeenCalledWith({
                ...credentials,
                privateKey: 'reconstructed-private-key',
                signDidAuthVp,
            });
            expect(enableEscrowRecovery).toHaveBeenCalledWith({
                ...credentials,
                privateKey: 'reconstructed-private-key',
                signDidAuthVp,
                options: { recoveryEmail: 'test@example.com', recoveryLanguage: undefined },
            });
            expect(getEscrowEnrollmentState).toHaveBeenCalledWith(credentials);
            disableEscrowRecovery.mockRejectedValueOnce(
                Object.assign(new Error('Escrow request failed'), { status: 412 })
            );
            await expect(coordinator.disableEscrowRecovery()).rejects.toMatchObject({
                status: 412,
            });
            expect(coordinator.getState().status).toBe('ready');
        });
        it('drains explicit enrollment before forgetting device secrets', async () => {
            let finishEnrollment: (() => void) | undefined;
            const pending = new Promise<void>(resolve => {
                finishEnrollment = resolve;
            });
            let hasDeviceSecrets = false;
            const enableEscrowRecovery = vi.fn(async () => {
                await pending;
                hasDeviceSecrets = true;
                return { enrolled: true as const, changed: false as const };
            });
            const clearLocalKeys = vi.fn(async () => {
                hasDeviceSecrets = false;
            });
            const { coordinator } = setup({
                keyDerivation: { enableEscrowRecovery, clearLocalKeys },
                config: { signDidAuthVp: vi.fn() },
            });
            await coordinator.initialize();
            const enabling = coordinator.enableEscrowRecovery();
            await vi.waitFor(() => expect(enableEscrowRecovery).toHaveBeenCalledOnce());
            const forgetting = coordinator.forgetDevice();
            expect(clearLocalKeys).not.toHaveBeenCalled();
            await expect(coordinator.enableEscrowRecovery()).rejects.toThrow();
            finishEnrollment?.();
            await enabling;
            await forgetting;
            expect(clearLocalKeys).toHaveBeenCalledOnce();
            expect(hasDeviceSecrets).toBe(false);
        });
        it('rejects setEscrowPin and clearEscrowPin outside the ready state', async () => {
            const setEscrowPin = vi.fn().mockResolvedValue(undefined);
            const clearEscrowPin = vi.fn().mockResolvedValue(undefined);
            const { coordinator } = setup({
                keyDerivation: { setEscrowPin, clearEscrowPin },
                config: { signDidAuthVp: vi.fn() },
            });
            await expect(coordinator.setEscrowPin('135790')).rejects.toThrow();
            await expect(coordinator.clearEscrowPin()).rejects.toThrow();
            expect(setEscrowPin).not.toHaveBeenCalled();
            expect(clearEscrowPin).not.toHaveBeenCalled();
        });
        it.each([
            ['set', true, true],
            ['clear', true, true],
            ['set', false, true],
            ['clear', false, true],
            ['set', false, false],
            ['clear', false, false],
            ['set', true, false],
            ['clear', true, false],
        ])(
            'reconciles %s PIN (mutation fails: %s, refresh fails: %s)',
            async (method, mutationFails, refreshFails) => {
                const oldPin = { enabled: true, attemptsRemaining: 7 };
                const freshPin = { enabled: method === 'set', attemptsRemaining: 10 };
                const getEscrowEnrollmentState = vi
                    .fn()
                    .mockResolvedValue({ state: 'enrolled', escrowPin: oldPin });
                const mutationError = new Error('mutation failed');
                const mutation = vi.fn().mockImplementation(async () => {
                    expect(coordinator.getState()).toMatchObject({
                        status: 'ready',
                        escrowPin: undefined,
                    });
                    if (mutationFails) throw mutationError;
                });
                const { coordinator } = setup({
                    keyDerivation: {
                        getEscrowEnrollmentState,
                        setEscrowPin: mutation,
                        clearEscrowPin: mutation,
                    },
                    config: { signDidAuthVp: vi.fn() },
                });
                await coordinator.initialize();
                await vi.waitFor(() =>
                    expect(coordinator.getState()).toMatchObject({ escrowPin: oldPin })
                );
                getEscrowEnrollmentState.mockClear();
                if (refreshFails) getEscrowEnrollmentState.mockRejectedValue(new Error('offline'));
                else
                    getEscrowEnrollmentState.mockResolvedValue({
                        state: 'enrolled',
                        escrowPin: freshPin,
                    });
                const operation =
                    method === 'set'
                        ? coordinator.setEscrowPin('135790')
                        : coordinator.clearEscrowPin();
                expect(coordinator.getState()).toMatchObject({ escrowPin: undefined });
                if (mutationFails) await expect(operation).rejects.toBe(mutationError);
                else await operation;
                expect(getEscrowEnrollmentState).toHaveBeenCalledTimes(1);
                expect(coordinator.getState()).toMatchObject({
                    escrowPin: refreshFails ? undefined : freshPin,
                });
            }
        );

        it('delegates setEscrowPin to the strategy and drains it before logout proceeds', async () => {
            let finishSetPin!: () => void;
            const setEscrowPin = vi.fn().mockImplementation(
                () =>
                    new Promise<void>(resolve => {
                        finishSetPin = resolve;
                    })
            );
            const signDidAuthVp = vi.fn();
            const { coordinator, authProvider } = setup({
                keyDerivation: { setEscrowPin },
                config: { signDidAuthVp },
            });
            await coordinator.initialize();
            expect(coordinator.getState().status).toBe('ready');

            const setting = coordinator.setEscrowPin('135790');
            await vi.waitFor(() => expect(setEscrowPin).toHaveBeenCalledTimes(1));
            expect(setEscrowPin).toHaveBeenCalledWith({
                token: 'mock-token',
                providerType: 'firebase',
                privateKey: 'reconstructed-private-key',
                signDidAuthVp,
                pin: '135790',
                options: { recoveryEmail: 'test@example.com', recoveryLanguage: undefined },
            });

            const loggingOut = coordinator.logout();
            expect(authProvider.signOut).not.toHaveBeenCalled();

            finishSetPin();
            await setting;
            await loggingOut;

            expect(authProvider.signOut).toHaveBeenCalledTimes(1);
            expect(coordinator.getState()).toEqual({ status: 'idle' });
        });
        it('delegates recover({ method: "escrow-pin" }) and rethrows EscrowPinMismatchError intact', async () => {
            const mismatchError = new EscrowPinMismatchError(4);
            const executeRecovery = vi.fn().mockRejectedValue(mismatchError);
            const { coordinator } = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    executeRecovery,
                },
            });
            await coordinator.initialize();
            expect(coordinator.getState().status).toBe('needs_recovery');

            const input = { method: 'escrow-pin' as const, pin: '135790' };
            let thrown: unknown;

            try {
                await coordinator.recover(input);
            } catch (e) {
                thrown = e;
            }

            expect(thrown).toBe(mismatchError);
            expect(thrown).toBeInstanceOf(EscrowPinMismatchError);
            expect((thrown as EscrowPinMismatchError).attemptsRemaining).toBe(4);
            expect(coordinator.getState().status).toBe('needs_recovery');
            expect(executeRecovery).toHaveBeenCalledWith({
                token: 'mock-token',
                providerType: 'firebase',
                // The DID independently known from needs_recovery fills in for
                // PIN release, which has no persisted hold of its own to carry it.
                input: { ...input, expectedDid: 'did:key:z123' },
                didFromPrivateKey: expect.any(Function),
                options: { recoveryEmail: mockUser.email, recoveryLanguage: undefined },
            });
        });
        it('exposes escrowPin on the ready state via refreshEscrow', async () => {
            const escrowPinStatus = { enabled: true, attemptsRemaining: 7, salt: 'c2FsdA==' };
            const getEscrowEnrollmentState = vi
                .fn()
                .mockResolvedValue({ state: 'enrolled', escrowPin: escrowPinStatus });
            const { coordinator } = setup({
                keyDerivation: { getEscrowEnrollmentState },
            });
            await coordinator.initialize();
            expect(coordinator.getState().status).toBe('ready');

            await vi.waitFor(() =>
                expect(coordinator.getState()).toMatchObject({
                    escrowPin: escrowPinStatus,
                    escrowEnrollment: 'enrolled',
                })
            );
            expect(getEscrowEnrollmentState).toHaveBeenCalledWith({
                token: 'mock-token',
                providerType: 'firebase',
            });
        });
        it('normalizes a legacy string enrollment state into an EscrowEnrollmentState object', async () => {
            const getEscrowEnrollmentState = vi.fn().mockResolvedValue('enrolled');
            const { coordinator } = setup({
                keyDerivation: { getEscrowEnrollmentState },
            });
            await coordinator.initialize();
            expect(coordinator.getState().status).toBe('ready');

            await expect(coordinator.getEscrowEnrollmentState()).resolves.toEqual({
                state: 'enrolled',
            });
        });
        it('awaits enrollment repair before publishing enrollment status', async () => {
            let finish!: () => void;
            const ensureEscrowEnrollment = vi.fn().mockImplementation(
                () =>
                    new Promise<void>(resolve => {
                        finish = resolve;
                    })
            );
            const getEscrowEnrollmentState = vi.fn().mockResolvedValue({ state: 'enrolled' });
            const { coordinator } = setup({
                keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState },
                config: { signDidAuthVp: vi.fn() },
            });
            await coordinator.initialize();
            await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalled());
            expect(getEscrowEnrollmentState).not.toHaveBeenCalled();
            finish();
            await vi.waitFor(() =>
                expect(coordinator.getState()).toMatchObject({ escrowEnrollment: 'enrolled' })
            );
        });

        describe('automatic PIN clear prompt', () => {
            const run = async (result: unknown) => {
                const ensureEscrowEnrollment = vi.fn().mockResolvedValue(result);
                const getEscrowEnrollmentState = vi.fn().mockResolvedValue({
                    state: 'enrolled',
                    escrowPin: { state: 'none', enabled: false, attemptsRemaining: 0 },
                });
                const clearEscrowPin = vi.fn().mockResolvedValue(undefined);
                const { coordinator } = setup({
                    keyDerivation: {
                        ensureEscrowEnrollment,
                        getEscrowEnrollmentState,
                        clearEscrowPin,
                    },
                    config: { signDidAuthVp: vi.fn() },
                });
                await coordinator.initialize();
                await vi.waitFor(() =>
                    expect(coordinator.getState()).toMatchObject({ escrowEnrollment: 'enrolled' })
                );
                return coordinator;
            };
            it('flags an automatic clear until the prompt is acknowledged once', async () => {
                const coordinator = await run({
                    enrolled: true,
                    changed: true,
                    shareVersion: 3,
                    pinCleared: 'automatic',
                });
                // Survives the enrollment publish that follows the repair.
                expect(coordinator.getState()).toMatchObject({
                    status: 'ready',
                    escrowEnrollment: 'enrolled',
                    escrowPinAutoCleared: true,
                });
                coordinator.acknowledgeEscrowPinAutoClear();
                expect(coordinator.getState()).not.toHaveProperty('escrowPinAutoCleared', true);
            });
            it('does not flag a repair that did not clear the PIN automatically', async () => {
                const coordinator = await run({ enrolled: true, changed: true, shareVersion: 3 });
                expect(coordinator.getState()).not.toHaveProperty('escrowPinAutoCleared', true);
            });
            it('does not flag an explicit user PIN clear', async () => {
                const coordinator = await run({ enrolled: true, changed: false });
                await coordinator.clearEscrowPin();
                expect(coordinator.getState()).not.toHaveProperty('escrowPinAutoCleared', true);
            });
        });

        it('publishes pin-reset-required for a prompt until the user sets a new PIN', async () => {
            const ensureEscrowEnrollment = vi
                .fn()
                .mockResolvedValue({ enrolled: false, reason: 'pin-reset-required' });
            const getEscrowEnrollmentState = vi.fn().mockResolvedValue({
                state: 'not-enrolled',
                escrowPin: { state: 'none', enabled: false, attemptsRemaining: 0 },
            });
            const setEscrowPin = vi.fn().mockResolvedValue(undefined);
            const { coordinator } = setup({
                keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState, setEscrowPin },
                config: { signDidAuthVp: vi.fn() },
            });
            await coordinator.initialize();
            await vi.waitFor(() =>
                expect(coordinator.getState()).toMatchObject({
                    escrowEnrollment: 'not-enrolled',
                    escrowPinResetRequired: true,
                })
            );
            expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1);
            ensureEscrowEnrollment.mockResolvedValue({ enrolled: true, changed: false });
            getEscrowEnrollmentState.mockResolvedValue({
                state: 'enrolled',
                escrowPin: { state: 'enabled', enabled: true, attemptsRemaining: 5 },
            });
            await coordinator.setEscrowPin('135790');
            expect(setEscrowPin).toHaveBeenCalledTimes(1);
            expect(coordinator.getState()).not.toHaveProperty('escrowPinResetRequired', true);
        });

        describe('no contact email (no-contact)', () => {
            const run = async (email?: string, recoveryContactEmail?: string) => {
                const ensureEscrowEnrollment = vi
                    .fn()
                    .mockResolvedValue({ enrolled: false, reason: 'no-contact' });
                const getEscrowEnrollmentState = vi.fn().mockResolvedValue({
                    state: 'not-enrolled',
                    escrowPin: { state: 'none', enabled: false, attemptsRemaining: 0 },
                });
                const user = { ...mockUser, email, recoveryContactEmail };
                const { coordinator } = setup({
                    authProvider: { getCurrentUser: vi.fn().mockResolvedValue(user) },
                    keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState },
                    config: { signDidAuthVp: vi.fn() },
                });
                await coordinator.initialize();
                await vi.waitFor(() =>
                    expect(coordinator.getState()).toMatchObject({
                        escrowEnrollment: 'not-enrolled',
                    })
                );
                const refresh = () =>
                    (
                        coordinator as unknown as { refreshEscrow: (s: unknown) => Promise<void> }
                    ).refreshEscrow(coordinator.getState());
                return { coordinator, ensureEscrowEnrollment, getEscrowEnrollmentState, refresh };
            };

            it('asks once, then stops retrying enrollment for an account with no email', async () => {
                const { coordinator, ensureEscrowEnrollment, getEscrowEnrollmentState, refresh } =
                    await run(undefined);
                expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1);
                await refresh();
                await refresh();
                expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1);
                // The enrollment state is still published, with no error and no PIN prompt.
                expect(getEscrowEnrollmentState).toHaveBeenCalledTimes(3);
                expect(coordinator.getState()).toMatchObject({ escrowEnrollment: 'not-enrolled' });
                expect(coordinator.getState()).not.toHaveProperty('escrowPinResetRequired', true);
            });

            it('keeps asking on a bounded schedule until a late contact arrives', async () => {
                vi.useFakeTimers({ shouldAdvanceTime: true });
                try {
                    const ensureEscrowEnrollment = vi
                        .fn()
                        .mockResolvedValue({ enrolled: false, reason: 'no-contact' });
                    const getEscrowEnrollmentState = vi.fn().mockResolvedValue({
                        state: 'not-enrolled',
                        escrowPin: { state: 'none', enabled: false, attemptsRemaining: 0 },
                    });
                    const late = { ...mockUser, email: undefined };
                    const getCurrentUser = vi.fn().mockResolvedValue(late);
                    const { coordinator } = setup({
                        authProvider: { getCurrentUser },
                        keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState },
                        config: { signDidAuthVp: vi.fn() },
                    });
                    await coordinator.initialize();
                    await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1));
                    // First retry: still no claim.
                    await vi.advanceTimersByTimeAsync(RECOVERY_CONTACT_RETRY_DELAYS_MS[0]);
                    expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1);
                    // The claim arrives before the second retry.
                    getCurrentUser.mockResolvedValue({
                        ...late,
                        recoveryContactEmail: 'student@school.example',
                    });
                    await vi.advanceTimersByTimeAsync(RECOVERY_CONTACT_RETRY_DELAYS_MS[1]);
                    await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(2));
                    expect(ensureEscrowEnrollment).toHaveBeenLastCalledWith(
                        expect.objectContaining({
                            options: expect.objectContaining({
                                recoveryEmail: 'student@school.example',
                            }),
                        })
                    );
                    // The schedule ends once the contact was adopted.
                    await vi.advanceTimersByTimeAsync(RECOVERY_CONTACT_RETRY_DELAYS_MS[2] * 2);
                    expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(2);
                } finally {
                    vi.useRealTimers();
                }
            });

            it('adopts the contact a retry read, even if a later read misses it', async () => {
                vi.useFakeTimers({ shouldAdvanceTime: true });
                try {
                    const ensureEscrowEnrollment = vi
                        .fn()
                        .mockResolvedValue({ enrolled: false, reason: 'no-contact' });
                    const getEscrowEnrollmentState = vi.fn().mockResolvedValue({
                        state: 'not-enrolled',
                        escrowPin: { state: 'none', enabled: false, attemptsRemaining: 0 },
                    });
                    const late = { ...mockUser, email: undefined };
                    const getCurrentUser = vi.fn().mockResolvedValue(late);
                    const { coordinator } = setup({
                        authProvider: { getCurrentUser },
                        keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState },
                        config: { signDidAuthVp: vi.fn() },
                    });
                    await coordinator.initialize();
                    await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1));
                    // The retry sees the contact once; every later read times out.
                    getCurrentUser
                        .mockResolvedValueOnce({
                            ...late,
                            recoveryContactEmail: 'student@school.example',
                        })
                        .mockResolvedValue({ ...late, recoveryClaimsUnread: true });
                    await vi.advanceTimersByTimeAsync(RECOVERY_CONTACT_RETRY_DELAYS_MS[0]);
                    await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(2));
                    expect(ensureEscrowEnrollment).toHaveBeenLastCalledWith(
                        expect.objectContaining({
                            options: expect.objectContaining({
                                recoveryEmail: 'student@school.example',
                            }),
                        })
                    );
                } finally {
                    vi.useRealTimers();
                }
            });

            it('picks up a shared-contact warning that a timed-out read missed on an enrolled account', async () => {
                vi.useFakeTimers({ shouldAdvanceTime: true });
                try {
                    const ensureEscrowEnrollment = vi.fn().mockResolvedValue({ enrolled: true });
                    const getEscrowEnrollmentState = vi.fn().mockResolvedValue({
                        state: 'enrolled',
                        escrowPin: { state: 'enabled', enabled: true, attemptsRemaining: 5 },
                    });
                    const user = { ...mockUser, email: 'student@school.example' };
                    const getCurrentUser = vi
                        .fn()
                        .mockResolvedValue({ ...user, recoveryClaimsUnread: true });
                    const { coordinator } = setup({
                        authProvider: { getCurrentUser },
                        keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState },
                        config: { signDidAuthVp: vi.fn() },
                    });
                    await coordinator.initialize();
                    await vi.waitFor(() =>
                        expect(coordinator.getState()).toMatchObject({
                            escrowEnrollment: 'enrolled',
                        })
                    );
                    getCurrentUser.mockResolvedValue({ ...user, recoveryContactShared: true });
                    await vi.advanceTimersByTimeAsync(RECOVERY_CONTACT_RETRY_DELAYS_MS[0]);
                    await vi.waitFor(() =>
                        expect(coordinator.getState()).toMatchObject({
                            authUser: expect.objectContaining({ recoveryContactShared: true }),
                        })
                    );
                } finally {
                    vi.useRealTimers();
                }
            });

            it('stops after the last retry when no contact ever arrives', async () => {
                vi.useFakeTimers({ shouldAdvanceTime: true });
                try {
                    const { ensureEscrowEnrollment, coordinator } = await run(undefined);
                    const total = RECOVERY_CONTACT_RETRY_DELAYS_MS.reduce((a, b) => a + b, 0);
                    await vi.advanceTimersByTimeAsync(total * 2);
                    expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1);
                    expect(coordinator.getState()).toMatchObject({
                        escrowEnrollment: 'not-enrolled',
                    });
                } finally {
                    vi.useRealTimers();
                }
            });

            it('keeps asking while the account has an email', async () => {
                const { ensureEscrowEnrollment, refresh } = await run('student@example.com');
                await refresh();
                expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(2);
            });

            it('seals to the escrow-only recovery contact when there is no sign-in email', async () => {
                const { ensureEscrowEnrollment, refresh } = await run(
                    undefined,
                    'student@school.example'
                );
                expect(ensureEscrowEnrollment).toHaveBeenCalledWith(
                    expect.objectContaining({
                        options: expect.objectContaining({
                            recoveryEmail: 'student@school.example',
                        }),
                    })
                );
                await refresh();
                expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(2);
            });

            it('prefers the sign-in email over the recovery contact', async () => {
                const { ensureEscrowEnrollment } = await run(
                    'student@example.com',
                    'student@school.example'
                );
                expect(ensureEscrowEnrollment).toHaveBeenCalledWith(
                    expect.objectContaining({
                        options: expect.objectContaining({ recoveryEmail: 'student@example.com' }),
                    })
                );
            });
        });

        describe('staged rollout gate (isEscrowEnrollmentAllowed)', () => {
            describe('post-recovery repair after reload (no in-memory marker)', () => {
                const run = async (enrollmentState: unknown) => {
                    const ensureEscrowEnrollment = vi
                        .fn()
                        .mockResolvedValue({ enrolled: true, changed: true, shareVersion: 3 });
                    const getEscrowEnrollmentState = vi.fn().mockResolvedValue(enrollmentState);
                    const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(false);
                    const { coordinator } = setup({
                        keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState },
                        config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                    });
                    await coordinator.initialize();
                    await vi.waitFor(() => expect(getEscrowEnrollmentState).toHaveBeenCalled());
                    await vi.waitFor(() => expect(isEscrowEnrollmentAllowed).toHaveBeenCalled());
                    return ensureEscrowEnrollment;
                };
                it('requests a prior-enrollment repair for a leftover pending escrow method outside rollout', async () => {
                    const ensureEscrowEnrollment = await run({
                        state: 'not-enrolled',
                        escrowPin: { state: 'none', enabled: false, attemptsRemaining: 0 },
                        priorEscrowMethod: true,
                    });
                    await vi.waitFor(() =>
                        expect(ensureEscrowEnrollment).toHaveBeenCalledWith(
                            expect.objectContaining({
                                options: expect.objectContaining({
                                    requirePriorEnrollment: true,
                                }),
                            })
                        )
                    );
                });
                it('keeps a never-enrolled account gated outside rollout', async () => {
                    const ensureEscrowEnrollment = await run({ state: 'not-enrolled' });
                    await new Promise(resolve => setTimeout(resolve, 25));
                    expect(ensureEscrowEnrollment).not.toHaveBeenCalled();
                });
                it('never asks to repair an opted-out account', async () => {
                    const ensureEscrowEnrollment = vi.fn();
                    const getEscrowEnrollmentState = vi
                        .fn()
                        .mockResolvedValue({ state: 'opted-out', priorEscrowMethod: true });
                    const { coordinator } = setup({
                        keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState },
                        config: {
                            signDidAuthVp: vi.fn(),
                            isEscrowEnrollmentAllowed: vi.fn().mockResolvedValue(false),
                        },
                    });
                    await coordinator.initialize();
                    await vi.waitFor(() => expect(getEscrowEnrollmentState).toHaveBeenCalled());
                    await new Promise(resolve => setTimeout(resolve, 25));
                    for (const [params] of ensureEscrowEnrollment.mock.calls)
                        expect(params.options?.requirePriorEnrollment).toBeUndefined();
                });
            });
            it('supersedes a failed recovery clear-PIN repair when a new PIN is set', async () => {
                const ensureEscrowEnrollment = vi
                    .fn()
                    .mockRejectedValue(new Error('Temporary outage'));
                const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(false);
                const { coordinator, keyDerivation } = setup({
                    keyDerivation: {
                        hasLocalKey: vi.fn().mockResolvedValue(false),
                        hasPendingIdentityRecovery: vi.fn().mockReturnValue(true),
                        completeIdentityRecovery: vi.fn().mockResolvedValue({
                            privateKey: 'recovered-pk',
                            did: 'did:key:z123',
                            escrowRecovery: true,
                        }),
                        ensureEscrowEnrollment,
                        setEscrowPin: vi.fn().mockResolvedValue(undefined),
                    },
                    config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                });
                await coordinator.initialize();
                coordinator.finishIdentityRecovery();
                await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1));
                await coordinator.setEscrowPin('135790');
                vi.mocked(keyDerivation.hasPendingIdentityRecovery!).mockReturnValue(false);
                vi.mocked(keyDerivation.hasLocalKey).mockResolvedValue(true);
                await coordinator.initialize();
                await vi.waitFor(() => expect(isEscrowEnrollmentAllowed).toHaveBeenCalled());
                expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1);
            });
            it.each(['initialize', 'escrow'] as const)(
                'skips the clear-PIN repair when recovery already enrolled via %s',
                async path => {
                    const ensureEscrowEnrollment = vi
                        .fn()
                        .mockResolvedValue({ enrolled: true, changed: false });
                    const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(false);
                    const { coordinator, keyDerivation } = setup({
                        keyDerivation: {
                            hasLocalKey: vi.fn().mockResolvedValue(false),
                            hasPendingIdentityRecovery: vi
                                .fn()
                                .mockReturnValue(path === 'initialize'),
                            completeIdentityRecovery: vi.fn().mockResolvedValue({
                                privateKey: 'recovered-pk',
                                did: 'did:key:z123',
                                escrowEnrolled: true,
                            }),
                            ensureEscrowEnrollment,
                            getEscrowEnrollmentState: vi.fn().mockResolvedValue({
                                state: 'enrolled',
                                escrowPin: { enabled: false },
                            }),
                        },
                        config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                    });
                    await coordinator.initialize();
                    if (path === 'initialize') coordinator.finishIdentityRecovery();
                    else {
                        vi.mocked(keyDerivation.hasPendingIdentityRecovery!).mockReturnValue(true);
                        await coordinator.recover({
                            method: 'escrow',
                            holdId: 'hold',
                            resumeToken: 'resume',
                            clientEphemeralPrivateKey: 'key',
                        });
                    }
                    await vi.waitFor(() =>
                        expect(coordinator.getState()).toMatchObject({
                            escrowEnrollment: 'enrolled',
                        })
                    );
                    for (const [params] of ensureEscrowEnrollment.mock.calls) {
                        expect(params.options).not.toHaveProperty('clearPin');
                    }
                }
            );
            it.each([
                ['outside rollout, previously enrolled', false, { enrolled: true, changed: true }],
                [
                    'outside rollout, never enrolled',
                    false,
                    { enrolled: false, reason: 'not-enrolled' },
                ],
                ['inside rollout', true, { enrolled: true, changed: true }],
            ] as const)(
                'repairs non-escrow identity recovery only as allowed (%s)',
                async (_, allowed, result) => {
                    const ensureEscrowEnrollment = vi.fn().mockResolvedValue(result);
                    const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(allowed);
                    const { coordinator, keyDerivation } = setup({
                        keyDerivation: {
                            hasLocalKey: vi.fn().mockResolvedValue(false),
                            hasPendingIdentityRecovery: vi.fn().mockReturnValue(true),
                            completeIdentityRecovery: vi.fn().mockResolvedValue({
                                privateKey: 'recovered-pk',
                                did: 'did:key:z123',
                                escrowEnrolled: false,
                                escrowRecovery: false,
                            }),
                            ensureEscrowEnrollment,
                            getEscrowEnrollmentState: vi
                                .fn()
                                .mockResolvedValue({ state: 'not-enrolled' }),
                        },
                        config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                    });
                    await coordinator.initialize();
                    coordinator.finishIdentityRecovery();
                    await vi.waitFor(() =>
                        expect(coordinator.getState()).toMatchObject({
                            escrowEnrollment: 'not-enrolled',
                        })
                    );
                    expect(isEscrowEnrollmentAllowed).toHaveBeenCalled();
                    expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1);
                    const [[params]] = ensureEscrowEnrollment.mock.calls;
                    expect(params.options).toMatchObject({ clearPin: true });
                    // Outside rollout only a verified prior enrollment may be repaired.
                    expect(params.options.requirePriorEnrollment).toBe(allowed ? undefined : true);
                    // The scoped intent is consumed either way; later refreshes are plain gated.
                    vi.mocked(keyDerivation.hasPendingIdentityRecovery!).mockReturnValue(false);
                    vi.mocked(keyDerivation.hasLocalKey).mockResolvedValue(true);
                    isEscrowEnrollmentAllowed.mockResolvedValue(false);
                    isEscrowEnrollmentAllowed.mockClear();
                    await coordinator.initialize();
                    await vi.waitFor(() => expect(isEscrowEnrollmentAllowed).toHaveBeenCalled());
                    expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1);
                }
            );
            it('retries failed clear-PIN recovery repair on the next refresh', async () => {
                const ensureEscrowEnrollment = vi
                    .fn()
                    .mockRejectedValueOnce(new Error('Temporary enrollment outage'))
                    .mockResolvedValue({ enrolled: true, changed: true });
                const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(false);
                const { coordinator, keyDerivation } = setup({
                    keyDerivation: {
                        hasLocalKey: vi.fn().mockResolvedValue(false),
                        hasPendingIdentityRecovery: vi.fn().mockReturnValue(true),
                        completeIdentityRecovery: vi.fn().mockResolvedValue({
                            privateKey: 'recovered-pk',
                            did: 'did:key:z123',
                            escrowRecovery: true,
                        }),
                        ensureEscrowEnrollment,
                    },
                    config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                });
                await coordinator.initialize();
                coordinator.finishIdentityRecovery();
                await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1));
                vi.mocked(keyDerivation.hasPendingIdentityRecovery!).mockReturnValue(false);
                vi.mocked(keyDerivation.hasLocalKey).mockResolvedValue(true);
                await coordinator.initialize();
                await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(2));
                for (const [params] of ensureEscrowEnrollment.mock.calls) {
                    expect(params.options).toMatchObject({ clearPin: true });
                }
                expect(isEscrowEnrollmentAllowed).not.toHaveBeenCalled();
                await coordinator.initialize();
                await vi.waitFor(() => expect(isEscrowEnrollmentAllowed).toHaveBeenCalled());
                expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(2);
            });
            it.each(['initialize', 'escrow', 'escrow-pin'] as const)(
                'repairs a recovered account outside rollout via %s, then consumes the exemption',
                async path => {
                    const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(false);
                    const getEscrowEnrollmentState = vi
                        .fn()
                        .mockResolvedValue({ state: 'not-enrolled' });
                    const ensureEscrowEnrollment = vi.fn().mockImplementation(async () => {
                        getEscrowEnrollmentState.mockResolvedValue({
                            state: 'enrolled',
                            escrowPin: { enabled: false },
                        });
                        return { enrolled: true, changed: true };
                    });
                    const { coordinator, keyDerivation, stateChanges } = setup({
                        keyDerivation: {
                            hasLocalKey: vi.fn().mockResolvedValue(false),
                            hasPendingIdentityRecovery: vi
                                .fn()
                                .mockReturnValue(path === 'initialize'),
                            completeIdentityRecovery: vi.fn().mockResolvedValue({
                                privateKey: 'recovered-pk',
                                did: 'did:key:z123',
                                escrowRecovery: true,
                            }),
                            ensureEscrowEnrollment,
                            getEscrowEnrollmentState,
                        },
                        config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                    });
                    await coordinator.initialize();
                    if (path === 'initialize') coordinator.finishIdentityRecovery();
                    else {
                        vi.mocked(keyDerivation.hasPendingIdentityRecovery!).mockReturnValue(true);
                        await coordinator.recover(
                            path === 'escrow-pin'
                                ? { method: 'escrow-pin', pin: '135790' }
                                : {
                                      method: 'escrow',
                                      holdId: 'hold',
                                      resumeToken: 'resume',
                                      clientEphemeralPrivateKey: 'key',
                                  }
                        );
                    }
                    expect(stateChanges).toContainEqual(
                        expect.objectContaining({ status: 'ready', did: 'did:key:z123' })
                    );
                    await vi.waitFor(() =>
                        expect(coordinator.getState()).toMatchObject({
                            escrowEnrollment: 'enrolled',
                        })
                    );
                    expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1);
                    expect(ensureEscrowEnrollment).toHaveBeenCalledWith(
                        expect.objectContaining({
                            options: expect.objectContaining({ clearPin: true }),
                        })
                    );
                    expect(isEscrowEnrollmentAllowed).not.toHaveBeenCalled();

                    getEscrowEnrollmentState.mockResolvedValue({ state: 'not-enrolled' });
                    vi.mocked(keyDerivation.hasPendingIdentityRecovery!).mockReturnValue(false);
                    vi.mocked(keyDerivation.hasLocalKey).mockResolvedValue(true);
                    await coordinator.initialize();
                    await vi.waitFor(() =>
                        expect(isEscrowEnrollmentAllowed).toHaveBeenCalledWith('did:key:z123')
                    );
                    expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1);
                }
            );
            it('does not clear a PIN the strategy kept after a PIN recovery', async () => {
                const getEscrowEnrollmentState = vi.fn().mockResolvedValue({
                    state: 'enrolled',
                    escrowPin: { enabled: true, attemptsRemaining: 10 },
                });
                const ensureEscrowEnrollment = vi
                    .fn()
                    .mockResolvedValue({ enrolled: true, changed: false });
                const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(true);
                const { coordinator } = setup({
                    keyDerivation: {
                        hasLocalKey: vi.fn().mockResolvedValue(false),
                        executeRecovery: vi.fn().mockResolvedValue({
                            privateKey: 'recovered-pk',
                            did: 'did:key:z123',
                            escrowEnrolled: true,
                            escrowRecovery: true,
                        }),
                        ensureEscrowEnrollment,
                        getEscrowEnrollmentState,
                    },
                    config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                });
                await coordinator.initialize();
                await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                await vi.waitFor(() =>
                    expect(coordinator.getState()).toMatchObject({
                        status: 'ready',
                        escrowEnrollment: 'enrolled',
                        escrowPin: { enabled: true },
                    })
                );
                // No scoped clear-PIN repair: direct re-enrollment kept the PIN.
                for (const [params] of ensureEscrowEnrollment.mock.calls) {
                    expect(params.options?.clearPin).toBeUndefined();
                }
            });
            it('calls ensureEscrowEnrollment with the DID when the gate allows it (no status prefetch available)', async () => {
                const ensureEscrowEnrollment = vi
                    .fn()
                    .mockResolvedValue({ enrolled: true, changed: true, shareVersion: 2 });
                const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(true);
                const { coordinator } = setup({
                    keyDerivation: { ensureEscrowEnrollment },
                    config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                });
                await coordinator.initialize();
                await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1));
                expect(isEscrowEnrollmentAllowed).toHaveBeenCalledWith('did:key:z123');
            });

            it('skips ensureEscrowEnrollment for a user outside the rollout, without prompting (no status prefetch available)', async () => {
                const ensureEscrowEnrollment = vi.fn().mockResolvedValue({ enrolled: true });
                const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(false);
                const { coordinator } = setup({
                    keyDerivation: { ensureEscrowEnrollment },
                    config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                });
                await coordinator.initialize();
                await vi.waitFor(() => expect(isEscrowEnrollmentAllowed).toHaveBeenCalledTimes(1));
                expect(ensureEscrowEnrollment).not.toHaveBeenCalled();
                expect(coordinator.getState().status).toBe('ready');
            });

            it('calls ensureEscrowEnrollment for a not-enrolled user inside the rollout (status prefetched)', async () => {
                const ensureEscrowEnrollment = vi
                    .fn()
                    .mockResolvedValue({ enrolled: true, changed: true, shareVersion: 1 });
                const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(true);
                const getEscrowEnrollmentState = vi
                    .fn()
                    .mockResolvedValue({ state: 'not-enrolled' });
                const { coordinator } = setup({
                    keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState },
                    config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                });
                await coordinator.initialize();
                await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1));
                expect(isEscrowEnrollmentAllowed).toHaveBeenCalledWith('did:key:z123');
            });

            it('skips ensureEscrowEnrollment for a not-enrolled user outside the rollout, publishing the prefetched status without a second round-trip', async () => {
                const ensureEscrowEnrollment = vi.fn().mockResolvedValue({ enrolled: true });
                const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(false);
                const getEscrowEnrollmentState = vi
                    .fn()
                    .mockResolvedValue({ state: 'not-enrolled' });
                const { coordinator } = setup({
                    keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState },
                    config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                });
                await coordinator.initialize();
                await vi.waitFor(() => expect(isEscrowEnrollmentAllowed).toHaveBeenCalledTimes(1));
                expect(ensureEscrowEnrollment).not.toHaveBeenCalled();
                await vi.waitFor(() =>
                    expect(coordinator.getState()).toMatchObject({
                        escrowEnrollment: 'not-enrolled',
                    })
                );
                // Only the ONE prefetch read — the gate's own lookup already proved the status,
                // so refreshEscrow must not fetch it again to publish it.
                expect(getEscrowEnrollmentState).toHaveBeenCalledTimes(1);
            });

            it.each(['enrolled', 'stale'] as const)(
                'always attempts ensureEscrowEnrollment for an already-%s user, bypassing the rollout gate entirely',
                async state => {
                    const ensureEscrowEnrollment = vi
                        .fn()
                        .mockResolvedValue({ enrolled: true, changed: false });
                    const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(false);
                    const getEscrowEnrollmentState = vi.fn().mockResolvedValue({ state });
                    const getEscrowRecoveryStatus = vi.fn().mockResolvedValue(null);
                    const { coordinator } = setup({
                        keyDerivation: {
                            ensureEscrowEnrollment,
                            getEscrowEnrollmentState,
                            getEscrowRecoveryStatus,
                        },
                        config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                    });
                    await coordinator.initialize();

                    // Share-version rotation re-seal and P6.1's stale-blob repair both depend on
                    // this call actually running for an account that already has escrow
                    // material — a lowered (or zero) rollout percent must never block it. The
                    // gate doesn't even need to consult the rollout predicate for this status.
                    await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1));
                    expect(isEscrowEnrollmentAllowed).not.toHaveBeenCalled();

                    // Recovery execution and hold discovery are separate code paths from the
                    // automatic-enrollment gate and keep working regardless of rollout bucket.
                    await coordinator.cancelEscrowRecovery().catch(() => {});
                    expect(getEscrowRecoveryStatus).toHaveBeenCalled();
                }
            );

            it('repairs version-stale enrollment at zero rollout and publishes the repaired state', async () => {
                const ensureEscrowEnrollment = vi.fn().mockResolvedValue({
                    enrolled: true,
                    changed: true,
                    shareVersion: 3,
                });
                // Version mismatches use stale without an enclave-specific staleReason.
                const getEscrowEnrollmentState = vi
                    .fn()
                    .mockResolvedValueOnce({ state: 'stale' })
                    .mockResolvedValue({ state: 'enrolled' });
                const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(false);
                const { coordinator } = setup({
                    keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState },
                    config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                });
                await coordinator.initialize();
                await vi.waitFor(() =>
                    expect(coordinator.getState()).toMatchObject({
                        escrowEnrollment: 'enrolled',
                    })
                );
                expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1);
                expect(isEscrowEnrollmentAllowed).not.toHaveBeenCalled();
            });

            it.each(['opted-out', 'disabled'] as const)(
                'always attempts ensureEscrowEnrollment for a %s user, same as before the rollout gate existed',
                async state => {
                    const ensureEscrowEnrollment = vi
                        .fn()
                        .mockResolvedValue({ enrolled: false, reason: state });
                    const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(false);
                    const getEscrowEnrollmentState = vi.fn().mockResolvedValue({ state });
                    const { coordinator } = setup({
                        keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState },
                        config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                    });
                    await coordinator.initialize();
                    await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1));
                    expect(isEscrowEnrollmentAllowed).not.toHaveBeenCalled();
                }
            );

            it('falls back to the rollout gate when the enrollment-state lookup fails, without logging the userKey', async () => {
                const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
                const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
                const ensureEscrowEnrollment = vi.fn().mockResolvedValue({ enrolled: true });
                const isEscrowEnrollmentAllowed = vi.fn().mockResolvedValue(false);
                const getEscrowEnrollmentState = vi.fn().mockRejectedValue(new Error('offline'));
                const { coordinator } = setup({
                    keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState },
                    config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                });
                await coordinator.initialize();
                await vi.waitFor(() => expect(isEscrowEnrollmentAllowed).toHaveBeenCalledTimes(1));
                expect(ensureEscrowEnrollment).not.toHaveBeenCalled();

                const userKey = 'did:key:z123';
                for (const spy of [...errorSpy.mock.calls, ...warnSpy.mock.calls]) {
                    expect(JSON.stringify(spy)).not.toContain(userKey);
                }
            });

            it('fails closed and does not log the userKey when the gate predicate itself rejects', async () => {
                const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
                const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
                const ensureEscrowEnrollment = vi.fn().mockResolvedValue({ enrolled: true });
                const isEscrowEnrollmentAllowed = vi.fn().mockRejectedValue(new Error('offline'));
                const { coordinator } = setup({
                    keyDerivation: { ensureEscrowEnrollment },
                    config: { signDidAuthVp: vi.fn(), isEscrowEnrollmentAllowed },
                });
                await coordinator.initialize();
                await vi.waitFor(() => expect(isEscrowEnrollmentAllowed).toHaveBeenCalledTimes(1));
                expect(ensureEscrowEnrollment).not.toHaveBeenCalled();

                const userKey = 'did:key:z123';
                for (const spy of [...errorSpy.mock.calls, ...warnSpy.mock.calls]) {
                    expect(JSON.stringify(spy)).not.toContain(userKey);
                }
            });
        });

        it('carries server PIN availability into needs_recovery', async () => {
            const escrowPin = { enabled: true, attemptsRemaining: 8 };
            const { coordinator } = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    fetchServerKeyStatus: vi
                        .fn()
                        .mockResolvedValue({ ...defaultServerStatus, escrowPin }),
                },
            });
            await coordinator.initialize();
            expect(coordinator.getState()).toMatchObject({ status: 'needs_recovery', escrowPin });
        });

        it('rejects PIN recovery before provider sign-in', async () => {
            const { coordinator, keyDerivation } = setup({
                keyDerivation: { startIdentityRecovery: vi.fn() },
            });
            coordinator.beginIdentityRecovery();
            await expect(
                coordinator.recover({ method: 'escrow-pin', pin: '135790' })
            ).rejects.toThrow('PIN recovery requires signing in first.');
            expect(keyDerivation.executeRecovery).not.toHaveBeenCalled();
        });
        describe('PIN sign-in (keep by default)', () => {
            const keptResult = {
                privateKey: 'recovered-pk',
                did: 'did:key:z123',
                escrowEnrolled: true,
                escrowRecovery: true,
                pinSignIn: { mode: 'kept', pinRefreshed: true, newPinRequired: false },
            };

            it('carries pinSignIn and the wrong attempts recorded before this session into ready', async () => {
                let wrongAttempts = 3;
                const fetchServerKeyStatus = vi.fn().mockImplementation(async () => ({
                    ...defaultServerStatus,
                    escrowPin: {
                        state: 'enabled',
                        enabled: true,
                        attemptsRemaining: 10 - wrongAttempts,
                        wrongAttempts,
                    },
                }));
                const executeRecovery = vi
                    .fn()
                    .mockRejectedValueOnce(new EscrowPinMismatchError(6))
                    .mockResolvedValueOnce(keptResult);
                const ensureEscrowEnrollment = vi
                    .fn()
                    .mockResolvedValue({ enrolled: true, changed: false });
                const { coordinator } = setup({
                    keyDerivation: {
                        hasLocalKey: vi.fn().mockResolvedValue(false),
                        fetchServerKeyStatus,
                        executeRecovery,
                        ensureEscrowEnrollment,
                    },
                    config: { signDidAuthVp: vi.fn() },
                });
                await coordinator.initialize();
                await expect(
                    coordinator.recover({ method: 'escrow-pin', pin: '000000' })
                ).rejects.toBeInstanceOf(EscrowPinMismatchError);
                // A later status read includes this session's miss; it must not count.
                wrongAttempts = 4;
                await coordinator.initialize();
                expect(coordinator.getState()).toMatchObject({
                    status: 'needs_recovery',
                    escrowPin: { wrongAttempts: 4 },
                });
                await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                expect(coordinator.getState()).toMatchObject({
                    status: 'ready',
                    did: 'did:key:z123',
                    pinSignIn: { mode: 'kept', pinRefreshed: true, priorWrongAttempts: 3 },
                });
                // A kept PIN needs no clear-PIN repair.
                await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalled());
                for (const [params] of ensureEscrowEnrollment.mock.calls) {
                    expect(params.options?.clearPin).toBeUndefined();
                }

                coordinator.acknowledgePinSignIn();
                expect(coordinator.getState()).toMatchObject({ status: 'ready' });
                expect(
                    (coordinator.getState() as { pinSignIn?: unknown }).pinSignIn
                ).toBeUndefined();
            });

            it('surfaces a failed same-PIN refresh without a clear-PIN repair or a new-PIN prompt', async () => {
                const ensureEscrowEnrollment = vi
                    .fn()
                    .mockResolvedValue({ enrolled: true, changed: false });
                const { coordinator } = setup({
                    keyDerivation: {
                        hasLocalKey: vi.fn().mockResolvedValue(false),
                        executeRecovery: vi.fn().mockResolvedValue({
                            ...keptResult,
                            pinSignIn: {
                                mode: 'kept',
                                pinRefreshed: false,
                                newPinRequired: false,
                                pinRefreshFailed: true,
                            },
                        }),
                        ensureEscrowEnrollment,
                    },
                    config: { signDidAuthVp: vi.fn() },
                });
                await coordinator.initialize();
                await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                expect(coordinator.getState()).toMatchObject({
                    status: 'ready',
                    pinSignIn: {
                        pinRefreshed: false,
                        newPinRequired: false,
                        pinRefreshFailed: true,
                    },
                });
                expect(
                    (coordinator.getState() as { escrowPinChangeRequired?: boolean })
                        .escrowPinChangeRequired
                ).toBeUndefined();
                // The PIN still works: never schedule a clear-PIN repair for it.
                await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalled());
                for (const [params] of ensureEscrowEnrollment.mock.calls) {
                    expect(params.options?.clearPin).toBeUndefined();
                }
            });

            describe("own-typos rule (this flow's own wrong entries)", () => {
                const pinStatus = (wrongAttempts?: number) => ({
                    state: 'enabled',
                    enabled: true,
                    attemptsRemaining: 10 - (wrongAttempts ?? 2),
                    ...(wrongAttempts !== undefined ? { wrongAttempts } : {}),
                });
                const pinInputs = (executeRecovery: ReturnType<typeof vi.fn>) =>
                    executeRecovery.mock.calls.map(([params]) => params.input.pinAttempts);

                it('passes the flow start count and counts only its own mismatches', async () => {
                    let wrongAttempts = 0;
                    const executeRecovery = vi
                        .fn()
                        .mockImplementationOnce(async () => {
                            wrongAttempts++;
                            throw new EscrowPinMismatchError(9);
                        })
                        .mockImplementationOnce(async () => {
                            wrongAttempts++;
                            throw new EscrowPinMismatchError(8);
                        })
                        .mockResolvedValueOnce(keptResult);
                    const { coordinator } = setup({
                        keyDerivation: {
                            hasLocalKey: vi.fn().mockResolvedValue(false),
                            fetchServerKeyStatus: vi.fn().mockImplementation(async () => ({
                                ...defaultServerStatus,
                                escrowPin: pinStatus(wrongAttempts),
                            })),
                            executeRecovery,
                        },
                        config: { signDidAuthVp: vi.fn() },
                    });
                    await coordinator.initialize();
                    for (const pin of ['000001', '000002']) {
                        await expect(
                            coordinator.recover({ method: 'escrow-pin', pin })
                        ).rejects.toBeInstanceOf(EscrowPinMismatchError);
                    }
                    // A later status read (which includes the misses) starts no new flow.
                    await coordinator.initialize();
                    await coordinator.recover({ method: 'escrow-pin', pin: '135790' });

                    expect(pinInputs(executeRecovery)).toEqual([
                        { priorWrongAttempts: 0, ownWrongAttempts: 0 },
                        { priorWrongAttempts: 0, ownWrongAttempts: 1 },
                        { priorWrongAttempts: 0, ownWrongAttempts: 2 },
                    ]);
                    expect(coordinator.getState()).toMatchObject({
                        status: 'ready',
                        pinSignIn: { newPinRequired: false, priorWrongAttempts: 0 },
                    });
                });

                it('does not count errors other than a wrong PIN, and ignores caller-supplied counts', async () => {
                    const executeRecovery = vi
                        .fn()
                        .mockRejectedValueOnce(new Error('network'))
                        .mockResolvedValueOnce(keptResult);
                    const { coordinator } = setup({
                        keyDerivation: {
                            hasLocalKey: vi.fn().mockResolvedValue(false),
                            fetchServerKeyStatus: vi.fn().mockResolvedValue({
                                ...defaultServerStatus,
                                escrowPin: pinStatus(1),
                            }),
                            executeRecovery,
                        },
                        config: { signDidAuthVp: vi.fn() },
                    });
                    await coordinator.initialize();
                    await expect(
                        coordinator.recover({ method: 'escrow-pin', pin: '135790' })
                    ).rejects.toThrow('network');
                    await coordinator.recover({
                        method: 'escrow-pin',
                        pin: '135790',
                        pinAttempts: { priorWrongAttempts: 0, ownWrongAttempts: 1 },
                    });
                    expect(pinInputs(executeRecovery)).toEqual([
                        { priorWrongAttempts: 1, ownWrongAttempts: 0 },
                        { priorWrongAttempts: 1, ownWrongAttempts: 0 },
                    ]);
                });

                it('sends no flow context when the status before the first attempt is unknown', async () => {
                    const executeRecovery = vi.fn().mockResolvedValue(keptResult);
                    const { coordinator } = setup({
                        keyDerivation: {
                            hasLocalKey: vi.fn().mockResolvedValue(false),
                            executeRecovery,
                        },
                    });
                    await coordinator.initialize();
                    await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                    expect(pinInputs(executeRecovery)).toEqual([undefined]);
                });

                it('passes a legacy (unknown) prior count as missing so the strategy blocks the re-set', async () => {
                    const executeRecovery = vi.fn().mockResolvedValue(keptResult);
                    const { coordinator } = setup({
                        keyDerivation: {
                            hasLocalKey: vi.fn().mockResolvedValue(false),
                            fetchServerKeyStatus: vi.fn().mockResolvedValue({
                                ...defaultServerStatus,
                                escrowPin: pinStatus(undefined),
                            }),
                            executeRecovery,
                        },
                    });
                    await coordinator.initialize();
                    await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                    expect(pinInputs(executeRecovery)).toEqual([{ ownWrongAttempts: 0 }]);
                });

                it('starts a new count for a new session (logout)', async () => {
                    const executeRecovery = vi
                        .fn()
                        .mockRejectedValueOnce(new EscrowPinMismatchError(9))
                        .mockResolvedValueOnce(keptResult);
                    let wrongAttempts = 0;
                    const { coordinator } = setup({
                        keyDerivation: {
                            hasLocalKey: vi.fn().mockResolvedValue(false),
                            fetchServerKeyStatus: vi.fn().mockImplementation(async () => ({
                                ...defaultServerStatus,
                                escrowPin: pinStatus(wrongAttempts),
                            })),
                            executeRecovery,
                        },
                    });
                    await coordinator.initialize();
                    await expect(
                        coordinator.recover({ method: 'escrow-pin', pin: '000001' })
                    ).rejects.toBeInstanceOf(EscrowPinMismatchError);
                    wrongAttempts = 1;
                    await coordinator.logout();
                    await coordinator.initialize();
                    await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                    // The earlier miss belongs to another flow: it is a prior wrong entry now.
                    expect(pinInputs(executeRecovery).at(-1)).toEqual({
                        priorWrongAttempts: 1,
                        ownWrongAttempts: 0,
                    });
                });

                it('ends the flow on a sign-in by another method, so old own typos never carry over', async () => {
                    let wrongAttempts = 0;
                    const executeRecovery = vi
                        .fn()
                        .mockImplementationOnce(async () => {
                            wrongAttempts++;
                            throw new EscrowPinMismatchError(9);
                        })
                        // Signed in another way (no pinSignIn in the result).
                        .mockResolvedValueOnce({ ...keptResult, pinSignIn: undefined })
                        .mockResolvedValueOnce(keptResult);
                    const { coordinator } = setup({
                        keyDerivation: {
                            hasLocalKey: vi.fn().mockResolvedValue(false),
                            fetchServerKeyStatus: vi.fn().mockImplementation(async () => ({
                                ...defaultServerStatus,
                                escrowPin: pinStatus(wrongAttempts),
                            })),
                            executeRecovery,
                        },
                        config: { signDidAuthVp: vi.fn() },
                    });
                    await coordinator.initialize();
                    await expect(
                        coordinator.recover({ method: 'escrow-pin', pin: '000001' })
                    ).rejects.toBeInstanceOf(EscrowPinMismatchError);
                    await coordinator.recover({ method: 'phrase', phrase: 'word' });
                    expect(coordinator.getState().status).toBe('ready');
                    // Back to recovery in the same session (no logout): a new flow.
                    await coordinator.initialize();
                    expect(coordinator.getState().status).toBe('needs_recovery');
                    await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                    expect(pinInputs(executeRecovery).at(-1)).toEqual({
                        priorWrongAttempts: 1,
                        ownWrongAttempts: 0,
                    });
                });

                it('starts a new count when the status shows a new PIN generation (salt)', async () => {
                    let escrowPin: Record<string, unknown> = { ...pinStatus(0), salt: 'salt-a' };
                    const executeRecovery = vi
                        .fn()
                        .mockImplementationOnce(async () => {
                            escrowPin = { ...pinStatus(1), salt: 'salt-a' };
                            throw new EscrowPinMismatchError(9);
                        })
                        .mockResolvedValueOnce(keptResult);
                    const { coordinator } = setup({
                        keyDerivation: {
                            hasLocalKey: vi.fn().mockResolvedValue(false),
                            fetchServerKeyStatus: vi.fn().mockImplementation(async () => ({
                                ...defaultServerStatus,
                                escrowPin,
                            })),
                            executeRecovery,
                        },
                        config: { signDidAuthVp: vi.fn() },
                    });
                    await coordinator.initialize();
                    await expect(
                        coordinator.recover({ method: 'escrow-pin', pin: '000001' })
                    ).rejects.toBeInstanceOf(EscrowPinMismatchError);
                    // Another device set a new PIN, then someone guessed once against it.
                    escrowPin = { ...pinStatus(1), salt: 'salt-b' };
                    await coordinator.initialize();
                    await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                    expect(pinInputs(executeRecovery)).toEqual([
                        { priorWrongAttempts: 0, ownWrongAttempts: 0, pinSalt: 'salt-a' },
                        { priorWrongAttempts: 1, ownWrongAttempts: 0, pinSalt: 'salt-b' },
                    ]);
                });

                it('does not ask for a new PIN for excused own typos when the re-set did not run', async () => {
                    let escrowPin: Record<string, unknown> = pinStatus(0);
                    const getEscrowEnrollmentState = vi
                        .fn()
                        .mockImplementation(async () => ({ state: 'enrolled', escrowPin }));
                    const executeRecovery = vi
                        .fn()
                        .mockImplementationOnce(async () => {
                            escrowPin = { ...pinStatus(1), attemptsRemaining: 9 };
                            throw new EscrowPinMismatchError(9);
                        })
                        .mockImplementationOnce(async () => {
                            escrowPin = { ...pinStatus(1), attemptsRemaining: 8 };
                            return {
                                ...keptResult,
                                pinSignIn: {
                                    mode: 'kept',
                                    pinRefreshed: false,
                                    newPinRequired: false,
                                    pinRefreshFailed: true,
                                },
                            };
                        });
                    const { coordinator } = setup({
                        keyDerivation: {
                            hasLocalKey: vi.fn().mockResolvedValue(false),
                            fetchServerKeyStatus: vi.fn().mockImplementation(async () => ({
                                ...defaultServerStatus,
                                escrowPin,
                            })),
                            executeRecovery,
                            getEscrowEnrollmentState,
                            ensureEscrowEnrollment: vi
                                .fn()
                                .mockResolvedValue({ enrolled: true, changed: false }),
                        },
                        config: { signDidAuthVp: vi.fn() },
                    });
                    await coordinator.initialize();
                    await expect(
                        coordinator.recover({ method: 'escrow-pin', pin: '000001' })
                    ).rejects.toBeInstanceOf(EscrowPinMismatchError);
                    await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                    await vi.waitFor(() =>
                        expect(coordinator.getState()).toMatchObject({
                            status: 'ready',
                            escrowPin: { wrongAttempts: 1 },
                        })
                    );
                    expect(
                        (coordinator.getState() as { escrowPinChangeRequired?: boolean })
                            .escrowPinChangeRequired
                    ).toBeUndefined();
                    // Nor does the settings attention signal count them.
                    expect(
                        (coordinator.getState() as { escrowPinAttention?: boolean })
                            .escrowPinAttention
                    ).toBeUndefined();

                    // A further wrong entry from anywhere else is not excused.
                    escrowPin = { ...pinStatus(2), attemptsRemaining: 7 };
                    await (
                        coordinator as unknown as { refreshEscrow: (s: unknown) => Promise<void> }
                    ).refreshEscrow(coordinator.getState());
                    expect(coordinator.getState()).toMatchObject({
                        status: 'ready',
                        escrowPin: { wrongAttempts: 2 },
                        escrowPinChangeRequired: true,
                        escrowPinAttention: true,
                    });
                    // Dismissing the prompt does not hide the attention signal.
                    coordinator.dismissEscrowPinChange();
                    expect(coordinator.getState()).toMatchObject({ escrowPinAttention: true });
                });
            });

            it('omits priorWrongAttempts when the server cannot say', async () => {
                const { coordinator } = setup({
                    keyDerivation: {
                        hasLocalKey: vi.fn().mockResolvedValue(false),
                        fetchServerKeyStatus: vi.fn().mockResolvedValue({
                            ...defaultServerStatus,
                            escrowPin: { state: 'enabled', enabled: true, attemptsRemaining: 8 },
                        }),
                        executeRecovery: vi.fn().mockResolvedValue(keptResult),
                    },
                });
                await coordinator.initialize();
                await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                const state = coordinator.getState();
                expect(state).toMatchObject({ status: 'ready', pinSignIn: { mode: 'kept' } });
                expect((state as { pinSignIn?: object }).pinSignIn).not.toHaveProperty(
                    'priorWrongAttempts'
                );
            });

            it('does not set pinSignIn for other recovery methods', async () => {
                const { coordinator } = setup({
                    keyDerivation: { hasLocalKey: vi.fn().mockResolvedValue(false) },
                });
                await coordinator.initialize();
                await coordinator.recover({ method: 'phrase', phrase: 'word' });
                expect(coordinator.getState()).toMatchObject({ status: 'ready' });
                expect(
                    (coordinator.getState() as { pinSignIn?: unknown }).pinSignIn
                ).toBeUndefined();
            });

            it('allows a PIN sign-in after the recovery-email code and links the new login', async () => {
                const verifyIdentityRecovery = vi.fn().mockResolvedValue({
                    recoverySessionToken: 'recovery-session-token',
                    recoveryMethods: [{ type: 'escrow', createdAt: new Date() }],
                    primaryDid: 'did:key:z123',
                    escrowPin: {
                        state: 'enabled',
                        enabled: true,
                        attemptsRemaining: 8,
                        wrongAttempts: 2,
                    },
                });
                const executeRecovery = vi
                    .fn()
                    .mockResolvedValue({ privateKey: 'recovered-pk', did: 'did:key:z123' });
                let pending = false;
                const completeIdentityRecovery = vi.fn().mockImplementation(async () => {
                    pending = false;
                    return {
                        ...keptResult,
                        pinSignIn: { mode: 'relinked', pinRefreshed: false, newPinRequired: false },
                    };
                });
                const { coordinator } = setup({
                    keyDerivation: {
                        startIdentityRecovery: vi.fn().mockResolvedValue(undefined),
                        verifyIdentityRecovery,
                        executeRecovery,
                        hasPendingIdentityRecovery: vi.fn(() => pending),
                        completeIdentityRecovery,
                        cancelIdentityRecovery: vi.fn(),
                    },
                });
                coordinator.beginIdentityRecovery();
                await coordinator.sendIdentityRecoveryCode('recovery@example.com');
                await coordinator.verifyIdentityRecoveryCode('123456');
                expect(coordinator.getState()).toMatchObject({
                    phase: 'choose_method',
                    escrowPin: { wrongAttempts: 2 },
                });

                await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                pending = true;
                expect(executeRecovery).toHaveBeenCalledWith(
                    expect.objectContaining({
                        token: '',
                        input: {
                            method: 'escrow-pin',
                            pin: '135790',
                            expectedDid: 'did:key:z123',
                            recoverySessionToken: 'recovery-session-token',
                            pinAttempts: { priorWrongAttempts: 2, ownWrongAttempts: 0 },
                        },
                    })
                );
                expect(coordinator.getState()).toMatchObject({
                    status: 'identity_recovery',
                    phase: 'new_login',
                    recoveredDid: 'did:key:z123',
                    recoverySessionToken: undefined,
                });

                coordinator.continueIdentityRecoveryLogin();
                await coordinator.initialize();
                expect(completeIdentityRecovery).toHaveBeenCalledTimes(1);
                expect(coordinator.getState()).toMatchObject({
                    status: 'identity_recovery_success',
                    pinSignIn: { mode: 'relinked', pinRefreshed: false, priorWrongAttempts: 2 },
                });
                coordinator.finishIdentityRecovery();
                expect(coordinator.getState()).toMatchObject({
                    status: 'ready',
                    pinSignIn: { mode: 'relinked', priorWrongAttempts: 2 },
                });
            });

            it('returns to the email step after a failed lost-login PIN attempt (the code is single-use)', async () => {
                const mismatch = new EscrowPinMismatchError(7);
                const { coordinator } = setup({
                    keyDerivation: {
                        startIdentityRecovery: vi.fn().mockResolvedValue(undefined),
                        verifyIdentityRecovery: vi.fn().mockResolvedValue({
                            recoverySessionToken: 'recovery-session-token',
                            recoveryMethods: [],
                            primaryDid: 'did:key:z123',
                        }),
                        executeRecovery: vi.fn().mockRejectedValue(mismatch),
                    },
                });
                coordinator.beginIdentityRecovery();
                await coordinator.sendIdentityRecoveryCode('recovery@example.com');
                await coordinator.verifyIdentityRecoveryCode('123456');
                await expect(
                    coordinator.recover({ method: 'escrow-pin', pin: '000000' })
                ).rejects.toBe(mismatch);
                expect(coordinator.getState()).toMatchObject({
                    status: 'identity_recovery',
                    phase: 'enter_email',
                    email: 'recovery@example.com',
                    error: mismatch.message,
                });
                expect(
                    (coordinator.getState() as { recoverySessionToken?: string })
                        .recoverySessionToken
                ).toBeUndefined();
            });

            it('secures the account through the strategy and refreshes escrow status', async () => {
                const signDidAuthVp = vi.fn();
                const revokeOtherDevices = vi
                    .fn()
                    .mockResolvedValue({ shareVersion: 5, escrowEnrolled: true, pinKept: true });
                const getEscrowEnrollmentState = vi.fn().mockResolvedValue({
                    state: 'enrolled',
                    escrowPin: { state: 'enabled', enabled: true, attemptsRemaining: 10 },
                });
                const fetchServerKeyStatus = vi
                    .fn()
                    .mockResolvedValueOnce({ ...defaultServerStatus, escrowPin: undefined })
                    .mockResolvedValue({
                        ...defaultServerStatus,
                        sssActivationState: 'provisional',
                    });
                const { coordinator } = setup({
                    keyDerivation: {
                        hasLocalKey: vi.fn().mockResolvedValue(false),
                        executeRecovery: vi.fn().mockResolvedValue(keptResult),
                        revokeOtherDevices,
                        getEscrowEnrollmentState,
                        fetchServerKeyStatus,
                    },
                    config: { signDidAuthVp },
                });
                await coordinator.initialize();
                await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                await vi.waitFor(() => expect(getEscrowEnrollmentState).toHaveBeenCalled());
                getEscrowEnrollmentState.mockClear();

                await expect(coordinator.secureAccount({ pin: '246802' })).resolves.toEqual({
                    shareVersion: 5,
                    escrowEnrolled: true,
                    pinKept: true,
                });
                expect(revokeOtherDevices).toHaveBeenCalledWith({
                    token: 'mock-token',
                    providerType: 'firebase',
                    privateKey: 'recovered-pk',
                    did: 'did:key:z123',
                    signDidAuthVp,
                    pin: '246802',
                    options: { recoveryEmail: mockUser.email, recoveryLanguage: undefined },
                });
                expect(getEscrowEnrollmentState).toHaveBeenCalled();
                const state = coordinator.getState();
                expect(state).toMatchObject({
                    status: 'ready',
                    sssActivationState: 'provisional',
                    escrowEnrollment: 'enrolled',
                });
                expect((state as { pinSignIn?: unknown }).pinSignIn).toBeUndefined();
            });

            describe('PIN with recorded wrong entries', () => {
                const guessedResult = {
                    ...keptResult,
                    pinSignIn: { mode: 'kept' as const, pinRefreshed: false, newPinRequired: true },
                };
                const pinStatus = (wrongAttempts: number) => ({
                    state: 'enabled' as const,
                    enabled: true,
                    attemptsRemaining: 10 - wrongAttempts,
                    wrongAttempts,
                    salt: 'salt',
                });
                const memoryStorage = () => {
                    const items = new Map<string, string>();
                    return {
                        items,
                        getItem: (key: string) => items.get(key) ?? null,
                        setItem: (key: string, value: string) => void items.set(key, value),
                        removeItem: (key: string) => void items.delete(key),
                    };
                };
                const setupGuessed = (pinChangeGuardStorage?: ReturnType<typeof memoryStorage>) => {
                    let wrongAttempts = 1;
                    const setEscrowPin = vi.fn().mockImplementation(async () => {
                        wrongAttempts = 0;
                    });
                    const getEscrowEnrollmentState = vi.fn(async () => ({
                        state: 'enrolled' as const,
                        escrowPin: pinStatus(wrongAttempts),
                    }));
                    // Re-enrolling (with or without a PIN) starts a clean count.
                    const revokeOtherDevices = vi.fn().mockImplementation(async () => {
                        wrongAttempts = 0;
                        return { shareVersion: 5, escrowEnrolled: true, pinKept: false };
                    });
                    const executeRecovery = vi.fn().mockResolvedValue(guessedResult);
                    const harness = setup({
                        keyDerivation: {
                            hasLocalKey: vi.fn().mockResolvedValue(false),
                            executeRecovery,
                            setEscrowPin,
                            getEscrowEnrollmentState,
                            revokeOtherDevices,
                        },
                        config: {
                            signDidAuthVp: vi.fn(),
                            ...(pinChangeGuardStorage ? { pinChangeGuardStorage } : {}),
                        },
                    });
                    return {
                        ...harness,
                        setEscrowPin,
                        getEscrowEnrollmentState,
                        revokeOtherDevices,
                    };
                };

                it('asks for a different PIN, rejects the PIN just used, and accepts a new one', async () => {
                    const { coordinator, setEscrowPin, getEscrowEnrollmentState } = setupGuessed();
                    await coordinator.initialize();
                    await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                    await vi.waitFor(() => expect(getEscrowEnrollmentState).toHaveBeenCalled());
                    expect(coordinator.getState()).toMatchObject({
                        status: 'ready',
                        pinSignIn: { mode: 'kept', pinRefreshed: false, newPinRequired: true },
                        escrowPinChangeRequired: true,
                    });
                    const before = coordinator.getState();

                    await expect(coordinator.setEscrowPin('135790')).rejects.toBeInstanceOf(
                        SameEscrowPinError
                    );
                    expect(setEscrowPin).not.toHaveBeenCalled();
                    expect(coordinator.getState()).toBe(before);

                    await coordinator.setEscrowPin('246802');
                    expect(setEscrowPin).toHaveBeenCalledWith(
                        expect.objectContaining({ pin: '246802' })
                    );
                    const after = coordinator.getState();
                    expect(after).toMatchObject({
                        status: 'ready',
                        pinSignIn: { newPinRequired: false, pinRefreshed: true },
                        escrowPin: { wrongAttempts: 0, attemptsRemaining: 10 },
                    });
                    expect(after).not.toHaveProperty('escrowPinChangeRequired');
                    // Once resolved, the old PIN is no longer remembered.
                    await coordinator.setEscrowPin('135790');
                    expect(setEscrowPin).toHaveBeenCalledTimes(2);
                });

                it('never keeps the PIN just used through "Secure my account"', async () => {
                    const { coordinator, revokeOtherDevices } = setupGuessed();
                    await coordinator.initialize();
                    await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                    await expect(
                        coordinator.secureAccount({ pin: '135790' })
                    ).rejects.toBeInstanceOf(SameEscrowPinError);
                    expect(revokeOtherDevices).not.toHaveBeenCalled();
                    await coordinator.secureAccount({ pin: null });
                    expect(revokeOtherDevices).toHaveBeenCalledTimes(1);
                    expect(coordinator.getState()).not.toHaveProperty('escrowPinChangeRequired');
                });

                it('keeps the reduced budget when dismissed and asks again on the next app start', async () => {
                    const first = setupGuessed();
                    await first.coordinator.initialize();
                    await first.coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                    await vi.waitFor(() =>
                        expect(first.getEscrowEnrollmentState).toHaveBeenCalled()
                    );
                    first.coordinator.acknowledgePinSignIn();
                    const dismissed = first.coordinator.getState();
                    expect(dismissed).toMatchObject({
                        status: 'ready',
                        escrowPin: { wrongAttempts: 1 },
                    });
                    expect(dismissed).not.toHaveProperty('escrowPinChangeRequired');
                    expect((dismissed as { pinSignIn?: unknown }).pinSignIn).toBeUndefined();
                    expect(first.setEscrowPin).not.toHaveBeenCalled();

                    // Next app start: a signed-in device whose PIN still has a recorded miss.
                    const restarted = setup({
                        keyDerivation: {
                            getEscrowEnrollmentState: vi.fn().mockResolvedValue({
                                state: 'enrolled',
                                escrowPin: pinStatus(1),
                            }),
                        },
                        config: { signDidAuthVp: vi.fn() },
                    });
                    await restarted.coordinator.initialize();
                    await vi.waitFor(() =>
                        expect(restarted.coordinator.getState()).toMatchObject({
                            status: 'ready',
                            escrowPinChangeRequired: true,
                        })
                    );
                    restarted.coordinator.dismissEscrowPinChange();
                    expect(restarted.coordinator.getState()).not.toHaveProperty(
                        'escrowPinChangeRequired'
                    );
                });

                it('still refuses the PIN just used after an app restart, without storing the PIN', async () => {
                    const storage = memoryStorage();
                    const first = setupGuessed(storage);
                    await first.coordinator.initialize();
                    await first.coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                    first.coordinator.acknowledgePinSignIn();
                    // Only a keyed tag is kept, never the PIN itself.
                    expect(storage.items.size).toBe(1);
                    const [[key, tag]] = [...storage.items];
                    expect(key).toContain('did:key:z123');
                    expect(tag).toMatch(/^[0-9a-f]{64}$/);
                    expect(tag).not.toContain('135790');

                    // Next app start on this device: same account key, PIN still guessed at.
                    const setEscrowPin = vi.fn().mockResolvedValue(undefined);
                    const revokeOtherDevices = vi.fn();
                    const restarted = setup({
                        keyDerivation: {
                            reconstructKey: vi.fn().mockResolvedValue('recovered-pk'),
                            getEscrowEnrollmentState: vi.fn().mockResolvedValue({
                                state: 'enrolled',
                                escrowPin: pinStatus(1),
                            }),
                            setEscrowPin,
                            revokeOtherDevices,
                        },
                        config: { signDidAuthVp: vi.fn(), pinChangeGuardStorage: storage },
                    });
                    await restarted.coordinator.initialize();
                    await vi.waitFor(() =>
                        expect(restarted.coordinator.getState()).toMatchObject({
                            status: 'ready',
                            escrowPinChangeRequired: true,
                        })
                    );
                    expect(restarted.coordinator.getState()).toMatchObject({
                        privateKey: 'recovered-pk',
                    });
                    await expect(
                        restarted.coordinator.setEscrowPin('135790')
                    ).rejects.toBeInstanceOf(SameEscrowPinError);
                    await expect(
                        restarted.coordinator.secureAccount({ pin: '135790' })
                    ).rejects.toBeInstanceOf(SameEscrowPinError);
                    expect(setEscrowPin).not.toHaveBeenCalled();
                    expect(revokeOtherDevices).not.toHaveBeenCalled();

                    // A different PIN is accepted and the guard is dropped.
                    await restarted.coordinator.setEscrowPin('246802');
                    expect(setEscrowPin).toHaveBeenCalledTimes(1);
                    expect(storage.items.size).toBe(0);
                });

                it('drops the persisted guard once the PIN has a new, untouched budget', async () => {
                    const storage = memoryStorage();
                    const first = setupGuessed(storage);
                    await first.coordinator.initialize();
                    await first.coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                    expect(storage.items.size).toBe(1);

                    // Another device of the owner set a new PIN meanwhile.
                    const setEscrowPin = vi.fn().mockResolvedValue(undefined);
                    const restarted = setup({
                        keyDerivation: {
                            reconstructKey: vi.fn().mockResolvedValue('recovered-pk'),
                            getEscrowEnrollmentState: vi.fn().mockResolvedValue({
                                state: 'enrolled',
                                escrowPin: pinStatus(0),
                            }),
                            setEscrowPin,
                        },
                        config: { signDidAuthVp: vi.fn(), pinChangeGuardStorage: storage },
                    });
                    await restarted.coordinator.initialize();
                    await vi.waitFor(() =>
                        expect(restarted.coordinator.getState()).toMatchObject({
                            escrowPin: { attemptsRemaining: 10 },
                        })
                    );
                    expect(storage.items.size).toBe(0);
                    expect(restarted.coordinator.getState()).not.toHaveProperty(
                        'escrowPinChangeRequired'
                    );
                    await restarted.coordinator.setEscrowPin('135790');
                    expect(setEscrowPin).toHaveBeenCalledTimes(1);
                });

                it('does not ask for a new PIN when no wrong entry is recorded', async () => {
                    const { coordinator } = setup({
                        keyDerivation: {
                            getEscrowEnrollmentState: vi.fn().mockResolvedValue({
                                state: 'enrolled',
                                escrowPin: pinStatus(0),
                            }),
                        },
                        config: { signDidAuthVp: vi.fn() },
                    });
                    await coordinator.initialize();
                    await vi.waitFor(() =>
                        expect(coordinator.getState()).toMatchObject({
                            escrowPin: { wrongAttempts: 0 },
                        })
                    );
                    expect(coordinator.getState()).not.toHaveProperty('escrowPinChangeRequired');
                });

                it('remembers a lost-login PIN only when the linked account needs a new PIN', async () => {
                    for (const newPinRequired of [true, false]) {
                        let pending = false;
                        const setEscrowPin = vi.fn().mockResolvedValue(undefined);
                        const { coordinator } = setup({
                            keyDerivation: {
                                startIdentityRecovery: vi.fn().mockResolvedValue(undefined),
                                verifyIdentityRecovery: vi.fn().mockResolvedValue({
                                    recoverySessionToken: 'recovery-session-token',
                                    recoveryMethods: [],
                                    primaryDid: 'did:key:z123',
                                }),
                                executeRecovery: vi.fn().mockResolvedValue({
                                    privateKey: 'recovered-pk',
                                    did: 'did:key:z123',
                                }),
                                hasPendingIdentityRecovery: vi.fn(() => pending),
                                completeIdentityRecovery: vi.fn(async () => {
                                    pending = false;
                                    return {
                                        ...keptResult,
                                        pinSignIn: {
                                            mode: 'relinked' as const,
                                            pinRefreshed: false,
                                            newPinRequired,
                                        },
                                    };
                                }),
                                cancelIdentityRecovery: vi.fn(),
                                setEscrowPin,
                            },
                            config: { signDidAuthVp: vi.fn() },
                        });
                        coordinator.beginIdentityRecovery();
                        await coordinator.sendIdentityRecoveryCode('recovery@example.com');
                        await coordinator.verifyIdentityRecoveryCode('123456');
                        await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                        pending = true;
                        coordinator.continueIdentityRecoveryLogin();
                        await coordinator.initialize();
                        coordinator.finishIdentityRecovery();
                        expect(coordinator.getState()).toMatchObject({
                            status: 'ready',
                            pinSignIn: { mode: 'relinked', newPinRequired },
                        });
                        const same = coordinator.setEscrowPin('135790');
                        if (newPinRequired) {
                            expect(coordinator.getState()).toMatchObject({
                                escrowPinChangeRequired: true,
                            });
                            await expect(same).rejects.toBeInstanceOf(SameEscrowPinError);
                            expect(setEscrowPin).not.toHaveBeenCalled();
                        } else {
                            await same;
                            expect(setEscrowPin).toHaveBeenCalledTimes(1);
                        }
                    }
                });
                describe('a PIN sign-in that does not complete leaves no guard behind', () => {
                    const later = <T>() => {
                        let resolve!: (value: T) => void;
                        const promise = new Promise<T>(r => {
                            resolve = r;
                        });
                        return { promise, resolve };
                    };
                    /** Next app start on this device, signed in with the account key. */
                    const restartWith = (storage: ReturnType<typeof memoryStorage>) => {
                        const setEscrowPin = vi.fn().mockResolvedValue(undefined);
                        const harness = setup({
                            keyDerivation: {
                                reconstructKey: vi.fn().mockResolvedValue('recovered-pk'),
                                getEscrowEnrollmentState: vi.fn().mockResolvedValue({
                                    state: 'enrolled',
                                    escrowPin: pinStatus(1),
                                }),
                                setEscrowPin,
                            },
                            config: { signDidAuthVp: vi.fn(), pinChangeGuardStorage: storage },
                        });
                        return { ...harness, setEscrowPin };
                    };
                    const expectPinUsableAfterRestart = async (
                        storage: ReturnType<typeof memoryStorage>
                    ) => {
                        expect(storage.items.size).toBe(0);
                        const restarted = restartWith(storage);
                        await restarted.coordinator.initialize();
                        await vi.waitFor(() =>
                            expect(restarted.coordinator.getState()).toMatchObject({
                                status: 'ready',
                                escrowPin: { wrongAttempts: 1 },
                            })
                        );
                        await restarted.coordinator.setEscrowPin('135790');
                        expect(restarted.setEscrowPin).toHaveBeenCalledTimes(1);
                    };
                    const lostLogin = (
                        storage: ReturnType<typeof memoryStorage>,
                        executeRecovery = vi.fn().mockResolvedValue({
                            privateKey: 'recovered-pk',
                            did: 'did:key:z123',
                        })
                    ) =>
                        setup({
                            keyDerivation: {
                                startIdentityRecovery: vi.fn().mockResolvedValue(undefined),
                                verifyIdentityRecovery: vi.fn().mockResolvedValue({
                                    recoverySessionToken: 'recovery-session-token',
                                    recoveryMethods: [],
                                    primaryDid: 'did:key:z123',
                                }),
                                executeRecovery,
                                cancelIdentityRecovery: vi.fn(),
                            },
                            config: { signDidAuthVp: vi.fn(), pinChangeGuardStorage: storage },
                        });
                    const startLostLogin = async (coordinator: AuthCoordinator) => {
                        coordinator.beginIdentityRecovery();
                        await coordinator.sendIdentityRecoveryCode('recovery@example.com');
                        await coordinator.verifyIdentityRecoveryCode('123456');
                    };

                    it('signed-in PIN sign-in cancelled (sign-out) while its release returns', async () => {
                        const storage = memoryStorage();
                        const release = later<typeof guessedResult>();
                        const { coordinator } = setup({
                            keyDerivation: {
                                hasLocalKey: vi.fn().mockResolvedValue(false),
                                executeRecovery: vi.fn().mockReturnValue(release.promise),
                                cancelIdentityRecovery: vi.fn(),
                            },
                            config: { signDidAuthVp: vi.fn(), pinChangeGuardStorage: storage },
                        });
                        await coordinator.initialize();
                        const pin = coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                        const signedOut = coordinator.logout();
                        release.resolve(guessedResult);
                        await expect(pin).rejects.toThrow('This recovery request was cancelled.');
                        await signedOut;

                        await expectPinUsableAfterRestart(storage);
                    });

                    it('lost-login PIN sign-in cancelled while its release is in flight', async () => {
                        const storage = memoryStorage();
                        const release = later<{ privateKey: string; did: string }>();
                        const { coordinator } = lostLogin(
                            storage,
                            vi.fn().mockReturnValue(release.promise)
                        );
                        await startLostLogin(coordinator);
                        const pin = coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                        coordinator.cancelIdentityRecovery();
                        release.resolve({ privateKey: 'recovered-pk', did: 'did:key:z123' });
                        await expect(pin).rejects.toThrow('This recovery request was cancelled.');

                        await expectPinUsableAfterRestart(storage);
                    });

                    it.each(['new_login', 'awaiting_rebind'] as const)(
                        'lost-login PIN sign-in cancelled after its release, at %s',
                        async phase => {
                            const storage = memoryStorage();
                            const { coordinator } = lostLogin(storage);
                            await startLostLogin(coordinator);
                            await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                            if (phase === 'awaiting_rebind')
                                coordinator.continueIdentityRecoveryLogin();
                            expect(coordinator.getState()).toMatchObject(
                                phase === 'awaiting_rebind'
                                    ? { status: 'awaiting_rebind' }
                                    : { status: 'identity_recovery', phase: 'new_login' }
                            );
                            coordinator.cancelIdentityRecovery();

                            await expectPinUsableAfterRestart(storage);
                        }
                    );

                    it('lost-login PIN sign-in completed after a restart (new-login redirect) keeps its guard', async () => {
                        const storage = memoryStorage();
                        const first = lostLogin(storage);
                        await startLostLogin(first.coordinator);
                        await first.coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                        first.coordinator.continueIdentityRecoveryLogin();

                        // The app restarts on the new login's redirect and links it.
                        const setEscrowPin = vi.fn().mockResolvedValue(undefined);
                        let pending = true;
                        const { coordinator } = setup({
                            keyDerivation: {
                                hasPendingIdentityRecovery: vi.fn(() => pending),
                                completeIdentityRecovery: vi.fn(async () => {
                                    pending = false;
                                    return guessedResult;
                                }),
                                setEscrowPin,
                            },
                            config: { signDidAuthVp: vi.fn(), pinChangeGuardStorage: storage },
                        });
                        await coordinator.initialize();
                        coordinator.finishIdentityRecovery();
                        await expect(coordinator.setEscrowPin('135790')).rejects.toBeInstanceOf(
                            SameEscrowPinError
                        );
                        expect(setEscrowPin).not.toHaveBeenCalled();
                        // Only the completed guard is kept.
                        expect([...storage.items.keys()]).toEqual([
                            'learncard:pin-change-guard:did:key:z123',
                        ]);
                    });

                    it("an abandoned sign-in leaves a completed earlier sign-in's guard in place", async () => {
                        const storage = memoryStorage();
                        const completed = setupGuessed(storage);
                        await completed.coordinator.initialize();
                        await completed.coordinator.recover({
                            method: 'escrow-pin',
                            pin: '135790',
                        });
                        const guard = [...storage.items];
                        expect(guard).toHaveLength(1);

                        const { coordinator } = lostLogin(storage);
                        await startLostLogin(coordinator);
                        await coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                        coordinator.cancelIdentityRecovery();

                        expect([...storage.items]).toEqual(guard);
                        const restarted = restartWith(storage);
                        await restarted.coordinator.initialize();
                        await vi.waitFor(() =>
                            expect(restarted.coordinator.getState()).toMatchObject({
                                status: 'ready',
                                escrowPinChangeRequired: true,
                            })
                        );
                        await expect(
                            restarted.coordinator.setEscrowPin('135790')
                        ).rejects.toBeInstanceOf(SameEscrowPinError);
                    });
                });
            });

            describe('one recovery at a time', () => {
                const deferred = <T>() => {
                    let resolve!: (value: T) => void;
                    const promise = new Promise<T>(r => {
                        resolve = r;
                    });
                    return { promise, resolve };
                };

                it('rejects switching methods while a lost-login PIN sign-in is pending, leaving it intact', async () => {
                    const pinRelease = deferred<{ privateKey: string; did: string }>();
                    const prepareIdentityRecovery = vi.fn();
                    const startEscrowRecovery = vi.fn();
                    const startIdentityRecovery = vi.fn().mockResolvedValue(undefined);
                    const verifyIdentityRecovery = vi.fn().mockResolvedValue({
                        recoverySessionToken: 'recovery-session-token',
                        recoveryMethods: [{ type: 'phrase', createdAt: new Date() }],
                        primaryDid: 'did:key:z123',
                    });
                    const cancelIdentityRecovery = vi.fn();
                    const executeRecovery = vi.fn().mockReturnValue(pinRelease.promise);
                    const { coordinator } = setup({
                        keyDerivation: {
                            startIdentityRecovery,
                            verifyIdentityRecovery,
                            executeRecovery,
                            prepareIdentityRecovery,
                            startEscrowRecovery,
                            cancelIdentityRecovery,
                        },
                    });
                    coordinator.beginIdentityRecovery();
                    await coordinator.sendIdentityRecoveryCode('recovery@example.com');
                    await coordinator.verifyIdentityRecoveryCode('123456');
                    const choosing = coordinator.getState();

                    // Reviewer sequence: submit the PIN, then switch to the phrase and submit.
                    const pin = coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                    await expect(
                        coordinator.prepareIdentityRecovery({ method: 'phrase', phrase: 'word' })
                    ).rejects.toBeInstanceOf(RecoveryInProgressError);
                    await expect(
                        coordinator.recover({ method: 'escrow-pin', pin: '135790' })
                    ).rejects.toBeInstanceOf(RecoveryInProgressError);
                    await expect(
                        coordinator.recover({ method: 'escrow', holdId: 'hold' })
                    ).rejects.toBeInstanceOf(RecoveryInProgressError);
                    await expect(coordinator.startEscrowRecovery()).rejects.toBeInstanceOf(
                        RecoveryInProgressError
                    );
                    await expect(
                        coordinator.sendIdentityRecoveryCode('recovery@example.com')
                    ).rejects.toBeInstanceOf(RecoveryInProgressError);
                    await expect(
                        coordinator.verifyIdentityRecoveryCode('654321')
                    ).rejects.toBeInstanceOf(RecoveryInProgressError);
                    // Nothing touched the pending identity or the single-use session.
                    expect(prepareIdentityRecovery).not.toHaveBeenCalled();
                    expect(startEscrowRecovery).not.toHaveBeenCalled();
                    expect(startIdentityRecovery).toHaveBeenCalledTimes(1);
                    expect(verifyIdentityRecovery).toHaveBeenCalledTimes(1);
                    expect(executeRecovery).toHaveBeenCalledTimes(1);
                    expect(cancelIdentityRecovery).not.toHaveBeenCalled();
                    expect(coordinator.getState()).toBe(choosing);

                    // The correct PIN completes against the state it started from.
                    pinRelease.resolve({ privateKey: 'recovered-pk', did: 'did:key:z123' });
                    await expect(pin).resolves.toMatchObject({
                        status: 'identity_recovery',
                        phase: 'new_login',
                        recoveredDid: 'did:key:z123',
                    });
                    expect(cancelIdentityRecovery).not.toHaveBeenCalled();
                    // The guard is released once the recovery settles.
                    await expect(
                        coordinator.prepareIdentityRecovery({ method: 'phrase', phrase: 'word' })
                    ).rejects.toThrow('Identity recovery is not ready for a recovery method');
                });

                it('releases the guard after a failed PIN attempt', async () => {
                    const mismatch = new EscrowPinMismatchError(7);
                    const prepareIdentityRecovery = vi
                        .fn()
                        .mockResolvedValue({ privateKey: 'recovered-pk', did: 'did:key:z123' });
                    const { coordinator } = setup({
                        keyDerivation: {
                            startIdentityRecovery: vi.fn().mockResolvedValue(undefined),
                            verifyIdentityRecovery: vi.fn().mockResolvedValue({
                                recoverySessionToken: 'recovery-session-token',
                                recoveryMethods: [],
                                primaryDid: 'did:key:z123',
                            }),
                            executeRecovery: vi.fn().mockRejectedValue(mismatch),
                            prepareIdentityRecovery,
                        },
                    });
                    coordinator.beginIdentityRecovery();
                    await coordinator.sendIdentityRecoveryCode('recovery@example.com');
                    await coordinator.verifyIdentityRecoveryCode('123456');
                    await expect(
                        coordinator.recover({ method: 'escrow-pin', pin: '000000' })
                    ).rejects.toBe(mismatch);
                    // A fresh code, then another method, works normally.
                    await coordinator.sendIdentityRecoveryCode('recovery@example.com');
                    await coordinator.verifyIdentityRecoveryCode('123456');
                    await coordinator.prepareIdentityRecovery({ method: 'phrase', phrase: 'w' });
                    expect(prepareIdentityRecovery).toHaveBeenCalledTimes(1);
                });

                it('lets a fresh lost-login flow start after cancelling, without racing the abandoned release', async () => {
                    const pinRelease = deferred<{ privateKey: string; did: string }>();
                    const startIdentityRecovery = vi.fn().mockResolvedValue(undefined);
                    const verifyIdentityRecovery = vi.fn().mockResolvedValue({
                        recoverySessionToken: 'recovery-session-token',
                        recoveryMethods: [{ type: 'phrase', createdAt: new Date() }],
                        primaryDid: 'did:key:z123',
                    });
                    const cancelIdentityRecovery = vi.fn();
                    const prepareIdentityRecovery = vi
                        .fn()
                        .mockResolvedValue({ privateKey: 'recovered-pk', did: 'did:key:z123' });
                    const { coordinator } = setup({
                        keyDerivation: {
                            startIdentityRecovery,
                            verifyIdentityRecovery,
                            executeRecovery: vi.fn().mockReturnValue(pinRelease.promise),
                            prepareIdentityRecovery,
                            cancelIdentityRecovery,
                        },
                    });
                    coordinator.beginIdentityRecovery();
                    await coordinator.sendIdentityRecoveryCode('recovery@example.com');
                    await coordinator.verifyIdentityRecoveryCode('123456');
                    const pin = coordinator.recover({ method: 'escrow-pin', pin: '135790' });

                    // The user cancels and starts again while the release is still pending.
                    coordinator.cancelIdentityRecovery();
                    coordinator.beginIdentityRecovery();
                    await coordinator.sendIdentityRecoveryCode('recovery@example.com');
                    await coordinator.verifyIdentityRecoveryCode('123456');
                    expect(startIdentityRecovery).toHaveBeenCalledTimes(2);
                    expect(verifyIdentityRecovery).toHaveBeenCalledTimes(2);
                    // A method waits until the abandoned release has settled and cleaned up.
                    await expect(
                        coordinator.prepareIdentityRecovery({ method: 'phrase', phrase: 'word' })
                    ).rejects.toBeInstanceOf(RecoveryInProgressError);
                    expect(prepareIdentityRecovery).not.toHaveBeenCalled();

                    pinRelease.resolve({ privateKey: 'recovered-pk', did: 'did:key:z123' });
                    await expect(pin).rejects.toThrow('This recovery request was cancelled.');
                    const callsAfterAbandoned = cancelIdentityRecovery.mock.calls.length;
                    await coordinator.prepareIdentityRecovery({ method: 'phrase', phrase: 'word' });
                    expect(prepareIdentityRecovery).toHaveBeenCalledTimes(1);
                    expect(cancelIdentityRecovery).toHaveBeenCalledTimes(callsAfterAbandoned);
                    expect(coordinator.getState()).toMatchObject({
                        status: 'identity_recovery',
                        phase: 'new_login',
                    });
                });

                it('rejects another method while a signed-in PIN recovery is pending', async () => {
                    const pinRelease = deferred<typeof keptResult>();
                    const executeRecovery = vi.fn().mockReturnValueOnce(pinRelease.promise);
                    const { coordinator } = setup({
                        keyDerivation: {
                            hasLocalKey: vi.fn().mockResolvedValue(false),
                            executeRecovery,
                        },
                    });
                    await coordinator.initialize();
                    const needsRecovery = coordinator.getState();
                    expect(needsRecovery.status).toBe('needs_recovery');
                    const pin = coordinator.recover({ method: 'escrow-pin', pin: '135790' });
                    await expect(
                        coordinator.recover({ method: 'phrase', phrase: 'word' })
                    ).rejects.toBeInstanceOf(RecoveryInProgressError);
                    expect(executeRecovery).toHaveBeenCalledTimes(1);
                    expect(coordinator.getState()).toBe(needsRecovery);
                    pinRelease.resolve(keptResult);
                    await expect(pin).resolves.toMatchObject({ status: 'ready' });
                });
            });

            it('refuses to secure the account outside a signed-in ready state', async () => {
                const revokeOtherDevices = vi.fn();
                const { coordinator } = setup({
                    keyDerivation: {
                        hasLocalKey: vi.fn().mockResolvedValue(false),
                        revokeOtherDevices,
                    },
                    config: { signDidAuthVp: vi.fn() },
                });
                await coordinator.initialize();
                await expect(coordinator.secureAccount({ pin: null })).rejects.toThrow(
                    'Sign in again'
                );
                expect(revokeOtherDevices).not.toHaveBeenCalled();
            });
        });

        it('discovers a pending hold and clears it after cancellation', async () => {
            const hold = {
                holdId: 'hold',
                status: 'pending',
                requestedAt: '2026-09-01T00:00:00Z',
                releaseAfter: '2026-09-08T00:00:00Z',
            };
            const getEscrowRecoveryStatus = vi.fn().mockResolvedValue(hold);
            const cancelEscrowRecovery = vi.fn().mockResolvedValue({ cancelled: true });
            const { coordinator } = setup({
                keyDerivation: { getEscrowRecoveryStatus, cancelEscrowRecovery },
                config: { signDidAuthVp: vi.fn() },
            });
            await coordinator.initialize();
            await vi.waitFor(() =>
                expect(coordinator.getState()).toMatchObject({
                    pendingEscrowHold: { holdId: 'hold' },
                })
            );
            await coordinator.cancelEscrowRecovery();
            expect(coordinator.getState()).toMatchObject({
                status: 'ready',
                pendingEscrowHold: undefined,
            });
            expect(getEscrowRecoveryStatus).toHaveBeenCalledTimes(1);
            expect(cancelEscrowRecovery).toHaveBeenCalledTimes(1);
        });
        it.each([undefined, { restart: true }])(
            'starts a hold with fresh credentials and options %j',
            async options => {
                const startEscrowRecovery = vi.fn().mockResolvedValue({ holdId: 'hold' });
                const { coordinator } = setup({
                    keyDerivation: {
                        hasLocalKey: vi.fn().mockResolvedValue(false),
                        startEscrowRecovery,
                    },
                });
                await coordinator.initialize();
                await coordinator.startEscrowRecovery(options);
                expect(startEscrowRecovery).toHaveBeenCalledWith({
                    token: 'mock-token',
                    providerType: 'firebase',
                    // Independently known from the key-status lookup in initialize(),
                    // not from any escrow response.
                    expectedDid: 'did:key:z123',
                    options,
                });
            }
        );
        // The hold-start response's `expectations` (initiating-client bindings,
        // persisted by the app alongside the resume token) are opaque to the
        // coordinator -- it must pass them through to the strategy unchanged
        // rather than deriving or stripping anything.
        it('forwards expectations unchanged to getEscrowRecoveryStatus and confirmEscrowRecovery', async () => {
            const expectations = {
                tenant: 'learncard',
                did: 'did:key:z123',
                holdId: 'hold',
                clientEphemeralPublicKey: 'ephemeral-pub',
                blobHash: 'blob-hash',
                authorityGeneration: 'generation-1',
                holdDigest: 'hold-digest',
                ledgerPublicKey: 'ledger-pub',
                keyId: 'key-1',
            };
            const getEscrowRecoveryStatus = vi.fn().mockResolvedValue(null);
            const confirmEscrowRecovery = vi.fn().mockResolvedValue({ success: true });
            const { coordinator } = setup({
                keyDerivation: { getEscrowRecoveryStatus, confirmEscrowRecovery },
            });
            await coordinator.initialize();

            await coordinator.getEscrowRecoveryStatus({
                holdId: 'hold',
                resumeToken: 'resume',
                expectations,
            });
            expect(getEscrowRecoveryStatus).toHaveBeenCalledWith({
                holdId: 'hold',
                resumeToken: 'resume',
                expectations,
            });

            await coordinator.confirmEscrowRecovery({
                holdId: 'hold',
                resumeToken: 'resume',
                code: '12345678',
                expectations,
            });
            expect(confirmEscrowRecovery).toHaveBeenCalledWith({
                holdId: 'hold',
                resumeToken: 'resume',
                code: '12345678',
                expectations,
            });
        });
    });
    describe('initial state', () => {
        it('starts in idle state', () => {
            const { coordinator } = setup();

            expect(coordinator.getState()).toEqual({ status: 'idle' });
        });
    });

    // -----------------------------------------------------------------------
    // initialize() — private-key-first path
    // -----------------------------------------------------------------------

    describe('initialize() — private-key-first path', () => {
        it('reaches ready immediately when cached private key exists', async () => {
            const { coordinator, stateChanges } = setup({
                config: {
                    getCachedPrivateKey: vi.fn().mockResolvedValue('cached-pk'),
                    didFromPrivateKey: vi.fn().mockResolvedValue('did:key:zCached'),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('ready');

            if (result.status === 'ready') {
                expect(result.privateKey).toBe('cached-pk');
                expect(result.did).toBe('did:key:zCached');
                expect(result.authSessionValid).toBe(true);
            }

            const statuses = stateChanges.map(s => s.status);
            expect(statuses).toContain('deriving_key');
            expect(statuses[statuses.length - 1]).toBe('ready');
        });

        it('reaches ready with authSessionValid=false when auth check fails', async () => {
            const { coordinator } = setup({
                authProvider: {
                    getCurrentUser: vi
                        .fn()
                        .mockRejectedValue(new AuthSessionError('No Firebase user', 'no_session')),
                },
                config: {
                    getCachedPrivateKey: vi.fn().mockResolvedValue('cached-pk'),
                    didFromPrivateKey: vi.fn().mockResolvedValue('did:key:zCached'),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('ready');

            if (result.status === 'ready') {
                expect(result.authSessionValid).toBe(false);
                expect(result.authUser).toBeUndefined();
            }
        });

        it('falls through to auth path when cached key returns null', async () => {
            const { coordinator, stateChanges } = setup({
                config: {
                    getCachedPrivateKey: vi.fn().mockResolvedValue(null),
                },
            });

            await coordinator.initialize();

            const statuses = stateChanges.map(s => s.status);
            expect(statuses).toContain('authenticating');
        });

        it('falls through to auth path when DID derivation returns empty', async () => {
            const { coordinator, stateChanges } = setup({
                config: {
                    getCachedPrivateKey: vi.fn().mockResolvedValue('some-key'),
                    didFromPrivateKey: vi.fn().mockResolvedValue(''),
                },
            });

            await coordinator.initialize();

            const statuses = stateChanges.map(s => s.status);
            expect(statuses).toContain('authenticating');
        });

        it('falls through to auth path when cached key check throws', async () => {
            const { coordinator, stateChanges } = setup({
                config: {
                    getCachedPrivateKey: vi.fn().mockRejectedValue(new Error('storage error')),
                },
            });

            await coordinator.initialize();

            const statuses = stateChanges.map(s => s.status);
            expect(statuses).toContain('authenticating');
        });
    });

    // -----------------------------------------------------------------------
    // initialize() — pk-first path: server verification for recovery strategies
    // -----------------------------------------------------------------------

    describe('initialize() — pk-first server verification', () => {
        it('transitions to needs_migration when strategy supports recovery but server has no record', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    capabilities: {
                        recovery: true,
                        deviceLinking: false,
                        localKeyPersistence: true,
                        contactMethodUpgrade: false,
                    },
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: false,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    }),
                },
                config: {
                    getCachedPrivateKey: vi.fn().mockResolvedValue('cached-pk'),
                    didFromPrivateKey: vi.fn().mockResolvedValue('did:key:zCached'),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('needs_migration');

            if (result.status === 'needs_migration') {
                expect(result.migrationData?.web3AuthKey).toBe('cached-pk');
            }
        });

        it('transitions to needs_migration when server says needsMigration', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    capabilities: {
                        recovery: true,
                        deviceLinking: false,
                        localKeyPersistence: true,
                        contactMethodUpgrade: false,
                    },
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        ...defaultServerStatus,
                        needsMigration: true,
                    }),
                },
                config: {
                    getCachedPrivateKey: vi.fn().mockResolvedValue('cached-pk'),
                    didFromPrivateKey: vi.fn().mockResolvedValue('did:key:zCached'),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('needs_migration');
        });

        it('proceeds to ready when server check fails (graceful fallback)', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    capabilities: {
                        recovery: true,
                        deviceLinking: false,
                        localKeyPersistence: true,
                        contactMethodUpgrade: false,
                    },
                    fetchServerKeyStatus: vi.fn().mockRejectedValue(new Error('network error')),
                },
                config: {
                    getCachedPrivateKey: vi.fn().mockResolvedValue('cached-pk'),
                    didFromPrivateKey: vi.fn().mockResolvedValue('did:key:zCached'),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('ready');
        });

        it('skips server check when strategy does not support recovery', async () => {
            const fetchServerKeyStatus = vi.fn();

            const { coordinator } = setup({
                keyDerivation: {
                    capabilities: {
                        recovery: false,
                        deviceLinking: false,
                        localKeyPersistence: false,
                        contactMethodUpgrade: false,
                    },
                    fetchServerKeyStatus,
                },
                config: {
                    getCachedPrivateKey: vi.fn().mockResolvedValue('cached-pk'),
                    didFromPrivateKey: vi.fn().mockResolvedValue('did:key:zCached'),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('ready');
            expect(fetchServerKeyStatus).not.toHaveBeenCalled();
        });

        it('skips server check when no auth session is available', async () => {
            const fetchServerKeyStatus = vi.fn();

            const { coordinator } = setup({
                authProvider: {
                    getCurrentUser: vi.fn().mockResolvedValue(null),
                },
                keyDerivation: {
                    capabilities: {
                        recovery: true,
                        deviceLinking: false,
                        localKeyPersistence: true,
                        contactMethodUpgrade: false,
                    },
                    fetchServerKeyStatus,
                },
                config: {
                    getCachedPrivateKey: vi.fn().mockResolvedValue('cached-pk'),
                    didFromPrivateKey: vi.fn().mockResolvedValue('did:key:zCached'),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('ready');
            expect(fetchServerKeyStatus).not.toHaveBeenCalled();
        });
    });

    // -----------------------------------------------------------------------
    // initialize() — auth-provider-first path
    // -----------------------------------------------------------------------

    describe('initialize() — auth-provider-first path', () => {
        it('goes to idle when no user is authenticated', async () => {
            const { coordinator, stateChanges } = setup({
                authProvider: {
                    getCurrentUser: vi.fn().mockResolvedValue(null),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('idle');

            const statuses = stateChanges.map(s => s.status);
            expect(statuses).toContain('authenticating');
            expect(statuses[statuses.length - 1]).toBe('idle');
        });

        it('goes to needs_setup when server has no record', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: false,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    } satisfies ServerKeyStatus),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('needs_setup');

            if (result.status === 'needs_setup') {
                expect(result.authUser).toEqual(mockUser);
            }
        });

        it('goes to needs_migration when no server record but account is old (legacy account)', async () => {
            const oldUser: AuthUser = {
                ...mockUser,
                createdAt: new Date(Date.now() - 10 * 60 * 1000), // 10 minutes ago
            };

            const { coordinator } = setup({
                authProvider: {
                    getCurrentUser: vi.fn().mockResolvedValue(oldUser),
                },
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: false,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    } satisfies ServerKeyStatus),
                },
                config: {
                    legacyAccountThresholdMs: 5 * 60 * 1000, // 5 minutes
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('needs_migration');

            if (result.status === 'needs_migration') {
                expect(result.authUser.createdAt).toBeDefined();
            }
        });

        it('goes to needs_setup when no server record and account is fresh', async () => {
            const freshUser: AuthUser = {
                ...mockUser,
                createdAt: new Date(Date.now() - 30 * 1000), // 30 seconds ago
            };

            const { coordinator } = setup({
                authProvider: {
                    getCurrentUser: vi.fn().mockResolvedValue(freshUser),
                },
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: false,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    } satisfies ServerKeyStatus),
                },
                config: {
                    legacyAccountThresholdMs: 5 * 60 * 1000, // 5 minutes
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('needs_setup');
        });

        it('goes to needs_setup when no server record and threshold is 0 (disabled)', async () => {
            const oldUser: AuthUser = {
                ...mockUser,
                createdAt: new Date(Date.now() - 10 * 60 * 1000), // 10 minutes ago
            };

            const { coordinator } = setup({
                authProvider: {
                    getCurrentUser: vi.fn().mockResolvedValue(oldUser),
                },
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: false,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    } satisfies ServerKeyStatus),
                },
                // No legacyAccountThresholdMs → defaults to 0 (disabled)
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('needs_setup');
        });

        it('goes to needs_setup when no server record and no createdAt on user', async () => {
            // mockUser has no createdAt by default
            const { coordinator } = setup({
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: false,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    } satisfies ServerKeyStatus),
                },
                config: {
                    legacyAccountThresholdMs: 5 * 60 * 1000,
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('needs_setup');
        });

        it('goes to needs_migration when needsMigration is true', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: true,
                        needsMigration: true,
                        primaryDid: 'did:key:zOld',
                        recoveryMethods: [],
                        authShare: 'old-share',
                        shareVersion: 1,
                    } satisfies ServerKeyStatus),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('needs_migration');

            if (result.status === 'needs_migration') {
                expect(result.authUser).toEqual(mockUser);
            }
        });

        it('goes to needs_recovery (new_device) when no local key exists', async () => {
            const recoveryMethods = [{ type: 'passkey' as const, createdAt: new Date() }];

            const { coordinator } = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: true,
                        needsMigration: false,
                        primaryDid: 'did:key:z123',
                        recoveryMethods,
                        authShare: 'server-share',
                        shareVersion: 1,
                    } satisfies ServerKeyStatus),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('needs_recovery');

            if (result.status === 'needs_recovery') {
                expect(result.recoveryMethods).toEqual(recoveryMethods);
                expect(result.recoveryReason).toBe('new_device');
                // Independently known from this key-status lookup -- required by
                // Nitro escrow recovery (startEscrowRecovery, PIN release).
                expect(result.expectedDid).toBe('did:key:z123');
            }
        });

        it('goes to needs_recovery (missing_server_data) when local key exists but no auth share', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: true,
                        needsMigration: false,
                        primaryDid: 'did:key:z123',
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    } satisfies ServerKeyStatus),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('needs_recovery');

            if (result.status === 'needs_recovery') {
                expect(result.recoveryReason).toBe('missing_server_data');
                expect(result.expectedDid).toBe('did:key:z123');
            }
        });

        it('sends a stale old device to needs_recovery when rebind history was purged', async () => {
            const reconcileShares = vi.fn();
            const { coordinator } = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(true),
                    getLocalKey: vi.fn().mockResolvedValue('stale-version-one-device-share'),
                    reconcileShares,
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: true,
                        needsMigration: false,
                        primaryDid: 'did:key:z123',
                        recoveryMethods: [{ type: 'phrase', createdAt: new Date() }],
                        // A post-rebind server cannot resolve the stale device's purged version.
                        authShare: null,
                        shareVersion: 2,
                    } satisfies ServerKeyStatus),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('needs_recovery');
            expect(result).toMatchObject({ recoveryReason: 'missing_server_data' });
            expect(reconcileShares).not.toHaveBeenCalled();
        });

        it('reaches ready when both local and server keys are present', async () => {
            const { coordinator, stateChanges } = setup();

            const result = await coordinator.initialize();

            expect(result.status).toBe('ready');

            if (result.status === 'ready') {
                expect(result.privateKey).toBe('reconstructed-private-key');
                expect(result.authSessionValid).toBe(true);
                expect(result.authUser).toEqual(mockUser);
            }

            const statuses = stateChanges.map(s => s.status);
            expect(statuses).toContain('authenticating');
            expect(statuses).toContain('authenticated');
            expect(statuses).toContain('checking_key_status');
            expect(statuses).toContain('deriving_key');
            expect(statuses).toContain('ready');
        });

        it('derives DID from private key when server primaryDid is null', async () => {
            const didFromPrivateKey = vi.fn().mockResolvedValue('did:key:zDerived');

            const { coordinator } = setup({
                config: { didFromPrivateKey },
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: true,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: 'placeholder',
                        shareVersion: 1,
                    } satisfies ServerKeyStatus),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('ready');

            if (result.status === 'ready') {
                expect(result.did).toBe('did:key:zDerived');
                expect(didFromPrivateKey).toHaveBeenCalledWith('reconstructed-private-key');
            }
        });

        it('sets empty DID when primaryDid is null and no didFromPrivateKey', async () => {
            const { coordinator } = setup({
                config: { didFromPrivateKey: undefined },
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: true,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: 'placeholder',
                        shareVersion: 1,
                    } satisfies ServerKeyStatus),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('ready');

            if (result.status === 'ready') {
                expect(result.did).toBe('');
            }
        });

        it('goes to needs_recovery (stale_local_key) on DID mismatch', async () => {
            const { coordinator } = setup({
                config: {
                    didFromPrivateKey: vi.fn().mockResolvedValue('did:key:zWrong'),
                },
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: true,
                        needsMigration: false,
                        primaryDid: 'did:key:zExpected',
                        recoveryMethods: [],
                        authShare: 'server-share',
                        shareVersion: 1,
                    } satisfies ServerKeyStatus),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('needs_recovery');

            if (result.status === 'needs_recovery') {
                expect(result.recoveryReason).toBe('stale_local_key');
                expect(result.expectedDid).toBe('did:key:zExpected');
            }
        });

        describe('unresolved SSS writes during stale-key login', () => {
            const { privateKey, stale, server } = pendingWriteSplits;
            const expectedDid = 'did:key:zPendingOwner';
            const mainId = 'sss-device-share:user-1';
            const pendingId = `sss-pending-share:${mainId}`;

            afterEach(() => vi.restoreAllMocks());

            it('uses valid independently generated fixture splits', async () => {
                const strategy = createSSSStrategy({ serverUrl: 'http://test-server/api' });
                for (const split of [stale, server]) {
                    const shares = Object.values(split);
                    for (let left = 0; left < shares.length; left += 1) {
                        for (let right = left + 1; right < shares.length; right += 1) {
                            expect(
                                await strategy.reconstructKey(shares[left]!, shares[right]!)
                            ).toBe(privateKey);
                        }
                    }
                }
            });

            it('the underlying share library rejects the colliding fixture pair', async () => {
                // Bypass the strategy's typed pre-check to guard its library-format assumption.
                expect(stale.deviceShare.slice(-2)).toBe(server.authShare.slice(-2));
                await expect(
                    reconstructFromShares([stale.deviceShare, server.authShare])
                ).rejects.toThrow();
            });

            // Real verified splits of a public test key. Across independent splits,
            // the stale device and current auth share can reuse an x-coordinate.
            const preparePendingWrite = async (collidingCoordinates: boolean) => {
                const shares = new Map<string, string>();
                const versions = new Map<string, number>();
                const storage: SSSStorageFunctions = {
                    storeDeviceShare: async (share, id) => {
                        shares.set(id ?? 'sss-device-share', share);
                    },
                    getDeviceShare: async id => shares.get(id ?? 'sss-device-share') ?? null,
                    hasDeviceShare: async id => shares.has(id ?? 'sss-device-share'),
                    deleteDeviceShare: async id => {
                        shares.delete(id ?? 'sss-device-share');
                        versions.delete(id ?? 'sss-device-share');
                    },
                    clearAllShares: async id => {
                        if (id) {
                            shares.delete(id);
                            versions.delete(id);
                        } else {
                            shares.clear();
                            versions.clear();
                        }
                    },
                    storeShareVersion: async (version, id) => {
                        versions.set(id ?? 'sss-device-share', version);
                    },
                    getShareVersion: async id => versions.get(id ?? 'sss-device-share') ?? null,
                };
                shares.set(mainId, stale.deviceShare);
                versions.set(mainId, 1);
                const originalAuthShare = collidingCoordinates
                    ? server.authShare
                    : server.recoveryShare;
                expect(stale.deviceShare.slice(-2) === originalAuthShare.slice(-2)).toBe(
                    collidingCoordinates
                );
                let currentAuthShare = originalAuthShare;
                let version = 1;
                let delayedAuthShare = '';
                vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
                    if (init?.method === 'PUT') {
                        delayedAuthShare = JSON.parse(String(init.body)).authShare.encryptedData;
                        throw new TypeError('Legacy server committed but reply was lost');
                    }
                    const requestedVersion = JSON.parse(String(init?.body)).shareVersion;
                    return new Response(
                        JSON.stringify({
                            authShare:
                                requestedVersion === 1 ? originalAuthShare : currentAuthShare,
                            shareVersion: version,
                            keyProvider: 'sss',
                            primaryDid: expectedDid,
                            recoveryMethods: [],
                        })
                    );
                });
                const strategy = createSSSStrategy({
                    serverUrl: 'http://test-server/api',
                    storage,
                });
                strategy.setActiveUser!('user-1');
                await expect(
                    strategy.atomicUpdateShares!({
                        token: 'mock-token',
                        providerType: 'firebase',
                        privateKey,
                        did: expectedDid,
                    })
                ).rejects.toMatchObject({ rolledBack: false });

                const coordinator = createAuthCoordinator({
                    authProvider: createMockAuthProvider(),
                    keyDerivation: strategy,
                    didFromPrivateKey: async key =>
                        key === privateKey ? expectedDid : 'did:key:zOther',
                });
                return {
                    coordinator,
                    strategy,
                    shares,
                    versions,
                    commitLegacyWrite: () => {
                        currentAuthShare = delayedAuthShare;
                        version = 2;
                    },
                };
            };

            it.each([false, true])(
                'keeps the pending split through needs_recovery and recovers after a delayed commit (colliding coordinates: %s)',
                async collidingCoordinates => {
                    const { coordinator, strategy, shares, versions, commitLegacyWrite } =
                        await preparePendingWrite(collidingCoordinates);
                    const pending = JSON.parse(shares.get(pendingId)!).candidates[0].share;

                    logoutLogs.warn.mockClear();
                    expect(await coordinator.initialize()).toMatchObject({
                        status: 'needs_recovery',
                        recoveryReason: 'stale_local_key',
                    });
                    expect(logoutLogs.warn).toHaveBeenCalledExactlyOnceWith(
                        collidingCoordinates
                            ? 'Share coordinate collision - stale local key detected'
                            : 'DID mismatch - stale local key detected'
                    );
                    expect(shares.has(mainId)).toBe(false);
                    expect(versions.has(mainId)).toBe(false);
                    expect(shares.has(pendingId)).toBe(true);
                    expect(await strategy.getLocalKey()).toBe(pending);

                    commitLegacyWrite();
                    expect(await coordinator.initialize()).toMatchObject({
                        status: 'ready',
                        did: expectedDid,
                        privateKey,
                    });
                    expect(shares.get(mainId)).toBe(pending);
                    expect(versions.get(mainId)).toBe(2);
                    expect(shares.has(pendingId)).toBe(false);
                }
            );

            it.each([false, true])(
                'reconciles an already committed pending split once (colliding coordinates: %s)',
                async collidingCoordinates => {
                    const { coordinator, strategy, shares, versions, commitLegacyWrite } =
                        await preparePendingWrite(collidingCoordinates);
                    const pending = JSON.parse(shares.get(pendingId)!).candidates[0].share;
                    const reconcile = vi.spyOn(strategy, 'reconcileShares');
                    commitLegacyWrite();

                    expect(await coordinator.initialize()).toMatchObject({
                        status: 'ready',
                        did: expectedDid,
                        privateKey,
                    });
                    expect(reconcile).toHaveBeenCalledTimes(1);
                    expect(shares.get(mainId)).toBe(pending);
                    expect(versions.get(mainId)).toBe(2);
                    expect(shares.has(pendingId)).toBe(false);
                }
            );

            it.each([false, true])(
                'forgets retained pending data without touching another account (colliding coordinates: %s)',
                async collidingCoordinates => {
                    const { coordinator, strategy, shares, versions } =
                        await preparePendingWrite(collidingCoordinates);
                    const otherId = 'sss-device-share:user-2';
                    const otherPendingId = `sss-pending-share:${otherId}`;
                    shares.set(otherId, 'other-account-device');
                    shares.set(otherPendingId, 'other-account-pending');
                    versions.set(otherId, 7);

                    expect(await coordinator.initialize()).toMatchObject({
                        status: 'needs_recovery',
                        recoveryReason: 'stale_local_key',
                    });
                    expect(shares.has(pendingId)).toBe(true);
                    await coordinator.forgetDevice();
                    expect(shares.has(mainId)).toBe(false);
                    expect(shares.has(pendingId)).toBe(false);
                    expect(versions.has(mainId)).toBe(false);
                    strategy.setActiveUser!('user-2');
                    expect(await strategy.getLocalKey()).toBe('other-account-device');
                    expect(await strategy.getLocalShareVersion!()).toBe(7);
                    expect(shares.get(otherPendingId)).toBe('other-account-pending');
                }
            );
        });

        it.each([
            [new Error('Unexpected reconstruction failure'), 'error'],
            [new TypeError('Failed to fetch'), 'idle'],
        ] as const)(
            'preserves unrelated reconstruction failure handling: %s',
            async (error, status) => {
                const reconcileShares = vi.fn();
                const { coordinator, keyDerivation } = setup({
                    keyDerivation: {
                        reconstructKey: vi.fn().mockRejectedValue(error),
                        reconcileShares,
                    },
                });
                expect(await coordinator.initialize()).toMatchObject({ status });
                expect(reconcileShares).not.toHaveBeenCalled();
                expect(keyDerivation.clearLocalKeys).not.toHaveBeenCalled();
            }
        );

        it.each(['expected-did', 'verifier', 'reconciliation'] as const)(
            'does not recover a collision without %s support',
            async missing => {
                const reconcileShares = vi.fn();
                const { coordinator, keyDerivation } = setup({
                    config: missing === 'verifier' ? { didFromPrivateKey: undefined } : {},
                    keyDerivation: {
                        reconstructKey: vi
                            .fn()
                            .mockRejectedValue(new DuplicateShareCoordinateError()),
                        reconcileShares: missing === 'reconciliation' ? undefined : reconcileShares,
                        ...(missing === 'expected-did'
                            ? {
                                  fetchServerKeyStatus: vi.fn().mockResolvedValue({
                                      ...defaultServerStatus,
                                      primaryDid: null,
                                  }),
                              }
                            : {}),
                    },
                });
                expect(await coordinator.initialize()).toMatchObject({ status: 'error' });
                expect(reconcileShares).not.toHaveBeenCalled();
                expect(keyDerivation.clearLocalKeys).not.toHaveBeenCalled();
            }
        );

        it('preserves a reconciliation failure after a coordinate collision', async () => {
            const reconcileShares = vi.fn().mockRejectedValue(new Error('Reconciliation failed'));
            const { coordinator, keyDerivation } = setup({
                keyDerivation: {
                    reconstructKey: vi.fn().mockRejectedValue(new DuplicateShareCoordinateError()),
                    reconcileShares,
                },
            });
            expect(await coordinator.initialize()).toMatchObject({
                status: 'error',
                error: 'Reconciliation failed',
            });
            expect(reconcileShares).toHaveBeenCalledTimes(1);
            expect(keyDerivation.clearLocalKeys).not.toHaveBeenCalled();
        });

        it('goes to idle (not error) when AuthSessionError is thrown', async () => {
            const { coordinator } = setup({
                authProvider: {
                    getCurrentUser: vi
                        .fn()
                        .mockRejectedValue(new AuthSessionError('No Firebase user', 'no_session')),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('idle');
        });

        it('goes to idle (not error) on a network failure (offline boot)', async () => {
            const { coordinator } = setup({
                authProvider: {
                    getCurrentUser: vi
                        .fn()
                        .mockRejectedValue(
                            new Error('Firebase: Error (auth/network-request-failed).')
                        ),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('idle');
        });

        it('goes to error on unexpected failures', async () => {
            const { coordinator } = setup({
                authProvider: {
                    getCurrentUser: vi.fn().mockRejectedValue(new Error('Network failure')),
                },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('error');

            if (result.status === 'error') {
                expect(result.error).toBe('Network failure');
                expect(result.canRetry).toBe(true);
            }
        });
    });

    // -----------------------------------------------------------------------
    // setupNewKey()
    // -----------------------------------------------------------------------

    describe('setupNewKey()', () => {
        it('splits key, stores locally and remotely, then reaches ready', async () => {
            const { coordinator, keyDerivation } = setup({
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: false,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    } satisfies ServerKeyStatus),
                },
            });

            await coordinator.initialize();
            expect(coordinator.getState().status).toBe('needs_setup');

            const result = await coordinator.setupNewKey('new-private-key', 'did:key:zNew');

            expect(result.status).toBe('ready');

            if (result.status === 'ready') {
                expect(result.privateKey).toBe('new-private-key');
                expect(result.did).toBe('did:key:zNew');
                expect(result.sssActivationState).toBe('provisional');
            }

            expect(keyDerivation.splitKey).toHaveBeenCalledWith('new-private-key');
            expect(keyDerivation.storeLocalKey).toHaveBeenCalledWith('local-split');
            expect(keyDerivation.storeAuthShare).toHaveBeenCalledWith(
                'mock-token',
                'firebase',
                'remote-split',
                'did:key:zNew',
                undefined
            );
        });

        it('signs DID-Auth VP and passes it to storeAuthShare when signDidAuthVp is configured', async () => {
            const mockSignDidAuthVp = vi.fn().mockResolvedValue('mock-vp-jwt');

            const { coordinator, keyDerivation } = setup({
                config: { signDidAuthVp: mockSignDidAuthVp },
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: false,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    } satisfies ServerKeyStatus),
                },
            });

            await coordinator.initialize();

            await coordinator.setupNewKey('new-pk', 'did:key:zNew');

            expect(mockSignDidAuthVp).toHaveBeenCalledWith('new-pk');
            expect(keyDerivation.storeAuthShare).toHaveBeenCalledWith(
                'mock-token',
                'firebase',
                'remote-split',
                'did:key:zNew',
                'mock-vp-jwt'
            );
        });

        it('throws when called in wrong state', async () => {
            const { coordinator } = setup();

            await expect(coordinator.setupNewKey('key', 'did')).rejects.toThrow(
                'Cannot setup key in state: idle'
            );
        });

        it('goes to error on failure and preserves previous state', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    splitKey: vi.fn().mockRejectedValue(new Error('Split failed')),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: false,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    } satisfies ServerKeyStatus),
                },
            });

            await coordinator.initialize();

            const result = await coordinator.setupNewKey('key', 'did');

            expect(result.status).toBe('error');

            if (result.status === 'error') {
                expect(result.error).toBe('Split failed');
                expect(result.previousState?.status).toBe('needs_setup');
            }
        });

        it('does not silently enroll the login email for recovery', async () => {
            const sendEmailBackupShare = vi.fn().mockResolvedValue(undefined);

            const { coordinator } = setup({
                keyDerivation: {
                    sendEmailBackupShare,
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: false,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    } satisfies ServerKeyStatus),
                },
            });

            await coordinator.initialize();

            await coordinator.setupNewKey('new-private-key', 'did:key:zNew');

            expect(sendEmailBackupShare).not.toHaveBeenCalled();
        });

        it('does not call sendEmailBackupShare when user has no email', async () => {
            const sendEmailBackupShare = vi.fn().mockResolvedValue(undefined);

            const { coordinator } = setup({
                authProvider: {
                    getCurrentUser: vi.fn().mockResolvedValue({
                        id: 'user-123',
                        providerType: 'firebase',
                        // no email
                    }),
                },
                keyDerivation: {
                    sendEmailBackupShare,
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: false,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    } satisfies ServerKeyStatus),
                },
            });

            await coordinator.initialize();

            await coordinator.setupNewKey('new-private-key', 'did:key:zNew');

            expect(sendEmailBackupShare).not.toHaveBeenCalled();
        });
    });

    // -----------------------------------------------------------------------
    // migrate()
    // -----------------------------------------------------------------------

    describe('migrate()', () => {
        it('splits key, stores shares, marks migrated, then reaches ready', async () => {
            const { coordinator, keyDerivation } = setup({
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: true,
                        needsMigration: true,
                        primaryDid: 'did:key:zOld',
                        recoveryMethods: [],
                        authShare: 'old-share',
                        shareVersion: 1,
                    } satisfies ServerKeyStatus),
                },
            });

            await coordinator.initialize();
            expect(coordinator.getState().status).toBe('needs_migration');

            const result = await coordinator.migrate('web3auth-key', 'did:key:zOld');

            expect(result.status).toBe('ready');
            if (result.status === 'ready') {
                expect(result.sssActivationState).toBe('provisional');
            }
            expect(keyDerivation.storeAuthShare).toHaveBeenCalled();
            expect(keyDerivation.markMigrated).toHaveBeenCalledWith(
                'mock-token',
                'firebase',
                undefined
            );
        });

        it('throws when called in wrong state', async () => {
            const { coordinator } = setup();

            await expect(coordinator.migrate('key', 'did')).rejects.toThrow(
                'Cannot migrate in state: idle'
            );
        });
    });

    // -----------------------------------------------------------------------
    // migrate() — identity guard
    // -----------------------------------------------------------------------

    describe('migrate() identity guard', () => {
        const noRecord: ServerKeyStatus = {
            exists: false,
            needsMigration: false,
            primaryDid: null,
            recoveryMethods: [],
            authShare: null,
            shareVersion: null,
        };

        const legacyUser: AuthUser = {
            ...mockUser,
            createdAt: new Date(Date.now() - 60 * 60 * 1000),
        };

        const writes = (keyDerivation: KeyDerivationStrategy) => [
            keyDerivation.storeAuthShare,
            keyDerivation.storeLocalKey,
            keyDerivation.markMigrated,
        ];

        const derivedSetup = (
            verifyMigrationIdentity?: AuthCoordinatorConfig['verifyMigrationIdentity']
        ) =>
            setup({
                authProvider: { getCurrentUser: vi.fn().mockResolvedValue(legacyUser) },
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue(noRecord),
                },
                config: { legacyAccountThresholdMs: 5 * 60 * 1000, verifyMigrationIdentity },
            });

        const cachedSetup = (
            verifyMigrationIdentity: AuthCoordinatorConfig['verifyMigrationIdentity'],
            serverStatus: ServerKeyStatus = noRecord
        ) =>
            setup({
                keyDerivation: { fetchServerKeyStatus: vi.fn().mockResolvedValue(serverStatus) },
                config: {
                    getCachedPrivateKey: vi.fn().mockResolvedValue('cached-pk'),
                    didFromPrivateKey: vi.fn().mockResolvedValue('did:key:zCached'),
                    verifyMigrationIdentity,
                },
            });

        it('refuses without writing when the key does not match the DID the server holds', async () => {
            const verifyMigrationIdentity = vi.fn();
            const { coordinator, keyDerivation } = setup({
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        ...defaultServerStatus,
                        needsMigration: true,
                        primaryDid: 'did:key:zServer',
                    } satisfies ServerKeyStatus),
                },
                config: { verifyMigrationIdentity },
            });

            await coordinator.initialize();
            const result = await coordinator.migrate('other-key', 'did:key:zOther');

            expect(result).toMatchObject({ status: 'error', canRetry: false });
            if (result.status === 'error') {
                expect(result.error).toContain('MIGRATION_IDENTITY_MISMATCH');
            }
            for (const write of writes(keyDerivation)) expect(write).not.toHaveBeenCalled();
            // The server's DID is authoritative; the app verifier is not consulted.
            expect(verifyMigrationIdentity).not.toHaveBeenCalled();
        });

        it('migrates an archive key with an expected DID without invoking the verifier', async () => {
            const verifyMigrationIdentity = vi.fn();
            const { coordinator, keyDerivation } = derivedSetup(verifyMigrationIdentity);
            await coordinator.initialize();
            coordinator.setMigrationData({
                web3AuthKey: 'archive-key',
                source: 'archive',
                expectedDid: 'did:key:zArchive',
            });

            const result = await coordinator.migrate('archive-key', 'did:key:zArchive');
            expect(result.status).toBe('ready');
            expect(keyDerivation.storeAuthShare).toHaveBeenCalled();
            expect(verifyMigrationIdentity).not.toHaveBeenCalled();
        });

        it('preserves the server DID and refuses a differing archive key without writes', async () => {
            const verifyMigrationIdentity = vi.fn();
            const { coordinator, keyDerivation } = setup({
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        ...defaultServerStatus,
                        needsMigration: true,
                        primaryDid: 'did:key:zServer',
                    } satisfies ServerKeyStatus),
                },
                config: { verifyMigrationIdentity },
            });
            await coordinator.initialize();
            coordinator.setMigrationData({ web3AuthKey: 'archive-key', source: 'archive' });
            expect(coordinator.getState()).toMatchObject({
                status: 'needs_migration',
                migrationData: { expectedDid: 'did:key:zServer' },
            });

            const result = await coordinator.migrate('archive-key', 'did:key:zArchive');
            expect(result).toMatchObject({ status: 'error', canRetry: false });
            if (result.status === 'error')
                expect(result.error).toContain('MIGRATION_IDENTITY_MISMATCH');
            for (const write of writes(keyDerivation)) expect(write).not.toHaveBeenCalled();
            expect(verifyMigrationIdentity).not.toHaveBeenCalled();
        });

        it('refuses without writing when the verifier reports a mismatch', async () => {
            const verifyMigrationIdentity = vi.fn().mockResolvedValue('mismatch');
            const { coordinator, keyDerivation } = derivedSetup(verifyMigrationIdentity);

            await coordinator.initialize();
            coordinator.setMigrationData({ web3AuthKey: 'derived-key', source: 'derived' });
            const result = await coordinator.migrate('derived-key', 'did:key:zDerived');

            expect(verifyMigrationIdentity).toHaveBeenCalledWith({
                privateKey: 'derived-key',
                did: 'did:key:zDerived',
                source: 'derived',
            });
            expect(result).toMatchObject({ status: 'error', canRetry: false });
            for (const write of writes(keyDerivation)) expect(write).not.toHaveBeenCalled();
        });

        it.each(['match', 'unknown'] as const)(
            'migrates a derived key when the verifier reports %s',
            async verdict => {
                const { coordinator, keyDerivation } = derivedSetup(
                    vi.fn().mockResolvedValue(verdict)
                );

                await coordinator.initialize();
                expect(coordinator.getState().status).toBe('needs_migration');
                coordinator.setMigrationData({ web3AuthKey: 'derived-key', source: 'derived' });
                const result = await coordinator.migrate('derived-key', 'did:key:zDerived');

                expect(result).toMatchObject({
                    status: 'ready',
                    sssActivationState: 'provisional',
                });
                expect(keyDerivation.storeAuthShare).toHaveBeenCalled();
            }
        );

        it('treats a throwing verifier as unknown', async () => {
            const { coordinator, keyDerivation } = derivedSetup(
                vi.fn().mockRejectedValue(new Error('network down'))
            );

            await coordinator.initialize();
            coordinator.setMigrationData({ web3AuthKey: 'derived-key', source: 'derived' });
            const result = await coordinator.migrate('derived-key', 'did:key:zDerived');

            expect(result.status).toBe('ready');
            expect(keyDerivation.storeAuthShare).toHaveBeenCalled();
        });

        it('defers a cached key it cannot verify: ready on that key, nothing written', async () => {
            const { coordinator, keyDerivation } = cachedSetup(
                vi.fn().mockResolvedValue('unknown')
            );

            const initial = await coordinator.initialize();
            expect(initial).toMatchObject({
                status: 'needs_migration',
                migrationData: { web3AuthKey: 'cached-pk', source: 'cached' },
            });

            const result = await coordinator.migrate('cached-pk', 'did:key:zCached');

            expect(result).toMatchObject({
                status: 'ready',
                did: 'did:key:zCached',
                privateKey: 'cached-pk',
                sssActivationState: null,
            });
            for (const write of writes(keyDerivation)) expect(write).not.toHaveBeenCalled();
        });

        it("drops another account's cached key and waits for a derived one", async () => {
            const { coordinator, keyDerivation } = cachedSetup(
                vi.fn().mockResolvedValue('mismatch')
            );

            await coordinator.initialize();
            const result = await coordinator.migrate('cached-pk', 'did:key:zCached');

            expect(result.status).toBe('needs_migration');
            if (result.status === 'needs_migration') {
                expect(result.migrationData?.web3AuthKey).toBeUndefined();
                expect(result.migrationData?.source).toBeUndefined();
            }
            for (const write of writes(keyDerivation)) expect(write).not.toHaveBeenCalled();
        });

        it('also drops a cached key that conflicts with the server DID', async () => {
            const { coordinator, keyDerivation } = cachedSetup(vi.fn(), {
                ...defaultServerStatus,
                needsMigration: true,
                primaryDid: 'did:key:zServer',
            });

            await coordinator.initialize();
            const result = await coordinator.migrate('cached-pk', 'did:key:zCached');

            expect(result).toMatchObject({
                status: 'needs_migration',
                migrationData: { expectedDid: 'did:key:zServer' },
            });
            for (const write of writes(keyDerivation)) expect(write).not.toHaveBeenCalled();

            // The derived key for the signed-in account then migrates normally.
            coordinator.setMigrationData({ web3AuthKey: 'derived-key', source: 'derived' });
            const derived = await coordinator.migrate('derived-key', 'did:key:zServer');
            expect(derived.status).toBe('ready');
        });

        it('keeps the unchecked behavior when no verifier is configured', async () => {
            const { coordinator, keyDerivation } = derivedSetup();

            await coordinator.initialize();
            const result = await coordinator.migrate('derived-key', 'did:key:zDerived');

            expect(result.status).toBe('ready');
            expect(keyDerivation.storeAuthShare).toHaveBeenCalled();
        });
    });

    // -----------------------------------------------------------------------
    // initialize() — provisional migration on a device without its share
    // -----------------------------------------------------------------------

    describe('initialize() — provisional migration without a local share', () => {
        const provisionalStatus: ServerKeyStatus = {
            ...defaultServerStatus,
            needsMigration: true,
            primaryDid: 'did:key:zLegacy',
            sssActivationState: 'provisional',
        };

        it('re-derives the legacy key instead of asking for recovery, bound to the server DID', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue(provisionalStatus),
                },
            });

            const result = await coordinator.initialize();

            expect(result).toMatchObject({
                status: 'needs_migration',
                migrationData: { expectedDid: 'did:key:zLegacy' },
            });
        });

        it('still connects normally on the device that holds the share', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(true),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue(provisionalStatus),
                },
                config: { didFromPrivateKey: vi.fn().mockResolvedValue('did:key:zLegacy') },
            });

            const result = await coordinator.initialize();

            expect(result).toMatchObject({
                status: 'ready',
                did: 'did:key:zLegacy',
                sssActivationState: 'provisional',
            });
        });

        it('re-derives a provisional account whose local share is stale', async () => {
            const { coordinator, keyDerivation } = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(true),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue(provisionalStatus),
                },
                config: { didFromPrivateKey: vi.fn().mockResolvedValue('did:key:zOtherShare') },
            });

            const result = await coordinator.initialize();

            expect(keyDerivation.clearLocalKeys).toHaveBeenCalledWith({ preservePending: true });
            expect(result).toMatchObject({
                status: 'needs_migration',
                migrationData: { expectedDid: 'did:key:zLegacy', provisionalRederive: true },
            });
        });

        it('uses the re-derived key without re-splitting shares', async () => {
            const { coordinator, keyDerivation } = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue(provisionalStatus),
                },
            });

            await coordinator.initialize();
            coordinator.setMigrationData({ web3AuthKey: 'legacy-key', source: 'derived' });
            const result = await coordinator.migrate('legacy-key', 'did:key:zLegacy');

            expect(result).toMatchObject({
                status: 'ready',
                did: 'did:key:zLegacy',
                privateKey: 'legacy-key',
                sssActivationState: 'provisional',
            });
            expect(keyDerivation.storeAuthShare).not.toHaveBeenCalled();
            expect(keyDerivation.storeLocalKey).not.toHaveBeenCalled();
            expect(keyDerivation.markMigrated).not.toHaveBeenCalled();
        });

        it('refuses a re-derived key that does not match the server DID', async () => {
            const { coordinator, keyDerivation } = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue(provisionalStatus),
                },
            });

            await coordinator.initialize();
            coordinator.setMigrationData({ web3AuthKey: 'wrong-key', source: 'derived' });
            const result = await coordinator.migrate('wrong-key', 'did:key:zWrong');

            expect(result).toMatchObject({ status: 'error', canRetry: false });
            expect(keyDerivation.storeAuthShare).not.toHaveBeenCalled();
        });

        it('falls back to the recovery state it replaced', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue(provisionalStatus),
                },
            });

            await coordinator.initialize();
            const result = coordinator.fallBackToRecovery();

            expect(result).toMatchObject({
                status: 'needs_recovery',
                recoveryReason: 'new_device',
                sssActivationState: 'provisional',
                expectedDid: 'did:key:zLegacy',
            });
            // Single use: a second call leaves the state alone.
            expect(coordinator.fallBackToRecovery()).toBe(result);
        });

        it('does not offer a recovery fallback to a non-provisional migration', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        ...defaultServerStatus,
                        needsMigration: true,
                    } satisfies ServerKeyStatus),
                },
            });

            const initial = await coordinator.initialize();
            expect(initial.status).toBe('needs_migration');
            if (initial.status === 'needs_migration') {
                expect(initial.migrationData?.provisionalRederive).toBeUndefined();
            }
            expect(coordinator.fallBackToRecovery().status).toBe('needs_migration');
        });

        it('does not re-derive an active (non-legacy) account', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        ...defaultServerStatus,
                        sssActivationState: 'provisional',
                    } satisfies ServerKeyStatus),
                },
            });

            const result = await coordinator.initialize();

            expect(result).toMatchObject({
                status: 'needs_recovery',
                recoveryReason: 'new_device',
            });
        });
    });

    describe('activate()', () => {
        it('commits a provisional ready state and marks it active', async () => {
            const activate = vi.fn().mockResolvedValue(undefined);
            const signDidAuthVp = vi.fn().mockResolvedValue('did-auth-vp');
            const { coordinator } = setup({
                config: { signDidAuthVp },
                keyDerivation: {
                    activate,
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        ...defaultServerStatus,
                        sssActivationState: 'provisional',
                    } satisfies ServerKeyStatus),
                },
            });

            const initialized = await coordinator.initialize();
            expect(initialized.status).toBe('ready');

            const activated = await coordinator.activate();

            expect(activate).toHaveBeenCalledWith('mock-token', 'firebase', 'did-auth-vp');
            expect(activated).toMatchObject({
                status: 'ready',
                sssActivationState: 'active',
            });
        });

        it('rejects activation outside a provisional ready state', async () => {
            const { coordinator } = setup();

            await expect(coordinator.activate()).rejects.toThrow(
                'Cannot activate key in state: idle'
            );
        });
    });

    // -----------------------------------------------------------------------
    // setMigrationData()
    // -----------------------------------------------------------------------

    describe('setMigrationData()', () => {
        const setupForMigration = () =>
            setup({
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: true,
                        needsMigration: true,
                        primaryDid: 'did:key:zOld',
                        recoveryMethods: [],
                        authShare: 'old-share',
                        shareVersion: 1,
                    } satisfies ServerKeyStatus),
                },
            });

        it('attaches data to the needs_migration state', async () => {
            const { coordinator, stateChanges } = setupForMigration();

            await coordinator.initialize();
            expect(coordinator.getState().status).toBe('needs_migration');

            coordinator.setMigrationData({ web3AuthKey: 'extracted-key-abc' });

            const state = coordinator.getState();

            expect(state.status).toBe('needs_migration');

            if (state.status === 'needs_migration') {
                expect(state.migrationData).toEqual({
                    expectedDid: 'did:key:zOld',
                    web3AuthKey: 'extracted-key-abc',
                });
            }

            // Verify onStateChange was called with the updated state
            const lastChange = stateChanges[stateChanges.length - 1];
            expect(lastChange.status).toBe('needs_migration');

            if (lastChange.status === 'needs_migration') {
                expect(lastChange.migrationData?.web3AuthKey).toBe('extracted-key-abc');
            }
        });

        it('merges with existing migration data', async () => {
            const { coordinator } = setupForMigration();

            await coordinator.initialize();

            coordinator.setMigrationData({ web3AuthKey: 'key-1' });
            coordinator.setMigrationData({ extraInfo: 'something' });

            const state = coordinator.getState();

            if (state.status === 'needs_migration') {
                expect(state.migrationData).toEqual({
                    expectedDid: 'did:key:zOld',
                    web3AuthKey: 'key-1',
                    extraInfo: 'something',
                });
            }
        });

        it('throws when called in wrong state', () => {
            const { coordinator } = setup();

            expect(() => coordinator.setMigrationData({ key: 'val' })).toThrow(
                'Cannot set migration data in state: idle'
            );
        });
    });

    // -----------------------------------------------------------------------
    // recover()
    // -----------------------------------------------------------------------

    describe('recover()', () => {
        const setupForRecovery = () => {
            const recoveryMethods = [{ type: 'passkey' as const, createdAt: new Date() }];

            return setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: true,
                        needsMigration: false,
                        primaryDid: 'did:key:z123',
                        recoveryMethods,
                        authShare: 'server-share',
                        shareVersion: 1,
                    } satisfies ServerKeyStatus),
                    executeRecovery: vi
                        .fn()
                        .mockResolvedValue({ privateKey: 'recovered-pk', did: 'did:key:z123' }),
                },
                config: {
                    didFromPrivateKey: vi.fn().mockResolvedValue('did:key:z123'),
                },
            });
        };

        it('delegates to strategy.executeRecovery and reaches ready', async () => {
            const { coordinator, keyDerivation } = setupForRecovery();

            await coordinator.initialize();
            expect(coordinator.getState().status).toBe('needs_recovery');

            const input = { method: 'passkey', credentialId: 'test-cred-123' };
            const result = await coordinator.recover(input);

            expect(result.status).toBe('ready');

            if (result.status === 'ready') {
                expect(result.privateKey).toBe('recovered-pk');
                expect(result.did).toBe('did:key:z123');
            }

            expect(keyDerivation.executeRecovery).toHaveBeenCalledWith({
                token: 'mock-token',
                providerType: 'firebase',
                input,
                didFromPrivateKey: expect.any(Function),
                options: { recoveryEmail: mockUser.email, recoveryLanguage: undefined },
            });
        });

        it('throws when called in wrong state', async () => {
            const { coordinator } = setup();

            await expect(
                coordinator.recover({ method: 'passkey', credentialId: 'test-cred' })
            ).rejects.toThrow('Cannot recover in state: idle');
        });

        it('goes to error when strategy rejects due to stale share (DID mismatch)', async () => {
            const s = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: true,
                        needsMigration: false,
                        primaryDid: 'did:key:zExpected',
                        recoveryMethods: [{ type: 'email' as const, createdAt: new Date() }],
                        authShare: 'server-share',
                        shareVersion: 1,
                    } satisfies ServerKeyStatus),
                    // Strategy now validates DID before rotating and throws on mismatch
                    executeRecovery: vi
                        .fn()
                        .mockRejectedValue(
                            new Error(
                                'Recovery produced an incorrect key. The recovery key may be outdated. Please try a different recovery method.'
                            )
                        ),
                },
            });

            await s.coordinator.initialize();
            expect(s.coordinator.getState().status).toBe('needs_recovery');

            const result = await s.coordinator.recover({
                method: 'email',
                emailShare: 'stale-share',
            });

            expect(result.status).toBe('error');

            if (result.status === 'error') {
                expect(result.error).toContain('Recovery produced an incorrect key');
                expect(result.error).toContain('outdated');
                expect(result.previousState?.status).toBe('needs_recovery');
            }
        });

        it('goes to error when strategy.executeRecovery fails', async () => {
            const s = setup({
                keyDerivation: {
                    hasLocalKey: vi.fn().mockResolvedValue(false),
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: true,
                        needsMigration: false,
                        primaryDid: 'did:key:z123',
                        recoveryMethods: [{ type: 'passkey' as const, createdAt: new Date() }],
                        authShare: 'server-share',
                        shareVersion: 1,
                    } satisfies ServerKeyStatus),
                    executeRecovery: vi
                        .fn()
                        .mockRejectedValue(new Error('No auth share found on server')),
                },
            });

            await s.coordinator.initialize();

            const result = await s.coordinator.recover({
                method: 'passkey',
                credentialId: 'bad-cred',
            });

            expect(result.status).toBe('error');

            if (result.status === 'error') {
                expect(result.error).toBe('No auth share found on server');
                expect(result.previousState?.status).toBe('needs_recovery');
                // retry() restores this previousState -- a cleared expectedDid
                // would permanently strand Nitro escrow recovery after one
                // unrelated failed attempt.
                expect(result.previousState).toMatchObject({ expectedDid: 'did:key:z123' });
            }
        });
    });

    // -----------------------------------------------------------------------
    // logout()
    // -----------------------------------------------------------------------

    describe('logout()', () => {
        it('records sign-out and cleanup phases in order without account data', async () => {
            const { coordinator } = setup({ config: { onLogout: vi.fn() } });
            await coordinator.initialize();
            logoutLogs.info.mockClear();

            await coordinator.logout();

            const phases = logoutLogs.info.mock.calls
                .filter(([message]) => message === 'Logout phase completed')
                .map(([, context]) => context.phase);
            expect(phases).toEqual([
                'pending_recovery',
                'provider_sign_out',
                'key_cleanup',
                'app_cleanup',
            ]);
            expect(logoutLogs.info).toHaveBeenCalledWith(
                'Logout completed',
                expect.objectContaining({
                    logoutAttemptId: expect.any(Number),
                    elapsedMs: expect.any(Number),
                })
            );
            const serialized = JSON.stringify(logoutLogs.info.mock.calls);
            expect(serialized).not.toContain(mockUser.email);
            expect(serialized).not.toContain(mockUser.id);
            expect(serialized).not.toContain('local-key-abc');
        });

        it('logs the failed phase and propagates the original sign-out failure before app cleanup', async () => {
            const failure = new Error('secret-token-private@example.org');
            const onLogout = vi.fn();
            const { coordinator } = setup({
                authProvider: { signOut: vi.fn().mockRejectedValue(failure) },
                config: { onLogout },
            });
            await coordinator.initialize();
            logoutLogs.error.mockClear();

            await expect(coordinator.logout()).rejects.toBe(failure);

            expect(onLogout).not.toHaveBeenCalled();
            expect(logoutLogs.error).toHaveBeenCalledExactlyOnceWith(
                'Logout failed',
                expect.objectContaining({ phase: 'provider_sign_out', errorType: 'error' })
            );
            expect(JSON.stringify(logoutLogs.error.mock.calls)).not.toContain(failure.message);
        });

        it('signs out, calls cleanup + onLogout, preserves device share, and returns to idle', async () => {
            const onLogout = vi.fn().mockResolvedValue(undefined);

            const { coordinator, authProvider, keyDerivation } = setup({
                config: { onLogout },
            });

            await coordinator.initialize();
            expect(coordinator.getState().status).toBe('ready');

            await coordinator.logout();

            expect(authProvider.signOut).toHaveBeenCalled();
            expect(keyDerivation.clearLocalKeys).not.toHaveBeenCalled();
            expect(keyDerivation.cleanup).toHaveBeenCalled();
            expect(onLogout).toHaveBeenCalled();
            expect(coordinator.getState().status).toBe('idle');
        });

        it('works without onLogout callback', async () => {
            const { coordinator } = setup();

            await coordinator.initialize();
            await coordinator.logout();

            expect(coordinator.getState().status).toBe('idle');
        });
    });

    // -----------------------------------------------------------------------
    // forgetDevice()
    // -----------------------------------------------------------------------

    describe('forgetDevice()', () => {
        it('clears local keys (device share)', async () => {
            const { coordinator, keyDerivation } = setup();

            await coordinator.initialize();
            expect(coordinator.getState().status).toBe('ready');

            await coordinator.forgetDevice();

            expect(keyDerivation.clearLocalKeys).toHaveBeenCalled();
        });
    });

    // -----------------------------------------------------------------------
    // retry()
    // -----------------------------------------------------------------------

    describe('retry()', () => {
        it('returns current state if not in error', async () => {
            const { coordinator } = setup();

            const result = await coordinator.retry();

            expect(result.status).toBe('idle');
        });

        it('re-initializes from error state', async () => {
            const { coordinator } = setup({
                authProvider: {
                    getCurrentUser: vi
                        .fn()
                        // First call fails
                        .mockRejectedValueOnce(new Error('Network failure'))
                        // Second call succeeds
                        .mockResolvedValueOnce(mockUser),
                },
            });

            const errorResult = await coordinator.initialize();
            expect(errorResult.status).toBe('error');

            const retryResult = await coordinator.retry();
            expect(retryResult.status).toBe('ready');
        });
    });

    // -----------------------------------------------------------------------
    // getIdToken force-refresh (LC-1738 regression)
    // -----------------------------------------------------------------------

    describe('getIdToken force-refresh', () => {
        it('passes forceRefresh=true to getIdToken during initialize (auth-provider path)', async () => {
            const getIdToken = vi.fn().mockResolvedValue('fresh-token');

            const { coordinator } = setup({
                authProvider: { getIdToken },
            });

            await coordinator.initialize();

            expect(getIdToken).toHaveBeenCalledWith(true);
        });

        it('passes forceRefresh=true to getIdToken on retry after error', async () => {
            const getIdToken = vi.fn().mockResolvedValue('fresh-token');

            const { coordinator } = setup({
                authProvider: {
                    getIdToken,
                    getCurrentUser: vi
                        .fn()
                        .mockRejectedValueOnce(new Error('Transient failure'))
                        .mockResolvedValueOnce(mockUser),
                },
            });

            await coordinator.initialize();

            getIdToken.mockClear();

            await coordinator.retry();

            expect(getIdToken).toHaveBeenCalledWith(true);
        });

        it('passes forceRefresh=true to getIdToken during setupNewKey', async () => {
            const getIdToken = vi.fn().mockResolvedValue('fresh-token');

            const { coordinator } = setup({
                authProvider: { getIdToken },
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: false,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    } satisfies ServerKeyStatus),
                },
            });

            await coordinator.initialize();

            getIdToken.mockClear();

            await coordinator.setupNewKey('new-private-key', 'did:key:zNew');

            expect(getIdToken).toHaveBeenCalledWith(true);
        });
    });

    // -----------------------------------------------------------------------
    // verifyKeyIntegrity()
    // -----------------------------------------------------------------------

    describe('verifyKeyIntegrity()', () => {
        it('returns false when not in ready state', async () => {
            const { coordinator } = setup();

            const result = await coordinator.verifyKeyIntegrity();

            expect(result).toBe(false);
        });

        it('returns true when keys verify successfully', async () => {
            const mockVerifyKeys = vi.fn().mockResolvedValue(true);

            const { coordinator } = setup({
                keyDerivation: {
                    verifyKeys: mockVerifyKeys,
                },
            });

            await coordinator.initialize();
            expect(coordinator.getState().status).toBe('ready');

            const result = await coordinator.verifyKeyIntegrity();

            expect(result).toBe(true);
            expect(mockVerifyKeys).toHaveBeenCalled();
        });

        it('returns false when key verification fails', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    verifyKeys: vi.fn().mockResolvedValue(false),
                },
            });

            await coordinator.initialize();

            const result = await coordinator.verifyKeyIntegrity();

            expect(result).toBe(false);
        });

        it('falls back to DID comparison when verifyKeys is not available', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    verifyKeys: undefined,
                },
                config: {
                    didFromPrivateKey: vi.fn().mockResolvedValue('did:key:z123'),
                },
            });

            await coordinator.initialize();

            const result = await coordinator.verifyKeyIntegrity();

            expect(result).toBe(true);
        });
    });

    // -----------------------------------------------------------------------
    // onStateChange callback
    // -----------------------------------------------------------------------

    describe('onStateChange', () => {
        it('fires for every state transition during initialize', async () => {
            const { coordinator, onStateChange } = setup();

            await coordinator.initialize();

            // authenticating, authenticated, checking_key_status, deriving_key, ready
            expect(onStateChange).toHaveBeenCalledTimes(5);
        });

        it('fires for transitions during setupNewKey', async () => {
            const { coordinator, onStateChange } = setup({
                keyDerivation: {
                    fetchServerKeyStatus: vi.fn().mockResolvedValue({
                        exists: false,
                        needsMigration: false,
                        primaryDid: null,
                        recoveryMethods: [],
                        authShare: null,
                        shareVersion: null,
                    } satisfies ServerKeyStatus),
                },
            });

            await coordinator.initialize();

            const callsBefore = onStateChange.mock.calls.length;

            await coordinator.setupNewKey('key', 'did');

            // deriving_key, ready
            expect(onStateChange.mock.calls.length - callsBefore).toBe(2);
        });
    });

    // -----------------------------------------------------------------------
    // refreshAuthSession
    // -----------------------------------------------------------------------

    describe('refreshAuthSession()', () => {
        it('returns true and updates authSessionValid when refreshSession() succeeds', async () => {
            const { coordinator, onStateChange } = setup({
                authProvider: {
                    refreshSession: vi.fn().mockResolvedValue(true),
                },
            });

            await coordinator.initialize();

            // Manually simulate expired session by re-initializing state
            const readyState = coordinator.getState();

            expect(readyState.status).toBe('ready');

            const result = await coordinator.refreshAuthSession();

            expect(result).toBe(true);

            const finalState = coordinator.getState();

            expect(finalState.status).toBe('ready');

            if (finalState.status === 'ready') {
                expect(finalState.authSessionValid).toBe(true);
            }
        });

        it('falls back to getIdToken() when refreshSession is not available', async () => {
            const getIdToken = vi.fn().mockResolvedValue('fresh-token');

            const { coordinator } = setup({
                authProvider: {
                    getIdToken,
                    // No refreshSession method
                },
            });

            await coordinator.initialize();

            const result = await coordinator.refreshAuthSession();

            expect(result).toBe(true);
        });

        it('returns false when both refreshSession and getIdToken fail', async () => {
            const { coordinator } = setup({
                authProvider: {
                    refreshSession: vi.fn().mockResolvedValue(false),
                    getIdToken: vi
                        .fn()
                        .mockResolvedValueOnce('token-for-init') // used during initialize
                        .mockRejectedValue(new Error('Token expired')),
                },
            });

            await coordinator.initialize();

            const result = await coordinator.refreshAuthSession();

            expect(result).toBe(false);
        });

        it('returns false when not in ready state', async () => {
            const { coordinator } = setup();

            // Don't initialize — state is 'idle'
            const result = await coordinator.refreshAuthSession();

            expect(result).toBe(false);
        });

        it('updates authUser after successful refresh', async () => {
            const updatedUser: AuthUser = {
                id: 'user-1',
                email: 'updated@example.com',
                providerType: 'firebase',
            };

            const { coordinator } = setup({
                authProvider: {
                    refreshSession: vi.fn().mockResolvedValue(true),
                    getCurrentUser: vi
                        .fn()
                        .mockResolvedValueOnce(mockUser) // during initialize
                        .mockResolvedValue(updatedUser), // during refresh
                },
            });

            await coordinator.initialize();

            await coordinator.refreshAuthSession();

            const state = coordinator.getState();

            if (state.status === 'ready') {
                expect(state.authUser?.email).toBe('updated@example.com');
            }
        });
    });

    describe('lost login identity recovery', () => {
        it('moves from recovery email verification to awaiting a replacement login', async () => {
            const recoveryMethods = [{ type: 'phrase', createdAt: new Date() }];
            const startIdentityRecovery = vi.fn().mockResolvedValue(undefined);
            const verifyIdentityRecovery = vi.fn().mockResolvedValue({
                recoverySessionToken: 'recovery-session-token',
                recoveryMethods,
            });
            const prepareIdentityRecovery = vi.fn().mockResolvedValue({
                privateKey: 'recovered-private-key',
                did: 'did:key:z123',
            });
            const { coordinator } = setup({
                keyDerivation: {
                    startIdentityRecovery,
                    verifyIdentityRecovery,
                    prepareIdentityRecovery,
                },
            });

            coordinator.beginIdentityRecovery();
            expect(coordinator.getState()).toMatchObject({
                status: 'identity_recovery',
                phase: 'enter_email',
            });

            await coordinator.sendIdentityRecoveryCode('recovery@example.com');
            expect(coordinator.getState()).toMatchObject({
                status: 'identity_recovery',
                phase: 'verify_email',
                email: 'recovery@example.com',
            });

            await coordinator.verifyIdentityRecoveryCode('123456');
            expect(coordinator.getState()).toMatchObject({
                status: 'identity_recovery',
                phase: 'choose_method',
                recoveryMethods,
            });

            await coordinator.prepareIdentityRecovery({ method: 'phrase', phrase: 'word' });
            expect(prepareIdentityRecovery).toHaveBeenCalledWith({
                recoverySessionToken: 'recovery-session-token',
                input: { method: 'phrase', phrase: 'word' },
                didFromPrivateKey: expect.any(Function),
            });
            expect(coordinator.getState()).toMatchObject({
                status: 'identity_recovery',
                phase: 'new_login',
                recoveredDid: 'did:key:z123',
            });

            coordinator.continueIdentityRecoveryLogin();
            expect(coordinator.getState()).toEqual({
                status: 'awaiting_rebind',
                did: 'did:key:z123',
            });
        });

        // Regression for the P1 finding: a verified no-provider identity-recovery
        // session must still carry the account's DID into a Nitro escrow hold
        // start/restart, since the server guard rejects every Nitro start without it.
        it('forwards the verified DID to startEscrowRecovery on start and restart without a provider session', async () => {
            const recoveryMethods = [{ type: 'escrow', createdAt: new Date() }];
            const verifyIdentityRecovery = vi.fn().mockResolvedValue({
                recoverySessionToken: 'recovery-session-token',
                recoveryMethods,
                primaryDid: 'did:key:zRecovered',
            });
            const startEscrowRecovery = vi.fn().mockResolvedValue({ holdId: 'hold' });
            const { coordinator } = setup({
                keyDerivation: {
                    startIdentityRecovery: vi.fn().mockResolvedValue(undefined),
                    verifyIdentityRecovery,
                    startEscrowRecovery,
                },
            });

            coordinator.beginIdentityRecovery();
            await coordinator.sendIdentityRecoveryCode('recovery@example.com');
            await coordinator.verifyIdentityRecoveryCode('123456');
            expect(coordinator.getState()).toMatchObject({
                status: 'identity_recovery',
                phase: 'choose_method',
                recoverySessionToken: 'recovery-session-token',
                expectedDid: 'did:key:zRecovered',
            });

            await coordinator.startEscrowRecovery();
            expect(startEscrowRecovery).toHaveBeenNthCalledWith(1, {
                recoverySessionToken: 'recovery-session-token',
                expectedDid: 'did:key:zRecovered',
                options: undefined,
            });

            await coordinator.startEscrowRecovery({ restart: true });
            expect(startEscrowRecovery).toHaveBeenNthCalledWith(2, {
                recoverySessionToken: 'recovery-session-token',
                expectedDid: 'did:key:zRecovered',
                options: { restart: true },
            });
        });

        it('normalizes a null verified DID to undefined rather than forwarding null', async () => {
            const recoveryMethods = [{ type: 'escrow', createdAt: new Date() }];
            const startEscrowRecovery = vi.fn().mockResolvedValue({ holdId: 'hold' });
            const { coordinator } = setup({
                keyDerivation: {
                    startIdentityRecovery: vi.fn().mockResolvedValue(undefined),
                    verifyIdentityRecovery: vi.fn().mockResolvedValue({
                        recoverySessionToken: 'recovery-session-token',
                        recoveryMethods,
                        primaryDid: null,
                    }),
                    startEscrowRecovery,
                },
            });

            coordinator.beginIdentityRecovery();
            await coordinator.sendIdentityRecoveryCode('recovery@example.com');
            await coordinator.verifyIdentityRecoveryCode('123456');
            expect(coordinator.getState().status).toBe('identity_recovery');
            expect(
                (coordinator.getState() as { expectedDid?: string }).expectedDid
            ).toBeUndefined();

            await coordinator.startEscrowRecovery();
            expect(startEscrowRecovery).toHaveBeenCalledWith({
                recoverySessionToken: 'recovery-session-token',
                expectedDid: undefined,
                options: undefined,
            });
        });

        it('binds the replacement login and exposes the recovered key only after rotation', async () => {
            const completeIdentityRecovery = vi.fn().mockResolvedValue({
                privateKey: 'rotated-private-key',
                did: 'did:key:z123',
            });
            const { coordinator, authProvider } = setup({
                keyDerivation: {
                    hasPendingIdentityRecovery: vi.fn().mockReturnValue(true),
                    completeIdentityRecovery,
                },
                config: { getRecoveryLanguage: () => 'fr' },
            });

            const result = await coordinator.initialize();

            expect(result.status).toBe('identity_recovery_success');
            expect(completeIdentityRecovery).toHaveBeenCalledWith({
                token: 'mock-token',
                providerType: 'firebase',
                signDidAuthVp: undefined,
                options: { recoveryEmail: mockUser.email, recoveryLanguage: 'fr' },
            });
            expect(authProvider.getCurrentUser).toHaveBeenCalled();
            expect(result).toMatchObject({
                privateKey: 'rotated-private-key',
                did: 'did:key:z123',
                authUser: mockUser,
            });
        });

        it.each(['provisional', 'active', undefined] as const)(
            'preserves the server activation state %s when finishing identity recovery',
            async sssActivationState => {
                const fetchServerKeyStatus = vi.fn().mockResolvedValue({
                    exists: true,
                    sssActivationState,
                    recoveryMethods: [],
                });
                const { coordinator } = setup({
                    keyDerivation: {
                        hasPendingIdentityRecovery: vi.fn().mockReturnValue(true),
                        completeIdentityRecovery: vi.fn().mockResolvedValue({
                            privateKey: 'rotated-private-key',
                            did: 'did:key:z123',
                        }),
                        fetchServerKeyStatus,
                    },
                });

                await coordinator.initialize();
                expect(fetchServerKeyStatus).toHaveBeenCalledWith('mock-token', 'firebase');
                expect(coordinator.finishIdentityRecovery()).toMatchObject({
                    status: 'ready',
                    privateKey: 'rotated-private-key',
                    did: 'did:key:z123',
                    authSessionValid: true,
                    sssActivationState: sssActivationState ?? 'provisional',
                });
            }
        );

        it('keeps a successful rebind provisional if the activation status refresh fails', async () => {
            const { coordinator } = setup({
                keyDerivation: {
                    hasPendingIdentityRecovery: vi.fn().mockReturnValue(true),
                    completeIdentityRecovery: vi.fn().mockResolvedValue({
                        privateKey: 'rotated-private-key',
                        did: 'did:key:z123',
                    }),
                    fetchServerKeyStatus: vi
                        .fn()
                        .mockRejectedValue(new Error('Network unavailable')),
                },
            });

            await coordinator.initialize();
            expect(coordinator.finishIdentityRecovery()).toMatchObject({
                status: 'ready',
                privateKey: 'rotated-private-key',
                sssActivationState: 'provisional',
            });
        });

        it('returns to email entry when the one-shot recovery session was consumed', async () => {
            const recoveryMethods = [{ type: 'phrase', createdAt: new Date() }];
            const cancelIdentityRecovery = vi.fn();
            const { coordinator } = setup({
                keyDerivation: {
                    startIdentityRecovery: vi.fn().mockResolvedValue(undefined),
                    verifyIdentityRecovery: vi.fn().mockResolvedValue({
                        recoverySessionToken: 'recovery-session-token',
                        recoveryMethods,
                    }),
                    prepareIdentityRecovery: vi
                        .fn()
                        .mockRejectedValue(
                            new IdentityRecoverySessionConsumedError(
                                'Request a new recovery code and try again.'
                            )
                        ),
                    cancelIdentityRecovery,
                },
            });

            coordinator.beginIdentityRecovery();
            await coordinator.sendIdentityRecoveryCode('recovery@example.com');
            await coordinator.verifyIdentityRecoveryCode('123456');

            await expect(
                coordinator.prepareIdentityRecovery({
                    method: 'phrase',
                    phrase: 'valid phrase input',
                })
            ).rejects.toThrow('Request a new recovery code and try again.');

            const result = coordinator.getState();
            expect(result).toEqual({
                status: 'identity_recovery',
                phase: 'enter_email',
                email: 'recovery@example.com',
                recoveryMethods: [],
                error: 'Request a new recovery code and try again.',
            });
            expect(result).not.toHaveProperty('recoverySessionToken');
            expect(cancelIdentityRecovery).toHaveBeenCalledOnce();
        });

        it('keeps a valid session available after local recovery input validation fails', async () => {
            const recoveryMethods = [{ type: 'phrase', createdAt: new Date() }];
            const { coordinator } = setup({
                keyDerivation: {
                    startIdentityRecovery: vi.fn().mockResolvedValue(undefined),
                    verifyIdentityRecovery: vi.fn().mockResolvedValue({
                        recoverySessionToken: 'recovery-session-token',
                        recoveryMethods,
                    }),
                    prepareIdentityRecovery: vi
                        .fn()
                        .mockRejectedValue(new Error('Invalid recovery phrase')),
                },
            });

            coordinator.beginIdentityRecovery();
            await coordinator.sendIdentityRecoveryCode('recovery@example.com');
            await coordinator.verifyIdentityRecoveryCode('123456');

            await expect(
                coordinator.prepareIdentityRecovery({
                    method: 'phrase',
                    phrase: Array(25).fill('invalid').join(' '),
                })
            ).rejects.toThrow('Invalid recovery phrase');

            const result = coordinator.getState();
            expect(result).toMatchObject({
                status: 'identity_recovery',
                phase: 'choose_method',
                recoverySessionToken: 'recovery-session-token',
                recoveryMethods,
                error: 'Invalid recovery phrase',
            });
        });
    });

    // -----------------------------------------------------------------------
    // createAuthCoordinator factory
    // -----------------------------------------------------------------------

    describe('createAuthCoordinator()', () => {
        it('returns an AuthCoordinator instance', () => {
            const coordinator = createAuthCoordinator({
                authProvider: createMockAuthProvider(),
                keyDerivation: createMockKeyDerivation(),
            });

            expect(coordinator).toBeInstanceOf(AuthCoordinator);
        });
    });
});

// ---------------------------------------------------------------------------
// LC-2409: the personal email becomes the sign-in email and the escrow contact
// ---------------------------------------------------------------------------

describe('AuthCoordinator LC-2409 escrow contact', () => {
    const personalUser: AuthUser = { ...mockUser, email: 'personal@example.com' };
    /** An unsigned stand-in for a Firebase custom token with this `uid` claim. */
    const tokenFor = (uid: string): string =>
        `e30.${btoa(JSON.stringify({ uid })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.sig`;

    const ready = async (options: SetupOptions = {}) => {
        const result = setup({
            ...options,
            config: { signDidAuthVp: vi.fn(), confirmedContactStorage: null, ...options.config },
        });
        await result.coordinator.initialize();
        expect(result.coordinator.getState().status).toBe('ready');
        return result;
    };

    describe('refreshAccountContact()', () => {
        it('reauths with the custom token before any escrow call, clears escrowNoContactAccount and escrowEnrollment, awaits refreshEscrow, and the next enroll seals the new email', async () => {
            const order: string[] = [];
            let finishEnroll!: () => void;
            const ensureEscrowEnrollment = vi
                .fn()
                .mockImplementationOnce(async () => {
                    order.push('enroll:none');
                    return { enrolled: false, reason: 'no-contact' };
                })
                .mockImplementation(async (params: { options?: { recoveryEmail?: string } }) => {
                    order.push(`enroll:${params.options?.recoveryEmail}`);
                    await new Promise<void>(resolve => {
                        finishEnroll = resolve;
                    });
                    return { enrolled: true, changed: true, shareVersion: 2 };
                });
            const getEscrowEnrollmentState = vi.fn().mockResolvedValue({ state: 'not-enrolled' });
            const reauthenticateWithToken = vi.fn(async () => {
                order.push('reauth');
                return personalUser;
            });
            const placeholder = { ...mockUser, email: undefined };
            const { coordinator, stateChanges } = await ready({
                authProvider: {
                    getCurrentUser: vi.fn().mockResolvedValue(placeholder),
                    reauthenticateWithToken,
                },
                keyDerivation: { ensureEscrowEnrollment, getEscrowEnrollmentState },
            });
            await vi.waitFor(() =>
                expect(coordinator.getState()).toMatchObject({ escrowEnrollment: 'not-enrolled' })
            );
            // The no-contact result is cached: a plain refresh does not enroll again.
            await (
                coordinator as unknown as { refreshEscrow: (s: unknown) => Promise<void> }
            ).refreshEscrow(coordinator.getState());
            expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1);

            let settled = false;
            const refreshing = coordinator
                .refreshAccountContact({
                    expectedEmail: ' Personal@Example.com ',
                    customToken: tokenFor('user-1'),
                    primaryUid: 'user-1',
                })
                .then(result => {
                    settled = true;
                    return result;
                });
            await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(2));
            // Still waiting on the escrow refresh.
            await new Promise(resolve => setTimeout(resolve, 10));
            expect(settled).toBe(false);
            finishEnroll();
            await expect(refreshing).resolves.toBe('ok');

            expect(reauthenticateWithToken).toHaveBeenCalledWith(tokenFor('user-1'));
            expect(order).toEqual(['enroll:none', 'reauth', 'enroll:personal@example.com']);
            const published = stateChanges.find(
                state =>
                    state.status === 'ready' && state.authUser?.email === 'personal@example.com'
            );
            expect(published).toBeDefined();
            expect(published).not.toHaveProperty('escrowEnrollment', 'not-enrolled');
            expect(coordinator.getState()).toMatchObject({
                status: 'ready',
                authSessionValid: true,
                authUser: personalUser,
            });
        });

        it('mismatch leaves state unchanged', async () => {
            const reauthenticateWithToken = vi.fn().mockResolvedValue({
                ...mockUser,
                email: 'someone-else@example.com',
            });
            const ensureEscrowEnrollment = vi
                .fn()
                .mockResolvedValue({ enrolled: true, changed: false });
            const { coordinator } = await ready({
                authProvider: { reauthenticateWithToken },
                keyDerivation: { ensureEscrowEnrollment },
            });
            await vi.waitFor(() => expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1));
            const before = coordinator.getState();
            await expect(
                coordinator.refreshAccountContact({
                    expectedEmail: 'personal@example.com',
                    customToken: tokenFor('user-1'),
                    primaryUid: 'user-1',
                })
            ).resolves.toBe('mismatch');
            expect(coordinator.getState()).toBe(before);
            expect(ensureEscrowEnrollment).toHaveBeenCalledTimes(1);

            // Another user behind the session is a mismatch too.
            reauthenticateWithToken.mockResolvedValue({ ...personalUser, id: 'user-2' });
            await expect(
                coordinator.refreshAccountContact({
                    expectedEmail: 'personal@example.com',
                    customToken: tokenFor('user-1'),
                    primaryUid: 'user-1',
                })
            ).resolves.toBe('mismatch');
            expect(coordinator.getState()).toBe(before);
        });

        it('other-uid skips reauth', async () => {
            const reauthenticateWithToken = vi.fn().mockResolvedValue(personalUser);
            const { coordinator, authProvider } = await ready({
                authProvider: { reauthenticateWithToken },
            });
            const before = coordinator.getState();
            vi.mocked(authProvider.getCurrentUser).mockClear();
            await expect(
                coordinator.refreshAccountContact({
                    expectedEmail: 'personal@example.com',
                    customToken: tokenFor('user-T'),
                    primaryUid: 'user-T',
                })
            ).resolves.toBe('other-uid');
            expect(reauthenticateWithToken).not.toHaveBeenCalled();
            expect(authProvider.getCurrentUser).not.toHaveBeenCalled();
            expect(coordinator.getState()).toBe(before);
        });

        it('never signs in with a token for another uid, or one without primaryUid', async () => {
            const reauthenticateWithToken = vi.fn().mockResolvedValue(personalUser);
            const { coordinator } = await ready({ authProvider: { reauthenticateWithToken } });
            const before = coordinator.getState();
            // The session is user-1 (another login of the account), lca-api sends T's token.
            await expect(
                coordinator.refreshAccountContact({
                    expectedEmail: 'personal@example.com',
                    customToken: tokenFor('user-T'),
                    primaryUid: 'user-1',
                })
            ).resolves.toBe('other-uid');
            // A token always comes with the uid it is meant for.
            await expect(
                coordinator.refreshAccountContact({
                    expectedEmail: 'personal@example.com',
                    customToken: tokenFor('user-1'),
                })
            ).resolves.toBe('mismatch');
            // An unreadable token is refused too.
            await expect(
                coordinator.refreshAccountContact({
                    expectedEmail: 'personal@example.com',
                    customToken: 'not-a-token',
                    primaryUid: 'user-1',
                })
            ).resolves.toBe('mismatch');
            expect(reauthenticateWithToken).not.toHaveBeenCalled();
            expect(coordinator.getState()).toBe(before);
        });

        it('reads the uid of a JWT and of the E2E stand-in token', () => {
            expect(customTokenUid(tokenFor('uid-1'))).toBe('uid-1');
            expect(customTokenUid('e2e-custom-token-uid-2')).toBe('uid-2');
            expect(customTokenUid('a.b')).toBeUndefined();
            expect(customTokenUid('a.%%%.c')).toBeUndefined();
        });

        it('without expectedEmail (after a removal) accepts the restored email unconfirmed', async () => {
            const school: AuthUser = { ...mockUser, email: 'student@school.edu' };
            const reauthenticateWithToken = vi.fn().mockResolvedValue(school);
            const { coordinator } = await ready({ authProvider: { reauthenticateWithToken } });
            await expect(
                coordinator.refreshAccountContact({
                    customToken: tokenFor('user-1'),
                    primaryUid: 'user-1',
                })
            ).resolves.toBe('ok');
            expect(coordinator.getState()).toMatchObject({ authUser: school });
            expect(coordinator.getConfirmedContact()).toBeUndefined();
        });

        it('keeps an unapplied custom token for a retry, and forgets it once applied', async () => {
            const reauthenticateWithToken = vi
                .fn()
                .mockRejectedValueOnce(new Error('network'))
                .mockResolvedValue(personalUser);
            const { coordinator } = await ready({ authProvider: { reauthenticateWithToken } });
            expect(coordinator.getPendingAccountContact()).toBeUndefined();
            const params = {
                expectedEmail: 'personal@example.com',
                customToken: tokenFor('user-1'),
                primaryUid: 'user-1',
            };
            await expect(coordinator.refreshAccountContact(params)).resolves.toBe('mismatch');
            // Any surface (a remounted step, a reopened sheet) can retry it.
            expect(coordinator.getPendingAccountContact()).toEqual(params);
            await expect(
                coordinator.refreshAccountContact(coordinator.getPendingAccountContact()!)
            ).resolves.toBe('ok');
            expect(coordinator.getPendingAccountContact()).toBeUndefined();
        });

        it('logout forgets an unapplied custom token', async () => {
            const reauthenticateWithToken = vi.fn().mockRejectedValue(new Error('network'));
            const { coordinator } = await ready({ authProvider: { reauthenticateWithToken } });
            await coordinator.refreshAccountContact({
                customToken: tokenFor('user-1'),
                primaryUid: 'user-1',
            });
            expect(coordinator.getPendingAccountContact()).toBeDefined();
            await coordinator.logout();
            expect(coordinator.getPendingAccountContact()).toBeUndefined();
        });

        it('without a custom token reads the current user', async () => {
            const { coordinator, authProvider } = await ready();
            vi.mocked(authProvider.getCurrentUser).mockResolvedValue(personalUser);
            await expect(
                coordinator.refreshAccountContact({ expectedEmail: 'personal@example.com' })
            ).resolves.toBe('ok');
            expect(coordinator.getState()).toMatchObject({ authUser: personalUser });
        });
    });

    describe('confirmEscrowPin() / resealEscrowContact()', () => {
        const strategy = () => ({
            confirmEscrowPin: vi.fn().mockResolvedValue(undefined),
            resealEscrowContact: vi.fn().mockResolvedValue(undefined),
        });

        it('confirmEscrowPin sends the PIN to the strategy confirm (replace + keep, no new PIN) with the session email', async () => {
            const methods = strategy();
            const setEscrowPin = vi.fn();
            const { coordinator } = await ready({
                authProvider: { getCurrentUser: vi.fn().mockResolvedValue(personalUser) },
                keyDerivation: { ...methods, setEscrowPin },
                config: { getRecoveryLanguage: () => 'en' },
            });
            coordinator.rememberConfirmedContact('Personal@Example.com');
            await coordinator.confirmEscrowPin({ pin: '593827', primaryUid: 'user-1' });
            expect(methods.confirmEscrowPin).toHaveBeenCalledTimes(1);
            expect(methods.confirmEscrowPin).toHaveBeenCalledWith(
                expect.objectContaining({
                    pin: '593827',
                    privateKey: 'reconstructed-private-key',
                    options: { recoveryEmail: 'personal@example.com', recoveryLanguage: 'en' },
                })
            );
            expect(methods.confirmEscrowPin.mock.calls[0]![0]).not.toHaveProperty('pinSalt');
            expect(setEscrowPin).not.toHaveBeenCalled();
        });

        it('confirm refuses an address not confirmed on this device', async () => {
            const methods = strategy();
            const { coordinator } = await ready({
                authProvider: { getCurrentUser: vi.fn().mockResolvedValue(personalUser) },
                keyDerivation: methods,
            });
            // Nothing stored: the user must re-type.
            await expect(
                coordinator.confirmEscrowPin({ pin: '593827', primaryUid: 'user-1' })
            ).rejects.toMatchObject({
                name: 'EscrowContactNotConfirmedError',
                reason: 'unconfirmed',
            });
            // A different stored address (e.g. lca-api changed the email) is refused too.
            coordinator.rememberConfirmedContact('school@district.edu');
            await expect(
                coordinator.confirmEscrowPin({ pin: '593827', primaryUid: 'user-1' })
            ).rejects.toMatchObject({ reason: 'unconfirmed' });
            await expect(
                coordinator.resealEscrowContact({ primaryUid: 'user-1' })
            ).rejects.toMatchObject({ reason: 'unconfirmed' });
            // A re-typed address that differs is refused.
            await expect(
                coordinator.confirmEscrowPin({
                    pin: '593827',
                    primaryUid: 'user-1',
                    retypedEmail: 'other@example.com',
                })
            ).rejects.toMatchObject({ reason: 'unconfirmed' });
            expect(methods.confirmEscrowPin).not.toHaveBeenCalled();
            expect(methods.resealEscrowContact).not.toHaveBeenCalled();
            // Re-typing the session's address confirms it, and it is remembered.
            await coordinator.confirmEscrowPin({
                pin: '593827',
                primaryUid: 'user-1',
                retypedEmail: ' PERSONAL@example.com',
            });
            expect(coordinator.getConfirmedContact()).toBe('personal@example.com');
            await coordinator.confirmEscrowPin({ pin: '593827', primaryUid: 'user-1' });
            expect(methods.confirmEscrowPin).toHaveBeenCalledTimes(2);
        });

        it('confirm refuses on a non-T session', async () => {
            const methods = strategy();
            const { coordinator } = await ready({
                authProvider: { getCurrentUser: vi.fn().mockResolvedValue(personalUser) },
                keyDerivation: methods,
            });
            coordinator.rememberConfirmedContact('personal@example.com');
            await expect(
                coordinator.confirmEscrowPin({ pin: '593827', primaryUid: 'user-T' })
            ).rejects.toMatchObject({
                name: 'EscrowContactNotConfirmedError',
                reason: 'other-uid',
            });
            await expect(
                coordinator.resealEscrowContact({ primaryUid: 'user-T' })
            ).rejects.toMatchObject({ reason: 'other-uid' });
            expect(methods.confirmEscrowPin).not.toHaveBeenCalled();
            expect(methods.resealEscrowContact).not.toHaveBeenCalled();
        });

        it('a required PIN change throws PinChangeRequiredError before the strategy runs', async () => {
            const methods = strategy();
            const { coordinator } = await ready({
                authProvider: { getCurrentUser: vi.fn().mockResolvedValue(personalUser) },
                keyDerivation: methods,
            });
            coordinator.rememberConfirmedContact('personal@example.com');
            await expect(
                coordinator.confirmEscrowPin({
                    pin: '593827',
                    primaryUid: 'user-1',
                    pinChangeRequired: true,
                })
            ).rejects.toMatchObject({ name: 'PinChangeRequiredError' });
            expect(methods.confirmEscrowPin).not.toHaveBeenCalled();
        });

        it('a pending "choose a new PIN" (escrowPinChangeRequired) throws PinChangeRequiredError', async () => {
            const methods = strategy();
            const getEscrowEnrollmentState = vi.fn().mockResolvedValue({
                state: 'enrolled',
                escrowPin: {
                    state: 'enabled',
                    enabled: true,
                    attemptsRemaining: 8,
                    wrongAttempts: 2,
                },
            });
            const { coordinator } = await ready({
                authProvider: { getCurrentUser: vi.fn().mockResolvedValue(personalUser) },
                keyDerivation: { ...methods, getEscrowEnrollmentState },
            });
            await vi.waitFor(() =>
                expect(coordinator.getState()).toMatchObject({ escrowPinChangeRequired: true })
            );
            coordinator.rememberConfirmedContact('personal@example.com');
            await expect(
                coordinator.confirmEscrowPin({ pin: '593827', primaryUid: 'user-1' })
            ).rejects.toMatchObject({ name: 'PinChangeRequiredError' });
            expect(methods.confirmEscrowPin).not.toHaveBeenCalled();
        });

        it('resealEscrowContact calls the strategy re-seal with no PIN', async () => {
            const methods = strategy();
            const { coordinator } = await ready({
                authProvider: { getCurrentUser: vi.fn().mockResolvedValue(personalUser) },
                keyDerivation: methods,
            });
            coordinator.rememberConfirmedContact('personal@example.com');
            await coordinator.resealEscrowContact({ primaryUid: 'user-1' });
            expect(methods.resealEscrowContact).toHaveBeenCalledTimes(1);
            const call = methods.resealEscrowContact.mock.calls[0]![0];
            expect(call).not.toHaveProperty('pin');
            expect(call.options).toMatchObject({ recoveryEmail: 'personal@example.com' });
        });

        it('a new PIN for the re-seal (setEscrowPin with contact) runs the same gates', async () => {
            const setEscrowPin = vi.fn().mockResolvedValue(undefined);
            const { coordinator } = await ready({
                authProvider: { getCurrentUser: vi.fn().mockResolvedValue(personalUser) },
                keyDerivation: { setEscrowPin },
            });
            // Not confirmed on this device: refused before anything changes.
            await expect(
                coordinator.setEscrowPin('593827', { primaryUid: 'user-1' })
            ).rejects.toMatchObject({
                name: 'EscrowContactNotConfirmedError',
                reason: 'unconfirmed',
            });
            await expect(
                coordinator.setEscrowPin('593827', {
                    primaryUid: 'user-1',
                    retypedEmail: 'attacker@example.com',
                })
            ).rejects.toMatchObject({ reason: 'unconfirmed' });
            coordinator.rememberConfirmedContact('personal@example.com');
            await expect(
                coordinator.setEscrowPin('593827', { primaryUid: 'user-T' })
            ).rejects.toMatchObject({ reason: 'other-uid' });
            expect(setEscrowPin).not.toHaveBeenCalled();
            await coordinator.setEscrowPin('593827', { primaryUid: 'user-1' });
            expect(setEscrowPin).toHaveBeenCalledWith(
                expect.objectContaining({
                    pin: '593827',
                    options: expect.objectContaining({ recoveryEmail: 'personal@example.com' }),
                })
            );
        });

        it('keeps the confirmed address per DID in storage, and forgetDevice drops it', async () => {
            const backing = new Map<string, string>();
            const confirmedContactStorage = {
                getItem: (key: string) => backing.get(key) ?? null,
                setItem: (key: string, value: string) => void backing.set(key, value),
                removeItem: (key: string) => void backing.delete(key),
            };
            const first = await ready({ config: { confirmedContactStorage } });
            first.coordinator.rememberConfirmedContact('Personal@Example.com');
            expect(backing.get('lc.confirmedContact.did:key:z123')).toBe('personal@example.com');
            // A new coordinator (app restart) reads it back.
            const second = await ready({ config: { confirmedContactStorage } });
            expect(second.coordinator.getConfirmedContact()).toBe('personal@example.com');
            await second.coordinator.forgetDevice();
            expect(backing.has('lc.confirmedContact.did:key:z123')).toBe(false);
        });
    });
});
