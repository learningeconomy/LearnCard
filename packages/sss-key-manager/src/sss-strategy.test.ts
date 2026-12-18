/**
 * createSSSStrategy Contract Tests
 *
 * Verifies that createSSSStrategy returns an object conforming to the
 * KeyDerivationStrategy interface used by AuthCoordinator. These tests
 * use an in-memory storage mock and mock fetch to avoid real network calls.
 *
 * Tests:
 * - Strategy shape (all required methods present)
 * - Local key lifecycle (store, get, has, clear)
 * - Key splitting and reconstruction
 * - fetchServerKeyStatus parsing
 * - storeAuthShare + markMigrated server calls
 * - getPreservedStorageKeys returns expected DB name
 * - Custom storage injection
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { ESCROW_SHARED_SCHOOL_CONTACT_MESSAGE } from '@learncard/types';

import {
    createSSSStrategy,
    formatVersionedEmailShare,
    IdentityRecoverySessionConsumedError,
    DuplicateShareCoordinateError,
    parseVersionedEmailShare,
    selectRecoveryPhraseChallengeIndices,
    withRotationLock,
    readPendingShareCandidates,
    writePendingShareCandidates,
    PENDING_WRITE_EXPIRY_MS,
} from './sss-strategy';
import { reconstructFromShares } from './sss';
import { AtomicUpdateError, splitAndVerify, verifyStoredShares } from './atomic-operations';
import {
    shareToRecoveryPhrase,
    recoveryPhraseToShare,
    buildRecoveryPhraseChallengeOptions,
} from './recovery-phrase';
import { bufferToBase64 } from './crypto';
import { decryptEmailRelayPayload, type EmailRelayEnvelope } from './email-relay-crypto';

import type { SSSStorageFunctions } from './sss-strategy';
import type { SSSKeyDerivationStrategy } from './types';
import type { EscrowBlobPlaintext, EscrowReleasePlaintext } from './escrow-crypto';
import { generateEscrowKeyPair, decryptEscrowBlob, sealEscrowRelease } from './escrow-crypto';
import * as passkey from './passkey';
import { derivePinProof } from './escrow-pin';

// ---------------------------------------------------------------------------
// In-memory storage mock
// ---------------------------------------------------------------------------

const DEFAULT_KEY = 'device';
const TEST_RELAY_KEY_ID = 'sss-strategy-test-key';
let testRelayPublicKey = '';
let testRelayPrivateKey = '';

beforeAll(async () => {
    const keyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
        'deriveBits',
    ]);
    const [publicKey, privateKey] = await Promise.all([
        crypto.subtle.exportKey('spki', keyPair.publicKey),
        crypto.subtle.exportKey('pkcs8', keyPair.privateKey),
    ]);

    testRelayPublicKey = bufferToBase64(publicKey);
    testRelayPrivateKey = bufferToBase64(privateKey);
});

const getTestRelayConfig = () => ({
    escrowRelayPublicKey: testRelayPublicKey,
    escrowRelayKeyId: TEST_RELAY_KEY_ID,
    emailBranding: { brandName: 'Test LearnCard', fromDomain: 'example.com' },
});

const createMemoryStorage = (): SSSStorageFunctions & {
    _store: Map<string, string>;
    _versions: Map<string, number>;
} => {
    const store = new Map<string, string>();
    const versions = new Map<string, number>();

    return {
        _store: store,
        _versions: versions,

        storeDeviceShare: vi.fn(async (share: string, id?: string) => {
            store.set(id ?? DEFAULT_KEY, share);
        }),

        getDeviceShare: vi.fn(async (id?: string) => {
            return store.get(id ?? DEFAULT_KEY) ?? null;
        }),

        hasDeviceShare: vi.fn(async (id?: string) => {
            return store.has(id ?? DEFAULT_KEY);
        }),

        deleteDeviceShare: vi.fn(async (id?: string) => {
            store.delete(id ?? DEFAULT_KEY);
            versions.delete(id ?? DEFAULT_KEY);
        }),

        clearAllShares: vi.fn(async (id?: string) => {
            if (id) {
                store.delete(id);
                versions.delete(id);
            } else {
                store.clear();
                versions.clear();
            }
        }),

        storeShareVersion: vi.fn(async (version: number, id?: string) => {
            versions.set(id ?? DEFAULT_KEY, version);
        }),

        getShareVersion: vi.fn(async (id?: string) => {
            return versions.get(id ?? DEFAULT_KEY) ?? null;
        }),
    };
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('escrow strategy', () => {
    let optedOut: boolean;
    let optOutStatus: number;
    const privateKey = 'a'.repeat(64);
    const did = 'did:key:escrow-test';
    const token = 'provider-secret';
    const providerType = 'firebase';
    const signDidAuthVp = async (_key: string, challenge?: string): Promise<string> =>
        challenge ? `vp-${challenge}` : 'bootstrap';
    const params = { token, providerType, privateKey, signDidAuthVp };
    let storage: ReturnType<typeof createMemoryStorage>;
    let strategy: SSSKeyDerivationStrategy;
    let config: Parameters<typeof createSSSStrategy>[0];
    let version: number;
    let authShare: string;
    let blob: EscrowBlobPlaintext | undefined;
    let enclaveKeys: Awaited<ReturnType<typeof generateEscrowKeyPair>>;
    let clientPublicKey: string;
    let holdStarted: boolean;
    let cancelled: boolean;
    let attestationFailure: boolean;
    let overrides: Partial<EscrowReleasePlaintext>;
    let methods: Array<{
        type: string;
        createdAt: string;
        confirmedAt?: string;
        shareVersion: number;
    }>;
    let calls: Array<{ path: string; init?: RequestInit }>;
    let pinSalt: string | undefined;
    let attemptsRemaining: number;
    let enrollBodies: Array<Record<string, unknown>>;
    /** Verified wrong entries against the current PIN; undefined models a legacy record. */
    let wrongAttempts: number | undefined;
    let holdNumber: number;
    let releasePolicy: 'hold' | 'pin';
    let consumed: boolean;
    let burned: string[];
    let escrowStale: 'mode-mismatch' | 'key-rotated' | undefined;
    /** Retained auth share history by version, as lca-api's previousAuthShares. */
    let history: Record<number, string>;
    let consumedRebindTokens: Set<string>;
    const hold = () => ({
        holdId: holdNumber <= 1 ? 'escrow-hold' : `escrow-hold-${holdNumber}`,
        status: cancelled ? 'cancelled' : 'pending',
        releasePolicy,
        requestedAt: '2026-01-01T00:00:00.000Z',
        releaseAfter: '2026-01-08T00:00:00.000Z',
    });
    const json = (value: unknown): Response => new Response(JSON.stringify(value), { status: 200 });

    beforeEach(async () => {
        optedOut = false;
        optOutStatus = 200;
        storage = createMemoryStorage();
        enclaveKeys = await generateEscrowKeyPair();
        version = 1;
        authShare = (await splitAndVerify(privateKey)).shares.authShare;
        history = { 1: authShare };
        blob = undefined;
        clientPublicKey = '';
        holdStarted = false;
        cancelled = false;
        attestationFailure = false;
        overrides = {};
        methods = [];
        calls = [];
        pinSalt = undefined;
        attemptsRemaining = 10;
        enrollBodies = [];
        wrongAttempts = 0;
        holdNumber = 0;
        releasePolicy = 'hold';
        consumed = false;
        burned = [];
        escrowStale = undefined;
        consumedRebindTokens = new Set();
        config = {
            serverUrl: 'https://test.example/api',
            storage,
            tenantId: 'test-tenant',
            escrow: {
                enabled: true,
                attestation: { mode: 'software', pinnedPublicKeys: [enclaveKeys.publicKey] },
            },
            onEscrowError: vi.fn(),
        };
        strategy = createSSSStrategy(config);
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
            const parsed = new URL(String(url));
            const path = parsed.pathname.replace('/api', '');
            calls.push({ path, init });
            const body = JSON.parse(String(init?.body ?? '{}'));
            if (path === '/keys/challenge') return json({ challenge: String(calls.length) });
            if (path === '/keys/auth-share') {
                if (init?.method === 'PUT') {
                    authShare = body.authShare.encryptedData;
                    version++;
                    history[version] = authShare;
                    pinSalt = undefined;
                    return json({ shareVersion: version });
                }
                const requested =
                    body.shareVersion != null ? (history[body.shareVersion] ?? null) : authShare;
                return json({
                    primaryDid: did,
                    authShare: requested
                        ? { encryptedData: requested, encryptedDek: '', iv: '' }
                        : null,
                    shareVersion: version,
                    recoveryMethods: methods,
                    escrowOptedOut: optedOut,
                    escrowPin: {
                        state: !pinSalt ? 'none' : attemptsRemaining > 0 ? 'enabled' : 'locked',
                        enabled: !!pinSalt && attemptsRemaining > 0,
                        attemptsRemaining,
                        ...(pinSalt ? { salt: pinSalt } : {}),
                        ...(pinSalt && wrongAttempts !== undefined ? { wrongAttempts } : {}),
                    },
                    ...(escrowStale ? { escrowStale } : {}),
                });
            }
            if (path === '/keys/recovery' || path === '/keys/recovery/confirm')
                return json({ success: true });
            if (path === '/keys/escrow/attestation') {
                if (attestationFailure) return new Response(null, { status: 503 });
                return json({
                    attestation: {
                        mode: 'software',
                        keyId: 'test',
                        publicKey: enclaveKeys.publicKey,
                        measurements: {},
                        document: 'e30=',
                        issuedAt: new Date().toISOString(),
                    },
                    holdDurationMs: 604800000,
                });
            }
            if (
                path === '/keys/escrow/opt-in' ||
                (path === '/keys/escrow' && init?.method === 'DELETE')
            ) {
                expect(new Headers(init?.headers).get('Authorization')).toMatch(/^Bearer vp-/);
                expect(new Headers(init?.headers).get('X-Tenant-Id')).toBe('test-tenant');
                if (init?.method === 'DELETE') {
                    expect(body).toEqual({ authToken: token, providerType, optOut: true });
                    if (optOutStatus !== 200)
                        return new Response('sensitive server response', { status: optOutStatus });
                    optedOut = true;
                    methods = [];
                } else {
                    expect(body).toEqual({ authToken: token, providerType });
                    optedOut = false;
                }
                return json({ success: true });
            }
            if (path === '/keys/escrow') {
                expect(new Headers(init?.headers).get('Authorization')).toMatch(/^Bearer vp-/);
                // Same-PIN refresh: written only while the PIN still shows these charges.
                if (
                    body.expectedPinCharges &&
                    (body.expectedPinCharges.attemptsRemaining !== attemptsRemaining ||
                        body.expectedPinCharges.wrongAttempts !== wrongAttempts)
                )
                    return new Response(null, { status: 409 });
                enrollBodies.push(body);
                blob = await decryptEscrowBlob(body.envelope, enclaveKeys.privateKey);
                pinSalt = body.pinSalt;
                attemptsRemaining = 10;
                wrongAttempts = 0;
                escrowStale = undefined;
                expect(blob.did).toBe(did);
                expect(blob.shareVersion).toBe(version);
                expect(
                    (await reconstructFromShares([blob.recoveryShare, authShare])) === privateKey
                ).toBe(true);
                methods = [
                    {
                        type: 'escrow',
                        createdAt: new Date().toISOString(),
                        confirmedAt: new Date().toISOString(),
                        shareVersion: version,
                    },
                ];
                return json({ success: true, shareVersion: version });
            }
            if (path === '/keys/escrow/recover') {
                const requested = body.releasePolicy ?? 'hold';
                if (holdStarted && !consumed && !cancelled) {
                    if (requested === 'hold' && releasePolicy === 'hold')
                        return json({ ...hold(), resumeToken: null });
                    burned.push(hold().holdId);
                }
                holdNumber++;
                consumed = false;
                cancelled = false;
                releasePolicy = requested;
                clientPublicKey = body.clientEphemeralPublicKey;
                holdStarted = true;
                return json({ ...hold(), resumeToken: 'resume-secret', pinSalt });
            }
            if (path === '/keys/escrow/status') {
                if (!parsed.searchParams.has('holdId')) {
                    expect(parsed.searchParams.has('authToken')).toBe(false);
                    expect(new Headers(init?.headers).get('X-Auth-Token') === token).toBe(true);
                }
                return json({ hold: holdStarted ? hold() : null });
            }
            if (path === '/keys/escrow/cancel') {
                expect(new Headers(init?.headers).get('Authorization')).toMatch(/^Bearer vp-/);
                const wasCancelled = cancelled;
                cancelled = true;
                return json({ success: true, cancelled: !wasCancelled });
            }
            if (path === '/keys/escrow/complete') {
                if (!blob) throw new Error('Test enrollment missing');
                if (consumed || body.holdId !== hold().holdId)
                    return new Response(null, { status: 403 });
                consumed = true;
                if (releasePolicy === 'pin' && body.pinProof !== blob.pinVerifier) {
                    attemptsRemaining--;
                    if (wrongAttempts !== undefined) wrongAttempts++;
                    burned.push(hold().holdId);
                    cancelled = true;
                    return new Response(
                        JSON.stringify({
                            message:
                                attemptsRemaining <= 0
                                    ? 'Too many incorrect PIN attempts. You can still recover by waiting.'
                                    : `Incorrect PIN. ${attemptsRemaining} attempts left.`,
                        }),
                        { status: attemptsRemaining <= 0 ? 429 : 403 }
                    );
                }
                // Like lca-api, every PIN release is charged, right or wrong.
                if (releasePolicy === 'pin') attemptsRemaining--;
                return json({
                    sealedShare: await sealEscrowRelease(
                        { ...blob, holdId: hold().holdId, ...overrides },
                        clientPublicKey
                    ),
                    primaryDid: did,
                    shareVersion: blob.shareVersion,
                    authShare: { encryptedData: authShare, encryptedDek: '', iv: '' },
                    rebindSessionToken: 'rebind-secret',
                });
            }
            if (path === '/keys/recovery-session/rebind') {
                expect(body.recoverySessionToken === 'rebind-secret').toBe(true);
                expect(new Headers(init?.headers).get('X-Auth-Token') === token).toBe(true);
                authShare = body.authShare.encryptedData;
                version++;
                // Mirrors completeIdentityRebind: lca-api drops the PIN record and history.
                history = { [version]: authShare };
                pinSalt = undefined;
                return json({ shareVersion: version, recoveryMethodsRequireConfirmation: [] });
            }
            if (path === '/keys/recovery-session/pin-sign-in') {
                expect(body.recoverySessionToken === 'rebind-secret').toBe(true);
                expect(new Headers(init?.headers).get('Authorization')).toMatch(/^Bearer vp-/);
                if (consumedRebindTokens.has(body.recoverySessionToken))
                    return new Response(JSON.stringify({ message: 'expired' }), { status: 401 });
                consumedRebindTokens.add(body.recoverySessionToken);
                // Links the login only: shares, history, methods and escrow are untouched.
                return json({ success: true, shareVersion: version, linked: true });
            }
            if (path === '/keys/revoke-other-devices') {
                expect(new Headers(init?.headers).get('Authorization')).toMatch(/^Bearer vp-/);
                expect(body.authToken === token).toBe(true);
                if (body.expectedShareVersion !== version)
                    return new Response(JSON.stringify({ message: 'conflict' }), { status: 409 });
                authShare = body.authShare.encryptedData;
                version++;
                // Mirrors revokeOtherDeviceShares: wipe history, methods pending, escrow unset.
                history = { [version]: authShare };
                methods = [];
                pinSalt = undefined;
                blob = undefined;
                return json({
                    success: true,
                    shareVersion: version,
                    recoveryMethodsRequireConfirmation: [],
                });
            }
            throw new Error('Unexpected test request');
        });
    });
    afterEach(() => vi.restoreAllMocks());

    it('serializes concurrent rotations so device and server shares stay paired', async () => {
        const order: string[] = [];
        let releaseFirst!: () => void;
        const gate = new Promise<void>(resolve => {
            releaseFirst = resolve;
        });
        const first = withRotationLock(async () => {
            order.push('first:start');
            await gate;
            order.push('first:end');
        });
        const second = withRotationLock(async () => {
            order.push('second:start');
            order.push('second:end');
        });
        await Promise.resolve();
        expect(order).toEqual(['first:start']);
        releaseFirst();
        await Promise.all([first, second]);
        expect(order).toEqual(['first:start', 'first:end', 'second:start', 'second:end']);
    });

    it('keeps the lock usable after a rotation rejects', async () => {
        await expect(withRotationLock(() => Promise.reject(new Error('boom')))).rejects.toThrow(
            'boom'
        );
        await expect(withRotationLock(async () => 'ok')).resolves.toBe('ok');
    });

    it('concurrent enrollment repairs share one rotation', async () => {
        const results = await Promise.all([
            strategy.ensureEscrowEnrollment!(params),
            strategy.ensureEscrowEnrollment!(params),
            strategy.ensureEscrowEnrollment!(params),
        ]);
        expect(results).toEqual(Array(3).fill({ enrolled: true, changed: true, shareVersion: 2 }));
        expect(version).toBe(2);
        expect(calls.filter(call => call.path === '/keys/escrow').length).toBe(1);
    });

    it('retries a failed escrow post with the same shares instead of rotating again', async () => {
        const original = vi.mocked(globalThis.fetch).getMockImplementation()!;
        let failPost = true;
        vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
            const path = new URL(String(url)).pathname.replace('/api', '');
            if (failPost && path === '/keys/escrow' && init?.method === 'POST') {
                return Promise.resolve(new Response(null, { status: 503 }));
            }
            return original(url, init);
        });
        await expect(strategy.ensureEscrowEnrollment!(params)).rejects.toMatchObject({
            status: 503,
        });
        expect(version).toBe(2);
        expect(blob).toBeUndefined();
        failPost = false;
        await expect(strategy.ensureEscrowEnrollment!(params)).resolves.toEqual({
            enrolled: true,
            changed: true,
            shareVersion: 2,
        });
        expect(version).toBe(2);
        expect(blob?.shareVersion).toBe(2);
    });

    it('opts out with a fresh owner proof', async () => {
        await strategy.disableEscrowRecovery!(params);
        expect(optedOut).toBe(true);
        expect(await strategy.getEscrowEnrollmentState!(params)).toMatchObject({
            state: 'opted-out',
        });
    });

    it('does not rotate or enroll during repeated repairs after opt-out', async () => {
        await strategy.disableEscrowRecovery!(params);
        calls = [];
        for (let attempt = 0; attempt < 7; attempt++) {
            await expect(strategy.ensureEscrowEnrollment!(params)).resolves.toEqual({
                enrolled: false,
                reason: 'opted-out',
            });
        }
        expect(version).toBe(1);
        expect(
            calls.every(call => call.path === '/keys/auth-share' && call.init?.method === 'POST')
        ).toBe(true);
        expect(blob).toBeUndefined();
    });

    it('sanitizes malformed successful responses', async () => {
        const originalFetch = vi.mocked(globalThis.fetch).getMockImplementation()!;
        vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) =>
            init?.method === 'DELETE'
                ? Promise.resolve(new Response('sensitive response', { status: 200 }))
                : originalFetch(url, init)
        );
        await expect(strategy.disableEscrowRecovery!(params)).rejects.toMatchObject({
            name: 'EscrowRequestError',
            status: 200,
            message: 'Escrow request failed',
        });
    });

    it.each(
        [
            'codeMismatch',
            'codeExpired',
            'codeLocked',
            'secret response',
            null,
            403,
            { code: 'codeMismatch' },
            ['codeLocked'],
        ].map(message => ({ message }))
    )('only exposes allowlisted code refusal metadata: %s', async ({ message }) => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify({ message }), { status: 403 })
        );
        await expect(
            strategy.confirmEscrowRecovery!({
                holdId: 'hold',
                resumeToken: 'resume',
                code: '12345678',
            })
        ).rejects.toMatchObject({
            name: 'EscrowRequestError',
            status: 403,
            message: 'Escrow request failed',
            reason:
                message === 'codeMismatch' || message === 'codeExpired' || message === 'codeLocked'
                    ? message
                    : undefined,
        });
    });

    it('exposes the precondition status without exposing the response body', async () => {
        optOutStatus = 412;
        await expect(strategy.disableEscrowRecovery!(params)).rejects.toMatchObject({
            name: 'EscrowRequestError',
            status: 412,
            message: 'Escrow request failed',
        });
        expect(optedOut).toBe(false);
    });

    it('opts in then enrolls and reports the current enrollment state', async () => {
        optedOut = true;
        await expect(strategy.enableEscrowRecovery!(params)).resolves.toEqual({
            enrolled: true,
            changed: true,
            shareVersion: 2,
        });
        expect(blob).toBeDefined();
        expect(calls.findIndex(call => call.path === '/keys/escrow/opt-in')).toBeLessThan(
            calls.findIndex(call => call.path === '/keys/escrow')
        );
        expect(await strategy.getEscrowEnrollmentState!(params)).toMatchObject({
            state: 'enrolled',
        });
        methods[0].shareVersion = 1;
        expect(await strategy.getEscrowEnrollmentState!(params)).toMatchObject({
            state: 'stale',
        });
        methods[0].shareVersion = version;
        methods[0].confirmedAt = undefined;
        expect(await strategy.getEscrowEnrollmentState!(params)).toMatchObject({
            state: 'not-enrolled',
        });
    });

    it('reports missing and disabled enrollment without unnecessary requests', async () => {
        expect(await strategy.getEscrowEnrollmentState!(params)).toMatchObject({
            state: 'not-enrolled',
        });
        const disabled = createSSSStrategy({ ...config, escrow: undefined });
        calls = [];
        expect(await disabled.getEscrowEnrollmentState!(params)).toEqual({ state: 'disabled' });
        expect(calls).toHaveLength(0);
    });

    it.each(['phrase', 'passkey'] as const)(
        'enrolls after %s setup only when enabled',
        async method => {
            vi.spyOn(passkey, 'isWebAuthnSupported').mockReturnValue(true);
            vi.spyOn(passkey, 'createPasskeyCredential').mockResolvedValue({
                credentialId: 'test-credential',
                publicKey: 'test-public-key',
            });
            vi.spyOn(passkey, 'encryptShareWithPasskey').mockResolvedValue({
                credentialId: 'test-credential',
                encryptedData: 'encrypted',
                iv: 'iv',
            });
            await strategy.setupRecoveryMethod!({ ...params, input: { method } });
            expect(blob).toBeDefined();
            expect(calls.findIndex(call => call.path === '/keys/escrow')).toBeGreaterThan(
                calls.findIndex(call => call.path === '/keys/recovery')
            );
            config.escrow!.enabled = false;
            calls = [];
            await strategy.setupRecoveryMethod!({ ...params, input: { method } });
            expect(calls.some(call => call.path.startsWith('/keys/escrow'))).toBe(false);
        }
    );
    it('keeps rotation successful and reports enrollment fetch failures', async () => {
        attestationFailure = true;
        await expect(
            strategy.setupRecoveryMethod!({ ...params, input: { method: 'phrase' } })
        ).resolves.toMatchObject({ method: 'phrase' });
        expect(version).toBe(2);
        expect(config.onEscrowError).toHaveBeenCalledOnce();
    });
    it('fails closed for explicit enrollment with an untrusted attestation', async () => {
        config.escrow = { enabled: true, attestation: { mode: 'software', pinnedPublicKeys: [] } };
        await expect(
            strategy.setupRecoveryMethod!({ ...params, input: { method: 'escrow' } })
        ).rejects.toThrow('not trusted');
        expect(blob).toBeUndefined();
    });
    it('reports nitro verification failures without failing phrase setup', async () => {
        config.escrow = { enabled: true, attestation: { mode: 'nitro', pinnedMeasurements: [] } };
        await strategy.setupRecoveryMethod!({ ...params, input: { method: 'phrase' } });
        expect(config.onEscrowError).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Escrow attestation mode mismatch',
            })
        );
    });
    it('ensure skips current, rotates stale, and makes no requests when disabled', async () => {
        await expect(strategy.ensureEscrowEnrollment!(params)).resolves.toEqual({
            enrolled: true,
            changed: true,
            shareVersion: 2,
        });
        await expect(strategy.ensureEscrowEnrollment!(params)).resolves.toEqual({
            enrolled: true,
            changed: false,
        });
        version++;
        await expect(strategy.ensureEscrowEnrollment!(params)).resolves.toEqual({
            enrolled: true,
            changed: true,
            shareVersion: 4,
        });
        config.escrow!.enabled = false;
        calls = [];
        await expect(strategy.ensureEscrowEnrollment!(params)).resolves.toEqual({
            enrolled: false,
            reason: 'disabled',
        });
        expect(calls).toHaveLength(0);
    });
    it('getEscrowEnrollmentState reports stale with a reason when the server flags the blob', async () => {
        await strategy.ensureEscrowEnrollment!(params);
        escrowStale = 'mode-mismatch';
        expect(await strategy.getEscrowEnrollmentState!(params)).toMatchObject({
            state: 'stale',
            staleReason: 'mode-mismatch',
        });
        escrowStale = 'key-rotated';
        expect(await strategy.getEscrowEnrollmentState!(params)).toMatchObject({
            state: 'stale',
            staleReason: 'key-rotated',
        });
    });
    it('does not trigger the stale-repair path when the server reports no staleness', async () => {
        await strategy.ensureEscrowEnrollment!(params);
        calls = [];
        await expect(strategy.ensureEscrowEnrollment!(params)).resolves.toEqual({
            enrolled: true,
            changed: false,
        });
        expect(calls.some(call => call.path === '/keys/escrow/attestation')).toBe(false);
    });
    it('rotates a stale enrollment through the normal rotation path, at most once per session', async () => {
        await strategy.ensureEscrowEnrollment!(params);
        escrowStale = 'mode-mismatch';
        await expect(strategy.ensureEscrowEnrollment!(params)).resolves.toEqual({
            enrolled: true,
            changed: true,
            shareVersion: 3,
        });
        expect(version).toBe(3);
        expect(blob?.shareVersion).toBe(3);
        // A real re-enroll clears server-side staleness (the mock's '/keys/escrow'
        // handler already reset it); force it stale again so this assertion proves
        // the session-scoped rate limit — not the mock's own healing — stops the retry.
        escrowStale = 'mode-mismatch';
        calls = [];
        await expect(strategy.ensureEscrowEnrollment!(params)).resolves.toEqual({
            enrolled: true,
            changed: false,
        });
        expect(calls.some(call => call.path === '/keys/escrow/attestation')).toBe(false);
        expect(version).toBe(3);
        // A fresh strategy instance (the next app session) attempts the repair again.
        const nextSession = createSSSStrategy(config);
        await expect(nextSession.ensureEscrowEnrollment!(params)).resolves.toEqual({
            enrolled: true,
            changed: true,
            shareVersion: 4,
        });
        expect(version).toBe(4);
    });
    it('swallows a failed automatic stale-blob repair instead of throwing to the caller', async () => {
        await strategy.ensureEscrowEnrollment!(params);
        escrowStale = 'key-rotated';
        attestationFailure = true;
        await expect(strategy.ensureEscrowEnrollment!(params)).resolves.toEqual({
            enrolled: true,
            changed: false,
        });
        expect(version).toBe(2);
        expect(config.onEscrowError).toHaveBeenCalledOnce();
        vi.mocked(config.onEscrowError!).mockClear();
        // Still rate-limited to one attempt this session, even though it failed.
        await expect(strategy.ensureEscrowEnrollment!(params)).resolves.toEqual({
            enrolled: true,
            changed: false,
        });
        expect(config.onEscrowError).not.toHaveBeenCalled();
        expect(version).toBe(2);
    });
    it('requires DID verification before attempting PIN recovery', async () => {
        await expect(
            strategy.executeRecovery({
                token,
                providerType,
                input: { method: 'escrow-pin', pin: '135790' },
            })
        ).rejects.toThrow('DID verification is required');
        expect(calls).toHaveLength(0);
        expect(storage.storeDeviceShare).not.toHaveBeenCalled();
        expect(storage.storeShareVersion).not.toHaveBeenCalled();
        expect(storage.clearAllShares).not.toHaveBeenCalled();
        expect(strategy.hasPendingIdentityRecovery!()).toBe(false);
    });
    it.each(['set', 'clear'] as const)(
        'rejects explicit %s PIN on a stale account when the enclave is unreachable',
        async action => {
            await strategy.ensureEscrowEnrollment!(params);
            escrowStale = 'key-rotated';
            attestationFailure = true;
            await expect(
                action === 'set'
                    ? strategy.setEscrowPin!({ ...params, pin: '135790' })
                    : strategy.clearEscrowPin!(params)
            ).rejects.toThrow();
            expect(version).toBe(2);
            expect(config.onEscrowError).not.toHaveBeenCalled();
            // Explicit actions must not consume the automatic repair attempt.
            await strategy.ensureEscrowEnrollment!(params);
            expect(config.onEscrowError).toHaveBeenCalledOnce();
        }
    );
    const recoverPin = (pin = '135790') =>
        strategy.executeRecovery({
            ...params,
            input: { method: 'escrow-pin', pin },
            didFromPrivateKey: async key => (key === privateKey ? did : ''),
        });

    it('seals the PIN verifier, preserves current enrollment, and forcibly changes/clears PINs', async () => {
        await strategy.ensureEscrowEnrollment!({ ...params, options: { pin: '135790' } });
        expect(blob?.pinVerifier).toBe(await derivePinProof('135790', pinSalt!));
        expect(await strategy.getEscrowEnrollmentState!(params)).toMatchObject({
            state: 'enrolled',
            escrowPin: { enabled: true, salt: pinSalt, attemptsRemaining: 10 },
        });
        await strategy.ensureEscrowEnrollment!(params);
        expect(version).toBe(2);
        const previousSalt = pinSalt;
        await strategy.setEscrowPin!({ ...params, pin: '246802' });
        expect(version).toBe(3);
        expect(pinSalt).not.toBe(previousSalt);
        expect(blob?.pinVerifier).toBe(await derivePinProof('246802', pinSalt!));
        calls = [];
        await strategy.clearEscrowPin!(params);
        const enrollment = calls.find(call => call.path === '/keys/escrow');
        expect(JSON.parse(String(enrollment?.init?.body))).toMatchObject({ clearPin: true });
        expect(version).toBe(4);
        expect(pinSalt).toBeUndefined();
        expect(blob?.pinVerifier).toBeUndefined();
    });

    it('repairs only a prior enrollment when requirePriorEnrollment is set', async () => {
        const options = { clearPin: true, requirePriorEnrollment: true };
        await expect(strategy.ensureEscrowEnrollment!({ ...params, options })).resolves.toEqual({
            enrolled: false,
            reason: 'not-enrolled',
        });
        expect(version).toBe(1);
        await strategy.ensureEscrowEnrollment!(params);
        expect(version).toBe(2);
        await expect(
            strategy.ensureEscrowEnrollment!({ ...params, options })
        ).resolves.toMatchObject({ enrolled: true });
    });

    it('treats a current PIN-free enrollment as satisfying a clear request', async () => {
        await strategy.ensureEscrowEnrollment!(params);
        expect(version).toBe(2);
        await expect(
            strategy.ensureEscrowEnrollment!({ ...params, options: { clearPin: true } })
        ).resolves.toEqual({ enrolled: true, changed: false });
        expect(version).toBe(2);
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        await strategy.ensureEscrowEnrollment!({ ...params, options: { clearPin: true } });
        expect(version).toBe(4);
        expect(blob?.pinVerifier).toBeUndefined();
    });

    it.each(['set', 'clear'])('rejects %s PIN when disabled without opting in', async action => {
        config.escrow!.enabled = false;
        await expect(
            action === 'set'
                ? strategy.setEscrowPin!({ ...params, pin: '135790' })
                : strategy.clearEscrowPin!(params)
        ).rejects.toThrow('Automatic recovery is not available for this account.');
        expect(calls).toHaveLength(0);
    });

    it.each(['set', 'clear'])(
        'rejects %s PIN for opted-out accounts without opting in',
        async action => {
            vi.spyOn(strategy, 'fetchServerKeyStatus').mockResolvedValue({
                exists: true,
                needsMigration: false,
                primaryDid: did,
                recoveryMethods: [],
                escrowOptedOut: true,
            });
            await expect(
                action === 'set'
                    ? strategy.setEscrowPin!({ ...params, pin: '135790' })
                    : strategy.clearEscrowPin!(params)
            ).rejects.toThrow('Automatic recovery is not available for this account.');
            expect(calls).toHaveLength(0);
        }
    );

    it('maps unavailable PIN policy to a typed error', async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(
                JSON.stringify({
                    message: 'PIN recovery is not available for this account.',
                }),
                { status: 403 }
            )
        );
        await expect(recoverPin()).rejects.toMatchObject({ name: 'EscrowPinUnavailableError' });
    });

    it.each(['123', '111111'])('rejects invalid enrollment PIN %s without rotating', async pin => {
        await expect(
            strategy.ensureEscrowEnrollment!({ ...params, options: { pin } })
        ).rejects.toThrow(/PIN/);
        expect(version).toBe(1);
        expect(calls).toHaveLength(0);
    });

    it('signs in with a PIN without re-splitting and re-sets the same PIN for a fresh budget', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        const previousSalt = pinSalt;
        const releasedShare = blob!.recoveryShare;
        const serverShare = authShare;
        attemptsRemaining = 7;
        calls = [];
        const recovered = await recoverPin();
        expect(recovered).toEqual({
            privateKey,
            did,
            escrowEnrolled: true,
            escrowRecovery: true,
            pinSignIn: { mode: 'kept', pinRefreshed: true, newPinRequired: false },
        });
        // Nothing rotated: same version, same server share, no rebind or auth-share write.
        expect(version).toBe(2);
        expect(authShare).toBe(serverShare);
        expect(calls.some(call => call.path === '/keys/recovery-session/rebind')).toBe(false);
        expect(
            calls.some(call => call.path === '/keys/auth-share' && call.init?.method === 'PUT')
        ).toBe(false);
        // The released recovery piece becomes this device's share at that version.
        expect((await storage.getDeviceShare()) === releasedShare).toBe(true);
        expect(await storage.getShareVersion()).toBe(2);
        expect(await strategy.hasPendingIdentityRecovery!()).toBe(false);
        // Same PIN, new salt, enrolled at the same version: a fresh attempt budget.
        const enrollment = calls.filter(call => call.path === '/keys/escrow').at(-1);
        const body = JSON.parse(String(enrollment?.init?.body));
        expect(body).not.toHaveProperty('clearPin');
        expect(body.shareVersion).toBe(2);
        expect(body.pinSalt).toBe(pinSalt);
        expect(pinSalt).not.toBe(previousSalt);
        expect(blob?.pinVerifier).toBe(await derivePinProof('135790', pinSalt!));
        expect(blob?.recoveryShare === releasedShare).toBe(true);
        expect(await strategy.getEscrowEnrollmentState!(params)).toMatchObject({
            escrowPin: { enabled: true, attemptsRemaining: 10 },
        });
        expect(await reconstructFromShares([(await storage.getDeviceShare())!, authShare])).toBe(
            privateKey
        );
        // The automatic status refresh on ready finds a current enrollment: no rotation.
        await expect(strategy.ensureEscrowEnrollment!(params)).resolves.toEqual({
            enrolled: true,
            changed: false,
        });
        // The kept PIN releases again.
        await expect(recoverPin()).resolves.toMatchObject({ pinSignIn: { mode: 'kept' } });
        expect(version).toBe(2);
    });

    it('does not refresh the budget of a PIN with recorded wrong entries until a new PIN is set', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        await expect(recoverPin('246802')).rejects.toMatchObject({
            name: 'EscrowPinMismatchError',
        });
        const saltBefore = pinSalt;
        const verifier = blob!.pinVerifier;
        calls = [];
        // The owner signs in with the right PIN after a guess.
        await expect(recoverPin()).resolves.toMatchObject({
            escrowEnrolled: true,
            pinSignIn: { mode: 'kept', pinRefreshed: false, newPinRequired: true },
        });
        // Nothing re-set: same salt and verifier, the reduced budget stands.
        expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        expect(pinSalt).toBe(saltBefore);
        expect(blob?.pinVerifier).toBe(verifier);
        // One wrong guess and one owner release, each charged.
        expect(attemptsRemaining).toBe(8);
        expect(await strategy.getEscrowEnrollmentState!(params)).toMatchObject({
            escrowPin: { enabled: true, attemptsRemaining: 8, wrongAttempts: 1 },
        });
        // A second owner sign-in still gets no fresh budget for the same PIN.
        await expect(recoverPin()).resolves.toMatchObject({
            pinSignIn: { pinRefreshed: false, newPinRequired: true },
        });
        expect(attemptsRemaining).toBe(7);

        // Choosing a new PIN restores the full budget and a clean count.
        await strategy.setEscrowPin!({ ...params, pin: '864209' });
        expect(attemptsRemaining).toBe(10);
        expect(await strategy.getEscrowEnrollmentState!(params)).toMatchObject({
            escrowPin: { enabled: true, attemptsRemaining: 10, wrongAttempts: 0 },
        });
        await expect(recoverPin('864209')).resolves.toMatchObject({
            pinSignIn: { mode: 'kept', pinRefreshed: true, newPinRequired: false },
        });
    });

    it('treats an unknown wrong-entry count as recorded and keeps the reduced budget', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        // A legacy PIN record without the verified counter.
        wrongAttempts = undefined;
        attemptsRemaining = 8;
        calls = [];
        await expect(recoverPin()).resolves.toMatchObject({
            pinSignIn: { mode: 'kept', pinRefreshed: false, newPinRequired: true },
        });
        expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        // Only this release was charged; no fresh budget.
        expect(attemptsRemaining).toBe(7);
    });

    it('keeps the reduced budget of a legacy PIN even when the count reads 0 after the release', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        // A legacy PIN record: no verified count before the release. lca-api's
        // reservation then initialises the count to 0, so only the earlier read shows
        // that the history is unknown.
        wrongAttempts = undefined;
        attemptsRemaining = 6;
        const originalFetch = vi.mocked(fetch).getMockImplementation()!;
        vi.mocked(fetch).mockImplementation(async (url, init) => {
            if (String(url).endsWith('/keys/escrow/complete')) wrongAttempts = 0;
            return originalFetch(url, init);
        });
        calls = [];
        await expect(recoverPin()).resolves.toMatchObject({
            pinSignIn: { mode: 'kept', pinRefreshed: false, newPinRequired: true },
        });
        expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        expect(attemptsRemaining).toBe(5);
    });

    it('does not refresh when another charge landed during the release (a guess still in flight)', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        const originalFetch = vi.mocked(fetch).getMockImplementation()!;
        vi.mocked(fetch).mockImplementation(async (url, init) => {
            // Someone else's reservation, not yet resolved as a wrong entry.
            if (String(url).endsWith('/keys/escrow/complete')) attemptsRemaining--;
            return originalFetch(url, init);
        });
        calls = [];
        await expect(recoverPin()).resolves.toMatchObject({
            pinSignIn: { mode: 'kept', pinRefreshed: false, newPinRequired: false },
        });
        expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        expect(attemptsRemaining).toBe(8);
    });

    it('sends the expected charges with a same-PIN refresh and keeps the budget when they changed', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        enrollBodies = [];
        await expect(recoverPin()).resolves.toMatchObject({
            pinSignIn: { mode: 'kept', pinRefreshed: true },
        });
        expect(enrollBodies.at(-1)?.expectedPinCharges).toEqual({
            attemptsRemaining: 9,
            wrongAttempts: 0,
        });

        // A guess reserved after the client's check: the server refuses the write.
        const originalFetch = vi.mocked(fetch).getMockImplementation()!;
        vi.mocked(fetch).mockImplementation(async (url, init) => {
            const path = new URL(String(url)).pathname.replace('/api', '');
            if (path === '/keys/escrow' && init?.method === 'POST') attemptsRemaining--;
            return originalFetch(url, init);
        });
        const saltBefore = pinSalt;
        await expect(recoverPin()).resolves.toMatchObject({
            pinSignIn: { mode: 'kept', pinRefreshed: false },
        });
        expect(pinSalt).toBe(saltBefore);
        expect(attemptsRemaining).toBe(8);
    });

    describe('own-typos rule (wrong entries made in this sign-in flow)', () => {
        const recoverInFlow = (
            pin: string,
            pinAttempts: { priorWrongAttempts?: number; ownWrongAttempts: number; pinSalt?: string }
        ) =>
            strategy.executeRecovery({
                ...params,
                input: { method: 'escrow-pin', pin, pinAttempts },
                didFromPrivateKey: async key => (key === privateKey ? did : ''),
            });

        it("refreshes the budget after the user's own typo, sending their wrong entry as expected", async () => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            const saltBefore = pinSalt;
            enrollBodies = [];
            // Flow starts with a clean PIN; the user mistypes once, then gets it right.
            await expect(
                recoverInFlow('246802', { priorWrongAttempts: 0, ownWrongAttempts: 0 })
            ).rejects.toMatchObject({ name: 'EscrowPinMismatchError' });
            await expect(
                recoverInFlow('135790', { priorWrongAttempts: 0, ownWrongAttempts: 1 })
            ).resolves.toMatchObject({
                pinSignIn: { mode: 'kept', pinRefreshed: true, newPinRequired: false },
            });
            expect(enrollBodies.at(-1)?.expectedPinCharges).toEqual({
                attemptsRemaining: 8,
                wrongAttempts: 1,
            });
            expect(pinSalt).not.toBe(saltBefore);
            expect(attemptsRemaining).toBe(10);
            expect(wrongAttempts).toBe(0);
        });

        it('keeps the reduced budget when wrong entries were recorded before the flow started', async () => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            // Someone else's guess, before this sign-in.
            await expect(recoverPin('246802')).rejects.toMatchObject({
                name: 'EscrowPinMismatchError',
            });
            calls = [];
            await expect(
                recoverInFlow('135790', { priorWrongAttempts: 1, ownWrongAttempts: 0 })
            ).resolves.toMatchObject({
                pinSignIn: { mode: 'kept', pinRefreshed: false, newPinRequired: true },
            });
            expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
            expect(attemptsRemaining).toBe(8);
        });

        it('does not excuse a foreign wrong entry that landed during the flow', async () => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            await expect(
                recoverInFlow('246802', { priorWrongAttempts: 0, ownWrongAttempts: 0 })
            ).rejects.toMatchObject({ name: 'EscrowPinMismatchError' });
            // A guess from somewhere else between the user's typo and their right PIN.
            await expect(recoverPin('975310')).rejects.toMatchObject({
                name: 'EscrowPinMismatchError',
            });
            calls = [];
            await expect(
                recoverInFlow('135790', { priorWrongAttempts: 0, ownWrongAttempts: 1 })
            ).resolves.toMatchObject({
                pinSignIn: { mode: 'kept', pinRefreshed: false, newPinRequired: true },
            });
            expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        });

        it('does not excuse a foreign wrong entry that lands during the release', async () => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            await expect(
                recoverInFlow('246802', { priorWrongAttempts: 0, ownWrongAttempts: 0 })
            ).rejects.toMatchObject({ name: 'EscrowPinMismatchError' });
            const originalFetch = vi.mocked(fetch).getMockImplementation()!;
            vi.mocked(fetch).mockImplementation(async (url, init) => {
                const response = await originalFetch(url, init);
                // A foreign wrong entry resolved right after this release.
                if (String(url).endsWith('/keys/escrow/complete') && response.ok) {
                    attemptsRemaining--;
                    wrongAttempts = (wrongAttempts ?? 0) + 1;
                }
                return response;
            });
            calls = [];
            await expect(
                recoverInFlow('135790', { priorWrongAttempts: 0, ownWrongAttempts: 1 })
            ).resolves.toMatchObject({
                pinSignIn: { mode: 'kept', pinRefreshed: false, newPinRequired: true },
            });
            expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        });

        it('lets the server refuse the refresh when a foreign wrong entry lands after the checks', async () => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            await expect(
                recoverInFlow('246802', { priorWrongAttempts: 0, ownWrongAttempts: 0 })
            ).rejects.toMatchObject({ name: 'EscrowPinMismatchError' });
            const originalFetch = vi.mocked(fetch).getMockImplementation()!;
            vi.mocked(fetch).mockImplementation(async (url, init) => {
                const path = new URL(String(url)).pathname.replace('/api', '');
                if (path === '/keys/escrow' && init?.method === 'POST') {
                    attemptsRemaining--;
                    wrongAttempts = (wrongAttempts ?? 0) + 1;
                }
                return originalFetch(url, init);
            });
            const saltBefore = pinSalt;
            await expect(
                recoverInFlow('135790', { priorWrongAttempts: 0, ownWrongAttempts: 1 })
            ).resolves.toMatchObject({
                // The refused refresh re-checks the status: the foreign entry shows, so
                // the user gets the warning sheet, not "You're signed in".
                pinSignIn: {
                    mode: 'kept',
                    pinRefreshed: false,
                    newPinRequired: true,
                    pinRefreshFailed: true,
                },
            });
            expect(pinSalt).toBe(saltBefore);
            expect(wrongAttempts).toBe(2);
        });

        it('warns on a 409-refused refresh when the status cannot be re-read', async () => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            await expect(
                recoverInFlow('246802', { priorWrongAttempts: 0, ownWrongAttempts: 0 })
            ).rejects.toMatchObject({ name: 'EscrowPinMismatchError' });
            const originalFetch = vi.mocked(fetch).getMockImplementation()!;
            let refused = false;
            vi.mocked(fetch).mockImplementation(async (url, init) => {
                const path = new URL(String(url)).pathname.replace('/api', '');
                if (path === '/keys/escrow' && init?.method === 'POST') {
                    refused = true;
                    return new Response(JSON.stringify({ message: 'changed' }), { status: 409 });
                }
                if (refused && path === '/keys/auth-share') throw new TypeError('offline');
                return originalFetch(url, init);
            });
            await expect(
                recoverInFlow('135790', { priorWrongAttempts: 0, ownWrongAttempts: 1 })
            ).resolves.toMatchObject({
                pinSignIn: { pinRefreshed: false, newPinRequired: true, pinRefreshFailed: true },
            });
        });

        it('ignores flow counts taken against another PIN generation (new salt)', async () => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            // The flow's own typo was against an earlier PIN; this record's one wrong
            // entry is someone else's guess against the current PIN.
            await expect(recoverPin('246802')).rejects.toMatchObject({
                name: 'EscrowPinMismatchError',
            });
            calls = [];
            await expect(
                recoverInFlow('135790', {
                    priorWrongAttempts: 0,
                    ownWrongAttempts: 1,
                    pinSalt: 'an-earlier-generation-salt',
                })
            ).resolves.toMatchObject({
                pinSignIn: { mode: 'kept', pinRefreshed: false, newPinRequired: true },
            });
            expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
            expect(wrongAttempts).toBe(1);
        });

        it('still refreshes after an own typo when the flow saw the same PIN generation', async () => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            const flowSalt = pinSalt;
            await expect(
                recoverInFlow('246802', {
                    priorWrongAttempts: 0,
                    ownWrongAttempts: 0,
                    pinSalt: flowSalt,
                })
            ).rejects.toMatchObject({ name: 'EscrowPinMismatchError' });
            await expect(
                recoverInFlow('135790', {
                    priorWrongAttempts: 0,
                    ownWrongAttempts: 1,
                    pinSalt: flowSalt,
                })
            ).resolves.toMatchObject({
                pinSignIn: { mode: 'kept', pinRefreshed: true, newPinRequired: false },
            });
        });

        it.each([
            ['an unknown prior count', { ownWrongAttempts: 0 }],
            ['an invalid own count', { priorWrongAttempts: 0, ownWrongAttempts: -1 }],
        ])('treats %s as wrong entries recorded', async (_label, pinAttempts) => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            calls = [];
            await expect(recoverInFlow('135790', pinAttempts)).resolves.toMatchObject({
                pinSignIn: { mode: 'kept', pinRefreshed: false, newPinRequired: true },
            });
            expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        });

        it('keeps a legacy record (no verified count) blocked even with a clean prior count', async () => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            wrongAttempts = undefined;
            calls = [];
            await expect(
                recoverInFlow('135790', { priorWrongAttempts: 0, ownWrongAttempts: 0 })
            ).resolves.toMatchObject({
                pinSignIn: { pinRefreshed: false, newPinRequired: true },
            });
            expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        });

        it.each([
            [1, 0, false],
            [2, 0, true],
            [1, 1, true],
        ])(
            'excuses only own typos after a lost-login sign-in (recorded %s, prior %s)',
            async (recorded, prior, expected) => {
                await strategy.setEscrowPin!({ ...params, pin: '135790' });
                wrongAttempts = recorded;
                await strategy.executeRecovery({
                    token: '',
                    providerType,
                    input: {
                        method: 'escrow-pin',
                        pin: '135790',
                        recoverySessionToken: 'otp',
                        pinAttempts: { priorWrongAttempts: prior, ownWrongAttempts: 1 },
                    },
                    didFromPrivateKey: async () => did,
                });
                await expect(strategy.completeIdentityRecovery!(params)).resolves.toMatchObject({
                    pinSignIn: { mode: 'relinked', pinRefreshed: false, newPinRequired: expected },
                });
            }
        );
    });

    it.each([
        [0, false],
        [2, true],
    ])(
        'reports a needed new PIN after a lost-login sign-in (wrong entries: %s)',
        async (recorded, expected) => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            wrongAttempts = recorded;
            await strategy.executeRecovery({
                token: '',
                providerType,
                input: { method: 'escrow-pin', pin: '135790', recoverySessionToken: 'otp' },
                didFromPrivateKey: async () => did,
            });
            calls = [];
            await expect(strategy.completeIdentityRecovery!(params)).resolves.toMatchObject({
                pinSignIn: { mode: 'relinked', pinRefreshed: false, newPinRequired: expected },
            });
            expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        }
    );

    it('keeps a released PIN that no longer meets the PIN rules without re-setting it', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        // A legacy PIN the current rules reject (sequential pattern).
        blob = { ...blob!, pinVerifier: await derivePinProof('123456', pinSalt!) };
        const saltBefore = pinSalt;
        calls = [];
        await expect(recoverPin('123456')).resolves.toMatchObject({
            escrowEnrolled: true,
            pinSignIn: { mode: 'kept', pinRefreshed: false },
        });
        // Keep mode never alters escrow: no enrollment, no clear.
        expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        expect(pinSalt).toBe(saltBefore);
        expect(blob?.pinVerifier).toBe(await derivePinProof('123456', pinSalt!));
        expect(version).toBe(2);
    });

    it('keeps the PIN valid and reports no secret when the budget re-set fails', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        const verifier = blob!.pinVerifier;
        const original = vi.mocked(fetch).getMockImplementation()!;
        let failEnroll = true;
        vi.mocked(fetch).mockImplementation((url, init) =>
            failEnroll &&
            String(url).endsWith('/keys/escrow') &&
            init?.method === 'POST' &&
            JSON.parse(String(init.body)).pinSalt
                ? Promise.resolve(new Response('upstream failure', { status: 500 }))
                : original(url, init)
        );
        const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map(level =>
            vi.spyOn(console, level).mockImplementation(() => undefined)
        );
        const recovered = await recoverPin('135790');
        // The blob and PIN at this version are still valid; only the budget was not refreshed.
        expect(recovered).toMatchObject({
            escrowEnrolled: true,
            escrowRecovery: true,
            pinSignIn: { mode: 'kept', pinRefreshed: false },
        });
        expect(config.onEscrowError).toHaveBeenCalled();
        const reported = vi.mocked(config.onEscrowError!).mock.calls.flat();
        const logged = consoles.flatMap(spy => spy.mock.calls.flat());
        for (const value of [...reported, ...logged]) {
            const text =
                value instanceof Error
                    ? `${value.message} ${value.stack ?? ''} ${JSON.stringify(value)}`
                    : typeof value === 'string'
                      ? value
                      : JSON.stringify(value);
            expect(text ?? '').not.toContain('135790');
        }
        failEnroll = false;
        calls = [];
        // No clear-PIN repair was scheduled: the automatic refresh changes nothing.
        await expect(strategy.ensureEscrowEnrollment!(params)).resolves.toEqual({
            enrolled: true,
            changed: false,
        });
        expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        expect(blob?.pinVerifier).toBe(verifier);
        expect(version).toBe(2);
    });

    it('stores the released version when another device rotated after the release', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        const releasedShare = blob!.recoveryShare;
        const original = vi.mocked(fetch).getMockImplementation()!;
        let raced = false;
        vi.mocked(fetch).mockImplementation(async (url, init) => {
            const result = await original(url, init);
            if (!raced && String(url).endsWith('/keys/escrow/complete')) {
                raced = true;
                // Another device's ordinary (non-wiping) rotation lands meanwhile.
                const next = await splitAndVerify(privateKey);
                version++;
                authShare = next.shares.authShare;
                history[version] = authShare;
            }
            return result;
        });
        calls = [];
        await expect(recoverPin()).resolves.toMatchObject({
            escrowEnrolled: true,
            pinSignIn: { mode: 'deferred-rotation', pinRefreshed: false },
        });
        expect((await storage.getDeviceShare()) === releasedShare).toBe(true);
        expect(await storage.getShareVersion()).toBe(2);
        expect(version).toBe(3);
        expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        // The next start-up reconciles the historical device share without wiping.
        await expect(
            strategy.reconcileShares!({
                token,
                providerType,
                expectedDid: did,
                didFromPrivateKey: async key => (key === privateKey ? did : ''),
                signDidAuthVp,
            })
        ).resolves.toMatchObject({ privateKey });
        expect(version).toBe(4);
        expect(history[2]).toBeDefined();
    });

    it('fails closed without storing anything when the released version is gone', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        const original = vi.mocked(fetch).getMockImplementation()!;
        vi.mocked(fetch).mockImplementation(async (url, init) => {
            const result = await original(url, init);
            if (String(url).endsWith('/keys/escrow/complete')) {
                // A concurrent "secure my account" wiped the released version.
                const next = await splitAndVerify(privateKey);
                version++;
                authShare = next.shares.authShare;
                history = { [version]: authShare };
            }
            return result;
        });
        vi.mocked(storage.storeDeviceShare).mockClear();
        vi.mocked(storage.storeShareVersion).mockClear();
        calls = [];
        await expect(recoverPin()).rejects.toMatchObject({ name: 'PinSignInStaleError' });
        expect(storage.storeDeviceShare).not.toHaveBeenCalled();
        expect(storage.storeShareVersion).not.toHaveBeenCalled();
        expect(strategy.hasPendingIdentityRecovery!()).toBe(false);
        // Never falls back to a rotation or rebind.
        expect(
            calls.some(
                call =>
                    call.path === '/keys/recovery-session/rebind' ||
                    call.path === '/keys/escrow' ||
                    (call.path === '/keys/auth-share' && call.init?.method === 'PUT')
            )
        ).toBe(false);
    });

    it('requires a login or a verified recovery session before starting a PIN release', async () => {
        await expect(
            strategy.executeRecovery({
                token: '',
                providerType,
                input: { method: 'escrow-pin', pin: '135790' },
                didFromPrivateKey: async () => did,
            })
        ).rejects.toThrow('PIN recovery requires signing in first.');
        expect(calls).toHaveLength(0);
    });

    it('links a new login after a lost-login PIN sign-in without changing shares', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        const releasedShare = blob!.recoveryShare;
        const serverShare = authShare;
        calls = [];
        await expect(
            strategy.executeRecovery({
                token: '',
                providerType,
                input: {
                    method: 'escrow-pin',
                    pin: '135790',
                    recoverySessionToken: 'otp-session',
                },
                didFromPrivateKey: async key => (key === privateKey ? did : ''),
            })
        ).resolves.toEqual({ privateKey, did });
        const start = JSON.parse(
            String(calls.find(call => call.path === '/keys/escrow/recover')?.init?.body)
        );
        expect(start).toMatchObject({ recoverySessionToken: 'otp-session', releasePolicy: 'pin' });
        expect(start).not.toHaveProperty('authToken');
        expect(strategy.hasPendingIdentityRecovery!()).toBe(true);
        expect(storage.storeDeviceShare).not.toHaveBeenCalledWith(releasedShare, undefined);

        await expect(strategy.completeIdentityRecovery!(params)).resolves.toEqual({
            privateKey,
            did,
            escrowEnrolled: true,
            escrowRecovery: true,
            pinSignIn: { mode: 'relinked', pinRefreshed: false, newPinRequired: false },
        });
        expect(calls.some(call => call.path === '/keys/recovery-session/pin-sign-in')).toBe(true);
        expect(calls.some(call => call.path === '/keys/recovery-session/rebind')).toBe(false);
        expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        const link = calls.find(call => call.path === '/keys/recovery-session/pin-sign-in');
        expect(new Headers(link?.init?.headers).get('X-Auth-Token') === token).toBe(true);
        expect(JSON.stringify(JSON.parse(String(link?.init?.body)))).not.toContain('135790');
        expect(version).toBe(2);
        expect(authShare).toBe(serverShare);
        expect((await storage.getDeviceShare()) === releasedShare).toBe(true);
        expect(await storage.getShareVersion()).toBe(2);
        expect(strategy.hasPendingIdentityRecovery!()).toBe(false);
    });

    it.each([true, false])(
        'resolves a lost link acknowledgement from server state (linked: %s)',
        async linked => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            const releasedShare = blob!.recoveryShare;
            await strategy.executeRecovery({
                token: '',
                providerType,
                input: { method: 'escrow-pin', pin: '135790', recoverySessionToken: 'otp' },
                didFromPrivateKey: async () => did,
            });
            const original = vi.mocked(fetch).getMockImplementation()!;
            vi.mocked(fetch).mockImplementation(async (url, init) => {
                const path = new URL(String(url)).pathname.replace('/api', '');
                if (path === '/keys/recovery-session/pin-sign-in') {
                    if (linked) await original(url, init);
                    return new Response(null, { status: 503 });
                }
                // An unlinked login has no account to resolve.
                if (!linked && path === '/keys/auth-share')
                    return new Response(null, { status: 404 });
                return original(url, init);
            });
            vi.mocked(storage.storeDeviceShare).mockClear();
            const completing = strategy.completeIdentityRecovery!(params);
            if (linked) {
                await expect(completing).resolves.toMatchObject({
                    pinSignIn: { mode: 'relinked' },
                });
                expect((await storage.getDeviceShare()) === releasedShare).toBe(true);
            } else {
                await expect(completing).rejects.toThrow();
                expect(storage.storeDeviceShare).not.toHaveBeenCalled();
                expect(strategy.hasPendingIdentityRecovery!()).toBe(true);
            }
        }
    );

    it('still rebinds and clears the PIN when a hold release is completed', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        const start = await strategy.startEscrowRecovery!({
            recoverySessionToken: 'otp-session',
        });
        await strategy.executeRecovery({
            token: '',
            providerType,
            input: { method: 'escrow', ...start, resumeToken: start.resumeToken! },
            didFromPrivateKey: async () => did,
        });
        calls = [];
        await expect(strategy.completeIdentityRecovery!(params)).resolves.toMatchObject({
            escrowEnrolled: true,
        });
        expect(calls.some(call => call.path === '/keys/recovery-session/rebind')).toBe(true);
        expect(calls.some(call => call.path === '/keys/recovery-session/pin-sign-in')).toBe(false);
        const enrollment = calls.filter(call => call.path === '/keys/escrow').at(-1);
        expect(JSON.parse(String(enrollment?.init?.body))).toMatchObject({ clearPin: true });
        expect(blob?.pinVerifier).toBeUndefined();
        expect(version).toBe(3);
    });

    describe('revokeOtherDevices', () => {
        const revoke = (pin: string | null) =>
            strategy.revokeOtherDevices!({ ...params, did, pin });

        it('re-splits, wipes history and re-enrolls escrow with the PIN just entered', async () => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            const deviceBefore = await storage.getDeviceShare();
            calls = [];
            await expect(revoke('246802')).resolves.toEqual({
                shareVersion: 3,
                escrowEnrolled: true,
                pinKept: true,
            });
            expect(Object.keys(history)).toEqual(['3']);
            expect((await storage.getDeviceShare()) === deviceBefore).toBe(false);
            expect(await storage.getShareVersion()).toBe(3);
            expect(
                await reconstructFromShares([(await storage.getDeviceShare())!, authShare])
            ).toBe(privateKey);
            expect(await readPendingShareCandidates(storage)).toEqual([]);
            const body = JSON.parse(
                String(calls.find(call => call.path === '/keys/revoke-other-devices')?.init?.body)
            );
            expect(body.expectedShareVersion).toBe(2);
            expect(JSON.stringify(body)).not.toContain('246802');
            expect(blob?.shareVersion).toBe(3);
            expect(blob?.pinVerifier).toBe(await derivePinProof('246802', pinSalt!));
        });

        it('re-enrolls without a PIN when the user skips it', async () => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            calls = [];
            await expect(revoke(null)).resolves.toEqual({
                shareVersion: 3,
                escrowEnrolled: true,
                pinKept: false,
            });
            const enrollment = calls.filter(call => call.path === '/keys/escrow').at(-1);
            expect(JSON.parse(String(enrollment?.init?.body))).toMatchObject({ clearPin: true });
            expect(blob?.pinVerifier).toBeUndefined();
        });

        it.each([
            [403, true, 2],
            [409, false, 1],
        ])(
            'retries the re-enrolment once only after a definite authority refusal (%i)',
            async (status, pinKept, attempts) => {
                await strategy.setEscrowPin!({ ...params, pin: '135790' });
                const original = vi.mocked(fetch).getMockImplementation()!;
                let refuse = true;
                vi.mocked(fetch).mockImplementation(async (url, init) => {
                    const path = new URL(String(url)).pathname.replace('/api', '');
                    if (refuse && path === '/keys/escrow' && init?.method === 'POST') {
                        refuse = false;
                        calls.push({ path, init });
                        return new Response(null, { status });
                    }
                    return original(url, init);
                });
                calls = [];
                await expect(revoke('246802')).resolves.toEqual({
                    shareVersion: 3,
                    escrowEnrolled: pinKept,
                    pinKept,
                });
                expect(
                    calls.filter(
                        call => call.path === '/keys/escrow' && call.init?.method === 'POST'
                    )
                ).toHaveLength(attempts);
                if (pinKept)
                    expect(blob?.pinVerifier).toBe(await derivePinProof('246802', pinSalt!));
            }
        );

        it('does not enroll escrow for an account that never had it', async () => {
            await expect(revoke(null)).resolves.toEqual({
                shareVersion: 2,
                escrowEnrolled: false,
                pinKept: false,
            });
            expect(calls.some(call => call.path === '/keys/escrow')).toBe(false);
        });

        it('rejects an invalid PIN before writing anything', async () => {
            await expect(revoke('123456')).rejects.toThrow(/PIN/);
            expect(calls).toHaveLength(0);
        });

        it('rolls back the staged share on a version conflict', async () => {
            await strategy.ensureEscrowEnrollment!(params);
            const deviceBefore = await storage.getDeviceShare();
            const original = vi.mocked(fetch).getMockImplementation()!;
            vi.mocked(fetch).mockImplementation(async (url, init) => {
                if (String(url).endsWith('/keys/revoke-other-devices')) {
                    return new Response(JSON.stringify({ message: 'conflict' }), {
                        status: 409,
                    });
                }
                return original(url, init);
            });
            await expect(revoke(null)).rejects.toThrow();
            expect(version).toBe(2);
            expect((await storage.getDeviceShare()) === deviceBefore).toBe(true);
            expect(await readPendingShareCandidates(storage)).toEqual([]);
        });

        it('keeps the staged share after a lost acknowledgement so reconciliation promotes it', async () => {
            await strategy.ensureEscrowEnrollment!(params);
            const original = vi.mocked(fetch).getMockImplementation()!;
            vi.mocked(fetch).mockImplementation(async (url, init) => {
                if (String(url).endsWith('/keys/revoke-other-devices')) {
                    await original(url, init);
                    return new Response(null, { status: 503 });
                }
                return original(url, init);
            });
            await expect(revoke(null)).rejects.toThrow();
            expect(version).toBe(3);
            const candidates = await readPendingShareCandidates(storage);
            expect(candidates).toHaveLength(1);
            vi.mocked(fetch).mockImplementation(original);
            await expect(
                strategy.reconcileShares!({
                    token,
                    providerType,
                    expectedDid: did,
                    didFromPrivateKey: async key => (key === privateKey ? did : ''),
                    signDidAuthVp,
                })
            ).resolves.toMatchObject({ privateKey });
            expect((await storage.getDeviceShare()) === candidates[0].share).toBe(true);
            expect(await readPendingShareCandidates(storage)).toEqual([]);
        });
    });

    it('burns a wrong PIN hold and uses a fresh hold and key for the next call', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        vi.mocked(storage.storeDeviceShare).mockClear();
        vi.mocked(storage.storeShareVersion).mockClear();
        await expect(recoverPin('246802')).rejects.toMatchObject({
            name: 'EscrowPinMismatchError',
            attemptsRemaining: 9,
        });
        expect(burned).toEqual(['escrow-hold']);
        expect(storage.storeDeviceShare).not.toHaveBeenCalled();
        expect(storage.storeShareVersion).not.toHaveBeenCalled();
        await expect(recoverPin()).resolves.toEqual({
            privateKey,
            did,
            escrowEnrolled: true,
            escrowRecovery: true,
            // A wrong entry is recorded: no fresh budget for this PIN.
            pinSignIn: { mode: 'kept', pinRefreshed: false, newPinRequired: true },
        });
        const starts = calls.filter(call => call.path === '/keys/escrow/recover');
        const completes = calls.filter(call => call.path === '/keys/escrow/complete');
        expect(starts).toHaveLength(2);
        expect(completes.map(call => JSON.parse(String(call.init?.body)).holdId)).toEqual([
            'escrow-hold',
            'escrow-hold-2',
        ]);
        expect(JSON.parse(String(starts[0].init?.body)).clientEphemeralPublicKey).not.toBe(
            JSON.parse(String(starts[1].init?.body)).clientEphemeralPublicKey
        );
    });

    it('maps exhaustion to a locked error without retrying', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        attemptsRemaining = 1;
        await expect(recoverPin('246802')).rejects.toMatchObject({ name: 'EscrowPinLockedError' });
        expect(calls.filter(call => call.path === '/keys/escrow/complete')).toHaveLength(1);
    });

    it('maps IP throttling to a retryable error and uses a fresh hold on the next call', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        const original = vi.mocked(fetch).getMockImplementation()!;
        const completeIds: string[] = [];
        vi.mocked(fetch).mockImplementation((url, init) => {
            if (String(url).endsWith('/complete')) {
                completeIds.push(JSON.parse(String(init?.body)).holdId);
                return Promise.resolve(
                    new Response(
                        JSON.stringify({
                            message: 'Please wait before trying again.',
                        }),
                        { status: 429 }
                    )
                );
            }
            return original(url, init);
        });
        await expect(recoverPin()).rejects.toMatchObject({ name: 'EscrowPinThrottledError' });
        expect(completeIds).toHaveLength(1);
        await expect(recoverPin()).rejects.toMatchObject({ name: 'EscrowPinThrottledError' });
        expect(completeIds).toEqual(['escrow-hold', 'escrow-hold-2']);
    });

    it.each([
        ['Incorrect PIN.', 0],
        ['Incorrect PIN. nope attempts left.', 0],
        ['Incorrect PIN. 9007199254740992 attempts left.', 0],
        ['Incorrect PIN. 10 attempts left.', 0],
        ['Incorrect PIN. -1 attempts left.', 0],
        ['Incorrect PIN. 1.5 attempts left.', 0],
        ['Incorrect PIN. 9 attempts left.', 9],
        ['Incorrect PIN. 0 attempts left.', 0],
    ])('bounds remaining attempts in %s', async (message, expected) => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        const original = vi.mocked(fetch).getMockImplementation()!;
        vi.mocked(fetch).mockImplementation((url, init) =>
            String(url).endsWith('/complete')
                ? Promise.resolve(new Response(JSON.stringify({ message }), { status: 403 }))
                : original(url, init)
        );
        await expect(recoverPin()).rejects.toMatchObject({
            name: 'EscrowPinMismatchError',
            attemptsRemaining: expected,
        });
    });

    it.each([{ did: 'did:key:other' }, { holdId: 'other' }, { shareVersion: 99 }])(
        'rejects PIN release binding mismatch %j',
        async mismatch => {
            await strategy.setEscrowPin!({ ...params, pin: '135790' });
            overrides = mismatch;
            await expect(recoverPin()).rejects.toThrow('does not match');
            expect(version).toBe(2);
        }
    );

    it.each([true, false])('forwards only an enabled restart flag (%s)', async restart => {
        await strategy.ensureEscrowEnrollment!(params);
        await strategy.startEscrowRecovery!({ token, providerType, options: { restart } });
        const call = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith('/recover'));
        const body = JSON.parse(String(call?.[1]?.body));
        if (restart) expect(body.restart).toBe(true);
        else expect(body).not.toHaveProperty('restart');
    });

    it.each(['2026-09-17T00:00:00.000Z', undefined])(
        'maps restart throttling with retry time %s',
        async retryAfter => {
            vi.mocked(fetch).mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        message: retryAfter
                            ? `A recovery request was started recently. Try again after ${retryAfter}.`
                            : 'Please wait.',
                    }),
                    { status: 429 }
                )
            );
            await expect(
                strategy.startEscrowRecovery!({ token, providerType, options: { restart: true } })
            ).rejects.toMatchObject({ name: 'EscrowHoldRestartThrottledError', retryAfter });
        }
    );

    it('maps a refused reset for a shared school email to EscrowSharedContactError', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
            new Response(JSON.stringify({ message: ESCROW_SHARED_SCHOOL_CONTACT_MESSAGE }), {
                status: 412,
            })
        );
        await expect(strategy.startEscrowRecovery!({ token, providerType })).rejects.toMatchObject({
            name: 'EscrowSharedContactError',
        });
        vi.mocked(fetch).mockResolvedValueOnce(
            new Response(JSON.stringify({ message: 'Something else' }), { status: 412 })
        );
        await expect(strategy.startEscrowRecovery!({ token, providerType })).rejects.toMatchObject({
            name: 'EscrowRequestError',
            status: 412,
        });
    });

    it('supersedes a pending hold for each PIN attempt and supports hold fallback', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        const first = await strategy.startEscrowRecovery!({ token, providerType });
        const second = await strategy.startEscrowRecovery!({
            token,
            providerType,
            options: { releasePolicy: 'pin' },
        });
        const third = await strategy.startEscrowRecovery!({
            token,
            providerType,
            options: { releasePolicy: 'pin' },
        });
        const fallback = await strategy.startEscrowRecovery!({ token, providerType });
        expect(burned).toEqual([first.holdId, second.holdId, third.holdId]);
        expect(fallback.releasePolicy).toBe('hold');
        expect(fallback.resumeToken).toBeTruthy();
    });

    it('round trips real crypto, rebinds and persists a new device share', async () => {
        await strategy.setEscrowPin!({ ...params, pin: '135790' });
        const options = { recoveryEmail: 'owner@example.com', recoveryLanguage: 'es' };
        const previous = await storage.getDeviceShare();
        const start = await strategy.startEscrowRecovery!({ token, providerType });
        const recovered = await strategy.executeRecovery({
            ...params,
            options,
            input: { method: 'escrow', ...start, resumeToken: start.resumeToken! },
            didFromPrivateKey: async key => (key === privateKey ? did : ''),
        });
        expect(recovered.privateKey === privateKey).toBe(true);
        expect((await storage.getDeviceShare()) === previous).toBe(false);
        expect(
            (await reconstructFromShares([(await storage.getDeviceShare())!, authShare])) ===
                privateKey
        ).toBe(true);
        expect(version).toBe(3);
        expect(blob?.shareVersion).toBe(3);
        expect(strategy.hasPendingIdentityRecovery!()).toBe(false);
        expect(calls.some(call => call.path === '/keys/recovery-session/rebind')).toBe(true);
        // A hold release proves no PIN and lca-api lost the PIN record, so it is cleared.
        const reEnrollment = calls.filter(call => call.path === '/keys/escrow').at(-1);
        expect(JSON.parse(String(reEnrollment?.init?.body))).toMatchObject({ clearPin: true });
        expect(JSON.parse(String(reEnrollment?.init?.body))).not.toHaveProperty('pinSalt');
        expect(blob?.pinVerifier).toBeUndefined();
    });
    it('lets the server carry the PIN after a non-escrow recovery', async () => {
        await strategy.ensureEscrowEnrollment!({ ...params, options: { pin: '135790' } });
        const setup = await strategy.setupRecoveryMethod!({
            ...params,
            input: { method: 'phrase' },
        });
        if (setup.method !== 'phrase') throw new Error('expected phrase setup');
        calls = [];

        await strategy.executeRecovery({
            ...params,
            input: { method: 'phrase', phrase: setup.phrase },
            didFromPrivateKey: async key => (key === privateKey ? did : ''),
        });

        const reEnrollment = calls.filter(call => call.path === '/keys/escrow').at(-1);
        expect(reEnrollment).toBeDefined();
        expect(JSON.parse(String(reEnrollment?.init?.body)).clearPin).toBeUndefined();
    });
    it('keeps the OTP-style pending state until a replacement login completes rebind', async () => {
        await strategy.ensureEscrowEnrollment!(params);
        const start = await strategy.startEscrowRecovery!({
            recoverySessionToken: 'otp-session',
            tenantId: 'other-tenant',
        });
        await strategy.executeRecovery({
            token: '',
            providerType,
            input: { method: 'escrow', ...start, resumeToken: start.resumeToken! },
            didFromPrivateKey: async () => did,
        });
        expect(strategy.hasPendingIdentityRecovery!()).toBe(true);
        expect(version).toBe(2);
        await strategy.completeIdentityRecovery!(params);
        expect(version).toBe(3);
        expect(strategy.hasPendingIdentityRecovery!()).toBe(false);
    });
    it.each([{ did: 'did:key:other' }, { holdId: 'wrong-hold' }, { shareVersion: 999 }])(
        'rejects release binding mismatch %j',
        async mismatch => {
            await strategy.ensureEscrowEnrollment!(params);
            const start = await strategy.startEscrowRecovery!({ token, providerType });
            overrides = mismatch;
            await expect(
                strategy.executeRecovery({
                    ...params,
                    input: { method: 'escrow', ...start, resumeToken: start.resumeToken! },
                    didFromPrivateKey: async () => did,
                })
            ).rejects.toThrow('does not match');
            expect(version).toBe(2);
            expect(strategy.hasPendingIdentityRecovery!()).toBe(false);
        }
    );
    it('supports both status proofs, existing holds and fresh-proof cancellation', async () => {
        expect(await strategy.getEscrowRecoveryStatus!({ token, providerType })).toBeNull();
        const first = await strategy.startEscrowRecovery!({ token, providerType });
        const again = await strategy.startEscrowRecovery!({ token, providerType });
        expect(again.resumeToken).toBeNull();
        expect(again.clientEphemeralPrivateKey).toBeTruthy();
        expect(
            await strategy.getEscrowRecoveryStatus!({
                holdId: first.holdId,
                resumeToken: first.resumeToken!,
            })
        ).toEqual(hold());
        expect(await strategy.getEscrowRecoveryStatus!({ token, providerType })).toEqual(hold());
        await expect(strategy.cancelEscrowRecovery!(params)).resolves.toEqual({ cancelled: true });
    });
});

describe('createSSSStrategy', () => {
    let strategy: SSSKeyDerivationStrategy;
    let storage: ReturnType<typeof createMemoryStorage>;

    beforeEach(() => {
        storage = createMemoryStorage();

        strategy = createSSSStrategy({
            serverUrl: 'http://test-server:5100/api',
            storage,
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    // -----------------------------------------------------------------------
    // Shape / interface conformance
    // -----------------------------------------------------------------------

    describe('interface conformance', () => {
        it('has all required KeyDerivationStrategy methods', () => {
            expect(strategy.name).toBe('sss');

            expect(typeof strategy.hasLocalKey).toBe('function');
            expect(typeof strategy.getLocalKey).toBe('function');
            expect(typeof strategy.storeLocalKey).toBe('function');
            expect(typeof strategy.clearLocalKeys).toBe('function');

            expect(typeof strategy.splitKey).toBe('function');
            expect(typeof strategy.reconstructKey).toBe('function');

            expect(typeof strategy.fetchServerKeyStatus).toBe('function');
            expect(typeof strategy.storeAuthShare).toBe('function');

            expect(typeof strategy.executeRecovery).toBe('function');
            expect(typeof strategy.getPreservedStorageKeys).toBe('function');
            expect(typeof strategy.cleanup).toBe('function');
        });

        it('has optional methods', () => {
            expect(typeof strategy.markMigrated).toBe('function');
            expect(typeof strategy.activate).toBe('function');
            expect(typeof strategy.verifyKeys).toBe('function');
            expect(typeof strategy.setupRecoveryMethod).toBe('function');
            expect(typeof strategy.confirmRecoveryMethod).toBe('function');
            expect(typeof strategy.getAvailableRecoveryMethods).toBe('function');
            expect(typeof strategy.setActiveUser).toBe('function');
            expect(typeof strategy.getLocalShareVersion).toBe('function');
            expect(typeof strategy.storeLocalShareVersion).toBe('function');
        });
    });

    // -----------------------------------------------------------------------
    // Local key lifecycle
    // -----------------------------------------------------------------------

    describe('local key lifecycle', () => {
        it('hasLocalKey returns false initially', async () => {
            expect(await strategy.hasLocalKey()).toBe(false);
        });

        it('storeLocalKey → hasLocalKey returns true', async () => {
            await strategy.storeLocalKey('test-share');

            expect(await strategy.hasLocalKey()).toBe(true);
        });

        it('storeLocalKey → getLocalKey returns the stored share', async () => {
            await strategy.storeLocalKey('my-device-share');

            expect(await strategy.getLocalKey()).toBe('my-device-share');
        });

        it('clearLocalKeys removes all shares', async () => {
            await strategy.storeLocalKey('share-to-clear');

            expect(await strategy.hasLocalKey()).toBe(true);

            await strategy.clearLocalKeys();

            expect(await strategy.hasLocalKey()).toBe(false);
            expect(await strategy.getLocalKey()).toBeNull();
        });

        it('preserves unresolved unscoped candidates while removing only the stale main share and version', async () => {
            await strategy.storeLocalKey('stale-main');
            await strategy.storeLocalShareVersion!(4);
            await writePendingShareCandidates(storage, [
                { share: 'unresolved-device-share', createdAt: Date.now() },
            ]);

            await strategy.clearLocalKeys({ preservePending: true });

            expect(await storage.getDeviceShare()).toBeNull();
            expect(await strategy.getLocalShareVersion!()).toBeNull();
            expect(await readPendingShareCandidates(storage)).toEqual([
                { share: 'unresolved-device-share', createdAt: expect.any(Number) },
            ]);
            expect(await strategy.getLocalKey()).toBe('unresolved-device-share');
        });

        it('delegates to the injected storage with undefined id when no active user', async () => {
            await strategy.storeLocalKey('delegated-share');

            expect(storage.storeDeviceShare).toHaveBeenCalledWith('delegated-share', undefined);

            await strategy.getLocalKey();

            expect(storage.getDeviceShare).toHaveBeenCalledWith(undefined);

            await strategy.hasLocalKey();

            expect(storage.hasDeviceShare).toHaveBeenCalledWith(undefined);

            await strategy.clearLocalKeys();

            expect(storage.clearAllShares).toHaveBeenCalledWith(undefined);
        });
    });

    // -----------------------------------------------------------------------
    // Per-user storage scoping
    // -----------------------------------------------------------------------

    describe('setActiveUser', () => {
        it('scopes storage calls to the given user ID', async () => {
            strategy.setActiveUser!('user-abc');

            await strategy.storeLocalKey('share-for-abc');

            expect(storage.storeDeviceShare).toHaveBeenCalledWith(
                'share-for-abc',
                'sss-device-share:user-abc'
            );

            await strategy.getLocalKey();

            expect(storage.getDeviceShare).toHaveBeenCalledWith('sss-device-share:user-abc');
        });

        it('allows multiple users to coexist without overwriting', async () => {
            // Store share for user A
            strategy.setActiveUser!('user-a');
            await strategy.storeLocalKey('share-a');

            // Store share for user B
            strategy.setActiveUser!('user-b');
            await strategy.storeLocalKey('share-b');

            // Switch back to user A — share should still be there
            strategy.setActiveUser!('user-a');
            expect(await strategy.getLocalKey()).toBe('share-a');

            // User B's share is also intact
            strategy.setActiveUser!('user-b');
            expect(await strategy.getLocalKey()).toBe('share-b');
        });

        it('falls back to legacy unscoped key when scoped key is missing', async () => {
            // Store share under the default (legacy) key — no active user
            await strategy.storeLocalKey('legacy-share');

            // Now scope to a user — scoped key doesn't exist yet
            strategy.setActiveUser!('user-x');

            // hasLocalKey should find the legacy share via fallback
            expect(await strategy.hasLocalKey()).toBe(true);

            // getLocalKey should return the legacy share and auto-migrate it
            expect(await strategy.getLocalKey()).toBe('legacy-share');

            // After migration, the scoped key should be populated
            expect(storage.storeDeviceShare).toHaveBeenCalledWith(
                'legacy-share',
                'sss-device-share:user-x'
            );

            // Subsequent call should find the scoped key directly
            expect(await strategy.getLocalKey()).toBe('legacy-share');
        });

        it('clearLocalKeys only removes the active user share', async () => {
            strategy.setActiveUser!('user-a');
            await strategy.storeLocalKey('share-a');

            strategy.setActiveUser!('user-b');
            await strategy.storeLocalKey('share-b');

            // Clear user B
            await strategy.clearLocalKeys();

            expect(await strategy.hasLocalKey()).toBe(false);

            // User A is untouched
            strategy.setActiveUser!('user-a');
            expect(await strategy.hasLocalKey()).toBe(true);
            expect(await strategy.getLocalKey()).toBe('share-a');
        });

        it('preserves only the active account pending candidates on automatic cleanup', async () => {
            strategy.setActiveUser!('user-a');
            await strategy.storeLocalKey('stale-a');
            await strategy.storeLocalShareVersion!(2);
            const pendingA = [{ share: 'pending-a', createdAt: Date.now() }];
            await writePendingShareCandidates(storage, pendingA, 'sss-device-share:user-a');

            strategy.setActiveUser!('user-b');
            await strategy.storeLocalKey('share-b');
            await strategy.storeLocalShareVersion!(3);
            const pendingB = [{ share: 'pending-b', createdAt: Date.now() }];
            await writePendingShareCandidates(storage, pendingB, 'sss-device-share:user-b');

            strategy.setActiveUser!('user-a');
            await strategy.clearLocalKeys({ preservePending: true });
            expect(await storage.getDeviceShare('sss-device-share:user-a')).toBeNull();
            expect(await strategy.getLocalShareVersion!()).toBeNull();
            expect(await strategy.getLocalKey()).toBe('pending-a');
            expect(await readPendingShareCandidates(storage, 'sss-device-share:user-a')).toEqual(
                pendingA
            );
            expect(await readPendingShareCandidates(storage, 'sss-device-share:user-b')).toEqual(
                pendingB
            );

            await strategy.clearLocalKeys();
            expect(await readPendingShareCandidates(storage, 'sss-device-share:user-a')).toEqual(
                []
            );
            strategy.setActiveUser!('user-b');
            expect(await strategy.getLocalKey()).toBe('share-b');
            expect(await strategy.getLocalShareVersion!()).toBe(3);
        });
    });

    // -----------------------------------------------------------------------
    // Share version lifecycle (getLocalShareVersion / storeLocalShareVersion)
    // -----------------------------------------------------------------------

    describe('share version lifecycle', () => {
        it('getLocalShareVersion returns null when no version stored', async () => {
            expect(await strategy.getLocalShareVersion!()).toBeNull();
        });

        it('storeLocalShareVersion → getLocalShareVersion round-trip', async () => {
            await strategy.storeLocalShareVersion!(3);

            expect(await strategy.getLocalShareVersion!()).toBe(3);
        });

        it('overwriting version replaces the previous value', async () => {
            await strategy.storeLocalShareVersion!(1);
            await strategy.storeLocalShareVersion!(7);

            expect(await strategy.getLocalShareVersion!()).toBe(7);
        });

        it('version is scoped to the active user', async () => {
            strategy.setActiveUser!('user-a');
            await strategy.storeLocalShareVersion!(2);

            strategy.setActiveUser!('user-b');
            await strategy.storeLocalShareVersion!(5);

            // Verify isolation
            strategy.setActiveUser!('user-a');
            expect(await strategy.getLocalShareVersion!()).toBe(2);

            strategy.setActiveUser!('user-b');
            expect(await strategy.getLocalShareVersion!()).toBe(5);
        });

        it('version persists across storeLocalKey calls (rotation)', async () => {
            await strategy.storeLocalShareVersion!(4);
            await strategy.storeLocalKey('share-v1');
            await strategy.storeLocalKey('share-v2');

            expect(await strategy.getLocalShareVersion!()).toBe(4);
        });

        it('clearLocalKeys also removes the version (clean slate)', async () => {
            await strategy.storeLocalShareVersion!(6);
            await strategy.storeLocalKey('share-to-clear');

            await strategy.clearLocalKeys();

            // Both share and version are removed for a clean slate
            expect(await strategy.hasLocalKey()).toBe(false);
            expect(await strategy.getLocalShareVersion!()).toBeNull();
        });
    });

    // -----------------------------------------------------------------------
    // fetchServerKeyStatus — shareVersion extraction
    // -----------------------------------------------------------------------

    describe('fetchServerKeyStatus shareVersion', () => {
        it('returns shareVersion when server includes it', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: 'share-data',
                        keyProvider: 'sss',
                        primaryDid: 'did:key:z123',
                        recoveryMethods: [],
                        shareVersion: 5,
                    }),
                    { status: 200 }
                )
            );

            const status = await strategy.fetchServerKeyStatus('token', 'firebase');

            expect(status.shareVersion).toBe(5);
        });

        it('returns null shareVersion when server omits it', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: 'share-data',
                        keyProvider: 'sss',
                        primaryDid: 'did:key:z123',
                        recoveryMethods: [],
                    }),
                    { status: 200 }
                )
            );

            const status = await strategy.fetchServerKeyStatus('token', 'firebase');

            expect(status.shareVersion).toBeNull();
        });

        it('backfills local shareVersion when server has it but local does not', async () => {
            // Simulate a legacy account: no local version stored
            strategy.setActiveUser!('legacy-user');

            expect(await strategy.getLocalShareVersion!()).toBeNull();

            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: 'share-data',
                        keyProvider: 'sss',
                        primaryDid: 'did:key:z123',
                        recoveryMethods: [],
                        shareVersion: 3,
                    }),
                    { status: 200 }
                )
            );

            const status = await strategy.fetchServerKeyStatus('token', 'firebase');

            expect(status.shareVersion).toBe(3);

            // Wait for the fire-and-forget backfill to complete
            await new Promise(r => setTimeout(r, 10));

            expect(storage.storeShareVersion).toHaveBeenCalledWith(
                3,
                'sss-device-share:legacy-user'
            );
            expect(await strategy.getLocalShareVersion!()).toBe(3);
        });

        it('does not overwrite local shareVersion when it already exists', async () => {
            strategy.setActiveUser!('versioned-user');
            await strategy.storeLocalShareVersion!(2);

            storage.storeShareVersion.mockClear();

            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: 'share-data',
                        keyProvider: 'sss',
                        primaryDid: 'did:key:z123',
                        recoveryMethods: [],
                        shareVersion: 5,
                    }),
                    { status: 200 }
                )
            );

            await strategy.fetchServerKeyStatus('token', 'firebase');

            // storeShareVersion should NOT have been called — local version already exists
            expect(storage.storeShareVersion).not.toHaveBeenCalled();

            // Local version should remain unchanged
            expect(await strategy.getLocalShareVersion!()).toBe(2);
        });
    });

    // -----------------------------------------------------------------------
    // storeAuthShare — persists returned shareVersion locally
    // -----------------------------------------------------------------------

    describe('storeAuthShare shareVersion persistence', () => {
        it('stores the shareVersion returned by the server', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(JSON.stringify({ success: true, shareVersion: 4 }), { status: 200 })
            );

            await strategy.storeAuthShare('token', 'firebase', 'share', 'did:key:z1');

            expect(storage.storeShareVersion).toHaveBeenCalledWith(4, undefined);
        });

        it('defaults to version 1 when server response omits shareVersion', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(JSON.stringify({ success: true }), { status: 200 })
            );

            await strategy.storeAuthShare('token', 'firebase', 'share', 'did:key:z1');

            // putAuthShare defaults to shareVersion 1 when server omits it
            expect(storage.storeShareVersion).toHaveBeenCalledWith(1, undefined);
        });

        it('stores shareVersion under the active user scope', async () => {
            strategy.setActiveUser!('uid-99');

            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(JSON.stringify({ success: true, shareVersion: 10 }), { status: 200 })
            );

            await strategy.storeAuthShare('token', 'firebase', 'share', 'did:key:z1');

            expect(storage.storeShareVersion).toHaveBeenCalledWith(10, 'sss-device-share:uid-99');
        });
    });

    // -----------------------------------------------------------------------
    // executeRecovery — shareVersion stored after successful recovery
    // -----------------------------------------------------------------------

    describe('executeRecovery shareVersion storage', () => {
        it('stores shareVersion from server response after successful recovery', async () => {
            const originalKey = 'e1f2a3b4c5d6'.padEnd(64, '0');
            const { localKey, remoteKey } = await strategy.splitKey(originalKey);

            await strategy.storeLocalKey(localKey);

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();
                const method = (init?.method ?? 'GET').toUpperCase();

                if (urlStr.includes('/keys/auth-share') && method === 'POST') {
                    return new Response(
                        JSON.stringify({
                            authShare: { encryptedData: remoteKey, encryptedDek: '', iv: '' },
                            primaryDid: 'did:key:zCorrect',
                            recoveryMethods: [],
                            keyProvider: 'sss',
                            shareVersion: 42,
                        }),
                        { status: 200 }
                    );
                }

                if (urlStr.includes('/keys/auth-share') && method === 'PUT') {
                    return new Response(JSON.stringify({ success: true, shareVersion: 43 }), {
                        status: 200,
                    });
                }

                return new Response(null, { status: 200 });
            });

            await strategy.executeRecovery({
                token: 'tok',
                providerType: 'firebase',
                input: { method: 'email', emailShare: '002a' + localKey },
                didFromPrivateKey: async () => 'did:key:zCorrect',
            });

            expect(storage.storeShareVersion).toHaveBeenCalledWith(43, undefined);
        });

        it('defaults to shareVersion 1 when server response omits it', async () => {
            const originalKey = 'e1f2a3b4c5d6'.padEnd(64, '0');
            const { localKey, remoteKey } = await strategy.splitKey(originalKey);

            await strategy.storeLocalKey(localKey);

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();
                const method = (init?.method ?? 'GET').toUpperCase();

                if (urlStr.includes('/keys/auth-share') && method === 'POST') {
                    return new Response(
                        JSON.stringify({
                            authShare: { encryptedData: remoteKey, encryptedDek: '', iv: '' },
                            primaryDid: 'did:key:zCorrect',
                            recoveryMethods: [],
                            keyProvider: 'sss',
                            shareVersion: 1, // The PUT response below omits the version.
                        }),
                        { status: 200 }
                    );
                }

                if (urlStr.includes('/keys/auth-share') && method === 'PUT') {
                    return new Response(JSON.stringify({ success: true }), { status: 200 });
                }

                return new Response(JSON.stringify({ success: true, shareVersion: 2 }), {
                    status: 200,
                });
            });

            await strategy.executeRecovery({
                token: 'tok',
                providerType: 'firebase',
                input: { method: 'email', emailShare: '0001' + localKey },
                didFromPrivateKey: async () => 'did:key:zCorrect',
            });

            expect(storage.storeShareVersion).toHaveBeenCalledWith(1, undefined);
        });
    });

    // -----------------------------------------------------------------------
    // Key splitting and reconstruction
    // -----------------------------------------------------------------------

    describe('splitKey and reconstructKey', () => {
        it('splitKey returns localKey and remoteKey', async () => {
            const result = await strategy.splitKey('a'.repeat(64));

            expect(result).toHaveProperty('localKey');
            expect(result).toHaveProperty('remoteKey');

            expect(typeof result.localKey).toBe('string');
            expect(typeof result.remoteKey).toBe('string');

            expect(result.localKey.length).toBeGreaterThan(0);
            expect(result.remoteKey.length).toBeGreaterThan(0);
        });

        it('reconstructKey reconstitutes the original key from shares', async () => {
            const originalKey = 'a1b2c3d4e5f6'.padEnd(64, '0');

            const { localKey, remoteKey } = await strategy.splitKey(originalKey);

            const reconstructed = await strategy.reconstructKey(localKey, remoteKey);

            expect(reconstructed).toBe(originalKey);
        });

        it('classifies duplicate coordinates without changing other reconstruction errors', async () => {
            const { localKey } = await strategy.splitKey('a'.repeat(64));
            await expect(strategy.reconstructKey(localKey, localKey)).rejects.toBeInstanceOf(
                DuplicateShareCoordinateError
            );
            await expect(strategy.reconstructKey('bad', 'bad')).rejects.not.toBeInstanceOf(
                DuplicateShareCoordinateError
            );
        });
    });

    // -----------------------------------------------------------------------
    // fetchServerKeyStatus
    // -----------------------------------------------------------------------

    describe('fetchServerKeyStatus', () => {
        it('returns exists:false when server returns 404', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(null, { status: 404 })
            );

            const status = await strategy.fetchServerKeyStatus('token', 'firebase');

            expect(status.exists).toBe(false);
            expect(status.needsMigration).toBe(false);
            expect(status.primaryDid).toBeNull();
            expect(status.authShare).toBeNull();
            expect(status.sssActivationState).toBeNull();
        });

        it('parses server response with string authShare', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: 'raw-auth-share-string',
                        keyProvider: 'sss',
                        primaryDid: 'did:key:z123',
                        recoveryMethods: [{ type: 'passkey', createdAt: '2024-01-01' }],
                    }),
                    { status: 200 }
                )
            );

            const status = await strategy.fetchServerKeyStatus('token', 'firebase');

            expect(status.exists).toBe(true);
            expect(status.needsMigration).toBe(false);
            expect(status.primaryDid).toBe('did:key:z123');
            expect(status.authShare).toBe('raw-auth-share-string');
            expect(status.recoveryMethods).toHaveLength(1);
            expect(status.shareVersion).toBeNull(); // no shareVersion in response
            expect(status.sssActivationState).toBe('active');
        });

        it('parses server response with object authShare (encrypted envelope)', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: {
                            encryptedData: 'encrypted-share',
                            iv: 'iv-value',
                            encryptedDek: 'dek',
                        },
                        keyProvider: 'sss',
                        primaryDid: 'did:key:z456',
                        recoveryMethods: [],
                    }),
                    { status: 200 }
                )
            );

            const status = await strategy.fetchServerKeyStatus('token', 'firebase');

            expect(status.authShare).toBe('encrypted-share');
            expect(status.shareVersion).toBeNull();
        });

        it('detects web3auth migration', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: 'share',
                        keyProvider: 'web3auth',
                        primaryDid: 'did:key:zOld',
                        recoveryMethods: [],
                    }),
                    { status: 200 }
                )
            );

            const status = await strategy.fetchServerKeyStatus('token', 'firebase');

            expect(status.needsMigration).toBe(true);
        });

        it('throws on non-404 server errors', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(null, { status: 500, statusText: 'Internal Server Error' })
            );

            await expect(strategy.fetchServerKeyStatus('token', 'firebase')).rejects.toThrow(
                'Failed to fetch key status'
            );
        });
    });

    // -----------------------------------------------------------------------
    // storeAuthShare
    // -----------------------------------------------------------------------

    describe('storeAuthShare', () => {
        it('sends PUT request to the server and stores returned shareVersion', async () => {
            const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(JSON.stringify({ success: true, shareVersion: 3 }), {
                    status: 200,
                })
            );

            await strategy.storeAuthShare('token', 'firebase', 'share-data', 'did:key:z1');

            expect(fetchSpy).toHaveBeenCalledWith(
                'http://test-server:5100/api/keys/auth-share',
                expect.objectContaining({
                    method: 'PUT',
                    body: expect.stringContaining('share-data'),
                })
            );

            // shareVersion should be persisted locally
            expect(storage.storeShareVersion).toHaveBeenCalledWith(3, undefined);

            const requestBody = JSON.parse(fetchSpy.mock.calls[0]![1]?.body as string);
            expect(requestBody.sssActivationState).toBe('provisional');
            expect(requestBody.sssActivationState).not.toBe('active');
        });

        it('throws on server error', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(null, { status: 500, statusText: 'Server Error' })
            );

            await expect(
                strategy.storeAuthShare('token', 'firebase', 'share', 'did')
            ).rejects.toThrow('Failed to store auth share');
        });
    });

    // -----------------------------------------------------------------------
    // markMigrated
    // -----------------------------------------------------------------------

    describe('markMigrated', () => {
        it('sends POST to /keys/migrate', async () => {
            const fetchSpy = vi
                .spyOn(globalThis, 'fetch')
                .mockResolvedValueOnce(new Response(null, { status: 200 }));

            await strategy.markMigrated!('token', 'firebase');

            expect(fetchSpy).toHaveBeenCalledWith(
                'http://test-server:5100/api/keys/migrate',
                expect.objectContaining({
                    method: 'POST',
                })
            );
        });

        it('throws on server error', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(null, { status: 500, statusText: 'Fail' })
            );

            await expect(strategy.markMigrated!('token', 'firebase')).rejects.toThrow(
                'Failed to mark migrated'
            );
        });
    });

    describe('activate', () => {
        it('sends POST to /keys/activate', async () => {
            const fetchSpy = vi
                .spyOn(globalThis, 'fetch')
                .mockResolvedValueOnce(new Response(null, { status: 200 }));

            await strategy.activate!('token', 'firebase', 'did-auth-vp');

            expect(fetchSpy).toHaveBeenCalledWith(
                'http://test-server:5100/api/keys/activate',
                expect.objectContaining({
                    method: 'POST',
                    headers: expect.objectContaining({ Authorization: 'Bearer did-auth-vp' }),
                })
            );
        });

        it('throws on server error', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(null, { status: 409, statusText: 'Conflict' })
            );

            await expect(strategy.activate!('token', 'firebase')).rejects.toThrow(
                'Failed to activate SSS key'
            );
        });
    });

    // -----------------------------------------------------------------------
    // getPreservedStorageKeys
    // -----------------------------------------------------------------------

    describe('getPreservedStorageKeys', () => {
        it('returns the SSS IndexedDB database name', () => {
            const keys = strategy.getPreservedStorageKeys();

            expect(keys).toContain('lcb-sss-keys');
        });
    });

    // -----------------------------------------------------------------------
    // cleanup
    // -----------------------------------------------------------------------

    describe('cleanup', () => {
        it('resolves without error', async () => {
            await expect(strategy.cleanup!()).resolves.toBeUndefined();
        });
    });

    // -----------------------------------------------------------------------
    // executeRecovery — DID validation before rotation
    // -----------------------------------------------------------------------

    describe('executeRecovery DID validation', () => {
        const setupRecoveryTest = async (originalKey: string) => {
            const { localKey, remoteKey } = await strategy.splitKey(originalKey);

            await strategy.storeLocalKey(localKey);

            const fetchCalls: { url: string; method: string; body: string }[] = [];

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();
                const method = (init?.method ?? 'GET').toUpperCase();

                fetchCalls.push({
                    url: urlStr,
                    method,
                    body: (init?.body as string) ?? '',
                });

                if (urlStr.includes('/keys/auth-share') && method === 'POST') {
                    return new Response(
                        JSON.stringify({
                            authShare: { encryptedData: remoteKey, encryptedDek: '', iv: '' },
                            primaryDid: 'did:key:zCorrect',
                            recoveryMethods: [],
                            keyProvider: 'sss',
                            shareVersion: 1,
                        }),
                        { status: 200 }
                    );
                }

                if (urlStr.includes('/keys/auth-share') && method === 'PUT') {
                    return new Response(JSON.stringify({ success: true, shareVersion: 2 }), {
                        status: 200,
                    });
                }

                return new Response(null, { status: 200 });
            });

            return { localKey, remoteKey, fetchCalls };
        };

        it('rejects stale share without corrupting server auth share', async () => {
            const originalKey = 'e1f2a3b4c5d6'.padEnd(64, '0');
            const { remoteKey, fetchCalls } = await setupRecoveryTest(originalKey);

            // Create a stale share from a DIFFERENT split (valid hex, correct length, wrong split)
            const differentKey = 'f0f0f0f0f0f0'.padEnd(64, '0');
            const { localKey: staleShare } = await strategy.splitKey(differentKey);

            await expect(
                strategy.executeRecovery({
                    token: 'tok',
                    providerType: 'firebase',
                    input: { method: 'email', emailShare: '0001' + staleShare },
                    didFromPrivateKey: async () => 'did:key:zWrong',
                })
            ).rejects.toThrow('Recovery produced an incorrect key');

            // CRITICAL: no PUT to /keys/auth-share — server state is intact
            const putCalls = fetchCalls.filter(
                c => c.url.includes('/keys/auth-share') && c.method === 'PUT'
            );

            expect(putCalls).toHaveLength(0);
        });

        it('correct share + matching DID succeeds and stores recovery share as device share', async () => {
            const originalKey = 'e1f2a3b4c5d6'.padEnd(64, '0');
            const { localKey, fetchCalls } = await setupRecoveryTest(originalKey);

            const result = await strategy.executeRecovery({
                token: 'tok',
                providerType: 'firebase',
                input: { method: 'email', emailShare: '0001' + localKey },
                didFromPrivateKey: async () => 'did:key:zCorrect',
            });

            expect(result.privateKey).toBe(originalKey);
            expect(result.did).toBe('did:key:zCorrect');

            // Recovery rotates through atomicRecovery so device + auth advance together.
            const putCalls = fetchCalls.filter(
                c => c.url.includes('/keys/auth-share') && c.method === 'PUT'
            );

            expect(putCalls).toHaveLength(1);

            // Verify the fresh device share reconstructs with the fresh auth share.
            const storedDevice = await strategy.getLocalKey();
            const storedAuth = JSON.parse(putCalls[0]!.body).authShare.encryptedData;
            expect(await strategy.reconstructKey(storedDevice!, storedAuth)).toBe(originalKey);

            expect(storage.storeShareVersion).toHaveBeenCalledWith(2, undefined);
        });

        it('retry after stale share still works (server not corrupted)', async () => {
            const originalKey = 'e1f2a3b4c5d6'.padEnd(64, '0');
            const { localKey, fetchCalls } = await setupRecoveryTest(originalKey);

            // First attempt: stale share — should fail WITHOUT corrupting
            const differentKey = 'f0f0f0f0f0f0'.padEnd(64, '0');
            const { localKey: staleShare } = await strategy.splitKey(differentKey);

            await expect(
                strategy.executeRecovery({
                    token: 'tok',
                    providerType: 'firebase',
                    input: { method: 'email', emailShare: '0001' + staleShare },
                    didFromPrivateKey: async () => 'did:key:zWrong',
                })
            ).rejects.toThrow('Recovery produced an incorrect key');

            // Second attempt: correct share — should succeed because server was NOT corrupted
            const result = await strategy.executeRecovery({
                token: 'tok',
                providerType: 'firebase',
                input: { method: 'email', emailShare: '0001' + localKey },
                didFromPrivateKey: async () => 'did:key:zCorrect',
            });

            expect(result.privateKey).toBe(originalKey);
            expect(result.did).toBe('did:key:zCorrect');

            // Only the successful retry rotates shares; the stale attempt never writes.
            const putCalls = fetchCalls.filter(
                c => c.url.includes('/keys/auth-share') && c.method === 'PUT'
            );

            expect(putCalls).toHaveLength(1);
        });
    });

    describe('lost login identity recovery', () => {
        const prepareRebind = async () => {
            const privateKey = 'ab'.repeat(32);
            const did = 'did:key:rebind-test';
            const { shares } = await splitAndVerify(privateKey);
            const storageId = 'sss-device-share:rebind-user';
            const pendingId = `sss-pending-share:${storageId}`;
            strategy.setActiveUser!('rebind-user');
            await storage.storeDeviceShare(shares.deviceShare, storageId);
            await storage.storeShareVersion(1, storageId);
            let serverShare = shares.authShare;
            let version = 1;
            let outcome: 'lost' | 'rejected' | 'uncommitted' | 'success' = 'lost';
            let rebindCalls = 0;
            const postedShares: string[] = [];
            const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const path = new URL(String(url)).pathname;
                if (path.endsWith('/recovery-session/recover')) {
                    return json({
                        authShare: { encryptedData: shares.authShare },
                        primaryDid: did,
                        rebindSessionToken: 'one-shot-token',
                    });
                }
                if (path.endsWith('/keys/challenge')) return json({ challenge: 'challenge' });
                if (path.endsWith('/keys/auth-share')) {
                    expect(JSON.parse(String(init?.body)).authToken).toBe('new-sign-in');
                    return json({
                        authShare: { encryptedData: serverShare },
                        shareVersion: version,
                    });
                }
                if (path.endsWith('/recovery-session/rebind')) {
                    rebindCalls++;
                    const body = JSON.parse(String(init?.body));
                    postedShares.push(body.authShare.encryptedData);
                    if (outcome === 'rejected') {
                        return new Response(JSON.stringify({ message: 'Rebind rejected' }), {
                            status: 401,
                        });
                    }
                    if (outcome === 'uncommitted') throw new TypeError('Reply lost');
                    serverShare = body.authShare.encryptedData;
                    version = 2;
                    if (outcome === 'lost') throw new TypeError('Reply lost');
                    return json({ shareVersion: version });
                }
                throw new Error(`Unexpected request: ${path}`);
            });
            await strategy.prepareIdentityRecovery!({
                recoverySessionToken: 'session-token',
                input: {
                    method: 'email',
                    emailShare: formatVersionedEmailShare(shares.emailShare, 1),
                },
                didFromPrivateKey: async key => (key === privateKey ? did : ''),
            });
            const params = {
                token: 'new-sign-in',
                providerType: 'firebase',
                signDidAuthVp: async () => 'proof',
            };
            return {
                privateKey,
                did,
                storageId,
                pendingId,
                params,
                shares,
                postedShares,
                setOutcome: (value: typeof outcome) => {
                    outcome = value;
                },
                getServerShare: () => serverShare,
                getRebindCalls: () => rebindCalls,
            };
        };

        it('reconciles a committed rebind on retry without a new split or another POST', async () => {
            const fixture = await prepareRebind();
            await expect(strategy.completeIdentityRecovery!(fixture.params)).rejects.toThrow(
                'Reply lost'
            );
            const candidates = await readPendingShareCandidates(storage, fixture.storageId);
            expect(candidates).toHaveLength(1);
            const pending = candidates[0]!.share;
            expect(await storage.getDeviceShare(fixture.storageId)).toBe(
                fixture.shares.deviceShare
            );
            const writes = vi.mocked(storage.storeDeviceShare).mock.calls.length;
            await expect(strategy.completeIdentityRecovery!(fixture.params)).resolves.toEqual({
                privateKey: fixture.privateKey,
                did: fixture.did,
                escrowEnrolled: false,
                escrowRecovery: false,
            });
            expect(fixture.getRebindCalls()).toBe(1);
            expect(vi.mocked(storage.storeDeviceShare).mock.calls.slice(writes)).toEqual([
                [pending, fixture.storageId],
            ]);
            expect(
                await reconstructFromShares([
                    (await storage.getDeviceShare(fixture.storageId))!,
                    fixture.getServerShare(),
                ])
            ).toBe(fixture.privateKey);
            expect(await storage.getShareVersion(fixture.storageId)).toBe(2);
            expect(await storage.getDeviceShare(fixture.pendingId)).toBeNull();
            expect(strategy.hasPendingIdentityRecovery!()).toBe(false);
        });

        it('recovers a committed rebind after reload from the account-scoped pending entry', async () => {
            const fixture = await prepareRebind();
            await expect(strategy.completeIdentityRecovery!(fixture.params)).rejects.toThrow(
                'Reply lost'
            );
            const reloaded = createSSSStrategy({ serverUrl: 'https://example.com', storage });
            reloaded.setActiveUser!('rebind-user');
            expect(reloaded.hasPendingIdentityRecovery!()).toBe(false);
            await expect(
                reloaded.reconcileShares!({
                    ...fixture.params,
                    expectedDid: fixture.did,
                    didFromPrivateKey: async key => (key === fixture.privateKey ? fixture.did : ''),
                })
            ).resolves.toEqual({ privateKey: fixture.privateKey, did: fixture.did });
            expect(
                await reconstructFromShares([
                    (await storage.getDeviceShare(fixture.storageId))!,
                    fixture.getServerShare(),
                ])
            ).toBe(fixture.privateKey);
            expect(await storage.getShareVersion(fixture.storageId)).toBe(2);
            expect(await storage.getDeviceShare(fixture.pendingId)).toBeNull();
            expect(fixture.getRebindCalls()).toBe(1);
        });

        it('surfaces a definitive rejection without destroying the matching active share', async () => {
            const fixture = await prepareRebind();
            fixture.setOutcome('rejected');
            await expect(strategy.completeIdentityRecovery!(fixture.params)).rejects.toThrow(
                'Rebind rejected'
            );
            expect(await storage.getDeviceShare(fixture.pendingId)).toBeNull();
            expect(await storage.getShareVersion(fixture.storageId)).toBe(1);
            expect(
                await reconstructFromShares([
                    (await storage.getDeviceShare(fixture.storageId))!,
                    fixture.getServerShare(),
                ])
            ).toBe(fixture.privateKey);
        });

        it('retains the committed pending share when a stale retry read leads to rejection', async () => {
            const fixture = await prepareRebind();
            await expect(strategy.completeIdentityRecovery!(fixture.params)).rejects.toThrow(
                'Reply lost'
            );
            const pending = await readPendingShareCandidates(storage, fixture.storageId);
            expect(pending).toHaveLength(1);
            vi.mocked(globalThis.fetch).mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: { encryptedData: fixture.shares.authShare },
                        shareVersion: 1,
                    }),
                    { status: 200 }
                )
            );
            fixture.setOutcome('rejected');
            await expect(strategy.completeIdentityRecovery!(fixture.params)).rejects.toThrow(
                'Rebind rejected'
            );
            expect(await readPendingShareCandidates(storage, fixture.storageId)).toEqual(pending);
            await strategy.completeIdentityRecovery!(fixture.params);
            expect(fixture.getRebindCalls()).toBe(2);
            expect(
                await reconstructFromShares([
                    (await storage.getDeviceShare(fixture.storageId))!,
                    fixture.getServerShare(),
                ])
            ).toBe(fixture.privateKey);
        });

        it('does not publish recovery success when cancelled during local promotion', async () => {
            const fixture = await prepareRebind();
            fixture.setOutcome('success');
            vi.mocked(storage.storeShareVersion).mockImplementationOnce(async (version, id) => {
                storage._versions.set(id ?? DEFAULT_KEY, version);
                strategy.cancelIdentityRecovery!();
            });
            await expect(strategy.completeIdentityRecovery!(fixture.params)).rejects.toThrow(
                'cancelled'
            );
            expect(
                await reconstructFromShares([
                    (await storage.getDeviceShare(fixture.storageId))!,
                    fixture.getServerShare(),
                ])
            ).toBe(fixture.privateKey);
        });

        it('reuses the staged split when retrying an uncommitted request', async () => {
            const fixture = await prepareRebind();
            fixture.setOutcome('uncommitted');
            await expect(strategy.completeIdentityRecovery!(fixture.params)).rejects.toThrow(
                'Reply lost'
            );
            const candidates = await readPendingShareCandidates(storage, fixture.storageId);
            expect(candidates).toHaveLength(1);
            const pending = candidates[0]!.share;
            await expect(strategy.completeIdentityRecovery!(fixture.params)).rejects.toThrow(
                'Reply lost'
            );
            expect(await readPendingShareCandidates(storage, fixture.storageId)).toEqual(
                candidates
            );
            fixture.setOutcome('success');
            await strategy.completeIdentityRecovery!(fixture.params);
            expect(fixture.postedShares).toHaveLength(3);
            expect(fixture.postedShares[0]).toBe(fixture.postedShares[1]);
            expect(fixture.postedShares[0]).toBe(fixture.postedShares[2]);
            expect(await storage.getDeviceShare(fixture.storageId)).toBe(pending);
            expect(await reconstructFromShares([pending!, fixture.getServerShare()])).toBe(
                fixture.privateKey
            );
        });

        it.each([false, true])(
            'preserves unrelated queued candidates when binding (retry: %s)',
            async retry => {
                const fixture = await prepareRebind();
                if (retry) {
                    fixture.setOutcome('uncommitted');
                    await expect(
                        strategy.completeIdentityRecovery!(fixture.params)
                    ).rejects.toThrow('Reply lost');
                }
                const unrelated = (await splitAndVerify(fixture.privateKey)).shares.deviceShare;
                const candidates = [
                    ...(await readPendingShareCandidates(storage, fixture.storageId)),
                    { share: unrelated, createdAt: Date.now() },
                ];
                await writePendingShareCandidates(storage, candidates, fixture.storageId);
                const calls = fixture.getRebindCalls();
                await expect(strategy.completeIdentityRecovery!(fixture.params)).rejects.toThrow(
                    'Reconcile the pending share update before binding a sign-in'
                );
                expect(fixture.getRebindCalls()).toBe(calls);
                expect(await readPendingShareCandidates(storage, fixture.storageId)).toEqual(
                    candidates
                );
                expect(await storage.getDeviceShare(fixture.storageId)).toBe(
                    fixture.shares.deviceShare
                );
                expect(await storage.getShareVersion(fixture.storageId)).toBe(1);
            }
        );

        it('rejects an invalid phrase before submitting the one-shot session token', async () => {
            const fetchSpy = vi.spyOn(globalThis, 'fetch');

            await expect(
                strategy.prepareIdentityRecovery!({
                    recoverySessionToken: 'recovery-session-token',
                    input: { method: 'phrase', phrase: 'not a valid recovery phrase' },
                    didFromPrivateKey: async () => 'did:key:zExpected',
                })
            ).rejects.toThrow('Invalid recovery phrase');

            expect(fetchSpy).not.toHaveBeenCalled();
        });

        it('marks failures after session submission as consumed', async () => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(JSON.stringify({ message: 'Recovery session expired' }), {
                    status: 401,
                    statusText: 'Unauthorized',
                })
            );

            await expect(
                strategy.prepareIdentityRecovery!({
                    recoverySessionToken: 'recovery-session-token',
                    input: { method: 'email', emailShare: '0001deadbeef' },
                    didFromPrivateKey: async () => 'did:key:zExpected',
                })
            ).rejects.toBeInstanceOf(IdentityRecoverySessionConsumedError);
        });

        it('hard-fails a DID mismatch before retaining rebind state or rotating shares', async () => {
            const originalKey = 'e1f2a3b4c5d6'.padEnd(64, '0');
            const { localKey, remoteKey } = await strategy.splitKey(originalKey);
            const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: { encryptedData: remoteKey, encryptedDek: '', iv: '' },
                        primaryDid: 'did:key:zExpected',
                        shareVersion: 1,
                        rebindSessionToken: 'rebind-session-token',
                    }),
                    { status: 200 }
                )
            );

            await expect(
                strategy.prepareIdentityRecovery!({
                    recoverySessionToken: 'recovery-session-token',
                    input: {
                        method: 'email',
                        emailShare: formatVersionedEmailShare(localKey, 1),
                    },
                    didFromPrivateKey: async () => 'did:key:zWrong',
                })
            ).rejects.toThrow('Recovery produced an incorrect key');

            expect(strategy.hasPendingIdentityRecovery!()).toBe(false);
            expect(storage.storeDeviceShare).not.toHaveBeenCalled();
            expect(
                fetchSpy.mock.calls.some(([url]) =>
                    String(url).includes('/recovery-session/rebind')
                )
            ).toBe(false);
        });
    });

    // -----------------------------------------------------------------------
    // Cross-device recovery with older shareVersion (regression tests)
    //
    // Scenario: Device A is at v3, Device B has v2. Device A loses its share
    // and recovers via Device B. Device B sends its v2 device share + version.
    // Device A must request the v2 auth share from the server (stored in
    // previousAuthShares) and reconstruct successfully.
    // -----------------------------------------------------------------------

    describe('recovery via another device with older shareVersion', () => {
        it('fetchServerKeyStatus sends local shareVersion in the request body', async () => {
            strategy.setActiveUser!('user-x');
            await strategy.storeLocalShareVersion!(2);

            const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: 'v2-auth-share',
                        keyProvider: 'sss',
                        primaryDid: 'did:key:z123',
                        recoveryMethods: [],
                        shareVersion: 3,
                    }),
                    { status: 200 }
                )
            );

            await strategy.fetchServerKeyStatus('token', 'firebase');

            const requestBody = JSON.parse(fetchSpy.mock.calls[0]![1]?.body as string);

            expect(requestBody.shareVersion).toBe(2);
        });

        it('fetchServerKeyStatus omits shareVersion from request when local is null', async () => {
            strategy.setActiveUser!('new-device');

            const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: 'current-share',
                        keyProvider: 'sss',
                        primaryDid: 'did:key:z123',
                        recoveryMethods: [],
                        shareVersion: 3,
                    }),
                    { status: 200 }
                )
            );

            await strategy.fetchServerKeyStatus('token', 'firebase');

            const requestBody = JSON.parse(fetchSpy.mock.calls[0]![1]?.body as string);

            expect(requestBody).not.toHaveProperty('shareVersion');
        });

        it('full flow: v2 device share from another device reconstructs with v2 auth share from server', async () => {
            // --- Setup: split a key to get a real v2 device/auth pair ---
            const originalKey = 'deadbeef1234'.padEnd(64, '0');
            const { localKey: v2DeviceShare, remoteKey: v2AuthShare } =
                await strategy.splitKey(originalKey);

            // --- Simulate: Device A receives v2 share via QR recovery ---
            strategy.setActiveUser!('recovering-user');
            await strategy.storeLocalKey(v2DeviceShare);
            await strategy.storeLocalShareVersion!(2);

            // --- Mock server: returns the v2 auth share when version 2 is requested ---
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: { encryptedData: v2AuthShare, encryptedDek: '', iv: '' },
                        keyProvider: 'sss',
                        primaryDid: 'did:key:zRecoveredUser',
                        recoveryMethods: [{ type: 'passkey', createdAt: '2024-01-01' }],
                        shareVersion: 3, // server is at v3 but returns v2 auth share
                    }),
                    { status: 200 }
                )
            );

            const status = await strategy.fetchServerKeyStatus('token', 'firebase');

            // Server returned the v2 auth share content
            expect(status.authShare).toBe(v2AuthShare);
            expect(status.shareVersion).toBe(3);

            // Reconstruct with v2 device share + v2 auth share
            const reconstructed = await strategy.reconstructKey(v2DeviceShare, status.authShare!);

            expect(reconstructed).toBe(originalKey);
        });

        it('version overwrite: backfilled v3 is overwritten by QR-delivered v2, fetch uses v2', async () => {
            strategy.setActiveUser!('overwrite-user');

            // Step 1: First initialize — no local key, server backfills v3
            const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: 'v3-auth-share',
                        keyProvider: 'sss',
                        primaryDid: 'did:key:z123',
                        recoveryMethods: [],
                        shareVersion: 3,
                    }),
                    { status: 200 }
                )
            );

            await strategy.fetchServerKeyStatus('token', 'firebase');

            // Wait for fire-and-forget backfill
            await new Promise(r => setTimeout(r, 10));

            expect(await strategy.getLocalShareVersion!()).toBe(3);

            // Step 2: QR recovery delivers v2 — overwrite the backfilled v3
            await strategy.storeLocalShareVersion!(2);

            expect(await strategy.getLocalShareVersion!()).toBe(2);

            // Step 3: Second fetchServerKeyStatus — should send version 2
            fetchSpy.mockClear().mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: 'v2-auth-share-from-previous',
                        keyProvider: 'sss',
                        primaryDid: 'did:key:z123',
                        recoveryMethods: [],
                        shareVersion: 3,
                    }),
                    { status: 200 }
                )
            );

            const status = await strategy.fetchServerKeyStatus('token', 'firebase');

            const requestBody = JSON.parse(fetchSpy.mock.calls[0]![1]?.body as string);

            expect(requestBody.shareVersion).toBe(2);
            expect(status.authShare).toBe('v2-auth-share-from-previous');
        });

        it('storeLocalShareVersion before re-initialize ensures correct version is sent', async () => {
            // Simulates the full onRecoverWithDevice handler:
            // 1. storeLocalKey(v2DeviceShare)
            // 2. storeLocalShareVersion(2)
            // 3. coordinator.initialize() → fetchServerKeyStatus sends v2

            const originalKey = 'cafe0123babe'.padEnd(64, '0');
            const { localKey: v2DeviceShare, remoteKey: v2AuthShare } =
                await strategy.splitKey(originalKey);

            strategy.setActiveUser!('device-recovery-user');
            await strategy.storeLocalKey(v2DeviceShare);
            await strategy.storeLocalShareVersion!(2);

            const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: { encryptedData: v2AuthShare, encryptedDek: '', iv: '' },
                        keyProvider: 'sss',
                        primaryDid: 'did:key:zUser',
                        recoveryMethods: [],
                        shareVersion: 3,
                    }),
                    { status: 200 }
                )
            );

            const status = await strategy.fetchServerKeyStatus('token', 'firebase');

            // Verify v2 was sent
            const requestBody = JSON.parse(fetchSpy.mock.calls[0]![1]?.body as string);

            expect(requestBody.shareVersion).toBe(2);

            // Verify reconstruction works
            const reconstructed = await strategy.reconstructKey(v2DeviceShare, status.authShare!);

            expect(reconstructed).toBe(originalKey);

            // Verify the backfill did NOT fire (localVersion was 2, not null)
            // Only the initial storeLocalShareVersion(2) call should exist
            const versionCalls = storage.storeShareVersion.mock.calls.filter(
                (c: [number, string | undefined]) => c[0] !== 2
            );

            expect(versionCalls).toHaveLength(0);
        });
    });

    // -----------------------------------------------------------------------
    // Email backup share
    // -----------------------------------------------------------------------

    describe('email backup share', () => {
        let emailStrategy: SSSKeyDerivationStrategy;
        let emailStorage: ReturnType<typeof createMemoryStorage>;

        beforeEach(() => {
            emailStorage = createMemoryStorage();

            emailStrategy = createSSSStrategy({
                serverUrl: 'http://test-server:5100/api',
                storage: emailStorage,
                enableEmailBackupShare: true,
                ...getTestRelayConfig(),
            });
        });

        it('emailed share + auth share reconstruct the original private key', async () => {
            const originalKey = 'a1b2c3d4e5f6'.padEnd(64, '0');

            // Step 1: Split the key (caches email share internally)
            const { remoteKey } = await emailStrategy.splitKey(originalKey);

            // Step 1b: storeAuthShare so the version is cached for email send
            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
                async () =>
                    new Response(JSON.stringify({ success: true, shareVersion: 5 }), {
                        status: 200,
                    })
            );

            await emailStrategy.storeAuthShare('token', 'firebase', remoteKey, 'did:key:z1');

            // Step 2: Send email backup — capture and decrypt as the test relay.
            let capturedEnvelope: EmailRelayEnvelope | undefined;
            let capturedConfirmationCode: string | undefined;

            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_url, init) => {
                const body = JSON.parse(init?.body as string);
                capturedEnvelope = body.relayPayload;
                capturedConfirmationCode = body.confirmationCode;

                return new Response(null, { status: 200 });
            });

            await emailStrategy.sendEmailBackupShare!(
                'token',
                'firebase',
                originalKey,
                'user@test.com'
            );

            expect(capturedEnvelope).toBeDefined();
            const decrypted = await decryptEmailRelayPayload(capturedEnvelope, testRelayPrivateKey);
            const capturedPayload = decrypted.recoveryKey;

            expect(decrypted.targetEmail).toBe('user@test.com');
            expect(decrypted.confirmationCode).toBe(capturedConfirmationCode);
            // New format: 4-char hex prefix (e.g. "0005" for version 5)
            expect(capturedPayload.slice(0, 4)).toBe('0005');

            // Strip 4-char version prefix for reconstruction
            const rawShare = capturedPayload.slice(4);

            // Step 3: Reconstruct from email share + auth share
            const reconstructed = await reconstructFromShares([rawShare, remoteKey]);

            expect(reconstructed).toBe(originalKey);
        });

        it('does not re-split when sending email backup (uses cached share)', async () => {
            const originalKey = 'b2c3d4e5f6a1'.padEnd(64, '0');

            // Split once
            const { localKey, remoteKey } = await emailStrategy.splitKey(originalKey);

            // storeAuthShare so version is cached
            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
                async () =>
                    new Response(JSON.stringify({ success: true, shareVersion: 1 }), {
                        status: 200,
                    })
            );

            await emailStrategy.storeAuthShare('token', 'firebase', remoteKey, 'did:key:z1');

            // Capture the encrypted relay payload.
            let capturedEnvelope: EmailRelayEnvelope | undefined;

            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_url, init) => {
                const body = JSON.parse(init?.body as string);
                capturedEnvelope = body.relayPayload;

                return new Response(null, { status: 200 });
            });

            await emailStrategy.sendEmailBackupShare!(
                'token',
                'firebase',
                originalKey,
                'user@test.com'
            );

            const decrypted = await decryptEmailRelayPayload(capturedEnvelope, testRelayPrivateKey);
            // Strip 4-char hex version prefix
            const rawShare = decrypted.recoveryKey.slice(4);

            // The raw email share must NOT equal the device or auth shares
            // (it's a distinct share from the same split)
            expect(rawShare).not.toBe(localKey);
            expect(rawShare).not.toBe(remoteKey);

            // But it must reconstruct the same key when combined with either
            const fromEmailAndAuth = await reconstructFromShares([rawShare, remoteKey]);

            expect(fromEmailAndAuth).toBe(originalKey);
        });

        it('warns and skips if sendEmailBackupShare called without prior splitKey', async () => {
            const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

            // Call sendEmailBackupShare without calling splitKey first
            await emailStrategy.sendEmailBackupShare!(
                'token',
                'firebase',
                'some-key',
                'user@test.com'
            );

            expect(warnSpy).toHaveBeenCalledWith(
                'Cannot send email backup share: no cached email share from splitKey()'
            );

            warnSpy.mockRestore();
        });

        it('email share is sent to email endpoint only, never stored on the server', async () => {
            const originalKey = 'd4e5f6a1b2c3'.padEnd(64, '0');

            const { remoteKey } = await emailStrategy.splitKey(originalKey);

            // storeAuthShare to cache version
            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
                async () =>
                    new Response(JSON.stringify({ success: true, shareVersion: 2 }), {
                        status: 200,
                    })
            );

            await emailStrategy.storeAuthShare('token', 'firebase', remoteKey, 'did:key:z1');

            const fetchCalls: { url: string; body: string }[] = [];

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                fetchCalls.push({
                    url: typeof url === 'string' ? url : url.toString(),
                    body: (init?.body as string) ?? '',
                });

                return new Response(null, { status: 200 });
            });

            await emailStrategy.sendEmailBackupShare!(
                'token',
                'firebase',
                originalKey,
                'user@test.com'
            );

            // Only one fetch call should have been made — to the lca-api relay proxy.
            expect(fetchCalls).toHaveLength(1);
            expect(fetchCalls[0]!.url).toBe('http://test-server:5100/api/keys/email-backup');

            // The email share must not appear in the lca-api-visible request.
            const emailBody = JSON.parse(fetchCalls[0]!.body);

            expect(emailBody.emailShare).toBeUndefined();
            expect(emailBody.relayPayload).toBeDefined();
            expect(emailBody.shareVersion).toBe(2);
            expect(fetchCalls[0]!.body).not.toContain(remoteKey);

            const decrypted = await decryptEmailRelayPayload(
                emailBody.relayPayload,
                testRelayPrivateKey
            );

            expect(decrypted.recoveryKey.slice(0, 4)).toBe('0002');
            expect(decrypted.recoveryKey).not.toBe(remoteKey);
            expect(fetchCalls[0]!.body).not.toContain(decrypted.recoveryKey);

            // No calls to storage endpoints
            const storageCalls = fetchCalls.filter(
                c => c.url.includes('/keys/auth-share') || c.url.includes('/keys/recovery')
            );

            expect(storageCalls).toHaveLength(0);
        });

        it('setupRecoveryMethod does not silently send a share to the login email', async () => {
            const originalKey = 'c3d4e5f6a1b2'.padEnd(64, '0');

            // Split the key first (initial setup)
            await emailStrategy.splitKey(originalKey);

            // Mock all fetch calls during setupRecoveryMethod:
            //   1. fetchAuthShareRaw (GET /keys/auth-share)
            //   2. putAuthShare (PUT /keys/auth-share)
            //   3. postRecoveryMethod (POST /keys/recovery)
            //   4. sendEmailBackupShare (POST /keys/email-backup)
            const fetchCalls: { url: string; body: string }[] = [];

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();
                const method = (init?.method ?? 'GET').toUpperCase();

                fetchCalls.push({
                    url: urlStr,
                    body: (init?.body as string) ?? '',
                });

                // fetchAuthShareRaw needs to return server data
                if (urlStr.includes('/keys/auth-share') && method === 'POST') {
                    return new Response(
                        JSON.stringify({
                            authShare: 'existing-auth-share',
                            primaryDid: 'did:key:z123',
                            recoveryMethods: [],
                            shareVersion: 2,
                        }),
                        { status: 200 }
                    );
                }

                // putAuthShare returns shareVersion
                if (urlStr.includes('/keys/auth-share') && method === 'PUT') {
                    return new Response(JSON.stringify({ success: true, shareVersion: 3 }), {
                        status: 200,
                    });
                }

                return new Response(JSON.stringify({ success: true }), { status: 200 });
            });

            await emailStrategy.setupRecoveryMethod!({
                token: 'token',
                providerType: 'firebase',
                privateKey: originalKey,
                input: { method: 'phrase' },
                authUser: { id: 'user-1', providerType: 'firebase', email: 'user@test.com' },
            });

            // Recovery enrollment is explicit and receipt-confirmed. Rotating
            // another method must never silently target the login email.
            const emailBackupCall = fetchCalls.find(c => c.url.includes('/keys/email-backup'));

            expect(emailBackupCall).toBeUndefined();
        });

        it('emailed share includes the shareVersion prefix from storeAuthShare', async () => {
            const originalKey = 'e5f6a1b2c3d4'.padEnd(64, '0');

            await emailStrategy.splitKey(originalKey);

            // storeAuthShare returns version 7
            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
                async () =>
                    new Response(JSON.stringify({ success: true, shareVersion: 7 }), {
                        status: 200,
                    })
            );

            await emailStrategy.storeAuthShare('token', 'firebase', 'auth-share', 'did:key:z1');

            // Capture encrypted email payload
            let capturedEnvelope: EmailRelayEnvelope | undefined;

            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_url, init) => {
                const body = JSON.parse(init?.body as string);
                capturedEnvelope = body.relayPayload;

                return new Response(null, { status: 200 });
            });

            await emailStrategy.sendEmailBackupShare!(
                'token',
                'firebase',
                originalKey,
                'user@test.com'
            );

            const decrypted = await decryptEmailRelayPayload(capturedEnvelope, testRelayPrivateKey);

            // New format: 4-char hex prefix (version 7 = "0007")
            expect(decrypted.recoveryKey.slice(0, 4)).toBe('0007');
        });

        it('setupRecoveryMethod does not auto-send email when another method rotates shares', async () => {
            const originalKey = 'f6a1b2c3d4e5'.padEnd(64, '0');

            await emailStrategy.splitKey(originalKey);

            const fetchCalls: { url: string; body: string }[] = [];

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();
                const method = (init?.method ?? 'GET').toUpperCase();

                fetchCalls.push({
                    url: urlStr,
                    body: (init?.body as string) ?? '',
                });

                if (urlStr.includes('/keys/auth-share') && method === 'POST') {
                    return new Response(
                        JSON.stringify({
                            authShare: 'existing',
                            primaryDid: 'did:key:z1',
                            recoveryMethods: [],
                            shareVersion: 4,
                        }),
                        { status: 200 }
                    );
                }

                if (urlStr.includes('/keys/auth-share') && method === 'PUT') {
                    return new Response(JSON.stringify({ success: true, shareVersion: 5 }), {
                        status: 200,
                    });
                }

                return new Response(JSON.stringify({ success: true }), { status: 200 });
            });

            await emailStrategy.setupRecoveryMethod!({
                token: 'token',
                providerType: 'firebase',
                privateKey: originalKey,
                input: { method: 'phrase' },
                authUser: { id: 'user-1', providerType: 'firebase', email: 'user@test.com' },
            });

            const emailCall = fetchCalls.find(c => c.url.includes('/keys/email-backup'));

            expect(emailCall).toBeUndefined();
        });

        it('email recovery with versioned share fetches matching auth share version', async () => {
            const originalKey = 'a1b2c3d4e5f6'.padEnd(64, '0');

            // Split to get real shares
            const { shares } = await splitAndVerify(originalKey);

            // Simulate the versioned email share the user received
            // New format: 4-char hex prefix (version 2 = "0002")
            const versionedEmailShare = `0002${shares.emailShare}`;

            let capturedVersion: number | undefined;

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();

                // fetchAuthShareRaw — capture the requested shareVersion
                if (urlStr.includes('/keys/auth-share') && (init?.method ?? 'GET') === 'POST') {
                    const body = JSON.parse(init?.body as string);
                    if (body.shareVersion !== undefined) capturedVersion = body.shareVersion;

                    return new Response(
                        JSON.stringify({
                            authShare: shares.authShare,
                            primaryDid: 'did:key:z1',
                            recoveryMethods: [],
                            shareVersion: 2,
                        }),
                        { status: 200 }
                    );
                }

                if (urlStr.includes('/keys/auth-share')) {
                    return new Response(JSON.stringify({ success: true, shareVersion: 3 }), {
                        status: 200,
                    });
                }

                return new Response(JSON.stringify({ success: true }), { status: 200 });
            });

            const result = await emailStrategy.executeRecovery!({
                token: 'token',
                providerType: 'firebase',
                input: { method: 'email', emailShare: versionedEmailShare },
            });

            expect(result.privateKey).toBe(originalKey);
            expect(capturedVersion).toBe(2);
        });

        it('email recovery with large version still parses correctly', async () => {
            const originalKey = 'b2c3d4e5f6a1'.padEnd(64, '0');

            const { shares } = await splitAndVerify(originalKey);

            // Version 255 = "00ff" in hex
            const prefixedShare = '00ff' + shares.emailShare;

            let capturedVersion: number | undefined;

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();

                if (urlStr.includes('/keys/auth-share') && (init?.method ?? 'GET') === 'POST') {
                    const body = JSON.parse(init?.body as string);
                    if (body.shareVersion !== undefined) capturedVersion = body.shareVersion;

                    return new Response(
                        JSON.stringify({
                            authShare: shares.authShare,
                            primaryDid: 'did:key:z1',
                            recoveryMethods: [],
                            shareVersion: 255,
                        }),
                        { status: 200 }
                    );
                }

                if (urlStr.includes('/keys/auth-share')) {
                    return new Response(JSON.stringify({ success: true, shareVersion: 256 }), {
                        status: 200,
                    });
                }

                return new Response(JSON.stringify({ success: true }), { status: 200 });
            });

            const result = await emailStrategy.executeRecovery!({
                token: 'token',
                providerType: 'firebase',
                input: { method: 'email', emailShare: prefixedShare },
            });

            expect(result.privateKey).toBe(originalKey);
            expect(capturedVersion).toBe(255);
        });

        it('setupRecoveryMethod for phrase registers method on server with shareVersion', async () => {
            const originalKey = 'a1a2a3a4a5a6'.padEnd(64, '0');

            await emailStrategy.splitKey(originalKey);

            const fetchCalls: { url: string; method: string; body: string }[] = [];

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();
                const method = (init?.method ?? 'GET').toUpperCase();

                fetchCalls.push({
                    url: urlStr,
                    method,
                    body: (init?.body as string) ?? '',
                });

                // fetchAuthShareRaw
                if (urlStr.includes('/keys/auth-share') && method === 'POST') {
                    return new Response(
                        JSON.stringify({
                            authShare: 'existing',
                            primaryDid: 'did:key:z1',
                            recoveryMethods: [],
                            shareVersion: 5,
                        }),
                        { status: 200 }
                    );
                }

                // putAuthShare
                if (urlStr.includes('/keys/auth-share') && method === 'PUT') {
                    return new Response(JSON.stringify({ success: true, shareVersion: 6 }), {
                        status: 200,
                    });
                }

                return new Response(JSON.stringify({ success: true }), { status: 200 });
            });

            const result = await emailStrategy.setupRecoveryMethod!({
                token: 'token',
                providerType: 'firebase',
                privateKey: originalKey,
                input: { method: 'phrase' },
                authUser: { id: 'user-1', providerType: 'firebase', email: 'user@test.com' },
            });

            expect(result.method).toBe('phrase');
            expect('phrase' in result && result.phrase).toBeTruthy();

            // Verify postRecoveryMethod was called for phrase
            const recoveryCall = fetchCalls.find(
                c => c.url.includes('/keys/recovery') && c.method === 'POST'
            );

            expect(recoveryCall).toBeDefined();

            const recoveryBody = JSON.parse(recoveryCall!.body);

            expect(recoveryBody.type).toBe('phrase');
            expect(recoveryBody.shareVersion).toBe(6);
            // Phrase should NOT have an encryptedShare — the user holds the phrase
            expect(recoveryBody.encryptedShare).toBeUndefined();
        });

        it('keeps phrase enrollment pending after wrong challenge words and allows retry', async () => {
            const originalKey = 'abababababab'.padEnd(64, '0');
            const fetchCalls: { url: string; method: string }[] = [];

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();
                const method = (init?.method ?? 'GET').toUpperCase();

                fetchCalls.push({ url: urlStr, method });

                if (urlStr.includes('/keys/auth-share') && method === 'POST') {
                    return new Response(
                        JSON.stringify({
                            authShare: 'existing',
                            primaryDid: 'did:key:z1',
                            recoveryMethods: [],
                            shareVersion: 1,
                        }),
                        { status: 200 }
                    );
                }

                if (urlStr.includes('/keys/auth-share') && method === 'PUT') {
                    return new Response(JSON.stringify({ success: true, shareVersion: 2 }), {
                        status: 200,
                    });
                }

                return new Response(JSON.stringify({ success: true }), { status: 200 });
            });

            const result = await emailStrategy.setupRecoveryMethod!({
                token: 'token',
                providerType: 'firebase',
                privateKey: originalKey,
                input: { method: 'phrase' },
            });

            expect(result.method).toBe('phrase');
            if (result.method !== 'phrase') throw new Error('Expected phrase setup result');

            const confirmationsBefore = fetchCalls.filter(call =>
                call.url.endsWith('/keys/recovery/confirm')
            ).length;

            await expect(
                emailStrategy.confirmRecoveryMethod!({
                    token: 'token',
                    providerType: 'firebase',
                    privateKey: originalKey,
                    input: {
                        method: 'phrase',
                        challengeWords: result.challengeWordIndices.map(() => 'wrong'),
                    },
                })
            ).rejects.toThrow('do not match');
            expect(
                fetchCalls.filter(call => call.url.endsWith('/keys/recovery/confirm'))
            ).toHaveLength(confirmationsBefore);

            const phraseWords = result.phrase.split(/\s+/);
            await expect(
                emailStrategy.confirmRecoveryMethod!({
                    token: 'token',
                    providerType: 'firebase',
                    privateKey: originalKey,
                    input: {
                        method: 'phrase',
                        challengeWords: result.challengeWordIndices.map(
                            index => phraseWords[index]!
                        ),
                    },
                })
            ).resolves.toBeUndefined();
            expect(
                fetchCalls.filter(call => call.url.endsWith('/keys/recovery/confirm'))
            ).toHaveLength(confirmationsBefore + 1);
        });

        it('phrase recovery fetches shareVersion from server to get correct auth share', async () => {
            const originalKey = 'b1b2b3b4b5b6'.padEnd(64, '0');

            // Split to get real shares
            const { shares } = await splitAndVerify(originalKey);

            // Convert recovery share to phrase
            const phrase = await shareToRecoveryPhrase(shares.recoveryShare);

            // Verify the phrase round-trips
            const recoveredShare = await recoveryPhraseToShare(phrase);

            expect(recoveredShare).toBe(shares.recoveryShare);

            // Mock server: phrase record returns shareVersion 3,
            // fetchAuthShareRaw should be called with that version
            let authShareRequestVersion: number | undefined;

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();
                const method = (init?.method ?? 'GET').toUpperCase();

                // getRecoveryShare for phrase — returns shareVersion only (no encryptedShare)
                if (urlStr.includes('/keys/recovery') && method === 'GET') {
                    return new Response(
                        JSON.stringify({
                            shareVersion: 3,
                        }),
                        { status: 200 }
                    );
                }

                // fetchAuthShareRaw — capture requested shareVersion
                if (urlStr.includes('/keys/auth-share') && method === 'POST') {
                    const body = JSON.parse(init?.body as string);
                    if (body.shareVersion !== undefined)
                        authShareRequestVersion = body.shareVersion;

                    return new Response(
                        JSON.stringify({
                            authShare: shares.authShare,
                            primaryDid: 'did:key:z1',
                            recoveryMethods: [
                                { type: 'phrase', createdAt: new Date().toISOString() },
                            ],
                            shareVersion: 3,
                        }),
                        { status: 200 }
                    );
                }

                return new Response(JSON.stringify({ success: true }), { status: 200 });
            });

            const result = await emailStrategy.executeRecovery!({
                token: 'token',
                providerType: 'firebase',
                input: { method: 'phrase', phrase },
            });

            expect(result.privateKey).toBe(originalKey);

            // Should have requested the specific shareVersion from the phrase record
            expect(authShareRequestVersion).toBe(3);
        });

        it('setupRecoveryMethod for backup registers method on server with shareVersion', async () => {
            const originalKey = 'c1c2c3c4c5c6'.padEnd(64, '0');

            await emailStrategy.splitKey(originalKey);

            const fetchCalls: { url: string; method: string; body: string }[] = [];

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();
                const method = (init?.method ?? 'GET').toUpperCase();

                fetchCalls.push({
                    url: urlStr,
                    method,
                    body: (init?.body as string) ?? '',
                });

                // fetchAuthShareRaw
                if (urlStr.includes('/keys/auth-share') && method === 'POST') {
                    return new Response(
                        JSON.stringify({
                            authShare: 'existing',
                            primaryDid: 'did:key:z1',
                            recoveryMethods: [],
                            shareVersion: 7,
                        }),
                        { status: 200 }
                    );
                }

                // putAuthShare
                if (urlStr.includes('/keys/auth-share') && method === 'PUT') {
                    return new Response(JSON.stringify({ success: true, shareVersion: 8 }), {
                        status: 200,
                    });
                }

                return new Response(JSON.stringify({ success: true }), { status: 200 });
            });

            const result = await emailStrategy.setupRecoveryMethod!({
                token: 'token',
                providerType: 'firebase',
                privateKey: originalKey,
                input: { method: 'backup', password: 'testpass123', did: 'did:key:z1' },
                authUser: { id: 'user-1', providerType: 'firebase', email: 'user@test.com' },
            });

            expect(result.method).toBe('backup');
            expect('backupFile' in result && result.backupFile).toBeTruthy();

            // Backup file should embed the shareVersion
            if (result.method === 'backup') {
                expect(result.backupFile.shareVersion).toBe(8);
            }

            // Verify postRecoveryMethod was called for backup
            const recoveryCalls = fetchCalls.filter(
                c => c.url.includes('/keys/recovery') && c.method === 'POST'
            );

            expect(recoveryCalls).toHaveLength(1);

            const recoveryBody = JSON.parse(recoveryCalls[0]!.body);

            expect(recoveryBody.type).toBe('backup');
            expect(recoveryBody.shareVersion).toBe(8);
            // No encryptedShare on the server record — the backup file is self-contained
            expect(recoveryBody.encryptedShare).toBeUndefined();
        });

        it('decrypts and checksum-verifies a just-written backup before confirming it', async () => {
            const originalKey = 'cdcdcdcdcdcd'.padEnd(64, '0');
            const fetchCalls: string[] = [];

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();
                const method = (init?.method ?? 'GET').toUpperCase();

                fetchCalls.push(urlStr);

                if (urlStr.includes('/keys/auth-share') && method === 'POST') {
                    return new Response(
                        JSON.stringify({
                            authShare: 'existing',
                            primaryDid: 'did:key:z1',
                            recoveryMethods: [],
                            shareVersion: 1,
                        }),
                        { status: 200 }
                    );
                }

                if (urlStr.includes('/keys/auth-share') && method === 'PUT') {
                    return new Response(JSON.stringify({ success: true, shareVersion: 2 }), {
                        status: 200,
                    });
                }

                return new Response(JSON.stringify({ success: true }), { status: 200 });
            });

            const result = await emailStrategy.setupRecoveryMethod!({
                token: 'token',
                providerType: 'firebase',
                privateKey: originalKey,
                input: { method: 'backup', password: 'correct-password', did: 'did:key:z1' },
            });

            if (result.method !== 'backup') throw new Error('Expected backup setup result');

            await expect(
                emailStrategy.confirmRecoveryMethod!({
                    token: 'token',
                    providerType: 'firebase',
                    privateKey: originalKey,
                    input: {
                        method: 'backup',
                        fileContents: JSON.stringify(result.backupFile),
                        password: 'wrong-password',
                    },
                })
            ).rejects.toThrow('Incorrect password');
            expect(fetchCalls.filter(url => url.endsWith('/keys/recovery/confirm'))).toHaveLength(
                0
            );

            await expect(
                emailStrategy.confirmRecoveryMethod!({
                    token: 'token',
                    providerType: 'firebase',
                    privateKey: originalKey,
                    input: {
                        method: 'backup',
                        fileContents: JSON.stringify(result.backupFile),
                        password: 'correct-password',
                    },
                })
            ).resolves.toBeUndefined();
            expect(fetchCalls.filter(url => url.endsWith('/keys/recovery/confirm'))).toHaveLength(
                1
            );
        });
    });

    describe('confirmed recovery-method availability', () => {
        it('does not synthesize email availability when the feature flag is enabled', async () => {
            const flaggedStrategy = createSSSStrategy({
                serverUrl: 'http://test-server:5100/api',
                storage: createMemoryStorage(),
                enableEmailBackupShare: true,
            });

            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: 'auth-share',
                        primaryDid: 'did:key:z1',
                        keyProvider: 'sss',
                        shareVersion: 1,
                        recoveryMethods: [],
                        sssActivationState: 'provisional',
                    }),
                    { status: 200 }
                )
            );

            await expect(
                flaggedStrategy.getAvailableRecoveryMethods!('token', 'firebase')
            ).resolves.toEqual([]);
        });

        it('excludes pending records while preserving confirmed and active legacy records', async () => {
            const confirmedAt = new Date().toISOString();
            const fetchSpy = vi.spyOn(globalThis, 'fetch');

            fetchSpy.mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        recoveryMethods: [
                            {
                                type: 'phrase',
                                createdAt: new Date().toISOString(),
                                confirmationStatus: 'pending',
                            },
                            {
                                type: 'backup',
                                createdAt: new Date().toISOString(),
                                confirmedAt,
                            },
                        ],
                        sssActivationState: 'provisional',
                    }),
                    { status: 200 }
                )
            );

            const provisionalMethods = await strategy.getAvailableRecoveryMethods!(
                'token',
                'firebase'
            );

            expect(provisionalMethods.map(method => method.type)).toEqual(['backup']);

            fetchSpy.mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        recoveryMethods: [{ type: 'phrase', createdAt: new Date().toISOString() }],
                        sssActivationState: 'active',
                    }),
                    { status: 200 }
                )
            );

            await expect(
                strategy.getAvailableRecoveryMethods!('token', 'firebase')
            ).resolves.toHaveLength(1);
        });
    });

    // -----------------------------------------------------------------------
    // Email routing: recovery email vs primary email
    // -----------------------------------------------------------------------

    describe('email routing — recovery email vs primary', () => {
        it('setupRecoveryMethod("email") binds ciphertext to the verified recovery email', async () => {
            const strat = createSSSStrategy({
                serverUrl: 'http://test-server:5100/api',
                storage: createMemoryStorage(),
                enableEmailBackupShare: true,
                ...getTestRelayConfig(),
            });

            const originalKey = 'e1e2e3e4e5e6'.padEnd(64, '0');

            await strat.splitKey(originalKey);

            const fetchCalls: { url: string; method: string; body: string }[] = [];

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();
                const method = (init?.method ?? 'GET').toUpperCase();

                fetchCalls.push({ url: urlStr, method, body: (init?.body as string) ?? '' });

                // fetchAuthShareRaw
                if (urlStr.includes('/keys/auth-share') && method === 'POST') {
                    return new Response(
                        JSON.stringify({
                            authShare: 'existing',
                            primaryDid: 'did:key:z1',
                            recoveryMethods: [],
                            shareVersion: 10,
                        }),
                        { status: 200 }
                    );
                }

                // putAuthShare
                if (urlStr.includes('/keys/auth-share') && method === 'PUT') {
                    return new Response(JSON.stringify({ success: true, shareVersion: 11 }), {
                        status: 200,
                    });
                }

                return new Response(JSON.stringify({ success: true }), { status: 200 });
            });

            await strat.setupRecoveryMethod!({
                token: 'token',
                providerType: 'firebase',
                privateKey: originalKey,
                input: { method: 'email', email: 'recovery@test.com' },
                authUser: { id: 'user-1', providerType: 'firebase', email: 'primary@test.com' },
            });

            const emailBackupCalls = fetchCalls.filter(c => c.url.includes('/keys/email-backup'));

            // Should be exactly one call with no raw recovery share.
            expect(emailBackupCalls).toHaveLength(1);

            const body = JSON.parse(emailBackupCalls[0]!.body);
            const decrypted = await decryptEmailRelayPayload(
                body.relayPayload,
                testRelayPrivateKey
            );

            expect(body.emailShare).toBeUndefined();
            expect(body.email).toBe('recovery@test.com');
            expect(decrypted.targetEmail).toBe('recovery@test.com');
            expect(decrypted.confirmationCode).toBe(body.confirmationCode);
        });

        it('setupRecoveryMethod("phrase") does not auto-send email after rotating shares', async () => {
            // Create a strategy and prime hasRecoveryEmail via fetchServerKeyStatus
            const stratWithRecovery = createSSSStrategy({
                serverUrl: 'http://test-server:5100/api',
                storage: createMemoryStorage(),
                enableEmailBackupShare: true,
                ...getTestRelayConfig(),
            });

            const originalKey = 'f1f2f3f4f5f6'.padEnd(64, '0');

            // First: fetchServerKeyStatus to set hasRecoveryEmail = true
            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
                async () =>
                    new Response(
                        JSON.stringify({
                            authShare: 'existing-share',
                            primaryDid: 'did:key:z1',
                            recoveryMethods: [],
                            shareVersion: 1,
                            keyProvider: 'sss',
                            maskedRecoveryEmail: 'r****@personal.com',
                        }),
                        { status: 200 }
                    )
            );

            await stratWithRecovery.fetchServerKeyStatus('token', 'firebase');

            // Now split the key
            vi.restoreAllMocks();

            await stratWithRecovery.splitKey(originalKey);

            const fetchCalls: { url: string; method: string; body: string }[] = [];

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
                const urlStr = typeof url === 'string' ? url : url.toString();
                const method = (init?.method ?? 'GET').toUpperCase();

                fetchCalls.push({ url: urlStr, method, body: (init?.body as string) ?? '' });

                if (urlStr.includes('/keys/auth-share') && method === 'POST') {
                    return new Response(
                        JSON.stringify({
                            authShare: 'existing',
                            primaryDid: 'did:key:z1',
                            recoveryMethods: [],
                            shareVersion: 1,
                            maskedRecoveryEmail: 'r****@personal.com',
                        }),
                        { status: 200 }
                    );
                }

                if (urlStr.includes('/keys/auth-share') && method === 'PUT') {
                    return new Response(JSON.stringify({ success: true, shareVersion: 2 }), {
                        status: 200,
                    });
                }

                return new Response(JSON.stringify({ success: true }), { status: 200 });
            });

            await stratWithRecovery.setupRecoveryMethod!({
                token: 'token',
                providerType: 'firebase',
                privateKey: originalKey,
                input: { method: 'phrase' },
                authUser: { id: 'user-1', providerType: 'firebase', email: 'primary@test.com' },
            });

            const emailBackupCalls = fetchCalls.filter(c => c.url.includes('/keys/email-backup'));

            expect(emailBackupCalls).toHaveLength(0);
        });

        it('sendEmailBackupShare cryptographically binds the explicit recipient', async () => {
            const stratWithRecovery = createSSSStrategy({
                serverUrl: 'http://test-server:5100/api',
                storage: createMemoryStorage(),
                enableEmailBackupShare: true,
                ...getTestRelayConfig(),
            });

            const originalKey = 'd1d2d3d4d5d6'.padEnd(64, '0');

            // Prime hasRecoveryEmail via fetchServerKeyStatus
            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
                async () =>
                    new Response(
                        JSON.stringify({
                            authShare: 'existing-share',
                            primaryDid: 'did:key:z1',
                            recoveryMethods: [],
                            shareVersion: 3,
                            keyProvider: 'sss',
                            maskedRecoveryEmail: 'r****@personal.com',
                        }),
                        { status: 200 }
                    )
            );

            await stratWithRecovery.fetchServerKeyStatus('token', 'firebase');

            vi.restoreAllMocks();

            // Split key to cache email share
            const { remoteKey } = await stratWithRecovery.splitKey(originalKey);

            // storeAuthShare to cache version
            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
                async () =>
                    new Response(JSON.stringify({ success: true, shareVersion: 4 }), {
                        status: 200,
                    })
            );

            await stratWithRecovery.storeAuthShare('token', 'firebase', remoteKey, 'did:key:z1');

            // Now capture sendEmailBackupShare call
            let capturedBody: Record<string, unknown> | undefined;

            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_url, init) => {
                capturedBody = JSON.parse(init?.body as string);
                return new Response(null, { status: 200 });
            });

            await stratWithRecovery.sendEmailBackupShare!(
                'token',
                'firebase',
                originalKey,
                'primary@test.com'
            );

            const decrypted = await decryptEmailRelayPayload(
                capturedBody!.relayPayload,
                testRelayPrivateKey
            );

            expect(capturedBody).toBeDefined();
            expect(capturedBody!.useRecoveryEmail).toBeUndefined();
            expect(capturedBody!.email).toBe('primary@test.com');
            expect(decrypted.targetEmail).toBe('primary@test.com');
        });

        it('sendEmailBackupShare routes to primary email when no recovery email is configured', async () => {
            const strat = createSSSStrategy({
                serverUrl: 'http://test-server:5100/api',
                storage: createMemoryStorage(),
                enableEmailBackupShare: true,
                ...getTestRelayConfig(),
            });

            const originalKey = 'a2b3c4d5e6f7'.padEnd(64, '0');

            const { remoteKey } = await strat.splitKey(originalKey);

            // storeAuthShare to cache version
            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
                async () =>
                    new Response(JSON.stringify({ success: true, shareVersion: 1 }), {
                        status: 200,
                    })
            );

            await strat.storeAuthShare('token', 'firebase', remoteKey, 'did:key:z1');

            let capturedBody: Record<string, unknown> | undefined;

            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_url, init) => {
                capturedBody = JSON.parse(init?.body as string);
                return new Response(null, { status: 200 });
            });

            await strat.sendEmailBackupShare!('token', 'firebase', originalKey, 'primary@test.com');

            // Should send to the explicit primary email
            expect(capturedBody).toBeDefined();
            expect(capturedBody!.email).toBe('primary@test.com');
            expect(capturedBody!.useRecoveryEmail).toBeUndefined();
        });
    });

    // -----------------------------------------------------------------------
    // hasRecoveryEmail reset on 404 (new/migrated user)
    // -----------------------------------------------------------------------

    describe('hasRecoveryEmail reset on server 404', () => {
        it('sendEmailBackupShare uses primary email after fetchServerKeyStatus returns no data', async () => {
            const strat = createSSSStrategy({
                serverUrl: 'http://test-server:5100/api',
                enableEmailBackupShare: true,
                storage,
                ...getTestRelayConfig(),
            });

            strat.setActiveUser!('user-with-recovery');

            // Step 1: fetchServerKeyStatus returns a user WITH a recovery email
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        authShare: 'share',
                        keyProvider: 'sss',
                        primaryDid: 'did:key:z1',
                        recoveryMethods: [{ type: 'email', createdAt: new Date().toISOString() }],
                        maskedRecoveryEmail: 'r***@test.com',
                        shareVersion: 1,
                    }),
                    { status: 200 }
                )
            );

            await strat.fetchServerKeyStatus('token', 'firebase');

            // Step 2: Switch to a NEW user whose server returns 404 (no record)
            strat.setActiveUser!('brand-new-user');

            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(null, { status: 404 })
            );

            await strat.fetchServerKeyStatus('token', 'firebase');

            // Step 3: Split a key so sendEmailBackupShare has a cached email share
            const originalKey = 'a1b2c3d4e5f6'.padEnd(64, '0');

            await strat.splitKey(originalKey);

            // storeAuthShare to cache shareVersion
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(JSON.stringify({ success: true, shareVersion: 1 }), { status: 200 })
            );

            await strat.storeAuthShare('token', 'firebase', 'auth-share', 'did:key:z1');

            // Step 4: sendEmailBackupShare — should send to primary email, NOT useRecoveryEmail
            let capturedBody: Record<string, unknown> | undefined;

            vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_url, init) => {
                capturedBody = JSON.parse(init?.body as string);

                return new Response(null, { status: 200 });
            });

            await strat.sendEmailBackupShare!('token', 'firebase', originalKey, 'primary@test.com');

            expect(capturedBody).toBeDefined();
            expect(capturedBody!.email).toBe('primary@test.com');
            expect(capturedBody!.useRecoveryEmail).toBeUndefined();
        });
    });

    describe('production lifecycle atomicity and reconciliation', () => {
        const privateKey = '1234567890abcdef'.repeat(4);
        const expectedDid = 'did:key:zAtomicOwner';

        it('does not clear or cancel an in-flight pending write during automatic cleanup', async () => {
            strategy.setActiveUser!('account-a');
            let signalPut!: () => void;
            let finishPut!: () => void;
            const putStarted = new Promise<void>(resolve => {
                signalPut = resolve;
            });
            const putFinished = new Promise<void>(resolve => {
                finishPut = resolve;
            });
            vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
                if (init?.method === 'PUT') {
                    signalPut();
                    await putFinished;
                    return new Response(
                        JSON.stringify({ shareVersion: 1, expectedShareVersionChecked: true })
                    );
                }
                return new Response(JSON.stringify({ authShare: null, shareVersion: 0 }));
            });
            const update = strategy.atomicUpdateShares!({
                token: 'token',
                providerType: 'firebase',
                privateKey,
                did: expectedDid,
            });
            await putStarted;
            const pending = await readPendingShareCandidates(storage, 'sss-device-share:account-a');
            expect(pending).toHaveLength(1);
            await expect(strategy.clearLocalKeys({ preservePending: true })).rejects.toMatchObject({
                rolledBack: false,
            });
            expect(await readPendingShareCandidates(storage, 'sss-device-share:account-a')).toEqual(
                pending
            );
            finishPut();
            await update;
            expect(await strategy.getLocalKey()).toBe(pending[0]!.share);
        });

        it('does not promote an old account pending share after an account switch', async () => {
            strategy.setActiveUser!('account-a');
            let authShare = '';
            vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
                if (init?.method === 'PUT') {
                    authShare = JSON.parse(String(init.body)).authShare.encryptedData;
                    throw new TypeError('Lost reply');
                }
                return new Response(JSON.stringify({ authShare, shareVersion: 1 }));
            });
            await expect(
                strategy.atomicUpdateShares!({
                    token: 'token',
                    providerType: 'firebase',
                    privateKey,
                    did: expectedDid,
                })
            ).rejects.toMatchObject({ rolledBack: false });
            await storage.storeDeviceShare('account-b-share', 'sss-device-share:account-b');
            await expect(
                strategy.reconcileShares!({
                    token: 'token',
                    providerType: 'firebase',
                    expectedDid,
                    didFromPrivateKey: async key => {
                        strategy.setActiveUser!('account-b');
                        return key === privateKey ? expectedDid : 'did:key:wrong';
                    },
                })
            ).rejects.toThrow('Active account changed');
            expect(await strategy.getLocalKey()).toBe('account-b-share');
            strategy.setActiveUser!('account-a');
            expect(await strategy.hasLocalKey()).toBe(true);
            expect(
                await strategy.reconcileShares!({
                    token: 'token',
                    providerType: 'firebase',
                    expectedDid,
                    didFromPrivateKey: async key =>
                        key === privateKey ? expectedDid : 'did:key:wrong',
                })
            ).toEqual({ privateKey, did: expectedDid });
        });

        it('keeps cleanup scoped to its starting account across awaits', async () => {
            strategy.setActiveUser!('account-a');
            await strategy.storeLocalKey('account-a-share');
            await storage.storeDeviceShare('account-b-share', 'sss-device-share:account-b');
            const clear = storage.clearAllShares;
            vi.mocked(storage.clearAllShares).mockImplementationOnce(async id => {
                strategy.setActiveUser!('account-b');
                storage._store.delete(id!);
            });
            await strategy.clearLocalKeys();
            expect(clear).toHaveBeenLastCalledWith('sss-device-share:account-a');
            expect(await strategy.getLocalKey()).toBe('account-b-share');
        });

        it.each([408, 502, 503, 504])(
            'preserves a committed write when a gateway returns HTTP %s',
            async status => {
                let authShare = '';
                vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
                    if (init?.method === 'PUT') {
                        authShare = JSON.parse(String(init.body)).authShare.encryptedData;
                        return new Response(null, { status });
                    }
                    return new Response(JSON.stringify({ authShare, shareVersion: 1 }));
                });
                await expect(
                    strategy.atomicUpdateShares!({
                        token: 'token',
                        providerType: 'firebase',
                        privateKey,
                        did: expectedDid,
                    })
                ).rejects.toMatchObject({ rolledBack: false });
                expect(
                    await strategy.reconcileShares!({
                        token: 'token',
                        providerType: 'firebase',
                        expectedDid,
                        didFromPrivateKey: async key =>
                            key === privateKey ? expectedDid : 'did:key:wrong',
                    })
                ).toEqual({ privateKey, did: expectedDid });
            }
        );

        it('does not let an overlapping update or reconciliation overwrite the pending slot', async () => {
            let releaseWrite: () => void = () => {
                throw new Error('Write not started');
            };
            const blocked = new Promise<void>(resolve => {
                releaseWrite = resolve;
            });
            let writeStarted: () => void = () => {
                throw new Error('Wait not initialized');
            };
            const started = new Promise<void>(resolve => {
                writeStarted = resolve;
            });
            let authShare = '';
            const fetchMock = vi
                .spyOn(globalThis, 'fetch')
                .mockImplementation(async (_url, init) => {
                    if (init?.method === 'PUT') {
                        authShare = JSON.parse(String(init.body)).authShare.encryptedData;
                        writeStarted();
                        await blocked;
                        throw new TypeError('Reply lost');
                    }
                    return new Response(JSON.stringify({ authShare, shareVersion: 1 }));
                });
            const params = {
                token: 'token',
                providerType: 'firebase' as const,
                privateKey,
                did: expectedDid,
            };
            const first = expect(strategy.atomicUpdateShares!(params)).rejects.toMatchObject({
                rolledBack: false,
            });
            await started;
            const second = createSSSStrategy({ serverUrl: 'http://test-server:5100/api', storage });
            const reconciliation = {
                token: 'token',
                providerType: 'firebase' as const,
                expectedDid,
                didFromPrivateKey: async (key: string) =>
                    key === privateKey ? expectedDid : 'did:key:wrong',
            };
            try {
                await expect(second.atomicUpdateShares!(params)).rejects.toThrow(
                    'already in progress'
                );
                await expect(second.reconcileShares!(reconciliation)).rejects.toThrow(
                    'already in progress'
                );
                expect(
                    fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')
                ).toHaveLength(1);
            } finally {
                releaseWrite();
                await first;
            }
            expect(await second.reconcileShares!(reconciliation)).toEqual({
                privateKey,
                did: expectedDid,
            });
        });

        it.each([400, 403])(
            'clears only the pending fresh-account share after HTTP %s rejection',
            async status => {
                strategy.setActiveUser!('rejected-user');
                await storage.storeDeviceShare('other-user-share', 'sss-device-share:other');
                vi.spyOn(globalThis, 'fetch').mockImplementation(
                    async (_url, init) =>
                        new Response(null, { status: init?.method === 'PUT' ? status : 404 })
                );
                await expect(
                    strategy.atomicUpdateShares!({
                        token: 'token',
                        providerType: 'firebase',
                        privateKey,
                        did: expectedDid,
                    })
                ).rejects.toMatchObject({ rolledBack: true });
                expect(await strategy.hasLocalKey()).toBe(false);
                expect([...storage._store.values()]).toEqual(['other-user-share']);
            }
        );

        it('retains earlier candidates and allows another split while a write remains indeterminate', async () => {
            const previous = await splitAndVerify(privateKey);
            await strategy.storeLocalKey(previous.shares.deviceShare);
            await strategy.storeLocalShareVersion!(1);
            const fetchMock = vi
                .spyOn(globalThis, 'fetch')
                .mockImplementation(async (_url, init) => {
                    if (init?.method === 'PUT') throw new TypeError('Offline');
                    return new Response(
                        JSON.stringify({ authShare: previous.shares.authShare, shareVersion: 1 })
                    );
                });
            const update = {
                token: 'token',
                providerType: 'firebase' as const,
                privateKey,
                did: expectedDid,
            };
            await expect(strategy.atomicUpdateShares!(update)).rejects.toMatchObject({
                rolledBack: false,
            });
            expect(storage._store.size).toBe(2);
            expect(await strategy.getLocalKey()).toBe(previous.shares.deviceShare);
            const firstCandidates = await readPendingShareCandidates(storage);
            await expect(strategy.atomicUpdateShares!(update)).rejects.toMatchObject({
                rolledBack: false,
            });
            const candidates = await readPendingShareCandidates(storage);
            expect(candidates).toHaveLength(2);
            expect(candidates[0]).toEqual(firstCandidates[0]);
            expect(await strategy.getLocalKey()).toBe(previous.shares.deviceShare);
            expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(
                2
            );
            fetchMock.mockRejectedValue(new TypeError('Offline'));
            await expect(
                strategy.reconcileShares!({
                    token: 'token',
                    providerType: 'firebase',
                    expectedDid,
                    didFromPrivateKey: async key =>
                        key === privateKey ? expectedDid : 'did:key:zWrong',
                })
            ).rejects.toThrow('Offline');
            expect(await readPendingShareCandidates(storage)).toEqual(candidates);
            expect(storage._store.size).toBe(2);
            await strategy.clearLocalKeys();
            expect(storage._store.size).toBe(0);
        });

        const updateParams = {
            token: 'token',
            providerType: 'firebase' as const,
            privateKey,
            did: expectedDid,
        };
        const reconcileParams = {
            token: 'token',
            providerType: 'firebase' as const,
            expectedDid,
            didFromPrivateKey: async (key: string) =>
                key === privateKey ? expectedDid : 'did:key:wrong',
        };

        it('recovers an expired committed candidate from history with no main share and re-splits', async () => {
            const rotated = await splitAndVerify(privateKey);
            const history = new Map<number, string>();
            let version = 0;
            let authShare: string | null = null;
            let puts = 0;
            vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
                const body = JSON.parse(String(init?.body));
                if (init?.method === 'PUT') {
                    expect(body.expectedShareVersion).toBe(version);
                    if (authShare) history.set(version, authShare);
                    authShare = body.authShare.encryptedData;
                    version++;
                    if (++puts === 1) throw new TypeError('Committed but reply lost');
                    return new Response(
                        JSON.stringify({ shareVersion: version, expectedShareVersionChecked: true })
                    );
                }
                return new Response(
                    JSON.stringify(
                        version
                            ? {
                                  authShare: body.shareVersion
                                      ? (history.get(body.shareVersion) ?? null)
                                      : authShare,
                                  shareVersion: version,
                              }
                            : null
                    )
                );
            });
            await expect(strategy.atomicUpdateShares!(updateParams)).rejects.toMatchObject({
                rolledBack: false,
            });
            expect(await storage.getDeviceShare()).toBeNull();
            const pending = await readPendingShareCandidates(storage);
            await writePendingShareCandidates(
                storage,
                pending.map(candidate => ({
                    ...candidate,
                    createdAt: Date.now() - PENDING_WRITE_EXPIRY_MS - 1,
                }))
            );
            history.set(version, authShare!);
            authShare = rotated.shares.authShare;
            version++;
            expect(await strategy.reconcileShares!(reconcileParams)).toEqual({
                privateKey,
                did: expectedDid,
            });
            expect(version).toBe(3);
            expect(await reconstructFromShares([(await strategy.getLocalKey())!, authShare!])).toBe(
                privateKey
            );
            expect(await readPendingShareCandidates(storage)).toEqual([]);
        });

        it.each([false, true])(
            'expires unmatched candidates only with complete history (failure=%s)',
            async failure => {
                const pending = await splitAndVerify(privateKey);
                const current = await splitAndVerify(privateKey);
                const historical = await splitAndVerify(privateKey);
                const candidates = [
                    {
                        share: pending.shares.deviceShare,
                        createdAt: Date.now() - PENDING_WRITE_EXPIRY_MS - 1,
                    },
                ];
                await writePendingShareCandidates(storage, candidates);
                vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
                    const body = JSON.parse(String(init?.body));
                    if (body.shareVersion && failure) throw new TypeError('History unavailable');
                    return new Response(
                        JSON.stringify({
                            shareVersion: 2,
                            authShare: body.shareVersion
                                ? historical.shares.authShare
                                : current.shares.authShare,
                        })
                    );
                });
                expect(await strategy.reconcileShares!(reconcileParams)).toBeNull();
                expect(await readPendingShareCandidates(storage)).toEqual(
                    failure ? candidates : []
                );
            }
        );

        it.each([false, true])(
            'survives six delayed writes after an acknowledged seventh (CAS=%s)',
            async cas => {
                const delayed: Array<{ authShare: string; base: number }> = [];
                const history = new Map<number, string>();
                let version = 0;
                let authShare: string | null = null;
                const commit = (share: string, base: number): Response => {
                    if (cas && base !== version) return new Response(null, { status: 409 });
                    if (authShare) history.set(version, authShare);
                    authShare = share;
                    version++;
                    for (const old of history.keys()) if (old < version - 5) history.delete(old);
                    return new Response(
                        JSON.stringify({
                            shareVersion: version,
                            ...(cas ? { expectedShareVersionChecked: true } : {}),
                        })
                    );
                };
                vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
                    const body = JSON.parse(String(init?.body));
                    if (init?.method === 'PUT') {
                        expect(body.expectedShareVersion).toBe(version);
                        if (delayed.length < 6) {
                            delayed.push({
                                authShare: body.authShare.encryptedData,
                                base: body.expectedShareVersion,
                            });
                            throw new TypeError('Request still in flight');
                        }
                        return commit(body.authShare.encryptedData, body.expectedShareVersion);
                    }
                    return new Response(
                        JSON.stringify(
                            version
                                ? {
                                      shareVersion: version,
                                      authShare: body.shareVersion
                                          ? (history.get(body.shareVersion) ?? null)
                                          : authShare,
                                  }
                                : null
                        )
                    );
                });
                for (let i = 0; i < 6; i++)
                    await expect(strategy.atomicUpdateShares!(updateParams)).rejects.toMatchObject({
                        rolledBack: false,
                    });
                await strategy.atomicUpdateShares!(updateParams);
                expect(await readPendingShareCandidates(storage)).toHaveLength(6);
                for (const write of delayed)
                    expect(commit(write.authShare, write.base).status).toBe(cas ? 409 : 200);
                const reloaded = createSSSStrategy({
                    serverUrl: 'http://test-server:5100/api',
                    storage,
                });
                await reloaded.reconcileShares!(reconcileParams);
                expect(
                    await reconstructFromShares([(await reloaded.getLocalKey())!, authShare!])
                ).toBe(privateKey);
                expect(version).toBe(cas ? 1 : 7);
            }
        );

        it('preserves expired candidates when the current auth share has no version', async () => {
            const previous = await splitAndVerify(privateKey);
            const candidates = [{ share: previous.shares.deviceShare, createdAt: 0 }];
            await writePendingShareCandidates(storage, candidates);
            vi.spyOn(globalThis, 'fetch').mockResolvedValue(
                new Response(JSON.stringify({ authShare: previous.shares.authShare }))
            );
            await expect(strategy.reconcileShares!(reconcileParams)).rejects.toThrow(
                'valid share version'
            );
            expect(await readPendingShareCandidates(storage)).toEqual(candidates);
        });

        it('does not promote or retry for an account switched during pending resolution', async () => {
            strategy.setActiveUser!('account-a');
            let authShare = '';
            const fetchMock = vi
                .spyOn(globalThis, 'fetch')
                .mockImplementation(async (_url, init) => {
                    if (init?.method === 'PUT') {
                        authShare = JSON.parse(String(init.body)).authShare.encryptedData;
                        throw new TypeError('Lost reply');
                    }
                    if (authShare) strategy.setActiveUser!('account-b');
                    return new Response(JSON.stringify({ authShare, shareVersion: 1 }));
                });
            await expect(strategy.atomicUpdateShares!(updateParams)).rejects.toMatchObject({
                rolledBack: false,
            });
            const candidates = await readPendingShareCandidates(
                storage,
                'sss-device-share:account-a'
            );
            await expect(strategy.atomicUpdateShares!(updateParams)).rejects.toThrow(
                'Active account changed'
            );
            expect(await readPendingShareCandidates(storage, 'sss-device-share:account-a')).toEqual(
                candidates
            );
            expect(await strategy.getLocalKey()).toBeNull();
            expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(
                1
            );
        });

        it('invalidates an older cached email share when promoting a device-only candidate', async () => {
            const enabled = createSSSStrategy({
                serverUrl: 'http://test-server:5100/api',
                storage,
                enableEmailBackupShare: true,
                ...getTestRelayConfig(),
            });
            let authShare = '';
            let version = 0;
            const fetchMock = vi
                .spyOn(globalThis, 'fetch')
                .mockImplementation(async (_url, init) => {
                    if (init?.method === 'PUT') {
                        authShare = JSON.parse(String(init.body)).authShare.encryptedData;
                        if (++version === 2) throw new TypeError('Lost reply');
                    }
                    return new Response(JSON.stringify({ authShare, shareVersion: version }));
                });
            await enabled.atomicUpdateShares!(updateParams);
            await expect(enabled.atomicUpdateShares!(updateParams)).rejects.toMatchObject({
                rolledBack: false,
            });
            expect(await enabled.reconcileShares!(reconcileParams)).toEqual({
                privateKey,
                did: expectedDid,
            });
            const calls = fetchMock.mock.calls.length;
            await enabled.sendEmailBackupShare!(
                'token',
                'firebase',
                privateKey,
                'test@example.com'
            );
            expect(fetchMock.mock.calls).toHaveLength(calls);
        });

        it.each([false, true])(
            'retries a write lost before the server after reload (existing=%s)',
            async existing => {
                const previous = await splitAndVerify(privateKey);
                let authShare = existing ? previous.shares.authShare : null;
                let version = existing ? 1 : 0;
                if (existing) {
                    await strategy.storeLocalKey(previous.shares.deviceShare);
                    await strategy.storeLocalShareVersion!(version);
                }
                let puts = 0;
                vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
                    if (init?.method === 'PUT') {
                        if (++puts === 1) throw new TypeError('Lost before server');
                        authShare = JSON.parse(String(init.body)).authShare.encryptedData;
                        return new Response(JSON.stringify({ shareVersion: ++version }));
                    }
                    return authShare
                        ? new Response(JSON.stringify({ authShare, shareVersion: version }))
                        : new Response(null, { status: 404 });
                });
                await expect(strategy.atomicUpdateShares!(updateParams)).rejects.toMatchObject({
                    rolledBack: false,
                });
                const reloaded = createSSSStrategy({
                    serverUrl: 'http://test-server:5100/api',
                    storage,
                });
                expect(await reloaded.reconcileShares!(reconcileParams)).toBeNull();
                expect(await readPendingShareCandidates(storage)).toHaveLength(1);
                await reloaded.atomicUpdateShares!(updateParams);
                expect(puts).toBe(2);
                expect(
                    await reconstructFromShares([(await reloaded.getLocalKey())!, authShare!])
                ).toBe(privateKey);
                expect(await readPendingShareCandidates(storage)).toHaveLength(1);
                expect(await reloaded.getLocalShareVersion!()).toBe(version);
            }
        );

        it('promotes the first candidate when it lands after two indeterminate writes', async () => {
            const writes: string[] = [];
            let authShare: string | null = null;
            vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
                if (init?.method === 'PUT') {
                    writes.push(JSON.parse(String(init.body)).authShare.encryptedData);
                    throw new TypeError('In flight');
                }
                return authShare
                    ? new Response(JSON.stringify({ authShare, shareVersion: 1 }))
                    : new Response(null, { status: 404 });
            });
            await expect(strategy.atomicUpdateShares!(updateParams)).rejects.toMatchObject({
                rolledBack: false,
            });
            await expect(strategy.atomicUpdateShares!(updateParams)).rejects.toMatchObject({
                rolledBack: false,
            });
            const candidates = await readPendingShareCandidates(storage);
            expect(candidates).toHaveLength(2);
            expect(await strategy.getLocalKey()).toBe(candidates[1]!.share);
            authShare = writes[0]!;
            expect(await strategy.reconcileShares!(reconcileParams)).toEqual({
                privateKey,
                did: expectedDid,
            });
            expect(await strategy.getLocalKey()).toBe(candidates[0]!.share);
            expect(await readPendingShareCandidates(storage)).toEqual([candidates[1]]);
        });

        it.each([false, true])(
            'checks expired candidates before dropping them (matching=%s)',
            async matching => {
                const old = await splitAndVerify(privateKey);
                const live = await splitAndVerify(privateKey);
                await writePendingShareCandidates(storage, [
                    {
                        share: old.shares.deviceShare,
                        createdAt: Date.now() - PENDING_WRITE_EXPIRY_MS - 1,
                    },
                    { share: live.shares.deviceShare, createdAt: Date.now() },
                ]);
                vi.spyOn(globalThis, 'fetch').mockResolvedValue(
                    matching
                        ? new Response(
                              JSON.stringify({ authShare: old.shares.authShare, shareVersion: 1 })
                          )
                        : new Response(null, { status: 404 })
                );
                const result = await strategy.reconcileShares!(reconcileParams);
                if (matching) {
                    expect(result).toEqual({ privateKey, did: expectedDid });
                    expect(await strategy.getLocalKey()).toBe(old.shares.deviceShare);
                    expect(
                        (await readPendingShareCandidates(storage)).map(
                            candidate => candidate.share
                        )
                    ).toEqual([live.shares.deviceShare]);
                } else {
                    expect(result).toBeNull();
                    expect(
                        (await readPendingShareCandidates(storage)).map(
                            candidate => candidate.share
                        )
                    ).toEqual([live.shares.deviceShare]);
                }
            }
        );

        it.each([false, true])(
            'resolves legacy raw candidates before expiry (matching=%s)',
            async matching => {
                const old = await splitAndVerify(privateKey);
                await storage.storeDeviceShare(
                    old.shares.deviceShare,
                    'sss-pending-share:sss-device-share'
                );
                expect(await readPendingShareCandidates(storage)).toEqual([
                    { share: old.shares.deviceShare, createdAt: 0 },
                ]);
                vi.spyOn(globalThis, 'fetch').mockResolvedValue(
                    matching
                        ? new Response(
                              JSON.stringify({ authShare: old.shares.authShare, shareVersion: 1 })
                          )
                        : new Response(null, { status: 404 })
                );
                expect(await strategy.reconcileShares!(reconcileParams)).toEqual(
                    matching ? { privateKey, did: expectedDid } : null
                );
                expect(await readPendingShareCandidates(storage)).toEqual([]);
                expect(await strategy.getLocalKey()).toBe(matching ? old.shares.deviceShare : null);
            }
        );

        it('removes only the new candidate on a definitive rejection', async () => {
            let puts = 0;
            vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
                if (init?.method === 'PUT') {
                    if (++puts === 1) throw new TypeError('In flight');
                    return new Response(null, { status: 403 });
                }
                return new Response(null, { status: 404 });
            });
            await expect(strategy.atomicUpdateShares!(updateParams)).rejects.toMatchObject({
                rolledBack: false,
            });
            const candidates = await readPendingShareCandidates(storage);
            await expect(strategy.atomicUpdateShares!(updateParams)).rejects.toMatchObject({
                rolledBack: true,
            });
            expect(puts).toBe(2);
            expect(await readPendingShareCandidates(storage)).toEqual(candidates);
        });

        it('caps live candidates without deleting them or sending another PUT', async () => {
            const fetchMock = vi
                .spyOn(globalThis, 'fetch')
                .mockImplementation(async (_url, init) => {
                    if (init?.method === 'PUT') throw new TypeError('In flight');
                    return new Response(null, { status: 404 });
                });
            for (let i = 0; i < 8; i++) {
                await expect(strategy.atomicUpdateShares!(updateParams)).rejects.toMatchObject({
                    rolledBack: false,
                });
            }
            const candidates = await readPendingShareCandidates(storage);
            expect(candidates).toHaveLength(8);
            await expect(strategy.atomicUpdateShares!(updateParams)).rejects.toMatchObject({
                phase: 'store_device',
            });
            expect(await readPendingShareCandidates(storage)).toEqual(candidates);
            expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(
                8
            );
        });

        it.each([false, true])(
            'recovers a committed lost reply after reload without server history (existing=%s)',
            async existing => {
                strategy.setActiveUser!('lost-response-user');
                if (existing) {
                    const previous = await splitAndVerify(privateKey);
                    await strategy.storeLocalKey(previous.shares.deviceShare);
                    await strategy.storeLocalShareVersion!(1);
                }

                let committedAuthShare: string | null = null;
                const version = existing ? 2 : 1;
                const fetchMock = vi
                    .spyOn(globalThis, 'fetch')
                    .mockImplementation(async (_url, init) => {
                        const body = JSON.parse(String(init?.body));
                        if (init?.method === 'PUT') {
                            committedAuthShare = body.authShare.encryptedData;
                            throw new TypeError('Connection closed after commit');
                        }
                        if (body.shareVersion && body.shareVersion !== version) {
                            return new Response(null, { status: 404 });
                        }
                        return new Response(
                            JSON.stringify({
                                authShare: committedAuthShare,
                                primaryDid: expectedDid,
                                shareVersion: version,
                            })
                        );
                    });

                await expect(
                    strategy.atomicUpdateShares!({
                        token: 'token',
                        providerType: 'firebase',
                        privateKey,
                        did: expectedDid,
                    })
                ).rejects.toMatchObject({ rolledBack: false });

                const reloaded = createSSSStrategy({
                    serverUrl: 'http://test-server:5100/api',
                    storage,
                });
                reloaded.setActiveUser!('lost-response-user');
                expect(await reloaded.hasLocalKey()).toBe(true);
                await reloaded.fetchServerKeyStatus('token', 'firebase');
                expect(
                    await reloaded.reconcileShares!({
                        token: 'token',
                        providerType: 'firebase',
                        expectedDid,
                        didFromPrivateKey: async key =>
                            key === privateKey ? expectedDid : 'did:key:zWrong',
                    })
                ).toEqual({ privateKey, did: expectedDid });
                expect(await reloaded.getLocalShareVersion!()).toBe(version);
                expect(
                    await reconstructFromShares([
                        (await reloaded.getLocalKey())!,
                        committedAuthShare!,
                    ])
                ).toBe(privateKey);
                expect(
                    fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')
                ).toHaveLength(1);
            }
        );

        it.each(['initial setup', 'Web3Auth migration'])(
            '%s restores the previous device share when the server write fails',
            async () => {
                const previous = await splitAndVerify(privateKey);

                await strategy.storeLocalKey(previous.shares.deviceShare);
                await strategy.storeLocalShareVersion!(4);

                vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) =>
                    init?.method === 'PUT'
                        ? new Response(null, { status: 403, statusText: 'Forbidden' })
                        : new Response(
                              JSON.stringify({
                                  authShare: previous.shares.authShare,
                                  shareVersion: 4,
                              })
                          )
                );

                let thrown: unknown;
                try {
                    await strategy.atomicUpdateShares!({
                        token: 'token',
                        providerType: 'firebase',
                        privateKey,
                        did: expectedDid,
                    });
                } catch (error) {
                    thrown = error;
                }

                expect(thrown).toBeInstanceOf(AtomicUpdateError);
                expect((thrown as AtomicUpdateError).rolledBack).toBe(true);
                expect(await strategy.getLocalKey()).toBe(previous.shares.deviceShare);
                expect(await strategy.getLocalShareVersion!()).toBe(4);
            }
        );

        it('setupRecoveryMethod restores the previous device share when auth-share rotation fails', async () => {
            const previous = await splitAndVerify(privateKey);

            await strategy.storeLocalKey(previous.shares.deviceShare);
            await strategy.storeLocalShareVersion!(7);

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
                const method = (init?.method ?? 'GET').toUpperCase();

                if (method === 'POST') {
                    return new Response(
                        JSON.stringify({
                            authShare: previous.shares.authShare,
                            primaryDid: expectedDid,
                            recoveryMethods: [],
                            keyProvider: 'sss',
                            shareVersion: 7,
                        }),
                        { status: 200 }
                    );
                }

                return new Response(null, { status: 403, statusText: 'Forbidden' });
            });

            let thrown: unknown;
            try {
                await strategy.setupRecoveryMethod!({
                    token: 'token',
                    providerType: 'firebase',
                    privateKey,
                    input: { method: 'phrase' },
                });
            } catch (error) {
                thrown = error;
            }

            expect(thrown).toBeInstanceOf(AtomicUpdateError);
            expect((thrown as AtomicUpdateError).rolledBack).toBe(true);
            expect(await strategy.getLocalKey()).toBe(previous.shares.deviceShare);
            expect(await strategy.getLocalShareVersion!()).toBe(7);
        });

        it('executeRecovery preserves the previous device share on rejected rotation', async () => {
            const recoverySource = await splitAndVerify(privateKey);
            const previousDevice = 'previous-device-share';

            await strategy.storeLocalKey(previousDevice);
            await strategy.storeLocalShareVersion!(2);

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
                const method = (init?.method ?? 'GET').toUpperCase();

                if (method === 'POST') {
                    return new Response(
                        JSON.stringify({
                            authShare: recoverySource.shares.authShare,
                            primaryDid: expectedDid,
                            recoveryMethods: [],
                            keyProvider: 'sss',
                            shareVersion: 2,
                        }),
                        { status: 200 }
                    );
                }

                return new Response(null, { status: 403, statusText: 'Forbidden' });
            });

            let thrown: unknown;
            try {
                await strategy.executeRecovery({
                    token: 'token',
                    providerType: 'firebase',
                    input: {
                        method: 'email',
                        emailShare: `0002${recoverySource.shares.emailShare}`,
                    },
                    didFromPrivateKey: async key =>
                        key === privateKey ? expectedDid : 'did:key:zWrong',
                });
            } catch (error) {
                thrown = error;
            }

            expect(thrown).toBeInstanceOf(AtomicUpdateError);
            expect((thrown as AtomicUpdateError).rolledBack).toBe(true);
            expect(await strategy.getLocalKey()).toBe(previousDevice);
            expect(await strategy.getLocalShareVersion!()).toBe(2);
        });

        it('repairs an ack-lost server commit on the next login', async () => {
            const versionOne = await splitAndVerify(privateKey);
            const server = {
                currentAuthShare: versionOne.shares.authShare,
                previousAuthShares: new Map<number, string>(),
                version: 1,
                loseNextAck: true,
            };

            await strategy.storeLocalKey(versionOne.shares.deviceShare);
            await strategy.storeLocalShareVersion!(1);

            vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
                const method = (init?.method ?? 'GET').toUpperCase();
                const body = init?.body ? JSON.parse(String(init.body)) : {};

                if (method === 'PUT') {
                    server.previousAuthShares.set(server.version, server.currentAuthShare);
                    server.currentAuthShare = body.authShare.encryptedData;
                    server.version += 1;

                    if (server.loseNextAck) {
                        server.loseNextAck = false;
                        throw new Error('Connection closed after commit');
                    }

                    return new Response(
                        JSON.stringify({ success: true, shareVersion: server.version }),
                        { status: 200 }
                    );
                }

                const requestedVersion = body.shareVersion as number | undefined;
                const authShare = requestedVersion
                    ? requestedVersion === server.version
                        ? server.currentAuthShare
                        : (server.previousAuthShares.get(requestedVersion) ?? null)
                    : server.currentAuthShare;

                return new Response(
                    JSON.stringify({
                        authShare,
                        primaryDid: expectedDid,
                        recoveryMethods: [],
                        keyProvider: 'sss',
                        shareVersion: server.version,
                    }),
                    { status: 200 }
                );
            });

            await expect(
                strategy.atomicUpdateShares!({
                    token: 'token',
                    providerType: 'firebase',
                    privateKey,
                    did: expectedDid,
                })
            ).rejects.toMatchObject({ rolledBack: false });

            expect(await strategy.getLocalKey()).toBe(versionOne.shares.deviceShare);
            expect(await strategy.getLocalShareVersion!()).toBe(1);
            expect(server.version).toBe(2);

            const status = await strategy.fetchServerKeyStatus('token', 'firebase');
            const localShare = await strategy.getLocalKey();
            const preRepairHealth = await verifyStoredShares(
                {
                    getDevice: async () => localShare,
                    getAuth: async () => status.authShare,
                },
                expectedDid,
                async key => (key === privateKey ? expectedDid : 'did:key:zWrong')
            );

            expect(preRepairHealth.healthy).toBe(true);
            expect(status.shareVersion).toBe(2);
            expect(await strategy.getLocalShareVersion!()).toBe(1);

            const reconciled = await strategy.reconcileShares!({
                token: 'token',
                providerType: 'firebase',
                expectedDid,
                didFromPrivateKey: async key =>
                    key === privateKey ? expectedDid : 'did:key:zWrong',
            });

            expect(reconciled).toEqual({ privateKey, did: expectedDid });
            expect(server.version).toBe(2);
            expect(await strategy.getLocalShareVersion!()).toBe(2);

            const repairedDevice = await strategy.getLocalKey();
            const repairedHealth = await verifyStoredShares(
                {
                    getDevice: async () => repairedDevice,
                    getAuth: async () => server.currentAuthShare,
                },
                expectedDid,
                async key => (key === privateKey ? expectedDid : 'did:key:zWrong')
            );

            expect(repairedHealth.healthy).toBe(true);
        });
    });

    // -----------------------------------------------------------------------
    // Versioned email share format edge cases
    // -----------------------------------------------------------------------

    describe('buildRecoveryPhraseChallengeOptions', () => {
        it('offers the answer plus decoys that never appear in the phrase', async () => {
            const phrase = await shareToRecoveryPhrase('ab'.repeat(32));
            const words = phrase.split(' ');
            const indices = [2, 9];

            const options = await buildRecoveryPhraseChallengeOptions(phrase, indices);

            expect(options).toHaveLength(2);
            options.forEach((choices, i) => {
                expect(choices).toHaveLength(6);
                expect(new Set(choices).size).toBe(6);
                expect(choices).toContain(words[indices[i]!]);
                expect(choices.filter(word => words.includes(word))).toEqual([words[indices[i]!]]);
            });
        });
    });

    describe('selectRecoveryPhraseChallengeIndices', () => {
        it('rejects values in the partial tail before accepting uniform-range values', () => {
            const randomValues = [0xffff_ffff, 3, 7, 9];
            const getRandomValues = vi
                .spyOn(crypto, 'getRandomValues')
                .mockImplementation(array => {
                    (array as Uint32Array)[0] = randomValues.shift()!;
                    return array;
                });

            const indices = selectRecoveryPhraseChallengeIndices(10, 3);

            expect(indices).toEqual([3, 7, 9]);
            expect(indices.every(index => index >= 0 && index < 10)).toBe(true);
            expect(getRandomValues.mock.calls.length).toBeGreaterThan(3);
        });
    });

    describe('formatVersionedEmailShare / parseVersionedEmailShare', () => {
        it('round-trip: format then parse recovers the original share and version', () => {
            const share = 'abcdef1234567890';
            const version = 5;

            const formatted = formatVersionedEmailShare(share, version);
            const parsed = parseVersionedEmailShare(formatted);

            expect(parsed.share).toBe(share);
            expect(parsed.version).toBe(version);
        });

        it('format produces no word-boundary characters (pure hex)', () => {
            const formatted = formatVersionedEmailShare('deadbeef', 42);

            // Must be entirely hex: [0-9a-f]
            expect(formatted).toMatch(/^[0-9a-f]+$/);
        });

        it('format pads version to exactly 4 hex chars', () => {
            expect(formatVersionedEmailShare('aa', 1)).toBe('0001aa');
            expect(formatVersionedEmailShare('aa', 255)).toBe('00ffaa');
            expect(formatVersionedEmailShare('aa', 4096)).toBe('1000aa');
            expect(formatVersionedEmailShare('aa', 65535)).toBe('ffffaa');
        });

        it('version 0 prefix ("0000") is treated as unversioned', () => {
            const parsed = parseVersionedEmailShare('0000abcdef');

            // maybeVersion > 0 check fails, so entire string is the share
            expect(parsed.version).toBeUndefined();
            expect(parsed.share).toBe('0000abcdef');
        });

        it('version 1 is the minimum valid version', () => {
            const parsed = parseVersionedEmailShare('0001abcdef');

            expect(parsed.version).toBe(1);
            expect(parsed.share).toBe('abcdef');
        });

        it('large version (65535 = "ffff") parses correctly', () => {
            const parsed = parseVersionedEmailShare('ffffabcdef');

            expect(parsed.version).toBe(65535);
            expect(parsed.share).toBe('abcdef');
        });

        it('input shorter than 5 chars is treated as unversioned', () => {
            expect(parseVersionedEmailShare('abcd')).toEqual({ share: 'abcd', version: undefined });
            expect(parseVersionedEmailShare('abc')).toEqual({ share: 'abc', version: undefined });
            expect(parseVersionedEmailShare('')).toEqual({ share: '', version: undefined });
        });

        it('input that is exactly 4 chars is treated as unversioned (no share data after prefix)', () => {
            const parsed = parseVersionedEmailShare('0005');

            expect(parsed.version).toBeUndefined();
            expect(parsed.share).toBe('0005');
        });

        it('system never produces version 0 (formatVersionedEmailShare with version >= 1)', () => {
            // This documents the contract: version starts at 1
            const formatted = formatVersionedEmailShare('share', 1);

            expect(formatted.slice(0, 4)).toBe('0001');
        });
    });
});
