import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    cached: new Map<string, string>(),
    authorities: vi.fn(),
    managers: vi.fn(),
    listingAuthorities: vi.fn(),
    resolve: vi.fn(),
    get: vi.fn(),
    set: vi.fn(),
}));

vi.mock('@environment', () => ({ environment: { DOMAIN_NAME: 'example.test' } }));
vi.mock('libsodium-wrappers', () => ({
    default: {
        ready: Promise.resolve(),
        crypto_sign_ed25519_pk_to_curve25519: () => new Uint8Array(32),
    },
}));
vi.mock('@cache', () => ({ default: { get: mocks.get, set: mocks.set } }));
vi.mock('@accesslayer/readable-delivery', () => ({ getDeliveryDisclosures: async () => [] }));
vi.mock('@helpers/learnCard.helpers', () => ({
    getEmptyLearnCard: async () => ({ invoke: { resolveDid: mocks.resolve } }),
    getLearnCard: vi.fn(),
}));
vi.mock('@helpers/did.helpers', () => ({
    getDidWeb: () => 'did:web:example.test:users:alice',
    getAppDidWeb: () => 'did:web:example.test:app:test',
    getManagedDidWeb: vi.fn(),
}));
vi.mock('@helpers/slug.helpers', () => ({ isValidAppSlug: () => true }));
vi.mock('@accesslayer/profile/read', () => ({
    getProfileByProfileId: async () => ({ profileId: 'alice', did: 'did:key:zOwner' }),
}));
vi.mock('@accesslayer/signing-authority/relationships/read', () => ({
    getSigningAuthoritiesForUser: mocks.authorities,
    getSigningAuthoritiesForListing: mocks.listingAuthorities,
}));
vi.mock('@accesslayer/app-store-listing/read', () => ({
    readAppStoreListingBySlug: async () => ({}),
}));
vi.mock('@accesslayer/profile/relationships/read', () => ({
    getProfilesThatManageAProfile: mocks.managers,
}));
vi.mock('@accesslayer/profile-manager/relationships/read', () => ({
    getProfilesThatAdministrateAProfileManager: vi.fn(),
}));
vi.mock('@accesslayer/did-metadata/relationships/read', () => ({
    getDidMetadataForProfile: async () => [],
}));
vi.mock('@helpers/federation.helpers', () => ({
    getServerDidWebDID: () => 'did:web:example.test',
}));

import { app } from './dids';
import { getDidDocCacheKey } from './cache/did-docs';

const makeDoc = (did: string) => ({
    id: did,
    verificationMethod: [
        {
            id: `${did}#${did.split(':')[2]}`,
            controller: did,
            publicKeyJwk: {
                kty: 'OKP',
                crv: 'Ed25519',
                x: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
            },
        },
    ],
    authentication: [`${did}#${did.split(':')[2]}`],
    assertionMethod: [`${did}#${did.split(':')[2]}`],
    keyAgreement: [],
});

describe('profile DID document cache', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.cached.clear();
        mocks.get.mockImplementation(async (key: string) => mocks.cached.get(key));
        mocks.set.mockImplementation(async (key: string, value: string) => {
            mocks.cached.set(key, value);
            return 'OK';
        });
        mocks.resolve.mockImplementation(async (did: string) => makeDoc(did));
        mocks.authorities.mockResolvedValue([
            { relationship: { did: 'did:key:zAuthority', name: 'authority' } },
        ]);
        mocks.managers.mockResolvedValue([{ did: 'did:key:zManager' }]);
        mocks.listingAuthorities.mockResolvedValue([
            { relationship: { did: 'did:key:zPrimary', name: 'primary', isPrimary: true } },
            { relationship: { did: 'did:key:zAuthority', name: 'authority' } },
        ]);
    });

    it.each(['authorities', 'managers', 'authority resolution', 'manager resolution'])(
        'does not serve or cache incomplete documents on %s failure; recovers on retry',
        async stage => {
            if (stage === 'authorities')
                mocks.authorities.mockRejectedValueOnce(new Error('private dependency detail'));
            if (stage === 'managers')
                mocks.managers.mockRejectedValueOnce(new Error('private dependency detail'));
            if (stage === 'authority resolution' || stage === 'manager resolution') {
                const failedDid =
                    stage === 'authority resolution' ? 'did:key:zAuthority' : 'did:key:zManager';
                let failed = false;
                mocks.resolve.mockImplementation(async (did: string) => {
                    if (did === failedDid && !failed) {
                        failed = true;
                        throw new Error('private dependency detail');
                    }
                    return makeDoc(did);
                });
            }
            const first = await app.inject({ method: 'GET', url: '/users/alice/did.json' });
            expect(first.statusCode).toBe(503);
            expect(first.body).not.toContain('private dependency detail');
            expect(mocks.set).not.toHaveBeenCalled();
            const retry = await app.inject({ method: 'GET', url: '/users/alice/did.json' });
            expect(retry.statusCode).toBe(200);
            expect(
                retry.json().verificationMethod.map((method: { id: string }) => method.id)
            ).toEqual(
                expect.arrayContaining([
                    'did:web:example.test:users:alice#authority',
                    'did:web:example.test:users:alice#zManager',
                ])
            );
            expect(mocks.set).toHaveBeenCalledOnce();
            expect(mocks.set).toHaveBeenCalledWith(
                getDidDocCacheKey('alice'),
                expect.any(String),
                300
            );
        }
    );

    it('ignores legacy cache entries and reads the new key without refreshing TTL', async () => {
        mocks.cached.set(
            'did-doc:alice',
            JSON.stringify({ id: 'did:web:example.test:users:alice', verificationMethod: [] })
        );
        const response = await app.inject({ method: 'GET', url: '/users/alice/did.json' });
        expect(response.json().verificationMethod).not.toHaveLength(0);
        expect(mocks.get).toHaveBeenCalledWith(getDidDocCacheKey('alice'));
        expect(getDidDocCacheKey('alice')).not.toBe('did-doc:alice');
    });

    it('does not cache an app document when resolving an additional authority fails', async () => {
        let failed = false;
        mocks.resolve.mockImplementation(async (did: string) => {
            if (did === 'did:key:zAuthority' && !failed) {
                failed = true;
                throw new Error('private dependency detail');
            }
            return makeDoc(did);
        });
        mocks.cached.set('app-did-doc:test', JSON.stringify({ id: 'stale' }));
        const first = await app.inject({ method: 'GET', url: '/app/test/did.json' });
        expect(first.statusCode).toBe(503);
        expect(first.body).not.toContain('private dependency detail');
        expect(mocks.set).not.toHaveBeenCalled();
        const retry = await app.inject({ method: 'GET', url: '/app/test/did.json' });
        expect(retry.statusCode).toBe(200);
        expect(
            retry.json().verificationMethod.map((method: { id: string }) => method.id)
        ).toContain('did:web:example.test:app:test#authority');
        expect(mocks.get).toHaveBeenCalledWith('app-did-doc-v2:test');
        expect(mocks.set).toHaveBeenCalledWith('app-did-doc-v2:test', expect.any(String), 300);
    });
});
