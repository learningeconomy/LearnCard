import { createPrivateKey, createPublicKey } from 'node:crypto';
import { calculateJwkThumbprint, importPKCS8, SignJWT, type JWK } from 'jose';

export type RecognitionOAuthSigner = {
    signJwt(payload: Record<string, unknown>, typ: string): Promise<string>;
    jwks(): Promise<{ keys: JWK[] }>;
};

/** Signs tokens with the dedicated staging key and publishes only its public JWK. */
export const createRecognitionSigner = (pem: string): RecognitionOAuthSigner => {
    const privateKey = createPrivateKey(pem);
    if (privateKey.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
        throw new Error('Recognition OAuth signer requires a P-256 private key');
    }

    const pkcs8 = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
    const { x, y } = createPublicKey(privateKey).export({ format: 'jwk' });
    if (!x || !y) throw new Error('Recognition OAuth signer could not export its public key');

    const publicKey = { kty: 'EC', crv: 'P-256', x, y };
    let signingKey: ReturnType<typeof importPKCS8> | undefined;

    const kid = calculateJwkThumbprint(publicKey);
    return {
        async signJwt(payload, typ) {
            signingKey ??= importPKCS8(pkcs8, 'ES256');
            return new SignJWT(payload)
                .setProtectedHeader({ alg: 'ES256', kid: await kid, typ })
                .sign(await signingKey);
        },
        async jwks() {
            return { keys: [{ ...publicKey, alg: 'ES256', use: 'sig', kid: await kid }] };
        },
    };
};
