import { generateKeyPairSync, sign as nodeSign } from 'node:crypto';
import {
    calculateJwkThumbprint,
    createLocalJWKSet,
    decodeProtectedHeader,
    importJWK,
    jwtVerify,
    compactVerify,
} from 'jose';
import { describe, expect, it } from 'vitest';

import {
    assertSignerAllowed,
    createKmsSigner,
    derToJoseSignature,
    generateLocalSigner,
    localSignerFromSecret,
    verifyWithSigner,
} from './signer';
import { createFakeKms } from './kms-fake.fixture';

describe('derToJoseSignature', () => {
    it('turns DER ECDSA signatures into 64-byte R||S that verify (many random keys)', async () => {
        for (let i = 0; i < 40; i += 1) {
            const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
            const message = Buffer.from(`message-${i}`);
            const der = nodeSign('sha256', message, { key: privateKey, dsaEncoding: 'der' });
            const raw = derToJoseSignature(der);
            expect(raw).toHaveLength(64);
            const expected = nodeSign('sha256', message, {
                key: privateKey,
                dsaEncoding: 'ieee-p1363',
            });
            // Different nonces, so compare by verifying instead.
            const { verify } = await import('node:crypto');
            expect(
                verify('sha256', message, { key: publicKey, dsaEncoding: 'ieee-p1363' }, raw)
            ).toBe(true);
            expect(expected).toHaveLength(64);
        }
    });

    it('pads short integers and strips the sign byte', () => {
        const r = Buffer.alloc(31, 0x11);
        const s = Buffer.concat([Buffer.from([0x00]), Buffer.alloc(32, 0x99)]);
        const der = Buffer.concat([
            Buffer.from([0x30, 2 + r.length + 2 + s.length, 0x02, r.length]),
            r,
            Buffer.from([0x02, s.length]),
            s,
        ]);
        const raw = Buffer.from(derToJoseSignature(der));
        expect(raw.subarray(0, 32)).toEqual(Buffer.concat([Buffer.from([0]), r]));
        expect(raw.subarray(32)).toEqual(Buffer.alloc(32, 0x99));
    });

    it('rejects malformed DER', () => {
        expect(() => derToJoseSignature(Buffer.from([0x31, 0x00]))).toThrow(/Malformed/);
        expect(() => derToJoseSignature(Buffer.from([0x30, 0x05, 0x02, 0x01, 0x01]))).toThrow(
            /Malformed/
        );
    });
});

describe('local signer (dev and tests only)', () => {
    it('signs ES256 with typ and an RFC 7638 thumbprint kid that the JWKS publishes', async () => {
        const signer = generateLocalSigner();
        const jwks = await signer.jwks();
        expect(jwks.keys).toHaveLength(1);
        const [jwk] = jwks.keys;
        expect(jwk).toMatchObject({ kty: 'EC', crv: 'P-256', alg: 'ES256', use: 'sig' });
        expect(jwk).not.toHaveProperty('d');
        expect(jwk!.kid).toBe(await calculateJwkThumbprint(jwk!));

        const token = await signer.signJwt({ iss: 'https://auth.test', sub: 'x' }, 'at+jwt');
        expect(decodeProtectedHeader(token)).toEqual({
            alg: 'ES256',
            typ: 'at+jwt',
            kid: jwk!.kid,
        });
        const { payload } = await jwtVerify(token, createLocalJWKSet(jwks), {
            algorithms: ['ES256'],
            typ: 'at+jwt',
        });
        expect(payload.sub).toBe('x');
    });

    it('derives the same key from the same dev secret (two local processes agree)', async () => {
        const a = localSignerFromSecret('dev-secret');
        const b = localSignerFromSecret('dev-secret');
        const c = localSignerFromSecret('other-secret');
        expect((await a.jwks()).keys[0]!.kid).toBe((await b.jwks()).keys[0]!.kid);
        expect((await a.jwks()).keys[0]!.kid).not.toBe((await c.jwks()).keys[0]!.kid);
        const token = await a.signJwt({ ok: true }, 'JWT');
        await expect(verifyWithSigner(b, token, {})).resolves.toMatchObject({ ok: true });
        await expect(verifyWithSigner(c, token, {})).rejects.toThrow();
    });
});

describe('KMS signer', () => {
    it('signs through KMS (DIGEST, ECDSA_SHA_256) and publishes the KMS public key as JWKS', async () => {
        const kms = createFakeKms();
        const signer = createKmsSigner({
            keyId: 'alias/hcp-oauth-test',
            client: kms.client,
            commands: kms.commands,
        });
        expect(signer.kind).toBe('kms');
        const token = await signer.signJwt({ iss: 'https://auth.test', n: 1 }, 'at+jwt');
        const jwks = await signer.jwks();
        const header = decodeProtectedHeader(token);
        expect(header).toMatchObject({ alg: 'ES256', typ: 'at+jwt', kid: jwks.keys[0]!.kid });

        // An independent verifier with only the public JWK accepts it.
        const key = await importJWK(jwks.keys[0]!, 'ES256');
        await expect(compactVerify(token, key)).resolves.toBeTruthy();

        // GetPublicKey is cached: one call, then Sign per token.
        await signer.signJwt({ n: 2 }, 'at+jwt');
        expect(kms.calls).toEqual(['GetPublicKey', 'Sign', 'Sign']);
    });

    it.each([
        [{ KeySpec: 'RSA_2048' }, /ECC_NIST_P256/],
        [{ KeyUsage: 'ENCRYPT_DECRYPT' }, /SIGN_VERIFY/],
        [{ SigningAlgorithms: ['ECDSA_SHA_384'] }, /ECDSA_SHA_256/],
    ])('refuses a KMS key that is not P-256 sign/verify (%o)', async (override, message) => {
        const kms = createFakeKms(override);
        const signer = createKmsSigner({ keyId: 'k', client: kms.client, commands: kms.commands });
        await expect(signer.signJwt({}, 'JWT')).rejects.toThrow(message);
    });
});

describe('assertSignerAllowed: production never falls back to a local key', () => {
    const local = generateLocalSigner();
    const kms = { kind: 'kms' as const, signJwt: async () => '', jwks: async () => ({ keys: [] }) };

    it('refuses a local signer when NODE_ENV is production', () => {
        expect(() =>
            assertSignerAllowed(local, { nodeEnv: 'production', productionTenants: false })
        ).toThrow(/not allowed when NODE_ENV is production/);
    });

    it('refuses a local signer when a public tenant is configured', () => {
        expect(() =>
            assertSignerAllowed(local, { nodeEnv: 'development', productionTenants: true })
        ).toThrow(/HCP_OAUTH_KMS_KEY_ID/);
    });

    it('allows KMS anywhere and a local key only for local dev', () => {
        expect(() =>
            assertSignerAllowed(kms, { nodeEnv: 'production', productionTenants: true })
        ).not.toThrow();
        expect(() =>
            assertSignerAllowed(local, { nodeEnv: 'test', productionTenants: false })
        ).not.toThrow();
    });
});
