import {
    createPublicKey,
    generateKeyPairSync,
    sign as nodeSign,
    verify as nodeVerify,
    webcrypto,
    type KeyObject,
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
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    assertSignerAllowed,
    createKmsSigner,
    derToJoseSignature,
    generateLocalSigner,
    KMS_KEY_FORCED_REFRESH_MIN_MS,
    KMS_KEY_REFRESH_INTERVAL_MS,
    JWKS_CACHE_MAX_AGE_SECONDS,
    KMS_NEXT_KEY_SWITCH_DELAY_MS,
    kmsSigningWindowMs,
    localSignerFromSecret,
    verifyWithSigner,
} from './signer';
import { createFakeKms } from './kms-fake.fixture';
import { createHcpOAuthApp } from './app';
import { HCP_JWK_CRV } from '../v1/service/jws-profile';
import { makeHarness } from '../v1/service/test-harness';
import { DEFAULT_ACCESS_TOKEN_TTL_SECONDS } from './tokens';
import {
    CONSENT_ASSERTION_TTL_SECONDS,
    hcpMaxTokenLifetimeSeconds,
    OAUTH_REQUEST_TTL_SECONDS,
} from '../v1/service/oauth-consent';

/** What production uses: the default HCP token lifetimes. */
const MAX_LIFETIME_S = hcpMaxTokenLifetimeSeconds();

const kidOf = (privateKey: KeyObject) => {
    const { x, y } = createPublicKey(privateKey).export({ format: 'jwk' });
    return calculateJwkThumbprint({ kty: 'EC', crv: HCP_JWK_CRV, x: x!, y: y! });
};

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
            maxTokenLifetimeSeconds: MAX_LIFETIME_S,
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
        const signer = createKmsSigner({
            keyId: 'k',
            client: kms.client,
            commands: kms.commands,
            maxTokenLifetimeSeconds: MAX_LIFETIME_S,
        });
        await expect(signer.signJwt({}, 'JWT')).rejects.toThrow(message);
    });
});

describe('KMS signer: alias repointed under a warm instance', () => {
    const START = Date.parse('2026-12-04T20:00:00Z');
    const warmSigner = (kms: ReturnType<typeof createFakeKms>, clock: { now: number }) =>
        createKmsSigner({
            keyId: 'alias/hcp-oauth-test',
            client: kms.client,
            commands: kms.commands,
            maxTokenLifetimeSeconds: MAX_LIFETIME_S,
            now: () => clock.now,
        });

    it('publishes the new key first, switches after the delay, and keeps the old key through retirement', async () => {
        const kms = createFakeKms();
        const clock = { now: START };
        const signer = warmSigner(kms, clock);
        const oldKey = kms.privateKey;
        const oldArn = kms.keyArn;
        const oldKid = await kidOf(oldKey);
        const kidsOf = async () => (await signer.jwks()).keys.map(key => key.kid);

        const before = await signer.signJwt({ n: 'before' }, 'at+jwt');

        // Repoint the alias. Until its next lookup the instance signs with the key it
        // resolved, so the token's kid and public key agree with the signature.
        const newArn = kms.repointAlias();
        const newKey = kms.privateKey;
        const newKid = await kidOf(newKey);
        clock.now += 60_000;
        const during = await signer.signJwt({ n: 'during' }, 'at+jwt');
        expect(decodeProtectedHeader(during).kid).toBe(oldKid);
        await expect(compactVerify(during, createPublicKey(oldKey))).resolves.toBeTruthy();
        await expect(verifyWithSigner(signer, during, {})).resolves.toMatchObject({ n: 'during' });

        // The next lookup sees the move: the new key is published but does not sign yet.
        const discoveredAt = START + KMS_KEY_REFRESH_INTERVAL_MS;
        clock.now = discoveredAt;
        const advertised = await signer.signJwt({ n: 'advertised' }, 'at+jwt');
        expect(decodeProtectedHeader(advertised).kid).toBe(oldKid);
        expect(await kidsOf()).toEqual([oldKid, newKid]);
        clock.now = discoveredAt + KMS_NEXT_KEY_SWITCH_DELAY_MS - 1;
        const lastOld = await signer.signJwt({ n: 'lastOld' }, 'at+jwt');
        expect(decodeProtectedHeader(lastOld).kid).toBe(oldKid);
        expect(kms.signKeyIds.every(id => id === oldArn)).toBe(true); // key ARN, never the alias

        // After the switch delay it signs with the new key.
        const switchedAt = discoveredAt + KMS_NEXT_KEY_SWITCH_DELAY_MS;
        clock.now = switchedAt;
        const after = await signer.signJwt({ n: 'after' }, 'at+jwt');
        expect(decodeProtectedHeader(after).kid).toBe(newKid);
        expect(kms.signKeyIds.at(-1)).toBe(newArn);
        await expect(compactVerify(after, createPublicKey(newKey))).resolves.toBeTruthy();

        // Old and new keys are both published and accepted through the retirement window.
        const published = await signer.jwks();
        expect(published.keys.map(key => key.kid)).toEqual([newKid, oldKid]);
        for (const [token, n] of [
            [during, 'during'],
            [advertised, 'advertised'],
            [lastOld, 'lastOld'],
            [after, 'after'],
        ] as const) {
            await expect(verifyWithSigner(signer, token, {})).resolves.toMatchObject({ n });
            const { payload } = await jwtVerify(token, createLocalJWKSet(published));
            expect(payload.n).toBe(n);
        }

        clock.now = switchedAt + kmsSigningWindowMs(MAX_LIFETIME_S);
        expect(await kidsOf()).toEqual([newKid, oldKid]);

        // Past the window the old key is dropped.
        clock.now += 1;
        expect(await kidsOf()).toEqual([newKid]);
        await expect(verifyWithSigner(signer, before, {})).rejects.toThrow();
        await expect(verifyWithSigner(signer, after, {})).resolves.toMatchObject({ n: 'after' });
    });

    it('derives the switch delay from the JWKS max-age and the window from the token lifetime', () => {
        expect(KMS_NEXT_KEY_SWITCH_DELAY_MS).toBe(
            KMS_KEY_REFRESH_INTERVAL_MS + JWKS_CACHE_MAX_AGE_SECONDS * 1000
        );
        expect(MAX_LIFETIME_S).toBe(
            Math.max(
                DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
                OAUTH_REQUEST_TTL_SECONDS,
                CONSENT_ASSERTION_TTL_SECONDS
            )
        );
        expect(kmsSigningWindowMs(MAX_LIFETIME_S)).toBe(
            KMS_KEY_REFRESH_INTERVAL_MS + KMS_NEXT_KEY_SWITCH_DELAY_MS + MAX_LIFETIME_S * 1000
        );
    });

    it('an instance that has not refreshed yet accepts a peer token signed by the new key', async () => {
        const kms = createFakeKms();
        const selfClock = { now: START };
        const self = warmSigner(kms, selfClock);
        await self.signJwt({}, 'JWT');
        const oldKid = await kidOf(kms.privateKey);

        // A peer that resolved the alias after the repoint signs with the new key.
        kms.repointAlias();
        const newKid = await kidOf(kms.privateKey);
        const peer = warmSigner(kms, { now: START });
        const fromPeer = await peer.signJwt({ n: 'peer' }, 'at+jwt');
        expect(decodeProtectedHeader(fromPeer).kid).toBe(newKid);

        // Inside its refresh interval, the unknown kid makes self re-resolve the alias once.
        selfClock.now = START + KMS_KEY_FORCED_REFRESH_MIN_MS;
        expect(KMS_KEY_FORCED_REFRESH_MIN_MS).toBeLessThan(KMS_KEY_REFRESH_INTERVAL_MS);
        await expect(verifyWithSigner(self, fromPeer, {})).resolves.toMatchObject({ n: 'peer' });
        expect((await self.jwks()).keys.map(key => key.kid)).toEqual([oldKid, newKid]);
    });

    it('limits forced refreshes from unknown kids and keeps the current key when a refresh fails', async () => {
        const kms = createFakeKms();
        const clock = { now: START };
        const signer = warmSigner(kms, clock);
        await signer.signJwt({}, 'JWT');
        const stranger = generateLocalSigner();
        const forged = await stranger.signJwt({}, 'JWT');

        clock.now += KMS_KEY_FORCED_REFRESH_MIN_MS;
        for (let i = 0; i < 5; i += 1)
            await expect(verifyWithSigner(signer, forged, {})).rejects.toThrow();
        expect(kms.calls.filter(call => call === 'GetPublicKey')).toHaveLength(2);

        const send = kms.client.send.bind(kms.client);
        let failing = true;
        kms.client.send = async (command: unknown) => {
            if (failing && command instanceof kms.commands.GetPublicKeyCommand)
                throw new Error('ThrottlingException');
            return send(command);
        };
        const kid = await kidOf(kms.privateKey);
        clock.now += KMS_KEY_REFRESH_INTERVAL_MS;
        const token = await signer.signJwt({ n: 1 }, 'JWT');
        expect(decodeProtectedHeader(token).kid).toBe(kid);
        await expect(verifyWithSigner(signer, token, {})).resolves.toMatchObject({ n: 1 });
        failing = false;
    });
});

describe('KMS signer: failed and forced lookups (fake timers)', () => {
    const START = Date.parse('2026-12-04T20:00:00Z');
    const MIN = 60_000;
    const at = (minutes: number) => vi.setSystemTime(START + minutes * MIN);
    afterEach(() => {
        vi.useRealTimers();
    });

    it('a failed lookup never lets an old-key token outlive a healthy peer retirement', async () => {
        vi.useFakeTimers();
        const kms = createFakeKms();
        let failing = false;
        const flaky = {
            send: async (command: unknown) => {
                if (failing && command instanceof kms.commands.GetPublicKeyCommand)
                    throw new Error('ThrottlingException');
                return kms.client.send(command);
            },
        };
        const base = {
            keyId: 'alias/hcp-oauth-test',
            commands: kms.commands,
            maxTokenLifetimeSeconds: MAX_LIFETIME_S,
        };

        at(-5);
        const peer = createKmsSigner({ ...base, client: kms.client });
        await peer.signJwt({}, 'JWT');
        at(0);
        const stale = createKmsSigner({ ...base, client: flaky });
        await stale.signJwt({}, 'JWT');
        const oldKid = await kidOf(kms.privateKey);

        // The alias moves right after stale's lookup; the peer sees the move at 0.
        kms.repointAlias();
        const newKid = await kidOf(kms.privateKey);
        await peer.signJwt({}, 'JWT');
        expect((await peer.jwks()).keys.map(key => key.kid)).toEqual([oldKid, newKid]);

        // One failed lookup at minute 5, then an old-key token at minute 9 expiring at 24.
        failing = true;
        at(5);
        await stale.signJwt({ exp: (START + 20 * MIN) / 1000 }, 'JWT');
        at(9);
        const token = await stale.signJwt({ n: 'stale', exp: (START + 24 * MIN) / 1000 }, 'JWT');
        expect(decodeProtectedHeader(token).kid).toBe(oldKid);

        // Past the bound (last sighting at 0 + the 30 min window) it fails closed.
        at(16);
        await expect(stale.signJwt({ exp: (START + 31 * MIN) / 1000 }, 'JWT')).rejects.toThrow(
            /stale/
        );

        // It retries on its own timer and recovers. The old key can no longer sign a
        // full-lifetime token, so it moves to the key the peer has published since 0.
        failing = false;
        at(16.5);
        const recovered = await stale.signJwt({ exp: (START + 31 * MIN) / 1000 }, 'JWT');
        expect(decodeProtectedHeader(recovered).kid).toBe(newKid);
        expect((await stale.jwks()).keys.map(key => key.kid)).toEqual([newKid, oldKid]);
        await expect(verifyWithSigner(peer, recovered, {})).resolves.toBeTruthy();

        // The peer still accepts the minute-9 token until it expires.
        at(23.9);
        await expect(verifyWithSigner(peer, token, {})).resolves.toMatchObject({ n: 'stale' });
    });

    it.each([15, 30])(
        'two signers rotate without either one ever rejecting the other (%i min tokens)',
        async lifetimeMin => {
            vi.useFakeTimers();
            const kms = createFakeKms();
            const base = {
                keyId: 'alias/hcp-oauth-test',
                client: kms.client,
                commands: kms.commands,
                maxTokenLifetimeSeconds: lifetimeMin * 60,
            };
            const kidsOf = async (signer: ReturnType<typeof createKmsSigner>) =>
                (await signer.jwks()).keys.map(key => key.kid);

            // Out of phase: B looks up at -4, 1, 6, ...; A at -2, 3, 8, ...
            at(-4);
            const b = createKmsSigner(base);
            await b.signJwt({}, 'JWT');
            at(-2);
            const a = createKmsSigner(base);
            await a.signJwt({}, 'JWT');
            const oldKid = await kidOf(kms.privateKey);

            at(0);
            kms.repointAlias();
            const newKid = await kidOf(kms.privateKey);

            const signers = { a, b };
            const tokens: { from: 'a' | 'b'; token: string; exp: number }[] = [];
            const firstNew: Partial<Record<'a' | 'b', number>> = {};
            const switchDelayMin = KMS_NEXT_KEY_SWITCH_DELAY_MS / MIN;

            // A switches at 13; the old key goes one signing window (refresh 5 + switch 10 +
            // token lifetime) later.
            const end = 13 + 5 + 10 + lifetimeMin + 2;
            for (let minute = 0; minute <= end; minute += 1) {
                at(minute);
                for (const name of ['a', 'b'] as const) {
                    const signer = signers[name];
                    const exp = Math.floor((START + minute * MIN) / 1000) + lifetimeMin * 60;
                    const token = await signer.signJwt({ from: name, minute, exp }, 'at+jwt');
                    const kid = decodeProtectedHeader(token).kid;
                    if (kid === newKid && firstNew[name] === undefined) {
                        firstNew[name] = minute;
                        // Before either signer uses the new key, the other already publishes it,
                        // without a forced lookup (what an external JWKS fetch would see).
                        const other = signers[name === 'a' ? 'b' : 'a'];
                        expect(await kidsOf(other)).toContain(newKid);
                    }
                    if (minute < 1) expect(kid).toBe(oldKid);
                    if (minute === 4) {
                        // Both have seen the move: both publish next while still signing old.
                        expect(kid).toBe(oldKid);
                        expect(await kidsOf(signer)).toEqual([oldKid, newKid]);
                    }
                    tokens.push({ from: name, token, exp });
                }
                // Every live token verifies on both signers against the published JWKS only.
                const keySets = [
                    createLocalJWKSet(await a.jwks()),
                    createLocalJWKSet(await b.jwks()),
                ];
                for (const { token, exp } of tokens) {
                    if (exp * 1000 <= Date.now()) continue;
                    for (const keySet of keySets) {
                        const { payload } = await jwtVerify(token, keySet);
                        expect(payload.exp).toBe(exp);
                    }
                }
            }

            // B saw the move at 1 and A at 3; each switched one delay later.
            expect(firstNew).toEqual({ b: 1 + switchDelayMin, a: 3 + switchDelayMin });
            // Every old-key token verified on both until it expired (the loop); now it is gone.
            expect(await kidsOf(a)).toEqual([newKid]);
            expect(await kidsOf(b)).toEqual([newKid]);
        },
        30_000
    );

    it('an idle instance never signs with a key its peers already dropped', async () => {
        vi.useFakeTimers();
        const kms = createFakeKms();
        const base = {
            keyId: 'alias/hcp-oauth-test',
            client: kms.client,
            commands: kms.commands,
            maxTokenLifetimeSeconds: 15 * 60,
        };
        const kidsOf = async (signer: ReturnType<typeof createKmsSigner>) =>
            (await signer.jwks()).keys.map(key => key.kid);

        at(-5);
        const active = createKmsSigner(base);
        await active.signJwt({}, 'JWT');
        at(-3);
        const idle = createKmsSigner(base);
        await idle.signJwt({}, 'JWT');

        // The alias moves at 0. The active instance sees it, switches, and drops the old key.
        at(0);
        kms.repointAlias();
        const newKid = await kidOf(kms.privateKey);
        for (let minute = 0; minute <= 45; minute += 1) {
            at(minute);
            await active.signJwt({}, 'JWT');
        }
        expect(await kidsOf(active)).toEqual([newKid]);

        // The idle instance wakes at 45. Its lookup returns the new key, so it has not seen
        // the old key as the alias target since -3 and must not sign with it.
        const token = await idle.signJwt({ n: 'idle' }, 'at+jwt');
        expect(decodeProtectedHeader(token).kid).toBe(newKid);
        const { payload } = await jwtVerify(token, createLocalJWKSet(await active.jwks()));
        expect(payload.n).toBe('idle');
    });

    it('derives the signing window from the configured token lifetime', async () => {
        vi.useFakeTimers();
        const kms = createFakeKms();
        const base = { keyId: 'alias/hcp-oauth-test', client: kms.client, commands: kms.commands };
        const expIn = (minutes: number) => Math.floor(Date.now() / 1000) + minutes * 60;

        // 30 min tokens sign right after a lookup.
        at(0);
        const thirty = createKmsSigner({ ...base, maxTokenLifetimeSeconds: 30 * 60 });
        await expect(thirty.signJwt({ exp: expIn(30) }, 'JWT')).resolves.toBeTruthy();

        // 24 min tokens keep signing between lookups, not only right after one.
        const twentyFour = createKmsSigner({ ...base, maxTokenLifetimeSeconds: 24 * 60 });
        await twentyFour.signJwt({}, 'JWT');
        at(1.5);
        await expect(twentyFour.signJwt({ exp: expIn(24) }, 'JWT')).resolves.toBeTruthy();
        at(4.9);
        await expect(twentyFour.signJwt({ exp: expIn(24) }, 'JWT')).resolves.toBeTruthy();

        // A token longer than the configured lifetime is refused.
        await expect(twentyFour.signJwt({ exp: expIn(60) }, 'JWT')).rejects.toThrow();
    });

    it('the AS refuses an access-token lifetime its KMS signer was not built for', () => {
        const kms = createFakeKms();
        const signer = (maxTokenLifetimeSeconds: number) =>
            createKmsSigner({
                keyId: 'alias/hcp-oauth-test',
                client: kms.client,
                commands: kms.commands,
                maxTokenLifetimeSeconds,
            });
        const harness = makeHarness();
        const app = (s: ReturnType<typeof signer>, accessTokenTtlSeconds: number) =>
            createHcpOAuthApp({
                store: harness.store,
                hcp: harness.deps,
                issuerUrl: 'http://127.0.0.1:1',
                consentAppUrl: 'http://app.test',
                signer: s,
                accessTokenTtlSeconds,
            });
        expect(() => app(signer(15 * 60), 30 * 60)).toThrow(/accessTokenTtlSeconds/);
        expect(() => app(signer(hcpMaxTokenLifetimeSeconds(30 * 60)), 30 * 60)).not.toThrow();
        expect(hcpMaxTokenLifetimeSeconds()).toBe(
            Math.max(
                DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
                OAUTH_REQUEST_TTL_SECONDS,
                CONSENT_ASSERTION_TTL_SECONDS
            )
        );
    });

    it('a forced lookup waits out the retry backoff after a failed lookup', async () => {
        vi.useFakeTimers();
        const kms = createFakeKms();
        let failing = false;
        const flaky = {
            send: async (command: unknown) => {
                if (failing && command instanceof kms.commands.GetPublicKeyCommand)
                    throw new Error('ThrottlingException');
                return kms.client.send(command);
            },
        };
        const signer = createKmsSigner({
            keyId: 'alias/hcp-oauth-test',
            client: flaky,
            commands: kms.commands,
            maxTokenLifetimeSeconds: 15 * 60,
        });
        const attempts = { n: 0 };
        const counting = flaky.send;
        flaky.send = async (command: unknown) => {
            if (command instanceof kms.commands.GetPublicKeyCommand) attempts.n += 1;
            return counting(command);
        };

        at(0);
        await signer.signJwt({}, 'JWT');
        const forged = await generateLocalSigner().signJwt({}, 'JWT');

        // The scheduled lookup at 5 is throttled; the unknown kid must not retry it at once.
        at(5);
        failing = true;
        const before = attempts.n;
        await expect(verifyWithSigner(signer, forged, {})).rejects.toThrow();
        expect(attempts.n).toBe(before + 1);

        // After the backoff, lookups resume.
        at(5.5);
        failing = false;
        await expect(verifyWithSigner(signer, forged, {})).rejects.toThrow();
        expect(attempts.n).toBeGreaterThan(before + 1);
    });

    it('the first unknown kid right after a normal load refreshes at once; repeats stay rate-limited', async () => {
        vi.useFakeTimers();
        const kms = createFakeKms();
        const base = {
            keyId: 'alias/hcp-oauth-test',
            client: kms.client,
            commands: kms.commands,
            maxTokenLifetimeSeconds: MAX_LIFETIME_S,
        };
        const lookups = () => kms.calls.filter(call => call === 'GetPublicKey').length;

        at(0);
        const self = createKmsSigner(base);
        await self.signJwt({}, 'JWT');
        kms.repointAlias();
        const peer = createKmsSigner(base);
        const fromPeer = await peer.signJwt({ n: 'peer' }, 'JWT');

        // One second after a normal load, the first miss still re-resolves.
        vi.setSystemTime(START + 1_000);
        const before = lookups();
        await expect(verifyWithSigner(self, fromPeer, {})).resolves.toMatchObject({ n: 'peer' });
        expect(lookups()).toBe(before + 1);

        // Repeated misses inside the cooldown do not reach KMS.
        const forged = await generateLocalSigner().signJwt({}, 'JWT');
        vi.setSystemTime(START + 2_000);
        for (let i = 0; i < 5; i += 1)
            await expect(verifyWithSigner(self, forged, {})).rejects.toThrow();
        expect(lookups()).toBe(before + 1);

        // After the cooldown one more miss gets one more lookup.
        vi.setSystemTime(START + 31_000);
        await expect(verifyWithSigner(self, forged, {})).rejects.toThrow();
        expect(lookups()).toBe(before + 2);
    });
});

describe('assertSignerAllowed: production never falls back to a local key', () => {
    const local = generateLocalSigner();
    const kms = {
        kind: 'kms' as const,
        maxTokenLifetimeSeconds: MAX_LIFETIME_S,
        signJwt: async () => '',
        jwks: async () => ({ keys: [] }),
    };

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
