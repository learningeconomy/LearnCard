/**
 * createFirebaseAuthProvider Unit Tests
 *
 * Tests the Firebase auth provider factory for:
 * - getIdToken delegation and error handling
 * - getCurrentUser mapping from getAuth().currentUser
 * - signOut delegation
 * - getProviderType
 */

import { describe, it, expect, vi } from 'vitest';

import {
    createFirebaseAuthProvider,
    RECOVERY_CONTACT_CLAIM_TIMEOUT_MS,
} from '../createFirebaseAuthProvider';
import { AuthSessionError } from '../../auth-coordinator/types';

import type { FirebaseAuthConfig } from '../createFirebaseAuthProvider';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const mockGetIdToken = vi.fn().mockResolvedValue('mock-id-token');

const createMockCurrentUser = (overrides?: Record<string, unknown>) => ({
    uid: 'user-1',
    email: 'test@example.com',
    phoneNumber: '+1234567890',
    displayName: null,
    photoURL: null,
    getIdToken: mockGetIdToken,
    ...overrides,
});

const createConfig = (overrides?: Partial<FirebaseAuthConfig>): FirebaseAuthConfig => ({
    getAuth: () => ({
        currentUser: createMockCurrentUser(),
    }),
    ...overrides,
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('createFirebaseAuthProvider', () => {
    describe('always returns a valid AuthProvider', () => {
        it('returns non-null provider', () => {
            const provider = createFirebaseAuthProvider(createConfig());

            expect(provider).not.toBeNull();
        });

        it('getProviderType returns firebase', () => {
            const provider = createFirebaseAuthProvider(createConfig());

            expect(provider.getProviderType()).toBe('firebase');
        });
    });

    describe('getIdToken()', () => {
        it('delegates to Firebase SDK currentUser.getIdToken', async () => {
            const provider = createFirebaseAuthProvider(createConfig());

            const token = await provider.getIdToken();

            expect(token).toBe('mock-id-token');
            expect(mockGetIdToken).toHaveBeenCalled();
        });

        it('throws AuthSessionError when Firebase has no currentUser', async () => {
            const provider = createFirebaseAuthProvider(
                createConfig({
                    getAuth: () => ({ currentUser: null }),
                })
            );

            await expect(provider.getIdToken()).rejects.toThrow(AuthSessionError);
            await expect(provider.getIdToken()).rejects.toThrow('No Firebase user');
        });
    });

    describe('getCurrentUser()', () => {
        it('returns AuthUser with correct fields', async () => {
            const provider = createFirebaseAuthProvider(createConfig());

            const user = await provider.getCurrentUser();

            expect(user).toEqual({
                id: 'user-1',
                email: 'test@example.com',
                phone: '+1234567890',
                displayName: undefined,
                photoUrl: undefined,
                providerType: 'firebase',
                createdAt: undefined,
            });
        });

        it('reads late Apple enrichment without recreating the provider', async () => {
            const auth = { currentUser: createMockCurrentUser({ displayName: null }) };
            const provider = createFirebaseAuthProvider(createConfig({ getAuth: () => auth }));
            expect((await provider.getCurrentUser())?.displayName).toBeUndefined();

            auth.currentUser = createMockCurrentUser({ displayName: 'Apple Name' });
            expect((await provider.getCurrentUser())?.displayName).toBe('Apple Name');
            await expect(provider.getIdToken()).resolves.toBe('mock-id-token');
        });

        it('returns null when Firebase SDK session is stale (no currentUser in SDK)', async () => {
            const provider = createFirebaseAuthProvider(
                createConfig({
                    getAuth: () => ({ currentUser: null }),
                })
            );

            const user = await provider.getCurrentUser();

            expect(user).toBeNull();
        });

        it('exposes a synthetic ClassLink placeholder email as no email', async () => {
            const provider = createFirebaseAuthProvider(
                createConfig({
                    getAuth: () => ({
                        currentUser: createMockCurrentUser({
                            email: 'user-1@users.classlink.invalid',
                        }),
                    }),
                })
            );

            const user = await provider.getCurrentUser();

            expect(user?.id).toBe('user-1');
            expect(user?.email).toBeUndefined();
        });

        it('reads the escrow-only recovery contact claim when there is no sign-in email', async () => {
            const getIdTokenResult = vi.fn().mockResolvedValue({
                claims: { recoveryContactEmail: ' Student@Example.EDU ' },
            });
            const provider = createFirebaseAuthProvider(
                createConfig({
                    getAuth: () => ({
                        currentUser: createMockCurrentUser({
                            email: 'user-1@users.classlink.invalid',
                            getIdTokenResult,
                        }),
                    }),
                })
            );

            const user = await provider.getCurrentUser();

            expect(user?.email).toBeUndefined();
            expect(user?.recoveryContactEmail).toBe('student@example.edu');
        });

        it('returns the user without the claim when the token read is slow', async () => {
            vi.useFakeTimers();
            try {
                const getIdTokenResult = vi.fn(() => new Promise(() => undefined));
                const provider = createFirebaseAuthProvider(
                    createConfig({
                        getAuth: () => ({
                            currentUser: createMockCurrentUser({ email: null, getIdTokenResult }),
                        }),
                    })
                );
                const pending = provider.getCurrentUser();
                await vi.advanceTimersByTimeAsync(RECOVERY_CONTACT_CLAIM_TIMEOUT_MS);
                const user = await pending;
                expect(user?.id).toBe('user-1');
                expect(user).not.toHaveProperty('recoveryContactEmail');
                expect(user?.recoveryClaimsUnread).toBe(true);
            } finally {
                vi.useRealTimers();
            }
        });

        it('reports a school contact that is now shared with another account', async () => {
            const getIdTokenResult = vi
                .fn()
                .mockResolvedValue({ claims: { recoveryContactShared: true } });
            const provider = createFirebaseAuthProvider(
                createConfig({
                    getAuth: () => ({
                        currentUser: createMockCurrentUser({ email: null, getIdTokenResult }),
                    }),
                })
            );
            const user = await provider.getCurrentUser();
            expect(user?.recoveryContactShared).toBe(true);
            expect(user).not.toHaveProperty('recoveryContactEmail');
        });

        it('does not let a hung read block a fresh read for the same user', async () => {
            vi.useFakeTimers();
            try {
                const getIdTokenResult = vi
                    .fn()
                    .mockImplementationOnce(() => new Promise(() => undefined))
                    .mockResolvedValue({
                        claims: { recoveryContactEmail: 'student@school.example' },
                    });
                const provider = createFirebaseAuthProvider(
                    createConfig({
                        getAuth: () => ({
                            currentUser: createMockCurrentUser({ email: null, getIdTokenResult }),
                        }),
                    })
                );
                const first = provider.getCurrentUser();
                await vi.advanceTimersByTimeAsync(RECOVERY_CONTACT_CLAIM_TIMEOUT_MS);
                expect(await first).not.toHaveProperty('recoveryContactEmail');
                expect((await provider.getCurrentUser())?.recoveryContactEmail).toBe(
                    'student@school.example'
                );
                expect(getIdTokenResult).toHaveBeenCalledTimes(2);
            } finally {
                vi.useRealTimers();
            }
        });

        it('ignores the contact claim when the account has a sign-in email', async () => {
            const getIdTokenResult = vi.fn().mockResolvedValue({
                claims: { recoveryContactEmail: 'other@example.edu' },
            });
            const provider = createFirebaseAuthProvider(
                createConfig({
                    getAuth: () => ({ currentUser: createMockCurrentUser({ getIdTokenResult }) }),
                })
            );

            const user = await provider.getCurrentUser();

            expect(user?.email).toBe('test@example.com');
            expect(user).not.toHaveProperty('recoveryContactEmail');
        });

        it('reads the shared-contact warning even when the account has a sign-in email', async () => {
            const getIdTokenResult = vi.fn().mockResolvedValue({
                claims: {
                    recoveryContactEmail: 'student@school.example',
                    recoveryContactShared: true,
                },
            });
            const provider = createFirebaseAuthProvider(
                createConfig({
                    getAuth: () => ({ currentUser: createMockCurrentUser({ getIdTokenResult }) }),
                })
            );

            const user = await provider.getCurrentUser();

            expect(user?.email).toBe('test@example.com');
            expect(user?.recoveryContactShared).toBe(true);
            expect(user).not.toHaveProperty('recoveryContactEmail');
        });

        it.each([
            ['a failed token read', vi.fn().mockRejectedValue(new Error('offline'))],
            [
                'a synthetic address',
                vi.fn().mockResolvedValue({
                    claims: { recoveryContactEmail: 'x@users.classlink.invalid' },
                }),
            ],
            [
                'a non-string claim',
                vi.fn().mockResolvedValue({ claims: { recoveryContactEmail: 42 } }),
            ],
        ])('treats %s as no contact', async (_label, getIdTokenResult) => {
            const provider = createFirebaseAuthProvider(
                createConfig({
                    getAuth: () => ({
                        currentUser: createMockCurrentUser({ email: null, getIdTokenResult }),
                    }),
                })
            );

            const user = await provider.getCurrentUser();

            expect(user?.id).toBe('user-1');
            expect(user).not.toHaveProperty('recoveryContactEmail');
        });

        it('omits email and phone when not present', async () => {
            const provider = createFirebaseAuthProvider(
                createConfig({
                    getAuth: () => ({
                        currentUser: createMockCurrentUser({
                            uid: 'user-1',
                            email: null,
                            phoneNumber: null,
                        }),
                    }),
                })
            );

            const user = await provider.getCurrentUser();

            expect(user).toEqual({
                id: 'user-1',
                email: undefined,
                phone: undefined,
                displayName: undefined,
                photoUrl: undefined,
                providerType: 'firebase',
                createdAt: undefined,
            });
        });

        it('maps displayName and photoUrl when present', async () => {
            const provider = createFirebaseAuthProvider(
                createConfig({
                    getAuth: () => ({
                        currentUser: createMockCurrentUser({
                            displayName: 'Test User',
                            photoURL: 'https://example.com/photo.jpg',
                        }),
                    }),
                })
            );

            const user = await provider.getCurrentUser();

            expect(user?.displayName).toBe('Test User');
            expect(user?.photoUrl).toBe('https://example.com/photo.jpg');
        });
    });

    describe('signOut()', () => {
        it('calls onSignOut when provided', async () => {
            const onSignOut = vi.fn().mockResolvedValue(undefined);

            const provider = createFirebaseAuthProvider(createConfig({ onSignOut }));

            await provider.signOut();

            expect(onSignOut).toHaveBeenCalledOnce();
        });

        it('does nothing when onSignOut is not provided', async () => {
            const provider = createFirebaseAuthProvider(createConfig({ onSignOut: undefined }));

            // Should not throw
            await expect(provider.signOut()).resolves.toBeUndefined();
        });
    });
});
