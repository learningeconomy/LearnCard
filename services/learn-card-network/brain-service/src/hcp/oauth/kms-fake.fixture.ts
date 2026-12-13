/**
 * Tests only: a stand-in for AWS KMS at the HcpTokenSigner seam. It holds a real P-384
 * key and answers GetPublicKey (SPKI DER) and Sign with MessageType DIGEST the way KMS
 * does: ECDSA over the 48-byte digest as given (no second hash), DER-encoded.
 *
 * Node's crypto always hashes before ECDSA, so the digest signature is computed here
 * with plain BigInt arithmetic (RFC 6979 is not needed for a test fake; k is random).
 */
import { createPublicKey, generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto';

import {
    HCP_FIELD_BYTES,
    HCP_JWK_CRV,
    HCP_KMS_KEY_SPEC,
    HCP_KMS_SIGNING_ALGORITHM,
} from '../v1/service/jws-profile';

// P-384 (FIPS 186-5 / SEC 2 secp384r1).
const P = BigInt(
    '0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffff0000000000000000ffffffff'
);
const N = BigInt(
    '0xffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973'
);
const A = P - 3n;
const G: Point = [
    BigInt(
        '0xaa87ca22be8b05378eb1c71ef320ad746e1d3b628ba79b9859f741e082542a385502f25dbf55296c3a545e3872760ab7'
    ),
    BigInt(
        '0x3617de4a96262c6f5d9e98bf9292dc29f8f41dbd289a147ce9da3113b5f0b8c00a60b1ce1d7e819d7a431d7c90ea0e5f'
    ),
];
type Point = [bigint, bigint] | null;

const mod = (a: bigint, m: bigint) => ((a % m) + m) % m;
const inv = (a: bigint, m: bigint): bigint => {
    let [r0, r1, s0, s1] = [mod(a, m), m, 1n, 0n];
    while (r1 !== 0n) {
        const q = r0 / r1;
        [r0, r1] = [r1, r0 - q * r1];
        [s0, s1] = [s1, s0 - q * s1];
    }
    return mod(s0, m);
};
const add = (p: Point, q: Point): Point => {
    if (!p) return q;
    if (!q) return p;
    if (p[0] === q[0] && mod(p[1] + q[1], P) === 0n) return null;
    const l =
        p[0] === q[0] && p[1] === q[1]
            ? mod((3n * p[0] * p[0] + A) * inv(2n * p[1], P), P)
            : mod((q[1] - p[1]) * inv(q[0] - p[0], P), P);
    const x = mod(l * l - p[0] - q[0], P);
    return [x, mod(l * (p[0] - x) - p[1], P)];
};
const mul = (k: bigint, p: Point): Point => {
    let result: Point = null;
    let addend = p;
    for (let e = k; e > 0n; e >>= 1n) {
        if (e & 1n) result = add(result, addend);
        addend = add(addend, addend);
    }
    return result;
};
const big = (bytes: Uint8Array) => BigInt(`0x${Buffer.from(bytes).toString('hex') || '0'}`);
const derInt = (v: bigint) => {
    let hex = v.toString(16);
    if (hex.length % 2) hex = `0${hex}`;
    let bytes = Buffer.from(hex, 'hex');
    if (bytes[0]! & 0x80) bytes = Buffer.concat([Buffer.from([0]), bytes]);
    return Buffer.concat([Buffer.from([0x02, bytes.length]), bytes]);
};

export const signDigestDer = (privateKey: KeyObject, digest: Uint8Array): Buffer => {
    const d = big(Buffer.from(privateKey.export({ format: 'jwk' }).d!, 'base64url'));
    const z = big(digest);
    for (;;) {
        const k = mod(big(randomBytes(48)), N);
        if (k === 0n) continue;
        const r = mod(mul(k, G)![0], N);
        if (r === 0n) continue;
        const s = mod(inv(k, N) * (z + r * d), N);
        if (s === 0n) continue;
        const body = Buffer.concat([derInt(r), derInt(s)]);
        return Buffer.concat([Buffer.from([0x30, body.length]), body]);
    }
};

export class FakeGetPublicKeyCommand {
    constructor(readonly input: { KeyId: string }) {}
}
export class FakeSignCommand {
    constructor(
        readonly input: {
            KeyId: string;
            Message: Uint8Array;
            MessageType: 'DIGEST';
            SigningAlgorithm: typeof HCP_KMS_SIGNING_ALGORITHM;
        }
    ) {}
}

export type FakeKms = {
    /** The private key the alias points at right now. */
    readonly privateKey: KeyObject;
    /** The key ARN the alias points at right now. */
    readonly keyArn: string;
    calls: string[];
    /** KeyId of each Sign call, in order. */
    signKeyIds: string[];
    /** Repoint the alias at a fresh key (UpdateAlias); returns the new key ARN. */
    repointAlias(): string;
    client: { send(command: unknown): Promise<unknown> };
    commands: {
        GetPublicKeyCommand: typeof FakeGetPublicKeyCommand;
        SignCommand: typeof FakeSignCommand;
    };
};

const ARN_PREFIX = 'arn:aws:kms:us-east-1:000000000000:key/';

/**
 * One alias over a growing set of keys, like KMS: any KeyId that is not a known key ARN
 * is the alias and resolves to its current target. GetPublicKey returns the resolved key
 * ARN as KeyId, the way KMS does; Sign by key ARN uses that key even after a repoint.
 */
export const createFakeKms = (
    overrides: Partial<{ KeySpec: string; KeyUsage: string; SigningAlgorithms: string[] }> = {}
): FakeKms => {
    const keys = new Map<string, KeyObject>();
    let target = '';
    const addKey = () => {
        target = `${ARN_PREFIX}${keys.size.toString().padStart(8, '0')}-0000-4000-8000-000000000000`;
        keys.set(target, generateKeyPairSync('ec', { namedCurve: HCP_JWK_CRV }).privateKey);
        return target;
    };
    addKey();
    const resolve = (keyId: string) => (keys.has(keyId) ? keyId : target);
    const calls: string[] = [];
    const signKeyIds: string[] = [];
    return {
        get privateKey() {
            return keys.get(target)!;
        },
        get keyArn() {
            return target;
        },
        calls,
        signKeyIds,
        repointAlias: addKey,
        commands: { GetPublicKeyCommand: FakeGetPublicKeyCommand, SignCommand: FakeSignCommand },
        client: {
            async send(command: unknown) {
                if (command instanceof FakeGetPublicKeyCommand) {
                    calls.push('GetPublicKey');
                    const keyArn = resolve(command.input.KeyId);
                    return {
                        KeyId: keyArn,
                        KeySpec: HCP_KMS_KEY_SPEC,
                        KeyUsage: 'SIGN_VERIFY',
                        SigningAlgorithms: [HCP_KMS_SIGNING_ALGORITHM],
                        PublicKey: createPublicKey(keys.get(keyArn)!).export({
                            format: 'der',
                            type: 'spki',
                        }),
                        ...overrides,
                    };
                }
                if (command instanceof FakeSignCommand) {
                    calls.push('Sign');
                    signKeyIds.push(command.input.KeyId);
                    if (
                        command.input.MessageType !== 'DIGEST' ||
                        command.input.Message.length !== HCP_FIELD_BYTES
                    )
                        throw new Error('ValidationException: expected a SHA-384 digest');
                    if (command.input.SigningAlgorithm !== HCP_KMS_SIGNING_ALGORITHM)
                        throw new Error('ValidationException: wrong signing algorithm');
                    const key = keys.get(resolve(command.input.KeyId))!;
                    return { Signature: signDigestDer(key, command.input.Message) };
                }
                throw new Error('unexpected KMS command');
            },
        },
    };
};
