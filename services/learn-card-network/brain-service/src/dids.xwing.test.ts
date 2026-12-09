import { readFile } from 'node:fs/promises';

import { generateLearnCard } from '@learncard/core';
import { getDidKitPlugin, type DIDKitPlugin } from '@learncard/didkit-plugin';
import {
    LEGACY_X25519_JWE_ALG,
    XWING_JWE_ALG,
    XWING_JWK_CRV,
    XWING_VM_TYPE,
    type DidDocument,
    type JWK,
} from '@learncard/types';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { cacheDelete } = vi.hoisted(() => ({
    cacheDelete: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@cache', () => ({
    default: {
        get: vi.fn(),
        set: vi.fn(),
        delete: cacheDelete,
    },
}));

import {
    deleteDidDocForProfile,
    getDidDocCacheKey,
    getManagerDidDocCacheKey,
} from './cache/did-docs';
import { applyProfileXWingKeyAgreements } from './dids';

const wasmPromise = readFile(
    require.resolve('@learncard/didkit-plugin/dist/didkit/didkit_wasm_bg.wasm')
);

const makeXWingKa = (did: string, fragment: string, xwingPub: JWK) => ({
    id: `${did}#${fragment}`,
    type: XWING_VM_TYPE,
    controller: did,
    publicKeyJwk: { kty: 'OKP', crv: XWING_JWK_CRV, x: xwingPub.x },
});

const makeX25519Ka = (did: string, fragment: string, x25519Pub: JWK) => ({
    id: `${did}#${fragment}`,
    type: 'JsonWebKey2020',
    controller: did,
    publicKeyJwk: { kty: 'OKP', crv: 'X25519', x: x25519Pub.x },
});

describe('brain-service profile X-Wing keyAgreement policy (N-B1, N-NB7)', () => {
    afterEach(() => {
        delete process.env.PQC_PUBLISH_XWING_KEYS;
        cacheDelete.mockClear();
    });

    it('withholds ALL X-Wing VMs on a managed profile when the owner lacks X-Wing, keeping the owner able to decrypt (N-B1)', async () => {
        const plugin = await getDidKitPlugin(await wasmPromise);
        const lc = await generateLearnCard<[DIDKitPlugin]>({ plugins: [plugin] });

        const ownerEd = lc.invoke.generateEd25519KeyFromBytes(new Uint8Array(32).fill(1));
        const managerEd = lc.invoke.generateEd25519KeyFromBytes(new Uint8Array(32).fill(2));
        const ownerDidKey = lc.invoke.keyToDid('key', ownerEd);
        const managerDidKey = lc.invoke.keyToDid('key', managerEd);
        const ownerKeyDoc = await lc.invoke.resolveDid(ownerDidKey);
        const managerKeyDoc = await lc.invoke.resolveDid(managerDidKey);
        const managerXWing = lc.invoke.deriveXWingKeyFromJwk(managerEd);

        const profileDid = 'did:web:network.example:users:child';
        const ownerKa = ownerKeyDoc.keyAgreement![0]!;
        const managerKa = managerKeyDoc.keyAgreement![0]!;

        const resultingKeyAgreement = applyProfileXWingKeyAgreements({
            keyAgreement: [ownerKa, managerKa],
            ownerHasXWing: false,
            hasSigningAuthorities: false,
            allManagersHaveXWing: true,
            managerXWingKeys: [makeXWingKa(profileDid, 'xwing-manager-1', managerXWing)],
            publishXWingKeys: true,
        });

        // Must strip all X-Wing entries so managers cannot cut out the child owner!
        expect(
            resultingKeyAgreement?.some(
                ka => typeof ka === 'object' && ka.publicKeyJwk?.crv === XWING_JWK_CRV
            )
        ).toBe(false);

        // Encrypting to the served document MUST remain decryptable by the owner (via X25519).
        const jwe = await lc.invoke.createDagJwe({ secret: 'for-child' }, [
            ownerDidKey,
            managerDidKey,
        ]);

        expect(jwe.recipients?.every(r => r.header.alg === LEGACY_X25519_JWE_ALG)).toBe(true);
        await expect(lc.invoke.decryptDagJwe(jwe, [ownerEd])).resolves.toEqual({
            secret: 'for-child',
        });
        await expect(lc.invoke.decryptDagJwe(jwe, [managerEd])).resolves.toEqual({
            secret: 'for-child',
        });
    });

    it('publishes owner + manager X-Wing VMs only when flag is on, owner and all managers have X-Wing, and no signing authorities exist (N-B1)', async () => {
        const plugin = await getDidKitPlugin(await wasmPromise);
        const lc = await generateLearnCard<[DIDKitPlugin]>({ plugins: [plugin] });

        const ownerEd = lc.invoke.generateEd25519KeyFromBytes(new Uint8Array(32).fill(3));
        const managerEd = lc.invoke.generateEd25519KeyFromBytes(new Uint8Array(32).fill(4));
        const { d: _od, ...ownerXWingPub } = lc.invoke.deriveXWingKeyFromJwk(ownerEd);
        const { d: _md, ...managerXWingPub } = lc.invoke.deriveXWingKeyFromJwk(managerEd);

        const profileDid = 'did:web:network.example:users:managed';
        const baseKa: NonNullable<DidDocument['keyAgreement']> = [
            makeX25519Ka(profileDid, 'owner-x25519', {
                kty: 'OKP',
                crv: 'X25519',
                x: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
            }),
            makeXWingKa(profileDid, 'xwing-owner', ownerXWingPub),
        ];
        const managerXWingKeys = [makeXWingKa(profileDid, 'xwing-manager-1', managerXWingPub)];

        // All parties ready + flag ON -> publishes BOTH owner and manager X-Wing VMs
        const published = applyProfileXWingKeyAgreements({
            keyAgreement: baseKa,
            ownerHasXWing: true,
            hasSigningAuthorities: false,
            allManagersHaveXWing: true,
            managerXWingKeys,
            publishXWingKeys: true,
        });

        const publishedXWing = (published ?? []).filter(
            ka => typeof ka === 'object' && ka.publicKeyJwk?.crv === XWING_JWK_CRV
        );

        expect(publishedXWing).toHaveLength(2);

        // Encrypting directly to the published X-Wing keys decrypts for BOTH owner and manager
        const jwe = await lc.invoke.createDagJweForKeys(
            { credential: 'managed-data' },
            publishedXWing.map(ka => ({
                jwk: (ka as { publicKeyJwk: JWK }).publicKeyJwk,
                kid: (ka as { id: string }).id,
            })),
            [],
            true
        );

        expect(jwe.recipients?.every(r => r.header.alg === XWING_JWE_ALG)).toBe(true);
        await expect(lc.invoke.decryptDagJwe(jwe, [ownerEd])).resolves.toEqual({
            credential: 'managed-data',
        });
        await expect(lc.invoke.decryptDagJwe(jwe, [managerEd])).resolves.toEqual({
            credential: 'managed-data',
        });

        // Presence of ANY did:key signing authority -> strips ALL X-Wing VMs
        const withSa = applyProfileXWingKeyAgreements({
            keyAgreement: baseKa,
            ownerHasXWing: true,
            hasSigningAuthorities: true,
            allManagersHaveXWing: true,
            managerXWingKeys,
            publishXWingKeys: true,
        });

        expect(
            (withSa ?? []).some(
                ka => typeof ka === 'object' && ka.publicKeyJwk?.crv === XWING_JWK_CRV
            )
        ).toBe(false);

        // Publish flag OFF -> strips ALL X-Wing VMs
        const flagOff = applyProfileXWingKeyAgreements({
            keyAgreement: baseKa,
            ownerHasXWing: true,
            hasSigningAuthorities: false,
            allManagersHaveXWing: true,
            managerXWingKeys,
            publishXWingKeys: false,
        });

        expect(
            (flagOff ?? []).some(
                ka => typeof ka === 'object' && ka.publicKeyJwk?.crv === XWING_JWK_CRV
            )
        ).toBe(false);
    });

    it('partitions profile and manager DID-doc cache keys by PQC_PUBLISH_XWING_KEYS for immediate rollback (N-NB7)', async () => {
        delete process.env.PQC_PUBLISH_XWING_KEYS;
        expect(getDidDocCacheKey('alice')).toBe('did-doc:alice');
        expect(getManagerDidDocCacheKey('mgr-1')).toBe('manager-did-doc:mgr-1');

        process.env.PQC_PUBLISH_XWING_KEYS = 'true';
        expect(getDidDocCacheKey('alice')).toBe('did-doc:alice:xwing');
        expect(getManagerDidDocCacheKey('mgr-1')).toBe('manager-did-doc:mgr-1:xwing');

        await deleteDidDocForProfile('alice');
        expect(cacheDelete).toHaveBeenCalledWith(['did-doc:alice', 'did-doc:alice:xwing']);
    });
});
