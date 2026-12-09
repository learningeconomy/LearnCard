import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { generateLearnCard } from '@learncard/core';
import {
    JWEValidator,
    LEGACY_X25519_JWE_ALG,
    XWING_JWE_ALG,
    XWING_JWK_CRV,
} from '@learncard/types';
import { describe, expect, it } from 'vitest';

import { getDidKitPlugin } from '../src/plugin';
import type { DIDKitPlugin } from '../src/types';

const wasm = readFile(new URL('../src/didkit/pkg/didkit_wasm_bg.wasm', import.meta.url));

const getLearnCard = async () => {
    const plugin = await getDidKitPlugin(await wasm);

    return generateLearnCard<[DIDKitPlugin]>({ plugins: [plugin] });
};

describe('DIDKit WASM X-Wing JWE (B1, B4, B5, B6, N3, N5, N10, N11)', () => {
    it('derives deterministic X-Wing JWKs matching the pinned Rust<->TS interop vector (N3)', async () => {
        const lc = await getLearnCard();
        const seed = new Uint8Array(32).fill(0x42);

        const fromBytes = lc.invoke.deriveXWingKeyFromBytes(seed);
        const edJwk = lc.invoke.generateEd25519KeyFromBytes(seed);
        const fromJwk = lc.invoke.deriveXWingKeyFromJwk(edJwk);

        expect(fromBytes).toEqual(fromJwk);
        expect(fromBytes.kty).toBe('OKP');
        expect(fromBytes.crv).toBe(XWING_JWK_CRV);

        const xwingSeedHex = Buffer.from(fromBytes.d!, 'base64url').toString('hex');
        const pkBytes = Buffer.from(fromBytes.x, 'base64url');
        const pkSha256Hex = createHash('sha256').update(pkBytes).digest('hex');

        expect(pkBytes.length).toBe(1216);
        expect(xwingSeedHex).toBe(
            'e467df3efeddeb03deb82d915a408134b9e4bfbe653cf5e3bd04be0c9bd6def7'
        );
        expect(pkSha256Hex).toBe(
            '185e1b24bc12e9f7cce813879df2d2b4af9765b89ab1713ae5396401ae873dfe'
        );
    });

    it('encrypts to explicit X-Wing JWKs with compact thumbprint kids and compat epk (B1, B4)', async () => {
        const lc = await getLearnCard();
        const seed = new Uint8Array(32).fill(0x11);
        const edJwk = lc.invoke.generateEd25519KeyFromBytes(seed);
        const xwingJwk = lc.invoke.deriveXWingKeyFromJwk(edJwk);
        const { d: _priv, ...xwingPublicJwk } = xwingJwk;

        const payload = { secret: 'post-quantum-value', count: 42 };
        const jwe = await lc.invoke.createDagJweForKeys(payload, [{ jwk: xwingPublicJwk }]);

        expect(JWEValidator.parse(jwe)).toEqual(jwe);
        expect(jwe.recipients).toHaveLength(1);

        const header = jwe.recipients![0]!.header;

        expect(header.alg).toBe(XWING_JWE_ALG);
        expect(header.kid).toMatch(
            /^urn:ietf:params:oauth:jwk-thumbprint:sha-256:[A-Za-z0-9_-]{43}$/
        );
        expect(header.kid!.length).toBeLessThan(100);
        expect(header.kid!.startsWith('did:jwk:')).toBe(false);

        // B1 compatibility epk equals the 32-byte X25519 ct_X tail of the 1,120-byte X-Wing ek.
        const ekBytes = Buffer.from(header.ek!, 'base64url');
        const epkBytes = Buffer.from(header.epk!.x!, 'base64url');

        expect(ekBytes.length).toBe(1120);
        expect(epkBytes.length).toBe(32);
        expect(epkBytes.equals(ekBytes.subarray(1088, 1120))).toBe(true);

        // Decrypts cleanly with BOTH the original Ed25519 wallet JWK and the explicit X-Wing JWK.
        await expect(lc.invoke.decryptDagJwe(jwe, [edJwk])).resolves.toEqual(payload);
        await expect(lc.invoke.decryptDagJwe(jwe, [xwingJwk])).resolves.toEqual(payload);
    });

    it('keeps did:key recipients on legacy X25519 explicitly (B4, N10)', async () => {
        const lc = await getLearnCard();
        const edJwk = lc.invoke.generateEd25519KeyFromBytes(new Uint8Array(32).fill(0x22));
        const didKey = lc.invoke.keyToDid('key', edJwk);

        const jwe = await lc.invoke.createDagJwe({ hello: 'did-key' }, [didKey]);

        expect(jwe.recipients).toHaveLength(1);
        expect(jwe.recipients![0]!.header.alg).toBe(LEGACY_X25519_JWE_ALG);
        expect(jwe.recipients![0]!.header.ek).toBeUndefined();
        await expect(lc.invoke.decryptDagJwe(jwe, [edJwk])).resolves.toEqual({ hello: 'did-key' });
    });

    it('produces distinct fresh ek per recipient within and across JWEs (N11)', async () => {
        const lc = await getLearnCard();
        const pk1 = (() => {
            const { d: _d, ...pub } = lc.invoke.deriveXWingKeyFromBytes(new Uint8Array(32).fill(1));
            return pub;
        })();
        const pk2 = (() => {
            const { d: _d, ...pub } = lc.invoke.deriveXWingKeyFromBytes(new Uint8Array(32).fill(2));
            return pub;
        })();

        const jweA = await lc.invoke.createDagJweForKeys({ msg: 'a' }, [
            { jwk: pk1, kid: 'did:web:a#xwing-1' },
            { jwk: pk2, kid: 'did:web:b#xwing-1' },
        ]);
        const jweB = await lc.invoke.createDagJweForKeys({ msg: 'a' }, [
            { jwk: pk1, kid: 'did:web:a#xwing-1' },
            { jwk: pk2, kid: 'did:web:b#xwing-1' },
        ]);

        const eks = [
            jweA.recipients![0]!.header.ek,
            jweA.recipients![1]!.header.ek,
            jweB.recipients![0]!.header.ek,
            jweB.recipients![1]!.header.ek,
        ];

        expect(new Set(eks).size).toBe(4);
        expect(jweA.iv).not.toBe(jweB.iv);
    });

    it('throws typed errors on WASM decrypt failures instead of returning empty string (B5, N5)', async () => {
        const lc = await getLearnCard();
        const alice = lc.invoke.generateEd25519KeyFromBytes(new Uint8Array(32).fill(0x33));
        const bob = lc.invoke.generateEd25519KeyFromBytes(new Uint8Array(32).fill(0x44));
        const { d: _d, ...aliceXWingPub } = lc.invoke.deriveXWingKeyFromJwk(alice);

        const jwe = await lc.invoke.createDagJweForKeys({ data: 'secret' }, [
            { jwk: aliceXWingPub },
        ]);

        // Wrong key -> JWE_NO_MATCHING_RECIPIENT
        await expect(lc.invoke.decryptDagJwe(jwe, [bob])).rejects.toThrow(
            /JWE_NO_MATCHING_RECIPIENT/
        );

        // Valid CEK unwrap + tampered content ciphertext -> JWE_CONTENT_AUTH_FAILED (hard error)
        const tamperedCiphertext = {
            ...jwe,
            ciphertext: `${jwe.ciphertext.slice(0, -1)}${jwe.ciphertext.endsWith('A') ? 'B' : 'A'}`,
        };
        await expect(lc.invoke.decryptDagJwe(tamperedCiphertext, [alice])).rejects.toThrow(
            /JWE_CONTENT_AUTH_FAILED/
        );

        // Algorithm downgrade attempt (changing alg from LC-XWING-XC20PKW to ECDH-ES+XC20PKW) -> fails
        const downgraded = {
            ...jwe,
            recipients: jwe.recipients!.map(r => ({
                ...r,
                header: { ...r.header, alg: LEGACY_X25519_JWE_ALG },
            })),
        };
        await expect(lc.invoke.decryptDagJwe(downgraded, [alice])).rejects.toThrow();

        // Malformed JWE base64 fields -> JWE_MALFORMED
        await expect(
            lc.invoke.decryptDagJwe({ ...jwe, iv: '!!!not-base64!!!' }, [alice])
        ).rejects.toThrow(/JWE_MALFORMED/);
        // Non-JWE shape -> throws (never returns "")
        await expect(lc.invoke.decryptJwe('not-json' as never, [alice])).rejects.toThrow();
    });

    it('fails createDagJweExact when any recipient DID cannot be resolved (B6)', async () => {
        const lc = await getLearnCard();
        const alice = lc.invoke.generateEd25519KeyFromBytes(new Uint8Array(32).fill(0x55));
        const aliceDid = lc.invoke.keyToDid('key', alice);

        await expect(
            lc.invoke.createDagJweExact({ secret: true }, [aliceDid, 'did:unknown:unresolvable'])
        ).rejects.toThrow();
    });
});
