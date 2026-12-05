import { readFile } from 'node:fs/promises';

import { ObjectId } from 'mongodb';
import { generateLearnCard } from '@learncard/core';
import { getDidKitPlugin, type DIDKitPlugin } from '@learncard/didkit-plugin';
import {
    LEGACY_X25519_JWE_ALG,
    XWING_JWE_ALG,
    XWING_JWK_CRV,
    XWING_VM_TYPE,
    type DidDocument,
    type JWE,
} from '@learncard/types';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetLearnCard, mockUpdateOne } = vi.hoisted(() => ({
    mockGetLearnCard: vi.fn(),
    mockUpdateOne: vi.fn(),
}));

vi.mock('@helpers/learnCard.helpers', () => ({
    getLearnCard: mockGetLearnCard,
}));

vi.mock('@accesslayer/credential', () => ({
    Credentials: {
        updateOne: mockUpdateOne,
    },
}));

import {
    decryptObject,
    encryptObject,
    tryReencryptServerJwe,
} from '../src/helpers/encryption.helpers';
import { compareAndSwapCredentialJwe } from '../src/accesslayer/credential/update';

const wasmPromise = readFile(
    require.resolve('@learncard/didkit-plugin/dist/didkit/didkit_wasm_bg.wasm')
);

const DOMAIN = 'cloud.example.com';

describe('LearnCloud X-Wing encryption, recipient preservation, and CAS (N-B2, N-B3, N-NB4, B6, B7)', () => {
    let baseLearnCard: Awaited<ReturnType<typeof generateLearnCard<[DIDKitPlugin]>>>;
    let serverKeypair: ReturnType<
        Awaited<
            ReturnType<typeof generateLearnCard<[DIDKitPlugin]>>
        >['invoke']['generateEd25519KeyFromBytes']
    >;
    let serverDidKey: string;
    let userKeypair: typeof serverKeypair;
    let userDidKey: string;

    let currentDocs: Record<string, DidDocument>;
    let decryptSpy: ReturnType<typeof vi.fn>;
    let resolveSpy: ReturnType<typeof vi.fn>;

    beforeAll(async () => {
        const plugin = await getDidKitPlugin(await wasmPromise);

        baseLearnCard = await generateLearnCard<[DIDKitPlugin]>({ plugins: [plugin] });
        serverKeypair = baseLearnCard.invoke.generateEd25519KeyFromBytes(
            new Uint8Array(32).fill(7)
        );
        serverDidKey = baseLearnCard.invoke.keyToDid('key', serverKeypair);
        userKeypair = baseLearnCard.invoke.generateEd25519KeyFromBytes(new Uint8Array(32).fill(9));
        userDidKey = baseLearnCard.invoke.keyToDid('key', userKeypair);
    });

    beforeEach(() => {
        delete process.env.PQC_WRITE_XWING;
        delete process.env.PQC_LAZY_REENCRYPT_XWING;
        currentDocs = {};
        mockUpdateOne.mockReset();

        decryptSpy = vi.fn((jwe: JWE, jwks: unknown[]) =>
            baseLearnCard.invoke.decryptDagJwe(jwe, jwks as never)
        );
        resolveSpy = vi.fn(async (did: string) => {
            if (did in currentDocs) return currentDocs[did]!;

            return baseLearnCard.invoke.resolveDid(did);
        });

        mockGetLearnCard.mockResolvedValue({
            id: {
                did: () => serverDidKey,
                keypair: () => serverKeypair,
            },
            invoke: {
                createDagJwe: baseLearnCard.invoke.createDagJwe,
                createDagJweForKeys: baseLearnCard.invoke.createDagJweForKeys,
                decryptDagJwe: decryptSpy,
                deriveXWingKeyFromJwk: baseLearnCard.invoke.deriveXWingKeyFromJwk,
                resolveDid: resolveSpy,
            },
        });
    });

    afterEach(() => {
        delete process.env.PQC_WRITE_XWING;
        delete process.env.PQC_LAZY_REENCRYPT_XWING;
    });

    it('keeps Phase A writes on legacy X25519 and skips lazy re-encryption when flags are off (a)', async () => {
        const legacy = await encryptObject({ hello: 'world' }, DOMAIN);

        expect(legacy.recipients?.[0]?.header.alg).toBe(LEGACY_X25519_JWE_ALG);
        await expect(tryReencryptServerJwe(legacy, DOMAIN)).resolves.toBeUndefined();
        expect(decryptSpy).not.toHaveBeenCalled();
    });

    it('writes X-Wing when PQC_WRITE_XWING=true and upgrades legacy records with fresh CEK/IV then terminates (b, e)', async () => {
        const payload = { vc: 'credential-1', score: 100 };
        const legacy = await encryptObject(payload, DOMAIN);

        expect(legacy.recipients?.[0]?.header.alg).toBe(LEGACY_X25519_JWE_ALG);

        process.env.PQC_WRITE_XWING = 'true';
        const directXWing = await encryptObject(payload, DOMAIN);

        expect(directXWing.recipients?.[0]?.header.alg).toBe(XWING_JWE_ALG);
        await expect(decryptObject(directXWing)).resolves.toEqual(payload);

        process.env.PQC_LAZY_REENCRYPT_XWING = 'true';
        const reencrypted = await tryReencryptServerJwe(legacy, DOMAIN);

        expect(reencrypted).toBeDefined();
        expect(reencrypted!.recipients?.[0]?.header.alg).toBe(XWING_JWE_ALG);
        expect(reencrypted!.iv).not.toBe(legacy.iv);
        expect(reencrypted!.ciphertext).not.toBe(legacy.ciphertext);
        await expect(decryptObject(reencrypted!)).resolves.toEqual(payload);

        // Termination: second call on already-X-Wing JWE is a no-op with zero decrypts
        decryptSpy.mockClear();
        await expect(tryReencryptServerJwe(reencrypted!, DOMAIN)).resolves.toBeUndefined();
        expect(decryptSpy).not.toHaveBeenCalled();
    });

    it('short-circuits [server X-Wing, did:key X25519] before decrypting (N-NB4, B7)', async () => {
        process.env.PQC_WRITE_XWING = 'true';
        process.env.PQC_LAZY_REENCRYPT_XWING = 'true';

        const mixed = await encryptObject({ item: 'user-owned' }, DOMAIN, [userDidKey]);

        expect(mixed.recipients).toHaveLength(2);
        expect(mixed.recipients?.some(r => r.header.alg === XWING_JWE_ALG)).toBe(true);
        expect(mixed.recipients?.some(r => r.header.alg === LEGACY_X25519_JWE_ALG)).toBe(true);

        decryptSpy.mockClear();
        resolveSpy.mockClear();

        // Must return undefined WITHOUT calling decryptDagJwe or resolveDid
        await expect(tryReencryptServerJwe(mixed, DOMAIN)).resolves.toBeUndefined();
        expect(decryptSpy).not.toHaveBeenCalled();
        expect(resolveSpy).not.toHaveBeenCalled();
    });

    it('skips re-encryption without modifying anything when an original recipient VM is missing from its current DID doc (N-B3)', async () => {
        process.env.PQC_LAZY_REENCRYPT_XWING = 'true';

        const recipientDid = 'did:web:users.example:alice';
        const { d: _d, ...xwingPub } = baseLearnCard.invoke.deriveXWingKeyFromJwk(userKeypair);

        // Simulate a legacy JWE originally encrypted to server + alice's old key #mgr-1
        const legacyJwe: JWE = {
            protected: 'eyJlbmMiOiJYQzIwUCJ9',
            iv: 'old-iv',
            ciphertext: 'old-ct',
            tag: 'old-tag',
            recipients: [
                {
                    header: {
                        alg: LEGACY_X25519_JWE_ALG,
                        iv: 'iv1',
                        tag: 't1',
                        kid: `${serverDidKey}#z6LSserver`,
                    },
                    encrypted_key: 'ek1',
                },
                {
                    header: {
                        alg: LEGACY_X25519_JWE_ALG,
                        iv: 'iv2',
                        tag: 't2',
                        kid: `${recipientDid}#mgr-1`,
                    },
                    encrypted_key: 'ek2',
                },
            ],
        };

        // Current DID doc for alice is MISSING #mgr-1 (e.g. transient manager resolution failure)
        currentDocs[recipientDid] = {
            '@context': ['https://www.w3.org/ns/did/v1'],
            id: recipientDid,
            keyAgreement: [
                {
                    id: `${recipientDid}#xwing-owner`,
                    type: XWING_VM_TYPE,
                    controller: recipientDid,
                    publicKeyJwk: xwingPub,
                },
            ],
        };

        await expect(tryReencryptServerJwe(legacyJwe, DOMAIN)).resolves.toBeUndefined();
        expect(decryptSpy).not.toHaveBeenCalled();
    });

    it('skips re-encryption on transient DID resolution error or decrypt error (B6, N5)', async () => {
        process.env.PQC_LAZY_REENCRYPT_XWING = 'true';

        const legacy = await encryptObject({ ok: true }, DOMAIN, [userDidKey]);

        // Transient resolution failure leaves old record untouched
        resolveSpy.mockRejectedValueOnce(new Error('503 Service Unavailable'));
        await expect(tryReencryptServerJwe(legacy, DOMAIN)).resolves.toBeUndefined();

        // Server decrypt failure (e.g. wrong key / corrupted record) never re-encrypts
        const clientOnly = await baseLearnCard.invoke.createDagJwe({ private: true }, [userDidKey]);

        await expect(tryReencryptServerJwe(clientOnly, DOMAIN)).resolves.toBeUndefined();
    });

    it('uses conditional Mongo CAS filter on jwe.ciphertext for concurrent updates (c)', async () => {
        const id = new ObjectId().toHexString();
        const nextJwe = {
            protected: 'p',
            iv: 'new-iv',
            ciphertext: 'new-ct',
            tag: 't',
        };

        mockUpdateOne.mockResolvedValueOnce({ modifiedCount: 1 });
        await expect(compareAndSwapCredentialJwe(id, 'old-ct', nextJwe)).resolves.toBe(true);
        expect(mockUpdateOne).toHaveBeenCalledWith(
            { _id: new ObjectId(id), 'jwe.ciphertext': 'old-ct' },
            { $set: { jwe: nextJwe } }
        );

        // Concurrent writer won first -> modifiedCount: 0 -> returns false
        mockUpdateOne.mockResolvedValueOnce({ modifiedCount: 0 });
        await expect(compareAndSwapCredentialJwe(id, 'old-ct', nextJwe)).resolves.toBe(false);
    });
});
