import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { generateLearnCard } from '@learncard/core';
import { getDidKitPlugin } from '../src/plugin';
type NativeAddon = {
    generateEd25519KeyFromBytes: (bytes: Buffer) => string;
    deriveXWingKeyFromJwk: (jwkJson: string) => string;
    createJweForKeys: (
        cleartext: string,
        recipientKeysJson: string,
        recipientDids: string[],
        exact: boolean
    ) => string;
    decryptJwe: (jwe: string, jwks: string[]) => string;
    createDagJweForKeys: (
        cleartext: string,
        recipientKeysJson: string,
        recipientDids: string[],
        exact: boolean
    ) => string;
    decryptDagJwe: (jwe: string, jwks: string[]) => string;
};

// Built native N-API addon (requires BUILD_DIDKIT_NAPI=1 build).
// On JS-only CI runners without a compiled .node binary, skip cleanly rather than failing import.
// With REQUIRE_DIDKIT_NATIVE=1 (set by the native prebuild CI job) a missing addon fails the
// suite instead of skipping, so a green run proves the cases executed against the built addon.
const requireNative = process.env.REQUIRE_DIDKIT_NATIVE === '1';
const addonDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localAddonFiles = fs
    .readdirSync(addonDir)
    .filter(f => f.startsWith('index.') && f.endsWith('.node'));

let nativeAddon: NativeAddon | undefined;
let nativeLoadError: unknown;
try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    nativeAddon = require('../index.js') as NativeAddon;
} catch (error) {
    nativeAddon = undefined;
    nativeLoadError = error;
}

if (requireNative && (!nativeAddon || localAddonFiles.length === 0)) {
    const loadMessage =
        nativeLoadError instanceof Error
            ? nativeLoadError.message
            : String(nativeLoadError ?? 'none');
    throw new Error(
        'REQUIRE_DIDKIT_NATIVE=1 but no locally built .node addon loaded from ' +
            addonDir +
            ' (found: ' +
            (localAddonFiles.join(', ') || 'none') +
            '). Load error: ' +
            loadMessage
    );
}

if (nativeAddon) {
    console.log(
        '[jwe-rejection] native addon loaded from ' +
            addonDir +
            ': ' +
            (localAddonFiles.join(', ') || '(platform package)')
    );
}
const describeWithNative = nativeAddon ? describe : describe.skip;

type JweDecryptErrorCode =
    'JWE_MALFORMED' | 'JWE_NO_MATCHING_RECIPIENT' | 'JWE_CONTENT_AUTH_FAILED';

const flipBase64Url = (s: string): string =>
    `${s.slice(0, -2)}${s.at(-2) === 'A' ? 'B' : 'A'}${s.at(-1)}`;

function assertJweDecryptErrorShape(err: unknown, expectedCode: JweDecryptErrorCode): void {
    expect(typeof err).toBe('object');
    expect(err).toBeInstanceOf(Error);
    expect(Object.getPrototypeOf(err)).toBe(Error.prototype);
    const typed = err as Error & { code?: unknown };
    expect(typed.name).toBe('JweDecryptError');
    expect(typeof typed.code).toBe('string');
    expect(typed.code).toBe(expectedCode);
    expect(typeof typed.message).toBe('string');
    expect(typed.message.length).toBeGreaterThan(0);
}

async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise;
    } catch (err) {
        return err;
    }
    throw new Error('Expected promise to reject, but it resolved');
}

function captureThrow(fn: () => unknown): unknown {
    try {
        fn();
    } catch (err) {
        return err;
    }
    throw new Error('Expected function to throw, but it returned');
}

describeWithNative('N-API didkit-plugin-node structured JWE decrypt rejections', () => {
    const makeKeys = () => {
        const native = nativeAddon!;
        const aliceJson = native.generateEd25519KeyFromBytes(Buffer.alloc(32, 0x33));
        const bobJson = native.generateEd25519KeyFromBytes(Buffer.alloc(32, 0x44));
        const alice = JSON.parse(aliceJson);
        const bob = JSON.parse(bobJson);
        const { d: _d, ...aliceXWingPub } = JSON.parse(native.deriveXWingKeyFromJwk(aliceJson));
        const recipientKeysJson = JSON.stringify([{ jwk: aliceXWingPub }]);
        return { native, aliceJson, bobJson, alice, bob, aliceXWingPub, recipientKeysJson };
    };

    it('throws structured JweDecryptError from raw N-API decryptJwe and decryptDagJwe', () => {
        const { native, aliceJson, bobJson, recipientKeysJson } = makeKeys();
        const jweJson = native.createJweForKeys('hello napi', recipientKeysJson, [], true);
        expect(native.decryptJwe(jweJson, [aliceJson])).toBe('hello napi');
        const jwe = JSON.parse(jweJson);

        assertJweDecryptErrorShape(
            captureThrow(() => native.decryptJwe(jweJson, [bobJson])),
            'JWE_NO_MATCHING_RECIPIENT'
        );
        assertJweDecryptErrorShape(
            captureThrow(() =>
                native.decryptJwe(JSON.stringify({ ...jwe, tag: flipBase64Url(jwe.tag) }), [
                    aliceJson,
                ])
            ),
            'JWE_CONTENT_AUTH_FAILED'
        );
        assertJweDecryptErrorShape(
            captureThrow(() =>
                native.decryptJwe(JSON.stringify({ ...jwe, iv: '!!!not-base64!!!' }), [aliceJson])
            ),
            'JWE_MALFORMED'
        );
        assertJweDecryptErrorShape(
            captureThrow(() => native.decryptJwe('not-json', [aliceJson])),
            'JWE_MALFORMED'
        );
        assertJweDecryptErrorShape(
            captureThrow(() => native.decryptJwe(jweJson, ['not-json'])),
            'JWE_MALFORMED'
        );

        const payload = { data: 'secret', n: 7 };
        const dagJweJson = native.createDagJweForKeys(
            JSON.stringify(payload),
            recipientKeysJson,
            [],
            true
        );
        expect(JSON.parse(native.decryptDagJwe(dagJweJson, [aliceJson]))).toEqual(payload);
        const dagJwe = JSON.parse(dagJweJson);

        assertJweDecryptErrorShape(
            captureThrow(() => native.decryptDagJwe(dagJweJson, [bobJson])),
            'JWE_NO_MATCHING_RECIPIENT'
        );
        assertJweDecryptErrorShape(
            captureThrow(() =>
                native.decryptDagJwe(
                    JSON.stringify({ ...dagJwe, ciphertext: flipBase64Url(dagJwe.ciphertext) }),
                    [aliceJson]
                )
            ),
            'JWE_CONTENT_AUTH_FAILED'
        );
        assertJweDecryptErrorShape(
            captureThrow(() =>
                native.decryptDagJwe(JSON.stringify({ ...dagJwe, iv: '!!!not-base64!!!' }), [
                    aliceJson,
                ])
            ),
            'JWE_MALFORMED'
        );
        assertJweDecryptErrorShape(
            captureThrow(() => native.decryptDagJwe('not-json', [aliceJson])),
            'JWE_MALFORMED'
        );
        assertJweDecryptErrorShape(
            captureThrow(() => native.decryptDagJwe(dagJweJson, ['not-json'])),
            'JWE_MALFORMED'
        );
    });

    it('rejects with structured JweDecryptError through the LearnCard Node plugin', async () => {
        const { alice, bob, aliceXWingPub } = makeKeys();
        const base = await generateLearnCard();
        const lc = await base.addPlugin(await getDidKitPlugin());

        const jwe = await lc.invoke.createJweForKeys('hello plugin', [{ jwk: aliceXWingPub }]);
        expect(await lc.invoke.decryptJwe(jwe, [alice])).toBe('hello plugin');

        assertJweDecryptErrorShape(
            await captureRejection(lc.invoke.decryptJwe(jwe, [bob])),
            'JWE_NO_MATCHING_RECIPIENT'
        );
        assertJweDecryptErrorShape(
            await captureRejection(
                lc.invoke.decryptJwe({ ...jwe, tag: flipBase64Url(jwe.tag) }, [alice])
            ),
            'JWE_CONTENT_AUTH_FAILED'
        );
        assertJweDecryptErrorShape(
            await captureRejection(
                lc.invoke.decryptJwe({ ...jwe, iv: '!!!not-base64!!!' }, [alice])
            ),
            'JWE_MALFORMED'
        );
        assertJweDecryptErrorShape(
            await captureRejection(lc.invoke.decryptJwe('not-json' as never, [alice])),
            'JWE_MALFORMED'
        );

        const dagPayload = { data: 'secret', count: 42 };
        const dagJwe = await lc.invoke.createDagJweForKeys(dagPayload, [{ jwk: aliceXWingPub }]);
        expect(await lc.invoke.decryptDagJwe(dagJwe, [alice])).toEqual(dagPayload);

        assertJweDecryptErrorShape(
            await captureRejection(lc.invoke.decryptDagJwe(dagJwe, [bob])),
            'JWE_NO_MATCHING_RECIPIENT'
        );
        assertJweDecryptErrorShape(
            await captureRejection(
                lc.invoke.decryptDagJwe(
                    { ...dagJwe, ciphertext: flipBase64Url(dagJwe.ciphertext) },
                    [alice]
                )
            ),
            'JWE_CONTENT_AUTH_FAILED'
        );
        assertJweDecryptErrorShape(
            await captureRejection(
                lc.invoke.decryptDagJwe({ ...dagJwe, iv: '!!!not-base64!!!' }, [alice])
            ),
            'JWE_MALFORMED'
        );
        assertJweDecryptErrorShape(
            await captureRejection(lc.invoke.decryptDagJwe('not-json' as never, [alice])),
            'JWE_MALFORMED'
        );
    });
});
