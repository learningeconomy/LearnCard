import { describe, expect, it } from 'vitest';

import {
    JWEValidator,
    JWE_CONTENT_ENC,
    LEGACY_X25519_JWE_ALG,
    XWING_HKDF_INFO,
    XWING_JWE_ALG,
    XWING_JWK_CRV,
    XWING_VM_TYPE,
    countLegacyX25519Recipients,
    hasLegacyX25519Recipient,
    isXWingJwe,
    type JWE,
} from './crypto';

const makeXWingRecipient = (kid = 'did:web:example.com#xwing-1') => ({
    header: {
        alg: XWING_JWE_ALG,
        iv: 'aXYyNGJ5dGVzX2hlcmVfMTIzNDU2Nzg5MDEy',
        tag: 'dGFnMTZieXRlc19oZXJlXw',
        ek: 'ek-1120-bytes-base64url',
        epk: {
            kty: 'OKP',
            crv: 'X25519',
            x: 'Y29tcGF0LWVway0zMmJ5dGVz',
        },
        kid,
        futureRecipientField: 'keep-me',
    },
    encrypted_key: 'wrapped-cek',
    extraRecipientProp: true,
});

const makeLegacyRecipient = (kid = 'did:key:z6Mk#z6LS') => ({
    header: {
        alg: LEGACY_X25519_JWE_ALG,
        iv: 'aXYyNGJ5dGVzX2hlcmVfMTIzNDU2Nzg5MDEy',
        tag: 'dGFnMTZieXRlc19oZXJlXw',
        epk: {
            kty: 'OKP',
            crv: 'X25519',
            x: 'bGVnYWN5LWVway0zMmJ5dGVz',
        },
        kid,
    },
    encrypted_key: 'wrapped-cek-legacy',
});

describe('X-Wing JWE schema and helpers (B2)', () => {
    it('exports canonical private JOSE/DID identifiers', () => {
        expect(XWING_JWE_ALG).toBe('LC-XWING-XC20PKW');
        expect(LEGACY_X25519_JWE_ALG).toBe('ECDH-ES+XC20PKW');
        expect(JWE_CONTENT_ENC).toBe('XC20P');
        expect(XWING_JWK_CRV).toBe('LC-X-Wing');
        expect(XWING_VM_TYPE).toBe('LearnCardXWingKeyAgreementKey2026');
        expect(XWING_HKDF_INFO).toBe('learncard/v1/x-wing');
    });

    it('preserves ek, compatibility epk, and unknown passthrough fields on JWEValidator round-trip', () => {
        const input = {
            protected: 'eyJlbmMiOiJYQzIwUCJ9',
            iv: 'Y29udGVudC1pdg',
            ciphertext: 'Y2lwaGVydGV4dA',
            tag: 'dGFn',
            recipients: [makeXWingRecipient(), makeLegacyRecipient()],
            futureTopLevelField: { nested: 42 },
        };

        const parsed = JWEValidator.parse(input);

        expect(parsed).toEqual(input);
        expect(parsed.recipients?.[0]?.header.ek).toBe('ek-1120-bytes-base64url');
        expect(parsed.recipients?.[0]?.header.epk?.x).toBe('Y29tcGF0LWVway0zMmJ5dGVz');
        expect(parsed.recipients?.[0]?.header.futureRecipientField).toBe('keep-me');
        expect(parsed.futureTopLevelField).toEqual({ nested: 42 });
    });

    it('accurately classifies all-X-Wing, mixed, and legacy X25519 JWEs', () => {
        const base = {
            protected: 'eyJlbmMiOiJYQzIwUCJ9',
            iv: 'iv',
            ciphertext: 'ct',
            tag: 'tag',
        };

        const allXWing: JWE = { ...base, recipients: [makeXWingRecipient()] };
        const mixed: JWE = { ...base, recipients: [makeXWingRecipient(), makeLegacyRecipient()] };
        const allLegacy: JWE = { ...base, recipients: [makeLegacyRecipient()] };

        expect(isXWingJwe(allXWing)).toBe(true);
        expect(countLegacyX25519Recipients(allXWing)).toBe(0);
        expect(hasLegacyX25519Recipient(allXWing)).toBe(false);

        expect(isXWingJwe(mixed)).toBe(false);
        expect(countLegacyX25519Recipients(mixed)).toBe(1);
        expect(hasLegacyX25519Recipient(mixed)).toBe(true);

        expect(isXWingJwe(allLegacy)).toBe(false);
        expect(countLegacyX25519Recipients(allLegacy)).toBe(1);
        expect(hasLegacyX25519Recipient(allLegacy)).toBe(true);
    });
});
