// @vitest-environment jsdom
import React from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    switched: false,
    requireKey: vi.fn(async () => 'account-key'),
    getSigner: vi.fn(async (_key: string) => ({
        invoke: {
            getDidAuthVp: async ({ challenge }: { challenge?: string }) =>
                `account-proof-${challenge ?? 'initial'}`,
        },
    })),
}));

vi.mock('learn-card-base', () => ({
    useWallet: () => ({
        initWallet: async () => ({
            invoke: {
                deleteUserKey: () =>
                    Promise.reject(new Error('Profile did:web is not the key record owner')),
            },
        }),
    }),
}));
vi.mock('@ionic/react', () => ({ useIonAlert: vi.fn() }));
vi.mock('learn-card-base/helpers/privateKeyHelpers', () => ({
    requireCurrentUserPrivateKey: host.requireKey,
}));
vi.mock('learn-card-base/helpers/walletHelpers', () => ({ getSigningLearnCard: host.getSigner }));
vi.mock('learn-card-base/stores/NetworkStore', () => ({
    networkStore: {
        get: { apiEndpoint: () => 'https://local.test/trpc', tenantId: () => 'school' },
    },
}));
vi.mock('learn-card-base/stores/walletStore', () => ({
    switchedProfileStore: { get: { isSwitchedProfile: () => host.switched } },
}));

import { useDeleteServerAccount } from './firebase';

const deleteCurrentAccount = () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(useDeleteServerAccount, { wrapper });
    return result.current.mutateAsync({ authToken: 'session', providerType: 'firebase' });
};

afterEach(() => {
    cleanup();
    host.switched = false;
    vi.clearAllMocks();
    vi.unstubAllGlobals();
});

describe('account deletion from a network profile', () => {
    it('uses the account signer for challenge issuance and deletion on the tenant API', async () => {
        const requests: string[] = [];
        vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
            const path = new URL(input.toString()).pathname;
            requests.push(path);
            const headers = new Headers(init?.headers);
            expect(headers.get('X-Tenant-Id')).toBe('school');

            const requestingChallenge = path === '/trpc/utilities.getChallenges';
            expect(headers.get('Authorization')).toBe(
                requestingChallenge
                    ? 'Bearer account-proof-initial'
                    : 'Bearer account-proof-server-challenge'
            );
            if (!requestingChallenge) {
                expect(JSON.parse(String(init?.body))['0']).toMatchObject({
                    authToken: 'session',
                    providerType: 'firebase',
                });
            }
            const data = requestingChallenge ? ['server-challenge'] : { success: true };
            return Response.json([{ result: { data } }]);
        });

        await expect(deleteCurrentAccount()).resolves.toEqual({ success: true });
        expect(host.getSigner).toHaveBeenCalledWith('account-key');
        expect(requests).toEqual(['/trpc/utilities.getChallenges', '/trpc/keys.deleteUserKey']);
    });

    it('does not use the primary account key while acting as a switched profile', async () => {
        host.switched = true;
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);
        await expect(deleteCurrentAccount()).rejects.toThrow(/primary profile/);
        expect(host.requireKey).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
    });
});
