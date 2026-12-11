import {
    generateKeyPairSync,
    sign as nodeSign,
    verify as nodeVerify,
    webcrypto,
} from 'node:crypto';
import {
    calculateJwkThumbprint,
    createLocalJWKSet,
    decodeProtectedHeader,
    importJWK,
    jwtVerify,
    compactVerify,
    type JWK,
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

const b64urlBytes = (value: string) => Buffer.from(value, 'base64url');

/** An independent ES384 check: WebCrypto ECDSA P-384 / SHA-384 over the JWS signing input. */
const webCryptoVerifiesEs384 = async (token: string, jwk: JsonWebKey): Promise<boolean> => {
    const [header, payload, signature] = token.split('.');
    const key = await webcrypto.subtle.importKey(
        'jwk',
        { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
        { name: 'ECDSA', namedCurve: 'P-384' },
        false,
        ['verify']
    );
    return webcrypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-384' },
        key,
        b64urlBytes(signature!),
        Buffer.from(`${header}.${payload}`, 'ascii')
    );
};

const expectP384Jwk = (jwk: JWK) => {
    expect(jwk).toMatchObject({ kty: 'EC', crv: 'P-384', alg: 'ES384', use: 'sig' });
    expect(jwk).not.toHaveProperty('d');
    expect(b64urlBytes(jwk.x as string)).toHaveLength(48);
    expect(b64urlBytes(jwk.y as string)).toHaveLength(48);
};

describe('derToJoseSignature', () => {
    it('turns DER P-384 signatures into 96-byte R||S that WebCrypto verifies as ES384 (many random keys)', async () => {
        for (let i = 0; i < 40; i += 1) {
            const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-384' });
            const message = Buffer.from(`message-${i}`);
            const der = nodeSign('sha384', message, { key: privateKey, dsaEncoding: 'der' });
            const raw = derToJoseSignature(der);
            expect(raw).toHaveLength(96);
            expect(
                nodeVerify('sha384', message, { key: publicKey, dsaEncoding: 'ieee-p1363' }, raw)
            ).toBe(true);
            const key = await webcrypto.subtle.importKey(
                'jwk',
                publicKey.export({ format: 'jwk' }),
                { name: 'ECDSA', namedCurve: 'P-384' },
                false,
                ['verify']
            );
            await expect(
                webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-384' }, key, raw, message)
            ).resolves.toBe(true);
        }
    });

    it('left-pads short integers to 48 bytes and strips the DER sign byte', () => {
        const r = Buffer.alloc(47, 0x11);
        const s = Buffer.concat([Buffer.from([0x00]), Buffer.alloc(48, 0x99)]);
        const der = Buffer.concat([
            Buffer.from([0x30, 2 + r.length + 2 + s.length, 0x02, r.length]),
            r,
            Buffer.from([0x02, s.length]),
            s,
        ]);
        const raw = Buffer.from(derToJoseSignature(der));
        expect(raw).toHaveLength(96);
        expect(raw.subarray(0, 48)).toEqual(Buffer.concat([Buffer.from([0]), r]));
        expect(raw.subarray(48)).toEqual(Buffer.alloc(48, 0x99));
    });

    it('rejects malformed DER and integers wider than P-384', () => {
        expect(() => derToJoseSignature(Buffer.from([0x31, 0x00]))).toThrow(/Malformed/);
        expect(() => derToJoseSignature(Buffer.from([0x30, 0x05, 0x02, 0x01, 0x01]))).toThrow(
            /Malformed/
        );
        const wide = Buffer.alloc(49, 0x7f);
        const one = Buffer.from([0x01]);
        const der = Buffer.concat([
            Buffer.from([0x30, 2 + wide.length + 2 + one.length, 0x02, wide.length]),
            wide,
            Buffer.from([0x02, one.length]),
            one,
        ]);
        expect(() => derToJoseSignature(der)).toThrow(/Malformed/);
    });
});

describe('local signer (dev and tests only)', () => {
    it('signs ES384 with typ and an RFC 7638 thumbprint kid that the JWKS publishes', async () => {
        const signer = generateLocalSigner();
        const jwks = await signer.jwks();
        expect(jwks.keys).toHaveLength(1);
        const [jwk] = jwks.keys;
        expectP384Jwk(jwk!);
        expect(jwk!.kid).toBe(await calculateJwkThumbprint(jwk!));

        const token = await signer.signJwt({ iss: 'https://auth.test', sub: 'x' }, 'at+jwt');
        expect(decodeProtectedHeader(token)).toEqual({
            alg: 'ES384',
            typ: 'at+jwt',
            kid: jwk!.kid,
        });
        expect(b64urlBytes(token.split('.')[2]!)).toHaveLength(96);
        const { payload } = await jwtVerify(token, createLocalJWKSet(jwks), {
            algorithms: ['ES384'],
            typ: 'at+jwt',
        });
        expect(payload.sub).toBe('x');
        await expect(webCryptoVerifiesEs384(token, jwk as JsonWebKey)).resolves.toBe(true);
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
        expectP384Jwk((await a.jwks()).keys[0]!);
    });

    it('verifyWithSigner accepts only ES384 (an ES256 token from a P-256 key is refused)', async () => {
        const signer = generateLocalSigner();
        const p256 = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
        const header = Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'JWT' })).toString(
            'base64url'
        );
        const body = Buffer.from(JSON.stringify({ ok: true })).toString('base64url');
        const signature = nodeSign('sha256', Buffer.from(`${header}.${body}`), {
            key: p256,
            dsaEncoding: 'ieee-p1363',
        }).toString('base64url');
        await expect(
            verifyWithSigner(signer, `${header}.${body}.${signature}`, {})
        ).rejects.toThrow();
    });
});

describe('KMS signer', () => {
    it('signs through KMS (DIGEST, ECDSA_SHA_384) and publishes the KMS public key as a P-384 JWKS', async () => {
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
        expect(header).toMatchObject({ alg: 'ES384', typ: 'at+jwt', kid: jwks.keys[0]!.kid });
        expectP384Jwk(jwks.keys[0]!);
        expect(jwks.keys[0]!.x).toBe(kms.privateKey.export({ format: 'jwk' }).x);
        expect(b64urlBytes(token.split('.')[2]!)).toHaveLength(96);

        // Independent verifiers with only the public JWK accept it: jose and WebCrypto.
        const key = await importJWK(jwks.keys[0]!, 'ES384');
        await expect(compactVerify(token, key)).resolves.toBeTruthy();
        await expect(webCryptoVerifiesEs384(token, jwks.keys[0] as JsonWebKey)).resolves.toBe(true);

        // GetPublicKey is cached: one call, then Sign per token.
        await signer.signJwt({ n: 2 }, 'at+jwt');
        expect(kms.calls).toEqual(['GetPublicKey', 'Sign', 'Sign']);
    });

    it.each([
        [{ KeySpec: 'RSA_2048' }, /ECC_NIST_P384/],
        [{ KeySpec: 'ECC_NIST_P256' }, /ECC_NIST_P384/],
        [{ KeyUsage: 'ENCRYPT_DECRYPT' }, /SIGN_VERIFY/],
        [{ SigningAlgorithms: ['ECDSA_SHA_256'] }, /ECDSA_SHA_384/],
    ])('refuses a KMS key that is not P-384 sign/verify (%o)', async (override, message) => {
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
