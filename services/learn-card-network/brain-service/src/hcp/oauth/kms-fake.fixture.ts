/**
 * Tests only: a stand-in for AWS KMS at the HcpTokenSigner seam. It holds a real P-256
 * key and answers GetPublicKey (SPKI DER) and Sign with MessageType DIGEST the way KMS
 * does: ECDSA over the 32-byte digest as given (no second hash), DER-encoded.
 *
 * Node's crypto always hashes before ECDSA, so the digest signature is computed here
 * with plain BigInt arithmetic (RFC 6979 is not needed for a test fake; k is random).
 */
import { createPublicKey, generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto';

const P = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
const N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
const A = P - 3n;
const G: Point = [
    BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
    BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'),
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
        const k = mod(big(randomBytes(32)), N);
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
            SigningAlgorithm: 'ECDSA_SHA_256';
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
        keys.set(target, generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey);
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
                        KeySpec: 'ECC_NIST_P256',
                        KeyUsage: 'SIGN_VERIFY',
                        SigningAlgorithms: ['ECDSA_SHA_256'],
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
                        command.input.Message.length !== 32
                    )
                        throw new Error('ValidationException: expected a SHA-256 digest');
                    if (command.input.SigningAlgorithm !== 'ECDSA_SHA_256')
                        throw new Error('ValidationException: wrong signing algorithm');
                    const key = keys.get(resolve(command.input.KeyId))!;
                    return { Signature: signDigestDer(key, command.input.Message) };
                }
                throw new Error('unexpected KMS command');
            },
        },
    };
};
